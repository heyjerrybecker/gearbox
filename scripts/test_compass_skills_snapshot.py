"""
Tests for compass_skills_snapshot.py — MCP live-search edition.

Mirrors catalog_refresh invariants:
* No test touches the real keychain: COMPASS_NO_KEYCHAIN=1 is set for every
  no-key run, and keychain calls are mocked with assert_not_called.
* 0600 guard, deprecation of legacy snapshots, offline fixture path — all
  shared vocabulary with test_catalog_refresh.py so both guards stay honest.

The --offline path replays canned MCP responses (mcp_responses.json)
through the REAL pipeline (initialize -> tools/list -> tools/call ->
normalize -> write), so fixture tests cover the MCP wiring, not just file
copying. Live network is never touched.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("compass_skills_snapshot.py")
import importlib.util

spec = importlib.util.spec_from_file_location("compass_skills_snapshot", SCRIPT)
cr = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
assert spec and spec.loader
spec.loader.exec_module(cr)  # type: ignore[union-attr]


def _entity(name, ns="plm", spec_type="skill", lifecycle="alpha",
            description="Does a thing.", source=None, extra_spec=None):
    src = source or (
        f"url:https://gitlab.cee.redhat.com/{ns}/tpm-skills/-/blob/main/"
        f"skills/{name}/SKILL.md"
    )
    spec = {"type": spec_type, "lifecycle": lifecycle, "owner": f"group:{ns}/owners"}
    if extra_spec:
        spec.update(extra_spec)
    return {
        "kind": "AiResource",
        "metadata": {
            "name": name,
            "namespace": ns,
            "title": name.replace("-", " ").title(),
            "description": description,
            "annotations": {"backstage.io/source-location": src},
        },
        "spec": spec,
    }


FIXTURE_MCP_RESPONSES = {
    "initialize": {
        "protocolVersion": "2025-06-18",
        "serverInfo": {"name": "Fixture MCP", "version": "9.9.9"},
    },
    "tools": ["query-catalog-entities", "search-ess-requirements",
              "compass-knowledge-base"],
    "calls": {
        "query-catalog-entities": {
            "items": [
                _entity("extract-decision-options",
                        description="Extracts options with pros and cons."),
                _entity("red-hat-diagnostics", ns="ai5-marketplace",
                        lifecycle="beta",
                        description="Explain how to gather MCP diagnostics.",
                        source="url:https://github.com/RHEcosystemAppEng/agentic-plugins/blob/main/rh-basic/skills/red-hat-diagnostics/SKILL.md",
                        extra_spec={"categories": ["devops", "security"]}),
                # Non-skill AiResource must be filtered out.
                _entity("some-dataset", spec_type="dataset"),
            ],
            "totalItems": 3,
            "hasMoreEntities": False,
        },
        "search-ess-requirements": {
            "results": [
                {"id": "AUTH-1", "title": "Authn requirement",
                 "platformName": "spaship", "category": "Authentication"},
            ],
            "totalCount": 1,
        },
    },
}


def write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


class CompassSkillsTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def run_cli(self, out: Path, *extra: str, env: dict | None = None):
        cmd = [sys.executable, str(SCRIPT), "--out", str(out)] + list(extra)
        run_env = dict(os.environ)
        if env is not None:
            run_env.update(env)
        return subprocess.run(cmd, capture_output=True, text=True, env=run_env)

    def run_offline(self, out: Path, responses: dict | None = None) -> dict:
        fixtures = self.tmp / "fixtures"
        write_json(fixtures / "mcp_responses.json",
                   responses if responses is not None else FIXTURE_MCP_RESPONSES)
        proc = self.run_cli(out, "--offline", str(fixtures))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return json.loads(out.read_text(encoding="utf-8"))

    # ---------------- offline pipeline (MCP wiring) ---------------------
    def test_offline_writes_live_skills(self) -> None:
        out = self.tmp / "out" / "live-skills.json"
        snap = self.run_offline(out)
        names = [s["name"] for s in snap["skills"]]
        self.assertEqual(names, ["extract-decision-options", "red-hat-diagnostics"])
        self.assertFalse(snap["degraded"])
        # non-skill AiResource filtered out
        self.assertNotIn("some-dataset", names)

    def test_mcp_source_recorded(self) -> None:
        snap = self.run_offline(self.tmp / "src.json")
        src = snap["source"]
        self.assertEqual(src["mcp_url"], cr.MCP_URL)
        self.assertEqual(src["mcp_transport"], "streamable-http")
        self.assertEqual(src["mcp_server"]["name"], "Fixture MCP")
        self.assertEqual(src["mcp_server"]["version"], "9.9.9")
        self.assertEqual(src["tools_used"],
                         ["query-catalog-entities", "search-ess-requirements"])
        # tool drift vs the 2026-12-07 pasted doc
        self.assertEqual(src["tool_drift"]["search"], "compass-knowledge-base")
        self.assertEqual(src["tool_drift"]["list-soundcheck-info"],
                         "search-ess-requirements")

    def test_entity_normalization(self) -> None:
        snap = self.run_offline(self.tmp / "norm.json")
        by_name = {s["name"]: s for s in snap["skills"]}
        d = by_name["extract-decision-options"]
        self.assertEqual(d["title"], "Extract Decision Options")
        self.assertEqual(d["kind"], "AiResource")
        self.assertEqual(d["spec"]["type"], "skill")
        self.assertEqual(d["spec"]["lifecycle"], "alpha")
        self.assertEqual(d["mcp_query"],
                         {"tool": "query-catalog-entities",
                          "query": {"kind": "AiResource"}})
        self.assertIn("gitlab.cee.redhat.com", d["source_url"])
        self.assertTrue(d["path"].endswith(
            "skills/extract-decision-options/SKILL.md"), d["path"])
        self.assertTrue(d["text_excerpt"].startswith("Extracts options"))
        # tags: type + namespace + lifecycle + mcp hint from description
        self.assertIn("skill", d["tags"])
        self.assertIn("plm", d["tags"])
        self.assertIn("lifecycle:alpha", d["tags"])
        g = by_name["red-hat-diagnostics"]
        self.assertIn("ai5-marketplace", g["tags"])
        self.assertIn("ai-hub-skills", g["tags"])  # agentic-plugins source
        self.assertIn("mcp", g["tags"])  # description mentions MCP
        self.assertIn("devops", g["tags"])  # categories passthrough
        self.assertIn("security", g["tags"])

    def test_ess_supplement(self) -> None:
        snap = self.run_offline(self.tmp / "ess.json")
        self.assertEqual(snap["counts"]["ess_requirements"], 1)
        self.assertEqual(snap["ess"]["results"][0]["id"], "AUTH-1")
        self.assertEqual(snap["ess"]["results"][0]["platform"], "spaship")

    def test_ess_failure_is_warning_not_degraded(self) -> None:
        responses = json.loads(json.dumps(FIXTURE_MCP_RESPONSES))
        responses["calls"]["search-ess-requirements"] = {"__mcp_error__": "mcp_http_500"}
        snap = self.run_offline(self.tmp / "essfail.json", responses)
        self.assertFalse(snap["degraded"])
        self.assertEqual(len(snap["skills"]), 2)
        self.assertIn("mcp_http_500", snap["ess"]["error"])

    def test_mcp_error_degrades(self) -> None:
        responses = json.loads(json.dumps(FIXTURE_MCP_RESPONSES))
        responses["calls"]["query-catalog-entities"] = {"__mcp_error__": "mcp_http_500"}
        out = self.tmp / "degraded.json"
        snap = self.run_offline(out, responses)
        self.assertTrue(snap["degraded"])
        self.assertEqual(snap["skills"], [])
        self.assertIn("mcp_http_500", snap["error"])

    def test_pagination_follows_cursor(self) -> None:
        e1 = _entity("skill-one")
        e2 = _entity("skill-two")
        responses = json.loads(json.dumps(FIXTURE_MCP_RESPONSES))
        responses["calls"]["query-catalog-entities"] = {
            "items": [e1], "totalItems": 2,
            "hasMoreEntities": True, "nextPageCursor": "c2",
        }
        responses["calls"]["query-catalog-entities:cursor"] = {
            "items": [e2], "totalItems": 2, "hasMoreEntities": False,
        }
        snap = self.run_offline(self.tmp / "paged.json", responses)
        names = sorted(s["name"] for s in snap["skills"])
        self.assertEqual(names, ["skill-one", "skill-two"])
        self.assertEqual(snap["counts"]["catalog_total_items"], 2)

    def test_unit_entity_to_skill_minimal(self) -> None:
        entry = cr.entity_to_skill({
            "kind": "AiResource",
            "metadata": {"name": "bare", "namespace": "ns"},
            "spec": {"type": "skill"},
        })
        self.assertEqual(entry["name"], "bare")
        self.assertEqual(entry["path"], "ns/bare")
        self.assertIsNone(entry["title"])
        self.assertEqual(entry["tags"], ["skill", "ns"])
        self.assertIsNone(cr.entity_to_skill({"metadata": {}}))

    # ---------------- guards (mirror catalog_refresh) --------------------
    def test_writes_0600(self) -> None:
        out = self.tmp / "live.json"
        self.run_offline(out)
        self.assertEqual(oct(out.stat().st_mode & 0o777), "0o600")

    def test_missing_key_degrades(self) -> None:
        """No key -> degraded, exit 4 — never a hollow success."""
        out = self.tmp / "degraded.json"
        env = {k: v for k, v in os.environ.items() if k != "COMPASS_API_KEY"}
        env["COMPASS_NO_KEYCHAIN"] = "1"
        proc = self.run_cli(out, env=env)
        self.assertEqual(proc.returncode, 4, proc.stderr)
        snap = json.loads(out.read_text(encoding="utf-8"))
        self.assertTrue(snap["degraded"])

    def test_guard_refuses_degraded_over_healthy(self) -> None:
        """A degraded run must not clobber a healthy snapshot — same as live-catalog."""
        healthy = self.tmp / "healthy.json"
        self.run_offline(healthy)
        env = {k: v for k, v in os.environ.items() if k != "COMPASS_API_KEY"}
        env["COMPASS_NO_KEYCHAIN"] = "1"
        proc2 = self.run_cli(healthy, env=env)
        # Guard raises SystemExit(1): "refusing to overwrite healthy snapshot
        # with degraded one". (Missing-key-without-existing-file is exit 4 —
        # a different path, covered by test_missing_key_degrades.)
        self.assertEqual(proc2.returncode, 1)
        snap = json.loads(healthy.read_text(encoding="utf-8"))
        self.assertFalse(snap["degraded"], "healthy snapshot must not have been overwritten")

    def test_force_overwrites_healthy_despite_no_key(self) -> None:
        """--force bypasses the healthy-over-degraded guard: no key, healthy
        file present -> still writes and exits 0."""
        healthy = self.tmp / "forced.json"
        self.run_offline(healthy)
        snap = json.loads(healthy.read_text(encoding="utf-8"))
        self.assertFalse(snap["degraded"])
        env = {k: v for k, v in os.environ.items() if k != "COMPASS_API_KEY"}
        env["COMPASS_NO_KEYCHAIN"] = "1"
        proc = self.run_cli(healthy, "--force", env=env)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        snap = json.loads(healthy.read_text(encoding="utf-8"))
        self.assertTrue(snap["degraded"], "--force must overwrite the healthy snapshot")
        self.assertEqual(oct(healthy.stat().st_mode & 0o777), "0o600")

    def test_resolve_key_prefers_env(self) -> None:
        from unittest import mock

        with mock.patch.dict(os.environ, {"COMPASS_API_KEY": "from-env"}), mock.patch("subprocess.run") as run:
            self.assertEqual(cr.resolve_compass_key("COMPASS_API_KEY"), "from-env")
            run.assert_not_called()

    def test_resolve_key_keychain_disabled(self) -> None:
        from unittest import mock

        env = {k: v for k, v in os.environ.items() if k != "COMPASS_API_KEY"}
        env["COMPASS_NO_KEYCHAIN"] = "1"
        with mock.patch.dict(os.environ, env, clear=True), mock.patch("subprocess.run") as run:
            self.assertIsNone(cr.resolve_compass_key("COMPASS_API_KEY"))
            run.assert_not_called()

    def test_looks_healthy_guard(self) -> None:
        self.assertTrue(cr._looks_healthy({"degraded": False, "skills": [{"name": "x"}]}))
        self.assertFalse(cr._looks_healthy({"degraded": True, "skills": [{"name": "x"}]}))
        self.assertFalse(cr._looks_healthy({"degraded": False, "skills": []}))
        # Legacy: no degraded key, has skills -> healthy
        self.assertTrue(cr._looks_healthy({"skills": [{"name": "x"}]}))

    def test_no_key_in_output(self) -> None:
        out = self.tmp / "clean.json"
        env = {k: v for k, v in os.environ.items() if k != "COMPASS_API_KEY"}
        env["COMPASS_NO_KEYCHAIN"] = "1"
        self.run_cli(out, env=env)
        text = out.read_text(encoding="utf-8")
        self.assertNotIn("cpku_", text)
        self.assertNotIn("Bearer", text)
        self.assertNotIn("COMPASS_API_KEY=", text)


if __name__ == "__main__":
    unittest.main()
