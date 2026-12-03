#!/usr/bin/env python3
"""
Compass skills snapshot — cached catalog enrichment for Gearbox.

Reads the Compass catalog/search APIs and writes a deterministic 0600 snapshot
so #2 can route skill + model + LoE per task. Mirrors catalog_refresh.py's
hard-wired safety invariants:

  * Auth via Bearer key read at runtime from the macOS keychain
    (service=compass-api-key account=jerry), same pattern as
    catalog_refresh.py's resolve_key() — never log the secret.
  * COMPASS_NO_KEYCHAIN=1 (like GEARBOX_NO_KEYCHAIN=1) disables the
    fallback so tests never touch the real keychain.
  * Hard 0600 on output; no file is overwritten when degraded.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import os
import ssl
import sys
import urllib.error
import urllib.request
import urllib.parse

DEFAULT_OUT = os.path.expanduser("~/.hermes/workforce-budget/live-skills.json")
DEFAULT_QUERY = "skill"
DEFAULT_API_URL = "https://compass.redhat.com"

API_SEARCH = "/api/search/query"
API_CATALOG_BY_NAME = "/api/catalog/entities/by-name/system/compass/compass-platform"
API_CATALOG_FILTER = "/api/catalog/entities"

KEYCHAIN_SERVICE = "compass-api-key"
KEYCHAIN_ACCOUNT = "jerry"


def _now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z")


def _ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    try:
        import certifi  # optional

        ctx.load_verify_locations(certifi.where())
    except Exception:
        pass
    return ctx


def resolve_compass_key(env_var: str = "COMPASS_API_KEY") -> str | None:
    """COMPASS_API_KEY env first, then macOS keychain compass-api-key/jerry."""
    hit = os.environ.get(env_var)
    if hit:
        return hit.strip()
    if os.environ.get("COMPASS_NO_KEYCHAIN") == "1" or sys.platform != "darwin":
        return None
    import subprocess

    try:
        out = subprocess.run(
            ["/usr/bin/security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"],
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode == 0 and out.stdout.strip():
        return out.stdout.strip()
    return None


def _fetch_json(url: str, token: str, timeout: float = 20.0) -> dict | list:
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    ctx = _ssl_context()
    with urllib.request.urlopen(req, context=ctx, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_search_docs(token: str, query: str = DEFAULT_QUERY, limit: int = 200) -> list[dict]:
    """Paginated search for TechDocs hits. Returns raw result docs with highlights."""
    base = DEFAULT_API_URL + API_SEARCH
    results: list[dict] = []
    cursor: str | None = None
    while True:
        qs = urllib.parse.urlencode({k: v for k, v in {"term": query, "cursor": cursor}.items() if v})
        url = f"{base}?{qs}" if qs else base
        payload = _fetch_json(url, token)
        batch = payload.get("results", []) if isinstance(payload, dict) else payload
        if not batch:
            break
        for r in batch:
            doc = r.get("document", r)
            doc["_excerpts"] = r.get("excerpts", [])[:3]
            results.append(doc)
        if len(results) >= limit:
            results = results[:limit]
            break
        cursor = payload.get("nextPageCursor") if isinstance(payload, dict) else None
        if not cursor:
            break
    return results


def fetch_catalog_entity(token: str, path: str) -> dict:
    return _fetch_json(f"{DEFAULT_API_URL}{path}", token)  # type: ignore[return-value]


def build_snapshot(token: str, query: str = DEFAULT_QUERY) -> dict:
    """Combine search hits + catalog system entity into a single snapshot."""
    search_results = fetch_search_docs(token, query)
    # Prefer compass-platform system entity for provenance
    try:
        system_entity = fetch_catalog_entity(token, API_CATALOG_BY_NAME)
    except Exception:
        system_entity = {}

    # Normalize skills-relevant entries
    skills: list[dict] = []
    for doc in search_results:
        path = (doc.get("path") or "") + "/" + (doc.get("location") or "")
        name = doc.get("name") or doc.get("title") or ""
        text = (doc.get("text") or doc.get("excerpt") or "")[:2000]
        # Score: prefer AI Hub / Skills / TechDocs hits
        tags: list[str] = []
        if "ai-hub/skills" in path or ("skill" in text.lower()[:500] and "agentic skill" in text.lower()):
            tags.append("ai-hub-skills")
        if "mcp" in text.lower() or "mcp-server" in path:
            tags.append("mcp")
        if "plm" in text.lower() or "product lifecycle" in text.lower():
            tags.append("plm")
        if "compass-platform" in path:
            tags.append("compass-platform")
        skills.append(
            {
                "name": name,
                "path": doc.get("path") or doc.get("location") or "",
                "kind": doc.get("kind") or "techdocs",
                "tags": tags,
                "text_excerpt": text[:800],
            }
        )

    # Deduplicate by name+path
    seen: dict[tuple[str, str], dict] = {}
    for s in skills:
        key = (s["name"], s["path"])
        if key not in seen or len(s["text_excerpt"]) > len(seen[key]["text_excerpt"]):
            seen[key] = s
    skills = sorted(seen.values(), key=lambda x: (len(x["tags"]), len(x["text_excerpt"])), reverse=True)

    return {
        "generated_at": _now_iso(),
        "source": {
            "api_base": DEFAULT_API_URL,
            "query": query,
            "system_entity": system_entity.get("metadata", {}).get("name") if isinstance(system_entity, dict) else None,
        },
        "counts": {
            "search_results": len(search_results),
            "skills_entries": len(skills),
        },
        "skills": skills,
        "degraded": False,
    }


def _looks_healthy(snapshot: object) -> bool:
    if not isinstance(snapshot, dict):
        return False
    if snapshot.get("degraded") is True:
        return False
    if snapshot.get("degraded") is False:
        return bool(snapshot.get("skills"))
    # Legacy: no degraded key — healthy if it has skills
    return bool(snapshot.get("skills"))


def write_output(path: str, snapshot: dict, force: bool = False) -> None:
    tmp = path + ".tmp"
    # Refuse to overwrite a healthy file with a degraded one (unless --force)
    if os.path.exists(path) and not force:
        try:
            existing = json.loads(open(path, encoding="utf-8").read())
            if _looks_healthy(existing) and not _looks_healthy(snapshot):
                raise SystemExit("refusing to overwrite healthy snapshot with degraded one; use --force")
        except SystemExit:
            raise
        except Exception:
            pass
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(snapshot, f, indent=2, sort_keys=False, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)
    os.chmod(path, 0o600)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Compass skills snapshot for Gearbox")
    p.add_argument("--out", default=DEFAULT_OUT, help="output snapshot path")
    p.add_argument("--query", default=DEFAULT_QUERY, help="search term")
    p.add_argument("--force", action="store_true", help="overwrite healthy snapshot even if degraded")
    p.add_argument("--offline", help="load fixtures dir instead of live API (for tests)")
    args = p.parse_args(argv)

    if args.offline:
        # Test path: load from fixtures
        import pathlib

        fixtures = pathlib.Path(args.offline)
        snapshot = json.loads((fixtures / "compass_skills.json").read_text(encoding="utf-8"))
        snapshot["generated_at"] = _now_iso()
        write_output(args.out, snapshot)
        print(f"Wrote fixture snapshot to {args.out}")
        return 0

    token = resolve_compass_key()
    if not token:
        degraded = {
            "generated_at": _now_iso(),
            "source": {"api_base": DEFAULT_API_URL, "query": args.query},
            "counts": {"search_results": 0, "skills_entries": 0},
            "skills": [],
            "degraded": True,
            "error": "missing_api_key: Compass key (COMPASS_API_KEY or keychain compass-api-key:jerry)",
        }
        write_output(args.out, degraded, force=args.force)
        if args.force:
            print(f"Wrote degraded snapshot (forced) to {args.out}")
            return 0
        print("degraded: missing Compass key (set COMPASS_API_KEY or add compass-api-key/jerry to keychain)", file=sys.stderr)
        return 4

    try:
        snapshot = build_snapshot(token, query=args.query)
        write_output(args.out, snapshot, force=args.force)
        print(f"Wrote {len(snapshot.get('skills', []))} skills to {args.out} (search {snapshot['counts']['search_results']} hits)")
        return 0
    except Exception as e:
        degraded = {
            "generated_at": _now_iso(),
            "source": {"api_base": DEFAULT_API_URL, "query": args.query},
            "counts": {"search_results": 0, "skills_entries": 0},
            "skills": [],
            "degraded": True,
            "error": str(e)[:500],
        }
        try:
            write_output(args.out, degraded, force=args.force)
        except SystemExit:
            raise
        if args.force:
            print(f"Wrote degraded snapshot (forced) to {args.out}")
            return 0
        print(f"degraded: {e}", file=sys.stderr)
        return 4


if __name__ == "__main__":
    raise SystemExit(main())
