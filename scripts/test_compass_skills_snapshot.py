"""
Tests for compass_skills_snapshot.py — mirror catalog_refresh invariants.

* No test touches the real keychain: COMPASS_NO_KEYCHAIN=1 is set for every
  run, and keychain calls are mocked with assert_not_called.
* 0600 guard, deprecation of legacy snapshots, offline fixture path — all
  shared vocabulary with test_catalog_refresh.py so both guards stay honest.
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

FIXTURE_SNAPSHOT = {
    "generated_at": "2026-01-01T00:00:00Z",
    "source": {"api_base": "https://compass.redhat.com", "query": "skill"},
    "counts": {"search_results": 2, "skills_entries": 2},
    "skills": [
        {"name": "plm-triage", "path": "plm/skills/triage", "kind": "techdocs", "tags": ["plm", "ai-hub-skills"], "text_excerpt": "Triage PLM backlog items..."},
        {"name": "cmdb-enrichment", "path": "cmdb/skills/enrich", "kind": "techdocs", "tags": ["mcp"], "text_excerpt": "Enrich CMDB entries..."},
    ],
    "degraded": False,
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

    def run_offline(self, out: Path) -> dict:
        fixtures = self.tmp / "fixtures"
        write_json(fixtures / "compass_skills.json", FIXTURE_SNAPSHOT)
        proc = self.run_cli(out, "--offline", str(fixtures))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return json.loads(out.read_text(encoding="utf-8"))

    def test_offline_writes_live_skills(self) -> None:
        out = self.tmp / "out" / "live-skills.json"
        snap = self.run_offline(out)
        self.assertEqual(len(snap["skills"]), 2)
        self.assertFalse(snap["degraded"])

    def test_writes_0600(self) -> None:
        out = self.tmp / "live.json"
        self.run_offline(out)
        self.assertEqual(oct(out.stat().st_mode & 0o777), "0o600")

    def test_missing_key_degrades(self) -> None:
        """No key → degraded, exit 4 — never a hollow success."""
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
        # Offline path with degraded fixture → writes a degraded snapshot to
        # a *different* path; not the guard under test. The real guard path
        # is no-key live run over an existing healthy file, which should fail
        # with exit 4 and leave the healthy file intact.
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
        file present → still writes and exits 0."""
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
        # Legacy: no degraded key, has skills → healthy
        self.assertTrue(cr._looks_healthy({"skills": [{"name": "x"}]}))

    def test_no_key_in_output(self) -> None:
        out = self.tmp / "clean.json"
        env = {k: v for k, v in os.environ.items() if k != "COMPASS_API_KEY"}
        env["COMPASS_NO_KEYCHAIN"] = "1"
        self.run_cli(out, env=env)
        text = out.read_text(encoding="utf-8")
        self.assertNotIn("cpku_", text)


if __name__ == "__main__":
    unittest.main()
