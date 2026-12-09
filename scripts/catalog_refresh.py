#!/usr/bin/env python3
"""Refresh the live EnMaaS model catalog.

Queries the EnMaaS chat and anthropic wires, merges the returned model ids with
the price/tier data parsed from the markdown benchmark table, and writes a
deterministic JSON catalog with 0600 permissions.

API keys are resolved per variable: the environment first (ENMAAS_API_KEY,
ENMAAS_ANTHROPIC_API_KEY), then on macOS the login keychain via
`security find-generic-password`.  Keys are never logged, never written to
disk, and never included in the output or in error objects.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import os
import re
import ssl
import sys
import urllib.error
import urllib.request

CHAT_URL = "https://api.enmaas.devshift.net/v1/models"
ANTHROPIC_URL = "https://api.enmaas.devshift.net/v1/models"

DEFAULT_BENCHMARKS = os.path.expanduser(
    "~/.hermes/workforce-budget/benchmarks.md"
)
DEFAULT_OUT = os.path.expanduser(
    "~/.hermes/workforce-budget/live-catalog.json"
)
DEFAULT_SUNSET_LOG = os.path.expanduser(
    "~/.hermes/workforce-budget/sunset-log.jsonl"
)

CHAT_KEY_ENV = "ENMAAS_API_KEY"
ANTHROPIC_KEY_ENV = "ENMAAS_ANTHROPIC_API_KEY"
ANTHROPIC_VERSION = "2023-06-01"
HTTP_TIMEOUT = 30

SCHEMA_VERSION = 1

# Models whose EnMaaS retirement date must be captured automatically. When
# one of these drops off both wires on a healthy refresh, the date is
# appended to the sunset log (default: sibling of --out). Added for the
# DeepSeek-V4.1-Flash sunset (router swap to GLM, 2026-12-09).
SUNSET_WATCH = ["rits/deepseek-ai/DeepSeek-V4.1-Flash-1017"]

# Heading that starts the authoritative table.  Other tables in the file
# ("Illustrative list-price cost per task", "Tier ladders", ...) must be ignored.
MASTER_HEADING_RE = re.compile(r"^##\s+Master benchmark table", re.IGNORECASE)

BACKTICK_RE = re.compile(r"`([^`]+)`")
# "$0.22–0.30" style ranges: keep the first figure (lower bound), swallow the rest.
DOLLAR_RE = re.compile(
    r"\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)"
    r"(?:\s*[\u2013\u2014-]\s*\$?\s*[0-9][0-9,]*(?:\.[0-9]+)?)?"
)
PAREN_RE = re.compile(r"\([^)]*\)")
BR_RE = re.compile(r"<br\s*/?>", re.IGNORECASE)
EFFORT_RE = re.compile(r"effort[\s_-]*tunable", re.IGNORECASE)


# --------------------------------------------------------------------------
# parsing
# --------------------------------------------------------------------------
def _split_row(line: str) -> list[str]:
    return [c.strip() for c in line.strip().strip("|").split("|")]


def _is_separator(cells: list[str]) -> bool:
    return bool(cells) and all(
        c and set(c) <= set("-: ") for c in cells
    )


def parse_price_cell(cell: str | None) -> dict:
    """Parse a Price $/1M cell into {"in", "out", "note"}.

    The first two dollar figures are the primary tier, except that a
    multi-tier cell ("... (<=100K ctx)<br>... (>100K)") resolves to the
    <=100K tier.  Ranges use their lower bound.  The raw cell is preserved
    verbatim in "note".
    """
    result = {"in": None, "out": None, "note": cell or None}
    if not cell:
        return result

    segment = cell
    if BR_RE.search(cell):
        segments = [s for s in BR_RE.split(cell) if s.strip()]
        primary = None
        for seg in segments:
            if re.search(r"(<=|\u2264)\s*100K", seg, re.IGNORECASE):
                primary = seg
                break
        if primary is None:
            primary = segments[0] if segments else cell
        segment = primary

    # Parentheticals carry cache/secondary prices - drop them for the primary pair.
    cleaned = PAREN_RE.sub(" ", segment)
    figures = DOLLAR_RE.findall(cleaned)
    if figures:
        result["in"] = float(figures[0].replace(",", ""))
    if len(figures) > 1:
        result["out"] = float(figures[1].replace(",", ""))
    return result


def parse_master_table(text: str) -> dict[str, dict]:
    """Return {model_id: row} for the '## Master benchmark table' table only."""
    lines = text.splitlines()
    start = None
    for i, line in enumerate(lines):
        if MASTER_HEADING_RE.match(line.strip()):
            start = i + 1
            break
    if start is None:
        return {}

    rows: dict[str, dict] = {}
    header_seen = False
    for line in lines[start:]:
        stripped = line.strip()
        if not stripped:
            if header_seen:
                # A blank line ends the table (the file separates sections
                # with blank lines); keep scanning only until rows began.
                break
            continue
        if stripped.startswith("#"):
            break
        if not stripped.startswith("|"):
            if header_seen:
                break
            continue
        cells = _split_row(stripped)
        if _is_separator(cells):
            continue
        if not header_seen:
            header_seen = True  # column header
            continue
        if len(cells) < 7:
            continue
        id_match = BACKTICK_RE.search(cells[0])
        model_id = id_match.group(1).strip() if id_match else cells[0].strip()
        if not model_id:
            continue
        tier = cells[5].replace("**", "").strip() or None
        rows[model_id] = {
            "id": model_id,
            "context": cells[1] or None,
            "benchmark_cell": cells[3] or None,
            "price_cell": cells[4] or None,
            "price": parse_price_cell(cells[4]),
            "routing_tier": tier,
            "notes": cells[6] or None,
        }
    return rows


# --------------------------------------------------------------------------
# derivation
# --------------------------------------------------------------------------
def derive_provider(model_id: str) -> str | None:
    if model_id.startswith("claude-"):
        return "enmaas-anthropic"
    if model_id.startswith("gpt-") or model_id.startswith("gemini-"):
        return "enmaas-responses"
    if model_id.startswith("rits/"):
        return "enmaas-chat"
    return None


def derive_loe_support(row: dict | None) -> list[str] | str:
    """['low','medium','high'] only when the price/notes text says effort-tunable."""
    if not row:
        return "unstated"
    haystack = " ".join(
        part for part in (row.get("price_cell"), row.get("notes")) if part
    )
    if EFFORT_RE.search(haystack):
        return ["low", "medium", "high"]
    return "unstated"


# --------------------------------------------------------------------------
# wire access
# --------------------------------------------------------------------------
KEYCHAIN_SERVICES = {
    # env var -> macOS keychain services to try, in order. The EnMaaS key is
    # shared by both wires, so the Anthropic wire falls back to it.
    "ENMAAS_API_KEY": ["enmaas-api-key"],
    "ENMAAS_ANTHROPIC_API_KEY": ["enmaas-anthropic-api-key", "enmaas-api-key"],
}


def resolve_key(env_var: str) -> str | None:
    """Return the API key: environment first, then macOS keychain.

    The keychain fallback exists because Hermes strips provider credentials
    from cron children. The value is never logged or written anywhere.
    Set GEARBOX_NO_KEYCHAIN=1 to disable the fallback (used by tests).
    """
    val = os.environ.get(env_var)
    if val:
        return val
    if os.environ.get("GEARBOX_NO_KEYCHAIN") == "1" or sys.platform != "darwin":
        return None
    import subprocess
    for service in KEYCHAIN_SERVICES.get(env_var, []):
        try:
            out = subprocess.run(
                ["/usr/bin/security", "find-generic-password", "-s", service, "-w"],
                capture_output=True, text=True, timeout=10,
            )
        except (OSError, subprocess.SubprocessError):
            continue
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    return None


def _wire_error(kind: str, env_var: str | None = None,
                http_status: int | None = None) -> dict:
    err: dict = {"error": kind}
    if env_var:
        err["env_var"] = env_var  # name only - never the value
    if http_status is not None:
        err["http_status"] = http_status
    return err


def _ssl_context() -> ssl.SSLContext:
    """Trust store for outbound HTTPS.

    macOS framework Python ships without a populated default CA file, so prefer
    certifi when it is available and fall back to the standard default context.
    Verification is never disabled.
    """
    try:
        import certifi  # optional; stdlib-only environments skip this
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def fetch_models(url: str, headers: dict[str, str]) -> tuple[int | None, list, dict | None]:
    """GET a model list.  Returns (http_status, models, error_object)."""
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(
            req, timeout=HTTP_TIMEOUT, context=_ssl_context()
        ) as resp:
            status = resp.getcode()
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, [], _wire_error("http_error", http_status=exc.code)
    except urllib.error.URLError:
        return None, [], _wire_error("connection_error")
    except (ValueError, OSError):
        return None, [], _wire_error("invalid_response")
    models = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(models, list):
        return status, [], _wire_error("invalid_response", http_status=status)
    return status, [m for m in models if isinstance(m, dict) and m.get("id")], None


def _normalize(models: list) -> list[dict]:
    out = []
    for m in models:
        out.append({
            "id": str(m["id"]),
            "owned_by": m.get("owned_by"),
            "display_name": m.get("display_name"),
        })
    return out


def load_fixture(fixtures_dir: str, filename: str) -> tuple[int | None, list, dict | None]:
    path = os.path.join(fixtures_dir, filename)
    try:
        with open(path, "r", encoding="utf-8") as fh:
            payload = json.load(fh)
    except FileNotFoundError:
        return None, [], _wire_error("fixture_missing")
    except (OSError, ValueError):
        return None, [], _wire_error("fixture_invalid")
    models = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(models, list):
        return None, [], _wire_error("fixture_invalid")
    return 200, [m for m in models if isinstance(m, dict) and m.get("id")], None


# --------------------------------------------------------------------------
# assembly
# --------------------------------------------------------------------------
def _now_iso() -> str:
    return (
        _dt.datetime.now(_dt.timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


def _snapshot_live_state(path: str) -> tuple[dict | None, str | None]:
    """{model_id: in_live_catalog} from an existing catalog file, best effort."""
    try:
        with open(path, "r", encoding="utf-8") as fh:
            prior = json.load(fh)
    except (OSError, ValueError):
        return None, None
    if not isinstance(prior, dict):
        return None, None
    state = {}
    for mid, entry in (prior.get("models") or {}).items():
        if isinstance(entry, dict):
            state[mid] = bool(entry.get("in_live_catalog"))
    return state, prior.get("generated_at")


def record_sunset_watch(
    catalog: dict,
    prior_state: dict | None,
    prior_generated_at: str | None,
    log_path: str,
) -> list[dict]:
    """Capture the wire-drop date for SUNSET_WATCH models (once per model).

    When a watched model that was live in the previous catalog is absent
    from both wires on a healthy (wires_ok=2) refresh, one JSONL line is
    appended and never duplicated. Callers must only invoke this on a
    healthy run — a dead wire is an outage, not a sunset.
    """
    seen = set()
    try:
        with open(log_path, "r", encoding="utf-8") as fh:
            for line in fh:
                try:
                    seen.add(json.loads(line).get("model"))
                except ValueError:
                    continue
    except OSError:
        pass
    entries = []
    now = _now_iso()
    for mid in SUNSET_WATCH:
        if mid in seen or not prior_state or not prior_state.get(mid):
            continue
        entry = (catalog.get("models") or {}).get(mid)
        if entry is not None and not entry.get("in_live_catalog"):
            entries.append({
                "model": mid,
                "sunset_detected_at": now,
                "last_seen_live_at": prior_generated_at,
                "evidence": ("absent from both EnMaaS wires on a healthy "
                             "(wires_ok=2) catalog refresh"),
            })
    if entries:
        directory = os.path.dirname(os.path.abspath(log_path))
        if directory:
            os.makedirs(directory, mode=0o700, exist_ok=True)
        with open(log_path, "a", encoding="utf-8") as fh:
            for e in entries:
                fh.write(json.dumps(e, sort_keys=True) + "\n")
    return entries


def build_catalog(
    chat_models: list[dict],
    anthropic_models: list[dict],
    bench_rows: dict[str, dict],
    sources: dict,
    warnings: list[str],
    generated_at: str | None = None,
) -> dict:
    merged: dict[str, dict] = {}
    for m in chat_models:
        entry = merged.setdefault(m["id"], {"wires": set(), "owned_by": None})
        entry["wires"].add("chat")
        if entry["owned_by"] is None:
            entry["owned_by"] = m.get("owned_by")
    for m in anthropic_models:
        entry = merged.setdefault(m["id"], {"wires": set(), "owned_by": None})
        entry["wires"].add("anthropic")
        if entry["owned_by"] is None:
            entry["owned_by"] = m.get("owned_by")

    warning_set = set(warnings)
    all_ids = set(merged) | set(bench_rows)
    models: dict[str, dict] = {}
    for model_id in sorted(all_ids):
        live = model_id in merged
        benchmarked = model_id in bench_rows
        row = bench_rows.get(model_id)
        provider = derive_provider(model_id)
        if provider is None:
            warning_set.add(
                "unrecognized model id prefix (provider null): %s" % model_id
            )
        price = row["price"] if row else {"in": None, "out": None, "note": None}
        models[model_id] = {
            "id": model_id,
            "owned_by": (merged.get(model_id) or {}).get("owned_by"),
            "wires": sorted((merged.get(model_id) or {}).get("wires", set())),
            "provider": provider,
            "price_usd_per_mtok": price,
            "price_basis": (
                "list_price_reference"
                if price["in"] is not None or price["out"] is not None
                else "absent"
            ),
            "routing_tier": row["routing_tier"] if row else None,
            "loe_support": derive_loe_support(row),
            "benchmark_cell": row["benchmark_cell"] if row else None,
            "in_live_catalog": live,
            "in_benchmarks_table": benchmarked,
        }

    unmatched = sorted(set(merged) - set(bench_rows))
    missing = sorted(set(bench_rows) - set(merged))
    if unmatched:
        warning_set.add(
            "%d live model(s) absent from benchmarks.md" % len(unmatched)
        )
    if missing:
        warning_set.add(
            "%d benchmarked model(s) not returned by either wire" % len(missing)
        )

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at or _now_iso(),
        "sources": sources,
        "models": models,
        "unmatched_live_models": unmatched,
        "benchmarked_not_live": missing,
        "warnings": sorted(warning_set),
    }


def sha256_of(path: str) -> tuple[str, int]:
    h = hashlib.sha256()
    size = 0
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
            size += len(chunk)
    return h.hexdigest(), size


def write_output(path: str, catalog: dict) -> None:
    text = json.dumps(catalog, sort_keys=True, indent=2, ensure_ascii=False) + "\n"
    directory = os.path.dirname(os.path.abspath(path))
    if directory:
        os.makedirs(directory, mode=0o700, exist_ok=True)
    # O_CREAT with 0o600 means there is never a world-readable window.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.fchmod(fd, 0o600)  # tighten pre-existing files too
        with os.fdopen(fd, "w", encoding="utf-8", closefd=False) as fh:
            fh.write(text)
    finally:
        os.close(fd)


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------
def _looks_healthy(catalog: object) -> bool:
    """True if an existing catalog carries real wire data.

    Handles both schemas: an explicit "degraded": false, and older catalogs
    written before that key existed (which still hold live model entries).
    """
    if not isinstance(catalog, dict):
        return False
    if catalog.get("degraded") is False:
        return True
    if "degraded" in catalog:
        return False
    models = catalog.get("models")
    if not isinstance(models, dict):
        return False
    return any(
        isinstance(entry, dict) and entry.get("in_live_catalog") is True
        for entry in models.values()
    )


def run(args: argparse.Namespace) -> tuple[dict, dict]:
    """Collect sources and build the catalog.  Returns (catalog, health)."""
    warnings: list[str] = []
    sources: dict = {}
    health = {"benchmarks_ok": True, "wires_ok": 0}

    # --- benchmarks -----------------------------------------------------
    bench_path = os.path.abspath(os.path.expanduser(args.benchmarks))
    try:
        with open(bench_path, "r", encoding="utf-8") as fh:
            bench_text = fh.read()
        digest, size = sha256_of(bench_path)
    except OSError as exc:
        raise SystemExit(
            "error: cannot read benchmarks file %s (%s)"
            % (bench_path, exc.__class__.__name__)
        )
    bench_rows = parse_master_table(bench_text)
    sources["benchmarks_md"] = {
        "path": bench_path,
        "sha256": digest,
        "bytes": size,
    }
    if not bench_rows:
        health["benchmarks_ok"] = False
        warnings.append("no rows parsed from master benchmark table")

    # --- wires ----------------------------------------------------------
    if args.offline:
        fixtures = os.path.abspath(os.path.expanduser(args.offline))
        for key, filename in (("chat_wire", "chat_models.json"),
                              ("anthropic_wire", "anthropic_models.json")):
            status, models, err = load_fixture(fixtures, filename)
            entry = {
                "url": "offline:%s" % filename,
                "http_status": status,
                "count": len(_normalize(models)),
            }
            if err:
                entry["error"] = err
                warnings.append("%s: %s" % (key, err["error"]))
            sources[key] = entry
        chat_models = _normalize(load_fixture(fixtures, "chat_models.json")[1])
        anthropic_models = _normalize(
            load_fixture(fixtures, "anthropic_models.json")[1]
        )
    else:
        chat_key = resolve_key(CHAT_KEY_ENV)
        chat_models = []
        if not chat_key:
            entry = {
                "url": CHAT_URL,
                "http_status": None,
                "count": 0,
                "error": _wire_error("missing_api_key", env_var=CHAT_KEY_ENV),
            }
            warnings.append("chat_wire: missing %s (skipped)" % CHAT_KEY_ENV)
        else:
            status, models, err = fetch_models(
                CHAT_URL, {"Authorization": "Bearer " + chat_key}
            )
            chat_models = _normalize(models)
            entry = {"url": CHAT_URL, "http_status": status, "count": len(chat_models)}
            if err:
                entry["error"] = err
                warnings.append("chat_wire: %s" % err["error"])
        sources["chat_wire"] = entry

        anthropic_key = resolve_key(ANTHROPIC_KEY_ENV)
        anthropic_models = []
        if not anthropic_key:
            entry = {
                "url": ANTHROPIC_URL,
                "http_status": None,
                "count": 0,
                "error": _wire_error(
                    "missing_api_key", env_var=ANTHROPIC_KEY_ENV
                ),
            }
            warnings.append(
                "anthropic_wire: missing %s (skipped)" % ANTHROPIC_KEY_ENV
            )
        else:
            status, models, err = fetch_models(
                ANTHROPIC_URL,
                {
                    "x-api-key": anthropic_key,
                    "anthropic-version": ANTHROPIC_VERSION,
                },
            )
            anthropic_models = _normalize(models)
            entry = {
                "url": ANTHROPIC_URL,
                "http_status": status,
                "count": len(anthropic_models),
            }
            if err:
                entry["error"] = err
                warnings.append("anthropic_wire: %s" % err["error"])
        sources["anthropic_wire"] = entry

    catalog = build_catalog(
        chat_models, anthropic_models, bench_rows, sources, warnings
    )
    health["wires_ok"] = sum(
        1
        for key in ("chat_wire", "anthropic_wire")
        if sources.get(key, {}).get("http_status") == 200
    )
    catalog["health"] = health
    catalog["degraded"] = health["wires_ok"] == 0
    return catalog, health


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Refresh the live EnMaaS model catalog."
    )
    parser.add_argument("--out", default=DEFAULT_OUT,
                        help="output path (default: %(default)s)")
    parser.add_argument("--offline", metavar="FIXTURE_DIR", default=None,
                        help="read chat_models.json / anthropic_models.json "
                             "from FIXTURE_DIR instead of the network")
    parser.add_argument("--benchmarks", default=DEFAULT_BENCHMARKS,
                        help="benchmark markdown path (default: %(default)s)")
    parser.add_argument("--force", action="store_true",
                        help="allow a degraded (no-wire) run to overwrite an "
                             "existing healthy catalog")
    parser.add_argument("--sunset-log", default=DEFAULT_SUNSET_LOG,
                        help="sunset watch log path (default: %(default)s)")
    args = parser.parse_args(argv)

    catalog, health = run(args)
    if not health["benchmarks_ok"]:
        sys.stderr.write(
            "error: no usable master benchmark table in %s\n" % args.benchmarks
        )
        return 2

    degraded = health["wires_ok"] == 0

    # Never let a degraded run destroy a healthy catalog.
    if degraded and not args.force and os.path.exists(args.out):
        try:
            with open(args.out, "r", encoding="utf-8") as fh:
                existing = json.load(fh)
        except (OSError, ValueError):
            existing = None
        if _looks_healthy(existing):
            sys.stderr.write(
                "error: degraded catalog - neither wire returned data; "
                "refusing to overwrite healthy %s (use --force)\n" % args.out
            )
            return 4

    # Snapshot the prior live-state before overwriting, so the sunset watch
    # can tell "was live, now absent from both wires" from "never was live".
    prior_state, prior_generated_at = _snapshot_live_state(args.out)

    try:
        write_output(args.out, catalog)
    except OSError as exc:
        sys.stderr.write(
            "error: cannot write %s (%s)\n" % (args.out, exc.__class__.__name__)
        )
        return 3

    if degraded:
        src = catalog.get("sources", {})

        def _why(name: str) -> str:
            entry = src.get(name) or {}
            err = entry.get("error") or {}
            return str(err.get("error") or entry.get("http_status") or "no data")

        sys.stderr.write(
            "error: degraded catalog - neither wire returned data "
            "(chat=%s, anthropic=%s); wrote %s but it is NOT live\n"
            % (_why("chat_wire"), _why("anthropic_wire"), args.out)
        )
        return 4

    # Sunset capture: healthy run (both wires answered) + a watched model
    # that was live before and is gone now -> record the drop date, once.
    if health["wires_ok"] == 2:
        sunset_entries = record_sunset_watch(
            catalog, prior_state, prior_generated_at, args.sunset_log
        )
        for e in sunset_entries:
            sys.stderr.write(
                "sunset: %s dropped from both wires; recorded to %s\n"
                % (e["model"], args.sunset_log)
            )
    return 0


if __name__ == "__main__":
    sys.exit(main())
