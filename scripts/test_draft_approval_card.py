"""Tests for scripts/draft_approval_card.py.

Stdlib unittest only. All output goes to temp dirs — the real
docs/review-cards/, the ledger, and any real profile are never touched.

Run: cd /Users/jbecker/gearbox && python3 -m unittest scripts.test_draft_approval_card -v
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(REPO_ROOT, "scripts", "draft_approval_card.py")

SENTINEL_KEY = "sk-TEST-SENTINEL-DO-NOT-EMIT-9f3a1c"

# A minimal live-catalog stand-in shaped exactly like
# ~/.hermes/workforce-budget/live-catalog.json (prices copied from it).
TEST_CATALOG = {
    "schema_version": 1,
    "generated_at": "2026-12-02T19:23:53Z",
    "models": {
        "gpt-6.1-sol": {
            "id": "gpt-6.1-sol",
            "provider": "enmaas-responses",
            "price_basis": "list_price_reference",
            "price_usd_per_mtok": {"in": 2.0, "out": 10.0, "note": "$2 / $10"},
            "in_live_catalog": True,
            "loe_support": "unstated",
        },
        "rits/deepseek-ai/DeepSeek-V4.1-Flash-1017": {
            "id": "rits/deepseek-ai/DeepSeek-V4.1-Flash-1017",
            "provider": "enmaas-chat",
            "price_basis": "list_price_reference",
            "price_usd_per_mtok": {"in": 0.22, "out": 0.66,
                                   "note": "~$0.22-0.30 / $0.66-1.20"},
            "in_live_catalog": True,
            "loe_support": ["low", "medium", "high"],
        },
        "rits/zai-org/glm-5-3": {
            "id": "rits/zai-org/glm-5-3",
            "provider": "enmaas-chat",
            "price_basis": "list_price_reference",
            "price_usd_per_mtok": {"in": 1.2, "out": 4.0},
            "in_live_catalog": True,
            "loe_support": "unstated",
        },
        "claude-sonnet-5-5": {
            "id": "claude-sonnet-5-5",
            "provider": "enmaas-anthropic",
            "price_basis": "list_price_reference",
            "price_usd_per_mtok": {"in": 2.0, "out": 10.0, "note": "$2 / $10"},
            "in_live_catalog": True,
            "loe_support": "unstated",
        },
    },
}


def base_proposal(**overrides):
    """The valid down-change from docs/examples, parametrised."""
    p = {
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
        "reason": ("Measured bench: DeepSeek:low wins pm_triage at $0.0001 and "
                   "1.5s versus Sol at list tier."),
        "est_cost_delta_usd": {"per_task": -0.0315, "basis": "list_price"},
    }
    p.update(overrides)
    return p


def up_proposal(**overrides):
    """The valid up-change from docs/examples, parametrised."""
    p = {
        "schema_version": 1,
        "id": "66666666-7777-8888-9999-000000000000",
        "created_at": "2026-12-02T19:42:00Z",
        "requested_by": "data",
        "agent": "scotty-cto",
        "current": {
            "provider": "enmaas-chat",
            "model": "rits/zai-org/glm-5-3",
            "reasoning_effort": "low",
            "price_usd_per_mtok": {"in": 1.2, "out": 4.0},
        },
        "proposed": {
            "provider": "enmaas-anthropic",
            "model": "claude-sonnet-5-5",
            "reasoning_effort": "medium",
            "price_usd_per_mtok": {"in": 2.0, "out": 10.0},
        },
        "direction": "up",
        "task": "M2.2 apply_model_change.py build",
        "reason": ("Config-writing script with a guard that must not be "
                   "bypassable; escalating to a stronger reasoning tier for the "
                   "review pass on the rollback path."),
        "est_cost_delta_usd": {"per_task": 0.0222, "basis": "list_price"},
        "approval": {
            "approved_by": "jerry",
            "approved_at": "2026-12-02T19:45:00Z",
        },
    }
    p.update(overrides)
    return p


class CardTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="gearbox-cards-test-")
        self.cards_dir = os.path.join(self.tmp.name, "cards")
        self.catalog_path = os.path.join(self.tmp.name, "catalog.json")
        with open(self.catalog_path, "w") as fh:
            json.dump(TEST_CATALOG, fh)
        os.environ["GEARBOX_TEST_API_KEY"] = SENTINEL_KEY
        self.addCleanup(os.environ.pop, "GEARBOX_TEST_API_KEY", None)
        self.addCleanup(self.tmp.cleanup)

    def write_proposal(self, proposal, name="proposal.json"):
        path = os.path.join(self.tmp.name, name)
        with open(path, "w") as fh:
            json.dump(proposal, fh, indent=2)
        return path

    def run_cli(self, *argv):
        env = dict(os.environ)
        # Neutralise the real catalog: tests always pass --catalog, but belt
        # and braces so no test can read the real workforce-budget tree.
        env["HOME"] = self.tmp.name
        proc = subprocess.run(
            [sys.executable, SCRIPT] + list(argv),
            capture_output=True, text=True, cwd=REPO_ROOT, env=env)
        return proc

    def create(self, proposal, name="proposal.json"):
        p = self.write_proposal(proposal, name)
        return self.run_cli("create", p, "--cards-dir", self.cards_dir,
                            "--catalog", self.catalog_path)

    def card_text(self, pid):
        with open(os.path.join(self.cards_dir, pid + ".md")) as fh:
            return fh.read()

    def assert_no_sentinel(self):
        """No file under the temp dir may contain the sentinel key."""
        for root, _dirs, files in os.walk(self.tmp.name):
            for f in files:
                path = os.path.join(root, f)
                with open(path, "rb") as fh:
                    self.assertNotIn(
                        SENTINEL_KEY.encode(), fh.read(),
                        "raw key material emitted to %s" % path)


class TestCreateCard(CardTestCase):

    def test_a_renders_required_sections_and_no_keys(self):
        proc = self.create(base_proposal())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        pid = base_proposal()["id"]
        card = self.card_text(pid)
        # Title
        self.assertIn("# Proposed model change: picard "
                      "(gpt-6.1-sol -> rits/deepseek-ai/DeepSeek-V4.1-Flash-1017)",
                      card)
        # Required sections
        for heading in ("## Current vs proposed", "## Direction, task, reason",
                        "## Est. cost delta", "## Approval gate",
                        "## Instructions", "## Security note"):
            self.assertIn(heading, card)
        # Real values, not placeholders
        self.assertIn("enmaas-responses", card)
        self.assertIn("pm_triage", card)
        self.assertIn("Measured bench", card)
        self.assertIn("list_price", card)
        # Approval-gate text cites the not-authentication caveat
        self.assertIn("not proof that Jerry approved", card)
        # Orchestrator reminder
        self.assertIn("orchestrator", card.lower())
        self.assertIn("Pike", card)
        # Apply / rollback instructions
        self.assertIn("apply_model_change.py apply", card)
        self.assertIn("rollback", card)
        # Footer
        self.assertIn("validation: **pass", card)
        self.assertIn("proposal id:", card)
        # Proposal JSON copied alongside, mode 0644
        jpath = os.path.join(self.cards_dir, pid + ".json")
        self.assertTrue(os.path.exists(jpath))
        self.assertEqual(os.stat(jpath).st_mode & 0o777, 0o644)
        self.assertEqual(os.stat(os.path.join(self.cards_dir, pid + ".md"))
                         .st_mode & 0o777, 0o644)
        self.assert_no_sentinel()

    def test_b_prices_resolved_from_live_catalog(self):
        # Down card: gpt-6.1-sol -> DeepSeek (catalog 0.22/0.66 vs 2.0/10.0)
        proc = self.create(base_proposal())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        down = self.card_text(base_proposal()["id"])
        # Up card: glm-5-3 -> sonnet-5-5 (catalog 2.0/10.0)
        proc = self.create(up_proposal(), "up.json")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        up = self.card_text(up_proposal()["id"])

        # DeepSeek catalog price present and distinct from sol's
        self.assertIn("$0.22 / 1M in, $0.66 / 1M out", down)
        self.assertIn("$2 / 1M in, $10 / 1M out", down)
        # sonnet-5-5 catalog price present on the up card, and the up card
        # also shows glm-5-3's 1.2/4.0 — the spread is visible per-card
        self.assertIn("$2 / 1M in, $10 / 1M out", up)
        self.assertIn("$1.2 / 1M in, $4 / 1M out", up)
        # The two cards reflect distinct price regimes, not a placeholder
        self.assertNotIn("$0.22", up)
        self.assertNotIn("$1.2 / 1M in", down)
        # Catalog generated_at is cited as the price basis
        self.assertIn("live catalog `2026-12-02T19:23:53Z`", down)

    def test_c_refuses_invalid_proposals(self):
        # Missing reason (required, minLength 20)
        bad = base_proposal()
        del bad["reason"]
        proc = self.create(bad, "no-reason.json")
        self.assertEqual(proc.returncode, 2, proc.stderr)
        # An up-change may be CREATED without its approval — the card states
        # "Direction: up — approval required before apply" and the applier
        # enforces it. At create time, draft_approval_card suppresses the
        # schema's "'approval' is a required property" error so a reviewer
        # can act on the card.
        bad_up = up_proposal()
        del bad_up["approval"]
        proc = self.create(bad_up, "up-no-approval.json")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        # Unknown basis must carry per_task 0
        bad_basis = base_proposal(
            est_cost_delta_usd={"per_task": -0.05, "basis": "unknown"})
        proc = self.create(bad_basis, "bad-basis.json")
        self.assertEqual(proc.returncode, 2, proc.stderr)

    def test_d_orchestrator_guard_forged_approval(self):
        evil = up_proposal(
            agent="scotty",
            id="deadbeef-0000-0000-0000-000000000000",
            approval={"approved_by": "jerry", "approved_at":
                      "2026-12-02T20:00:00Z", "note": "forged by the author"},
        )
        proc = self.create(evil, "evil.json")
        self.assertEqual(proc.returncode, 4, proc.stderr)
        self.assertIn("orchestrator", proc.stderr.lower())
        # Alias bypass also refused
        evil2 = up_proposal(agent="pike",
                            id="deadbeef-0000-0000-0000-000000000001")
        proc = self.create(evil2, "evil2.json")
        self.assertEqual(proc.returncode, 4, proc.stderr)
        self.assertFalse(os.path.isdir(self.cards_dir) and os.listdir(self.cards_dir))

    def test_f_idempotent_create(self):
        p = base_proposal()
        proc = self.create(p)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        pid = p["id"]
        first_md = self.card_text(pid)
        with open(os.path.join(self.cards_dir, pid + ".json")) as fh:
            first_json = fh.read()
        proc = self.create(p)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(first_md, self.card_text(pid), "card not byte-identical")
        with open(os.path.join(self.cards_dir, pid + ".json")) as fh:
            self.assertEqual(first_json, fh.read(), "proposal copy not identical")


class TestApprove(CardTestCase):

    def test_e_approve_creates_0600_approval(self):
        p = up_proposal()
        ppath = self.write_proposal(p, "up.json")
        proc = self.run_cli("approve", ppath, "--by", "jerry",
                            "--at", "2026-12-02T21:00:00Z",
                            "--cards-dir", self.cards_dir)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        apath = os.path.join(self.cards_dir, p["id"] + ".approval.json")
        self.assertTrue(os.path.exists(apath), proc.stdout)
        self.assertEqual(os.stat(apath).st_mode & 0o777, 0o600)
        with open(apath) as fh:
            approval = json.load(fh)
        self.assertEqual(approval["approved_by"], "jerry")
        self.assertEqual(approval["approved_at"], "2026-12-02T21:00:00Z")
        self.assertIn("note", approval)
        self.assert_no_sentinel()

    def test_e2_approve_refuses_scotty_target(self):
        evil = up_proposal(agent="scotty",
                           id="deadbeef-0000-0000-0000-000000000002",
                           approval={"approved_by": "jerry",
                                     "approved_at": "2026-12-02T20:00:00Z"})
        ppath = self.write_proposal(evil, "evil.json")
        proc = self.run_cli("approve", ppath, "--by", "jerry",
                            "--cards-dir", self.cards_dir)
        self.assertEqual(proc.returncode, 4, proc.stderr)
        self.assertFalse(os.path.exists(
            os.path.join(self.cards_dir, evil["id"] + ".approval.json")))

    def test_e3_approve_refuses_non_jerry_approver(self):
        ppath = self.write_proposal(up_proposal(), "up.json")
        proc = self.run_cli("approve", ppath, "--by", "data",
                            "--cards-dir", self.cards_dir)
        self.assertEqual(proc.returncode, 2, proc.stderr)


if __name__ == "__main__":
    unittest.main()
