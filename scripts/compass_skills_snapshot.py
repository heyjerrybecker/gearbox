#!/usr/bin/env python3
"""
Compass skills snapshot — live MCP catalog for Gearbox.

Queries the Compass MCP server (Streamable HTTP, JSON-RPC 2.0) and writes a
deterministic 0600 snapshot so the Router Agent can route skill + model + LoE per task.
Replaces the old REST API-snapshot search (/api/search/query +
/api/catalog/entities/*) with live MCP tool calls.

MCP wiring (verified live 2026-12-07, server "Compass MCP Server" v0.2.2,
52 tools — the pasted doc's 48-tool list has drifted):
  * query-catalog-entities {kind: AiResource}  -> THE skills catalog
    (Compass represents skills as AiResource entities with spec.type=skill;
    97 live at time of writing, each carrying metadata.name/namespace/title/
    description + backstage.io/source-location pointing at its SKILL.md).
  * search-ess-requirements                  -> compliance metadata
    supplement (live successor of the removed list-soundcheck-info).
  * compass-knowledge-base                   -> runtime discovery entry
    point for agents; intentionally NOT used here because its context blob
    is not deterministic. See skills/compass-skills/SKILL.md.

Mirrors catalog_refresh.py's hard-wired safety invariants:
  * Auth via Bearer key read at runtime from the macOS keychain
    (service=compass-api-key account=jerry), same pattern as
    catalog_refresh.py's resolve_key() — never log the secret.
  * COMPASS_NO_KEYCHAIN=1 (like GEARBOX_NO_KEYCHAIN=1) disables the
    fallback so tests never touch the real keychain.
  * Hard 0600 on output; no file is overwritten when degraded.
  * TLS verification is never disabled. compass.redhat.com chains to the
    Red Hat internal CA (not in certifi/public roots), so the macOS System
    keychain anchors are loaded on top of the default trust store.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import ssl
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

DEFAULT_OUT = os.path.expanduser("~/.hermes/workforce-budget/live-skills.json")
DEFAULT_QUERY = "skill"
DEFAULT_API_URL = "https://compass.redhat.com"
MCP_URL = "https://compass.redhat.com/api/mcp-actions/v1/core"
MCP_PROTOCOL_VERSION = "2025-06-18"

# Skill entities to keep per page / overall (server caps page size ~100).
MCP_PAGE_LIMIT = 100
MCP_MAX_ITEMS = 500
ESS_LIMIT = 25

KEYCHAIN_SERVICE = "compass-api-key"
KEYCHAIN_ACCOUNT = "jerry"

SKILL_KIND = "AiResource"
SKILL_SPEC_TYPE = "skill"


def _now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _ssl_context() -> ssl.SSLContext:
    """Verified TLS for compass.redhat.com — verification is never disabled.

    The Red Hat internal CA (leaf issuer 'CN=2023 Certificate Authority
    RHCSv2') is absent from certifi and the public roots but trusted by the
    macOS System keychain, so those anchors are loaded on top of the
    default trust store.
    """
    ctx = ssl.create_default_context()
    try:
        import certifi  # optional

        ctx.load_verify_locations(certifi.where())
    except Exception:
        pass
    try:
        out = subprocess.run(
            ["/usr/bin/security", "find-certificate", "-a", "-p",
             "/Library/Keychains/System.keychain"],
            capture_output=True, text=True, timeout=30,
        )
        if out.returncode == 0 and "BEGIN CERTIFICATE" in out.stdout:
            fd, path = tempfile.mkstemp(suffix=".pem")
            try:
                with os.fdopen(fd, "w") as fh:
                    fh.write(out.stdout)
                ctx.load_verify_locations(path)
            finally:
                os.unlink(path)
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
    try:
        out = subprocess.run(
            ["/usr/bin/security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"],
            capture_output=True, text=True, timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode == 0 and out.stdout.strip():
        return out.stdout.strip()
    return None


# --------------------------------------------------------------------------
# minimal Streamable HTTP MCP client (JSON-RPC 2.0 over POST)
# --------------------------------------------------------------------------
class McpError(Exception):
    """MCP call failed. str() never contains the API key."""


class McpClient:
    def __init__(self, url: str = MCP_URL, token: str = "",
                 timeout: float = 60.0):
        self.url = url
        self.token = token
        self.timeout = timeout
        self.session_id: str | None = None
        self.server_info: dict = {}
        self.protocol_version: str | None = None
        self._next_id = 1

    # -- transport --------------------------------------------------------
    def _post(self, payload: dict):
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Authorization": "Bearer " + self.token,
        }
        if self.session_id:
            headers["Mcp-Session-Id"] = self.session_id
        req = urllib.request.Request(
            self.url, data=json.dumps(payload).encode("utf-8"),
            headers=headers, method="POST",
        )
        try:
            with urllib.request.urlopen(req, context=_ssl_context(),
                                        timeout=self.timeout) as resp:
                sid = resp.headers.get("Mcp-Session-Id")
                if sid:
                    self.session_id = sid
                ctype = resp.headers.get("Content-Type", "")
                body = resp.read().decode("utf-8")
                status = resp.getcode()
        except urllib.error.HTTPError as exc:
            raise McpError("mcp_http_%s" % exc.code) from None
        except urllib.error.URLError as exc:
            reason = getattr(exc, "reason", None) or exc
            raise McpError("mcp_connection_error: %s" % reason.__class__.__name__) from None
        if status == 202:
            # Notification ack (Streamable HTTP): no body, success.
            return {}
        if status != 200:
            raise McpError("mcp_http_%s" % status)
        if "text/event-stream" in ctype:
            # SSE framing: keep the last JSON-RPC message carrying an id.
            msg = None
            for line in body.splitlines():
                if line.startswith("data:"):
                    frag = line[5:].strip()
                    if not frag:
                        continue
                    try:
                        d = json.loads(frag)
                    except ValueError:
                        continue
                    if isinstance(d, dict) and d.get("id") is not None:
                        msg = d
            if msg is None:
                raise McpError("mcp_sse_no_message")
            body_msg = msg
        else:
            try:
                body_msg = json.loads(body)
            except ValueError:
                raise McpError("mcp_invalid_response") from None
        if isinstance(body_msg, dict) and body_msg.get("error"):
            err = body_msg["error"] or {}
            raise McpError("mcp_rpc_error: %s" % str(err.get("message", err))[:200])
        return body_msg

    def request(self, method: str, params: dict | None = None):
        payload = {"jsonrpc": "2.0", "id": self._next_id, "method": method}
        if params is not None:
            payload["params"] = params
        self._next_id += 1
        return self._post(payload)

    def notify(self, method: str, params: dict | None = None):
        payload = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            payload["params"] = params
        return self._post(payload)

    # -- protocol ---------------------------------------------------------
    def initialize(self) -> None:
        msg = self.request("initialize", {
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": {"name": "gearbox-compass-snapshot", "version": "1.0.0"},
        })
        result = (msg or {}).get("result") or {}
        self.server_info = result.get("serverInfo") or {}
        self.protocol_version = result.get("protocolVersion") or MCP_PROTOCOL_VERSION
        self.notify("notifications/initialized")

    def list_tools(self) -> list[dict]:
        msg = self.request("tools/list")
        tools = ((msg or {}).get("result") or {}).get("tools") or []
        return [t for t in tools if isinstance(t, dict) and t.get("name")]

    def call_tool(self, name: str, arguments: dict):
        msg = self.request("tools/call", {"name": name, "arguments": arguments})
        result = (msg or {}).get("result") or {}
        if result.get("isError"):
            raise McpError("mcp_tool_error(%s): %s" % (name, str(result)[:200]))
        content = result.get("content")
        if isinstance(content, list):
            texts = [c.get("text", "") for c in content if isinstance(c, dict)]
            joined = "\n".join(t for t in texts if t)
            if joined:
                try:
                    return json.loads(joined)
                except ValueError:
                    return joined
        return result


# --------------------------------------------------------------------------
# MCP responses -> snapshot entries
# --------------------------------------------------------------------------
def _entity_tags(entity: dict) -> list[str]:
    """Tag vocabulary shared with the router's TASK_SKILL_HINTS."""
    md = entity.get("metadata") or {}
    spec = entity.get("spec") or {}
    ann = md.get("annotations") or {}
    tags: list[str] = []
    if spec.get("type"):
        tags.append(str(spec["type"]))
    ns = md.get("namespace")
    if ns:
        tags.append(str(ns))
    if spec.get("lifecycle"):
        tags.append("lifecycle:%s" % spec["lifecycle"])
    for key in ("categories", "disciplines"):
        val = spec.get(key)
        if isinstance(val, list):
            tags.extend(str(v) for v in val if v)
    source_url = str(ann.get("backstage.io/source-location") or "")
    hay = " ".join([
        str(md.get("name") or ""), str(md.get("title") or ""),
        str(md.get("description") or ""), source_url,
    ]).lower()
    if "mcp" in hay:
        tags.append("mcp")
    if "ai-hub" in hay or "ai5" in hay or "agentic-plugins" in hay:
        tags.append("ai-hub-skills")
    seen: set[str] = set()
    return [t for t in tags if not (t in seen or seen.add(t))]


def entity_to_skill(entity: dict) -> dict | None:
    """Normalize an AiResource catalog entity into a snapshot skill entry."""
    md = entity.get("metadata") or {}
    spec = entity.get("spec") or {}
    ann = md.get("annotations") or {}
    name = md.get("name")
    if not name:
        return None
    source_url = ann.get("backstage.io/source-location") or ""
    path = "%s/%s" % (md.get("namespace") or "default", name)
    if source_url.startswith("url:"):
        stripped = source_url[4:]
        repo = stripped.split("/blob/")[0].split("/tree/")[0]
        repo = repo.replace("https://", "").replace("http://", "")
        # keep the skills/... tail when present
        if "/skills/" in stripped:
            tail = stripped.split("/skills/", 1)[1]
            path = "%s/skills/%s" % (repo.rsplit("/", 1)[0], tail)
        else:
            path = repo
    return {
        "name": str(name),
        "title": md.get("title") or None,
        "path": path,
        "kind": entity.get("kind") or SKILL_KIND,
        "tags": _entity_tags(entity),
        "text_excerpt": (md.get("description") or "")[:800],
        "source_url": source_url[4:] if source_url.startswith("url:") else source_url,
        "spec": {
            "type": spec.get("type"),
            "lifecycle": spec.get("lifecycle"),
            "owner": spec.get("owner"),
        },
        "mcp_query": {"tool": "query-catalog-entities",
                      "query": {"kind": SKILL_KIND}},
    }


def fetch_skill_entities(mcp: McpClient,
                         limit: int = MCP_MAX_ITEMS) -> tuple[list[dict], int]:
    """Page query-catalog-entities over AiResource until exhausted."""
    items: list[dict] = []
    total = 0
    cursor = None
    while True:
        args: dict = {"query": {"kind": SKILL_KIND}, "limit": MCP_PAGE_LIMIT}
        if cursor:
            args["cursor"] = cursor
        res = mcp.call_tool("query-catalog-entities", args)
        if not isinstance(res, dict):
            raise McpError("query-catalog-entities: unexpected payload")
        batch = res.get("items")
        if not isinstance(batch, list):
            raise McpError("query-catalog-entities: no items list")
        items.extend(e for e in batch if isinstance(e, dict))
        total = res.get("totalItems") or total or len(items)
        cursor = res.get("nextPageCursor")
        if not cursor or not res.get("hasMoreEntities") or len(items) >= limit:
            break
    return items[:limit], int(total or len(items))


def fetch_ess_requirements(mcp: McpClient, term: str,
                           limit: int = ESS_LIMIT) -> dict:
    """Compliance supplement (successor of the removed list-soundcheck-info).

    Failure is a warning, not a degraded snapshot: ESS is supplementary.
    """
    try:
        res = mcp.call_tool("search-ess-requirements",
                            {"term": term, "limit": limit})
    except McpError as exc:
        return {"error": str(exc), "results": [], "totalCount": 0}
    if not isinstance(res, dict):
        return {"error": "unexpected payload", "results": [], "totalCount": 0}
    results = res.get("results") if isinstance(res.get("results"), list) else []
    return {
        "results": [
            {
                "id": r.get("id") or r.get("requirementId"),
                "title": r.get("title") or r.get("description"),
                "platform": r.get("platformName") or r.get("platform"),
                "category": r.get("category"),
            }
            for r in results if isinstance(r, dict)
        ][:limit],
        "totalCount": res.get("totalCount") or len(results),
    }


def build_snapshot(mcp: McpClient, query: str = DEFAULT_QUERY) -> dict:
    """Combine live MCP queries into a single deterministic snapshot."""
    mcp.initialize()
    tools = {t["name"] for t in mcp.list_tools()}
    if "query-catalog-entities" not in tools:
        raise McpError("mcp server does not expose query-catalog-entities")

    entities, total = fetch_skill_entities(mcp)
    skills: list[dict] = []
    seen: set[str] = set()
    for e in entities:
        spec = e.get("spec") or {}
        if spec.get("type") and spec["type"] != SKILL_SPEC_TYPE:
            continue  # AiResource covers more than skills; keep skills only
        entry = entity_to_skill(e)
        if entry and entry["name"] not in seen:
            seen.add(entry["name"])
            skills.append(entry)
    skills.sort(key=lambda s: (s.get("spec", {}).get("lifecycle") or "zz",
                               s["name"]))

    ess = fetch_ess_requirements(mcp, query)

    # Doc tool drift vs the 2026-12-07 pasted MCP doc (48 tools) — recorded
    # so consumers can see why the old tool names are absent.
    tool_drift = {
        "search": "compass-knowledge-base" if "compass-knowledge-base" in tools else None,
        "list-soundcheck-info": "search-ess-requirements" if "search-ess-requirements" in tools else None,
    }

    return {
        "generated_at": _now_iso(),
        "source": {
            "api_base": DEFAULT_API_URL,
            "mcp_url": mcp.url,
            "mcp_transport": "streamable-http",
            "mcp_server": {
                "name": mcp.server_info.get("name"),
                "version": mcp.server_info.get("version"),
                "protocol": mcp.protocol_version,
                "tool_count": len(tools),
            },
            "query": query,
            "tools_used": ["query-catalog-entities", "search-ess-requirements"],
            "tool_drift": tool_drift,
        },
        "counts": {
            "catalog_total_items": total,
            "skills_entries": len(skills),
            "ess_requirements": ess.get("totalCount", 0),
        },
        "skills": skills,
        "ess": ess,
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
    # O_CREAT with 0o600 means there is never a world-readable window;
    # closefd=False keeps the single close in the finally block.
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", closefd=False) as f:
            f.write(json.dumps(snapshot, indent=2, sort_keys=False, ensure_ascii=False))
            f.write("\n")
    finally:
        os.close(fd)
    os.replace(tmp, path)
    os.chmod(path, 0o600)


def _degraded_snapshot(query: str, error: str) -> dict:
    return {
        "generated_at": _now_iso(),
        "source": {"api_base": DEFAULT_API_URL, "mcp_url": MCP_URL,
                   "mcp_transport": "streamable-http", "query": query},
        "counts": {"catalog_total_items": 0, "skills_entries": 0,
                   "ess_requirements": 0},
        "skills": [],
        "ess": {"results": [], "totalCount": 0},
        "degraded": True,
        "error": error[:500],
    }


class FixtureMcpClient(McpClient):
    """Replays canned responses so --offline exercises the real pipeline."""

    def __init__(self, responses: dict, url: str = MCP_URL):
        super().__init__(url=url, token="fixture")
        self._responses = responses

    def _post(self, payload: dict):
        method = payload.get("method")
        if method == "initialize":
            return {"jsonrpc": "2.0", "id": payload.get("id"),
                    "result": self._responses.get("initialize", {
                        "protocolVersion": MCP_PROTOCOL_VERSION,
                        "serverInfo": {"name": "Fixture", "version": "0.0.0"},
                    })}
        if method == "tools/list":
            tools = [{"name": n} for n in self._responses.get(
                "tools", ["query-catalog-entities", "search-ess-requirements"])]
            return {"jsonrpc": "2.0", "id": payload.get("id"),
                    "result": {"tools": tools}}
        if method == "tools/call":
            name = (payload.get("params") or {}).get("name")
            args = (payload.get("params") or {}).get("arguments") or {}
            calls = self._responses.get("calls", {})
            if name == "query-catalog-entities":
                cursor = args.get("cursor")
                page = calls.get("query-catalog-entities:cursor", {}) if cursor \
                    else calls.get("query-catalog-entities", {})
                if page.get("__mcp_error__"):
                    raise McpError(page["__mcp_error__"])
                return {"jsonrpc": "2.0", "id": payload.get("id"),
                        "result": {"content": [{"type": "text", "text": json.dumps(page)}]}}
            if name == "search-ess-requirements":
                ess = calls.get("search-ess-requirements", {"results": [], "totalCount": 0})
                if ess.get("__mcp_error__"):
                    raise McpError(ess["__mcp_error__"])
                return {"jsonrpc": "2.0", "id": payload.get("id"),
                        "result": {"content": [{"type": "text", "text": json.dumps(ess)}]}}
            raise McpError("mcp_rpc_error: unknown fixture tool %s" % name)
        # notifications and anything else: plain ack
        return {"jsonrpc": "2.0", "id": payload.get("id"), "result": {}}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Compass skills snapshot for Gearbox (live MCP)")
    p.add_argument("--out", default=DEFAULT_OUT, help="output snapshot path")
    p.add_argument("--query", default=DEFAULT_QUERY, help="search term (ESS supplement)")
    p.add_argument("--force", action="store_true", help="overwrite healthy snapshot even if degraded")
    p.add_argument("--offline", help="load MCP fixture responses dir instead of the live server (for tests)")
    p.add_argument("--mcp-url", default=MCP_URL, help="MCP endpoint (default: %(default)s)")
    args = p.parse_args(argv)

    if args.offline:
        # Test path: replay fixture MCP responses through the real pipeline.
        import pathlib

        fixtures = pathlib.Path(args.offline)
        responses = json.loads((fixtures / "mcp_responses.json").read_text(encoding="utf-8"))
        mcp = FixtureMcpClient(responses, url=args.mcp_url)
        try:
            snapshot = build_snapshot(mcp, query=args.query)
        except McpError as e:
            snapshot = _degraded_snapshot(args.query, str(e))
        write_output(args.out, snapshot)
        print(f"Wrote fixture snapshot to {args.out} "
              f"({snapshot['counts']['skills_entries']} skills)")
        return 0

    token = resolve_compass_key()
    if not token:
        degraded = _degraded_snapshot(
            args.query,
            "missing_api_key: Compass key (COMPASS_API_KEY or keychain compass-api-key:***)")
        write_output(args.out, degraded, force=args.force)
        if args.force:
            print(f"Wrote degraded snapshot (forced) to {args.out}")
            return 0
        print("degraded: missing Compass key (set COMPASS_API_KEY or add compass-api-key/jerry to keychain)", file=sys.stderr)
        return 4

    mcp = McpClient(url=args.mcp_url, token=token)
    try:
        snapshot = build_snapshot(mcp, query=args.query)
        if not snapshot["skills"]:
            raise McpError("no skill entities returned by query-catalog-entities")
    except McpError as e:
        degraded = _degraded_snapshot(args.query, str(e))
        try:
            write_output(args.out, degraded, force=args.force)
        except SystemExit:
            raise
        except OSError:
            pass  # never mask the degraded reason with a write failure
        if args.force:
            print(f"Wrote degraded snapshot (forced) to {args.out}")
            return 0
        print(f"degraded: {e}", file=sys.stderr)
        return 4

    write_output(args.out, snapshot, force=args.force)
    src = snapshot["source"]["mcp_server"] or {}
    print(f"Wrote {snapshot['counts']['skills_entries']} skills to {args.out} "
          f"(MCP {src.get('name')} v{src.get('version')}, "
          f"{src.get('tool_count')} tools, "
          f"catalog total {snapshot['counts']['catalog_total_items']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
