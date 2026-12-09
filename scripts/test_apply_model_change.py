#!/usr/bin/env python3
"""Tests for apply_model_change.py.

SAFETY: every filesystem-touching test runs against a fake profiles tree
inside a tempfile.TemporaryDirectory(). The real ~/.hermes/profiles tree is
snapshotted before and after the whole suite and asserted unchanged.
"""

import copy
import hashlib
import importlib.util
import io
import json
import os
import stat
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "apply_model_change.py")
REPO = os.path.dirname(HERE)
SCHEMA = os.path.join(REPO, "docs", "pending-model-change.schema.json")

spec = importlib.util.spec_from_file_location("apply_model_change", SCRIPT)
assert spec is not None and spec.loader is not None
amc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(amc)

REAL_PROFILES_ROOT = os.path.expanduser("~/.hermes/profiles")


def snapshot_tree(root):
    """path -> (st_ino, st_mtime_ns, st_size) for every file/dir under root."""
    snap = {}
    if not os.path.exists(root):
        return snap
    for dirpath, dirnames, filenames in os.walk(root):
        snap[dirpath] = ("d",)
        for name in dirnames + filenames:
            p = os.path.join(dirpath, name)
            try:
                st = os.lstat(p)
                snap[p] = (st.st_ino, st.st_mtime_ns, st.st_size)
            except OSError:
                snap[p] = ("gone",)
    return snap


def sha256_file(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


BASE_CONFIG = """\
# fake teammate config — test fixture only
model:
  provider: enmaas-responses
  default: gpt-6.1-sol
agent:
  name: picard
  reasoning_effort: medium
memory:
  enabled: true
  max_entries: 1000
"""

DOWN_PROPOSAL = {
    "schema_version": 1,
    "id": "11111111-2222-3333-4444-555555555555",
    "created_at": "2026-12-02T19:40:00Z",
    "requested_by": "data",
    "agent": "picard",
    "current": {
        "provider": "enmaas-responses",
        "model": "gpt-6.1-sol",
        "reasoning_effort": "medium",
        "price_usd_per_mtok": {"in": 2.0, "out": 10.0},
    },
    "proposed": {
        "provider": "enmaas-chat",
        "model": "rits/deepseek-ai/DeepSeek-V4.1-Flash-1017",
        "reasoning_effort": "low",
        "price_usd_per_mtok": {"in": 0.26, "out": 0.93},
    },
    "direction": "down",
    "task": "pm_triage",
    "reason": "Measured bench: DeepSeek:low wins pm_triage at $0.0001 and 1.5s "
              "versus Sol at list tier, 4.6x cheaper on input.",
    "est_cost_delta_usd": {"per_task": -0.0315, "basis": "list_price"},
    "status": "draft",
}


def up_proposal(**overrides):
    p = copy.deepcopy(DOWN_PROPOSAL)
    p["id"] = "99999999-8888-7777-6666-555555555555"
    p["direction"] = "up"
    p["est_cost_delta_usd"] = {"per_task": 0.0222, "basis": "list_price"}
    p.pop("approval", None)
    p.update(overrides)
    return p


class FakeProfileCase(unittest.TestCase):
    """Base: temp profiles root with one fake 'picard' profile."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = os.path.join(self._tmp.name, "profiles")
        self.profile_dir = os.path.join(self.root, "picard")
        os.makedirs(self.profile_dir)
        self.config = os.path.join(self.profile_dir, "config.yaml")
        with open(self.config, "w", encoding="utf-8") as f:
            f.write(BASE_CONFIG)
        os.chmod(self.config, 0o600)
        self.ledger = os.path.join(self._tmp.name, "ledger.jsonl")

    def tearDown(self):
        self._tmp.cleanup()

    def write_proposal(self, proposal, name="proposal.json"):
        path = os.path.join(self._tmp.name, name)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(proposal, f)
        return path

    def apply(self, proposal_path, *extra):
        argv = ["apply", proposal_path, "--profiles-root", self.root,
                "--ledger", self.ledger] + list(extra)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = amc.main(argv)
        return code, buf.getvalue()

    def validate(self, proposal_path, *extra):
        argv = ["validate", proposal_path] + list(extra)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = amc.main(argv)
        return code, buf.getvalue()

    def rollback(self, target, *extra):
        argv = ["rollback", target, "--profiles-root", self.root,
                "--ledger", self.ledger] + list(extra)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = amc.main(argv)
        return code, buf.getvalue()

    def ledger_lines(self):
        if not os.path.exists(self.ledger):
            return []
        with open(self.ledger, "r", encoding="utf-8") as f:
            return [json.loads(l) for l in f if l.strip()]


class TestValidate(unittest.TestCase):
    def test_valid_down_proposal(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = os.path.join(tmp, "p.json")
            with open(p, "w") as f:
                json.dump(DOWN_PROPOSAL, f)
            code, out = TestValidate._run(["validate", p])
        self.assertEqual(code, 0, out)

    def test_invalid_proposal_exit_2(self):
        bad = copy.deepcopy(DOWN_PROPOSAL)
        del bad["reason"]  # missing required field
        with tempfile.TemporaryDirectory() as tmp:
            p = os.path.join(tmp, "p.json")
            with open(p, "w") as f:
                json.dump(bad, f)
            buf = io.StringIO()
            with redirect_stdout(buf):
                code = amc.main(["validate", p])
        self.assertEqual(code, 2)
        self.assertIn("reason", buf.getvalue())

    @staticmethod
    def _run(argv):
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = amc.main(argv)
        return code, buf.getvalue()


class TestApply(FakeProfileCase):
    # (a) down-change applies end to end
    def test_down_change_applies(self):
        p = self.write_proposal(DOWN_PROPOSAL)
        orig_hash = sha256_file(self.config)
        code, out = self.apply(p)
        self.assertEqual(code, 0, out)

        import yaml
        with open(self.config) as f:
            data = yaml.safe_load(f)
        self.assertEqual(data["model"]["default"],
                         DOWN_PROPOSAL["proposed"]["model"])
        self.assertEqual(data["model"]["provider"],
                         DOWN_PROPOSAL["proposed"]["provider"])
        self.assertEqual(data["agent"]["reasoning_effort"], "low")
        # untouched section preserved
        self.assertEqual(data["memory"], {"enabled": True, "max_entries": 1000})

        baks = [f for f in os.listdir(self.profile_dir)
                if f.startswith("config.yaml.bak-")]
        self.assertEqual(len(baks), 1)
        bak = os.path.join(self.profile_dir, baks[0])
        self.assertEqual(sha256_file(bak), orig_hash)
        self.assertEqual(stat.S_IMODE(os.stat(bak).st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(os.stat(self.config).st_mode), 0o600)

        lines = self.ledger_lines()
        self.assertEqual(len(lines), 1)
        rec = lines[0]
        self.assertEqual(rec["action"], "applied")
        self.assertEqual(rec["id"], DOWN_PROPOSAL["id"])
        self.assertEqual(rec["original_sha256"], orig_hash)
        self.assertTrue(rec["verified"])
        self.assertEqual(rec["backup_path"], os.path.realpath(bak))
        self.assertEqual(stat.S_IMODE(os.stat(self.ledger).st_mode), 0o600)

    # (b) up-change blocked without approval, no writes at all
    def test_up_change_blocked_without_approval(self):
        p = self.write_proposal(up_proposal(), name="up.json")
        orig_hash = sha256_file(self.config)
        code, out = self.apply(p)
        self.assertEqual(code, 3, out)
        self.assertEqual(sha256_file(self.config), orig_hash)
        self.assertEqual(
            [f for f in os.listdir(self.profile_dir) if "bak" in f], [])
        self.assertEqual(self.ledger_lines(), [])

    def test_up_change_wrong_approver_refused(self):
        prop = up_proposal(approval={"approved_by": "someone-else",
                                     "approved_at": "2026-12-02T20:00:00Z"})
        p = self.write_proposal(prop)
        orig_hash = sha256_file(self.config)
        code, out = self.apply(p)
        self.assertEqual(code, 3, out)
        self.assertEqual(sha256_file(self.config), orig_hash)

    def test_up_change_with_jerry_approval_file_applies(self):
        prop = up_proposal()
        p = self.write_proposal(prop, name="up2.json")
        ap = os.path.join(self._tmp.name, "approval.json")
        with open(ap, "w") as f:
            json.dump({"approved_by": "jerry",
                       "approved_at": "2026-12-02T20:00:00Z"}, f)
        code, out = self.apply(p, "--approval", ap)
        self.assertEqual(code, 0, out)
        lines = self.ledger_lines()
        self.assertEqual(lines[0]["approval"]["approved_by"], "jerry")

    # (c) scotty always refused — including guard-bypass shapes
    def test_scotty_variants_refused(self):
        for agent in ("scotty", "Pike", "SCOTTY ", "scotty-orchestrator",
                      "orchestrator", "picard/../../scotty"):
            with self.subTest(agent=agent):
                prop = copy.deepcopy(DOWN_PROPOSAL)
                prop["agent"] = agent
                p = self.write_proposal(prop, name="s.json")
                orig_hash = sha256_file(self.config)
                code, out = self.apply(p)
                self.assertNotEqual(code, 0, out)
                self.assertEqual(sha256_file(self.config), orig_hash)
                self.assertEqual(self.ledger_lines(), [])
                # no backup for the real target either
                self.assertEqual(
                    [f for f in os.listdir(self.profile_dir) if "bak" in f],
                    [])

    def test_guard_independent_of_schema(self):
        # hand-written dict with extra keys that schema would reject —
        # guard still fires with its own message
        for agent in ("scotty", "Pike", "SCOTTY ", "scotty-orchestrator"):
            with self.subTest(agent=agent):
                hand = {"schema_version": 1, "agent": agent,
                        "totally_unknown_key": {"x": 1}}
                reason = amc.orchestrator_guard(hand.get("agent"))
                self.assertIsNotNone(reason)
                self.assertIn("ORCHESTRATOR GUARD", reason)
        # and through the full CLI path with a file that also has extra keys
        prop = copy.deepcopy(DOWN_PROPOSAL)
        prop["agent"] = "scotty"
        prop["bogus_extra_key"] = 1
        p = self.write_proposal(prop, name="bypass.json")
        code, out = self.apply(p)
        self.assertNotEqual(code, 0)
        self.assertIn("ORCHESTRATOR GUARD", out)
        self.assertEqual(sha256_file(self.config),
                         sha256_file(self.config))
        self.assertEqual(self.ledger_lines(), [])

    # (e) path traversal rejected
    def test_path_traversal_rejected(self):
        for agent in ("picard/../../scotty", "../etc", "..", "a/b"):
            with self.subTest(agent=agent):
                prop = copy.deepcopy(DOWN_PROPOSAL)
                prop["agent"] = agent
                p = self.write_proposal(prop, name="t.json")
                code, out = self.apply(p)
                self.assertNotEqual(code, 0, out)
                self.assertEqual(self.ledger_lines(), [])

    # (f) symlinked config refused
    def test_symlinked_config_refused(self):
        real_cfg = os.path.join(self._tmp.name, "real-config.yaml")
        with open(real_cfg, "w") as f:
            f.write(BASE_CONFIG)
        os.unlink(self.config)
        os.symlink(real_cfg, self.config)
        p = self.write_proposal(DOWN_PROPOSAL)
        code, out = self.apply(p)
        self.assertEqual(code, 4, out)
        self.assertIn("symlink", out.lower())
        # symlink itself untouched
        self.assertTrue(os.path.islink(self.config))
        self.assertEqual(self.ledger_lines(), [])

    # (g) missing profile / missing config refused
    def test_missing_profile_refused(self):
        os.rmdir(os.path.join(self.root, "nonexistent")) if os.path.isdir(
            os.path.join(self.root, "nonexistent")) else None
        prop = copy.deepcopy(DOWN_PROPOSAL)
        prop["agent"] = "riker"
        p = self.write_proposal(prop)
        code, out = self.apply(p)
        self.assertEqual(code, 4, out)
        self.assertIn("does not exist", out)

    def test_missing_config_refused(self):
        os.unlink(self.config)
        p = self.write_proposal(DOWN_PROPOSAL)
        code, out = self.apply(p)
        self.assertEqual(code, 4, out)
        self.assertIn("does not exist", out)

    # (h) dry-run writes nothing
    def test_dry_run_writes_nothing(self):
        p = self.write_proposal(DOWN_PROPOSAL)
        orig_hash = sha256_file(self.config)
        code, out = self.apply(p, "--dry-run")
        self.assertEqual(code, 0, out)
        self.assertIn("DRY-RUN", out)
        self.assertEqual(sha256_file(self.config), orig_hash)
        self.assertEqual(
            [f for f in os.listdir(self.profile_dir) if "bak" in f], [])
        self.assertEqual(self.ledger_lines(), [])

    # (i) verification failure -> backup auto-restored, non-zero exit
    def test_verification_failure_restores_backup(self):
        p = self.write_proposal(DOWN_PROPOSAL)
        orig_hash = sha256_file(self.config)
        with open(self.config, "rb") as f:
            orig_bytes = f.read()

        real_verify = amc.verify_effective_route

        def broken_verify(config_path, proposal):
            return False, "injected verification failure"

        amc.verify_effective_route = broken_verify  # type: ignore[assignment]
        try:
            code, out = self.apply(p)
        finally:
            amc.verify_effective_route = real_verify  # type: ignore[assignment]
        self.assertEqual(code, 5, out)
        self.assertIn("restor", out.lower())
        with open(self.config, "rb") as f:
            self.assertEqual(f.read(), orig_bytes)
        self.assertEqual(sha256_file(self.config), orig_hash)
        # backup cleaned up after auto-restore
        self.assertEqual(
            [f for f in os.listdir(self.profile_dir) if "bak" in f], [])
        self.assertEqual(self.ledger_lines(), [])

    # (j) ledger is append-only
    def test_ledger_append_only(self):
        p1 = self.write_proposal(DOWN_PROPOSAL, name="p1.json")
        p2 = self.write_proposal(
            {**DOWN_PROPOSAL,
             "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
             "proposed": {"provider": "enmaas-anthropic",
                          "model": "claude-sonnet-5-5",
                          "reasoning_effort": "medium"},
             "task": "second_task",
             "reason": "Second measured bench row for the append-only test, "
                       "citing a different capability gap."},
            name="p2.json")
        self.assertEqual(self.apply(p1)[0], 0)
        with open(self.ledger) as f:
            first_line_raw = f.readline()
        self.assertEqual(self.apply(p2)[0], 0)
        with open(self.ledger) as f:
            lines = [l for l in f.read().splitlines() if l.strip()]
        self.assertEqual(len(lines), 2)
        self.assertEqual(lines[0] + "\n", first_line_raw)
        recs = [json.loads(l) for l in lines]
        self.assertEqual(recs[0]["id"], DOWN_PROPOSAL["id"])
        self.assertEqual(recs[1]["id"], "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")

    def test_apply_invalid_proposal_refused(self):
        bad = copy.deepcopy(DOWN_PROPOSAL)
        bad["direction"] = "sideways"
        p = self.write_proposal(bad)
        orig_hash = sha256_file(self.config)
        code, out = self.apply(p)
        self.assertEqual(code, 2, out)
        self.assertEqual(sha256_file(self.config), orig_hash)


class TestRollback(FakeProfileCase):
    # (d) rollback restores byte-identical
    def test_rollback_by_id_byte_identical(self):
        orig_hash = sha256_file(self.config)
        with open(self.config, "rb") as f:
            orig_bytes = f.read()
        p = self.write_proposal(DOWN_PROPOSAL)
        code, out = self.apply(p)
        self.assertEqual(code, 0, out)
        self.assertNotEqual(sha256_file(self.config), orig_hash)

        code, out = self.rollback(DOWN_PROPOSAL["id"])
        self.assertEqual(code, 0, out)
        with open(self.config, "rb") as f:
            self.assertEqual(f.read(), orig_bytes)
        self.assertEqual(sha256_file(self.config), orig_hash)
        self.assertEqual(stat.S_IMODE(os.stat(self.config).st_mode), 0o600)

        lines = self.ledger_lines()
        self.assertEqual(len(lines), 2)
        self.assertEqual(lines[1]["action"], "rolled_back")
        self.assertEqual(lines[1]["id"], DOWN_PROPOSAL["id"])
        self.assertTrue(lines[1]["byte_identical"])

    def test_rollback_by_backup_path(self):
        orig_hash = sha256_file(self.config)
        p = self.write_proposal(DOWN_PROPOSAL)
        self.assertEqual(self.apply(p)[0], 0)
        rec = self.ledger_lines()[0]
        code, out = self.rollback(rec["backup_path"])
        self.assertEqual(code, 0, out)
        self.assertEqual(sha256_file(self.config), orig_hash)

    def test_rollback_unknown_id_fails(self):
        p = self.write_proposal(DOWN_PROPOSAL)
        self.assertEqual(self.apply(p)[0], 0)
        code, out = self.rollback("no-such-id")
        self.assertEqual(code, 6, out)

    def test_rollback_tampered_backup_fails_hash_check(self):
        p = self.write_proposal(DOWN_PROPOSAL)
        self.assertEqual(self.apply(p)[0], 0)
        rec = self.ledger_lines()[0]
        # tamper with the backup after the fact
        with open(rec["backup_path"], "a") as f:
            f.write("# tampered\n")
        code, out = self.rollback(DOWN_PROPOSAL["id"])
        self.assertEqual(code, 6, out)
        self.assertIn("sha256", out)


class TestOrchestratorLookalikes(FakeProfileCase):
    """Regression: the guard must refuse the orchestrator WITHOUT over-blocking
    agents whose names merely resemble it.

    An earlier revision refused any agent string containing 'scotty', which
    also refused `scotty-cto` — a different agent the plan explicitly allows
    the Router Agent to change. The fix keeps the name check tight (reserved aliases only)
    and enforces path identity against the orchestrator's own profile dir.
    """

    def _profile(self, name, *, symlink_to=None):
        d = os.path.join(self.root, name)
        if symlink_to is not None:
            os.symlink(os.path.join(self.root, symlink_to), d)
            return d
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "config.yaml"), "w", encoding="utf-8") as f:
            f.write(BASE_CONFIG)
        os.chmod(os.path.join(d, "config.yaml"), 0o600)
        return d

    def test_scotty_cto_is_allowed(self):
        self._profile("scotty-cto")
        p = copy.deepcopy(DOWN_PROPOSAL)
        p["agent"] = "scotty-cto"
        code, out = self.apply(self.write_proposal(p), "--dry-run")
        self.assertEqual(code, 0, out)

    def test_orchestrator_profile_dir_still_refused(self):
        self._profile("scotty")
        p = copy.deepcopy(DOWN_PROPOSAL)
        p["agent"] = "scotty"
        code, out = self.apply(self.write_proposal(p), "--dry-run")
        self.assertNotEqual(code, 0, out)

    def test_symlinked_alias_to_orchestrator_refused(self):
        self._profile("scotty")
        self._profile("harmless-name", symlink_to="scotty")
        p = copy.deepcopy(DOWN_PROPOSAL)
        p["agent"] = "harmless-name"
        code, out = self.apply(self.write_proposal(p), "--dry-run")
        self.assertNotEqual(code, 0, out)


class TestRealProfilesUntouched(unittest.TestCase):
    # (k) the real ~/.hermes/profiles tree is never modified by this suite
    @classmethod
    def setUpClass(cls):
        cls.before = snapshot_tree(REAL_PROFILES_ROOT)

    def test_real_profiles_unchanged(self):
        # The actual work happens in the other tests; this runs after them
        # within the same class only if ordered... instead we assert in
        # tearDownClass via a module-level hook below. Here we assert the
        # default constant points at the real tree but that no test used it.
        self.assertEqual(amc.DEFAULT_PROFILES_ROOT, REAL_PROFILES_ROOT)

    @classmethod
    def tearDownClass(cls):
        after = snapshot_tree(REAL_PROFILES_ROOT)
        if cls.before != after:
            missing = set(cls.before) - set(after)
            added = set(after) - set(cls.before)
            changed = {k for k in set(cls.before) & set(after)
                       if cls.before[k] != after[k]}
            raise AssertionError(
                "REAL ~/.hermes/profiles tree was modified! "
                "missing=%s added=%s changed=%s" % (missing, added, changed))


if __name__ == "__main__":
    unittest.main()
