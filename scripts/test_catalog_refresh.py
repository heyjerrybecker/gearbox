#!/usr/bin/env python3
"""Tests for scripts/catalog_refresh.py (stdlib unittest only)."""

from __future__ import annotations

import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
SCRIPT = SCRIPTS_DIR / "catalog_refresh.py"
REAL_BENCHMARKS = Path.home() / ".hermes/workforce-budget/benchmarks.md"

sys.path.insert(0, str(SCRIPTS_DIR))
import catalog_refresh as cr  # noqa: E402

MINI_BENCHMARKS = """# Mini benchmark fixture

## Master benchmark table (3 models)

| Model | Context | Params | Key Benchmarks | Price $/1M (in/out) | Routing Tier | Notes |
|---|---|---|---|---|---|---|
| `claude-haiku-mini` | 1M | undisclosed | Terminal-Bench **39.2%**<br>GPQA Diamond n/p | $0.10/$0.50 (<=100K ctx)<br>$0.50/$2.50 (>100K) | **Cheap/fast execution tier** | Good default for sub-agents. |
| `rits/deepseek-mini` | 1M | undisclosed | Terminal-Bench 2.1 **90.6** | ~$0.22–0.30 / $0.66–1.20 (reasoning-effort tunable) | **Best cost/throughput** | Specialist, not general reasoner. |
| `gpt-mini` | ~1M | undisclosed | SWE-bench n/p | $2 / $10 | **Strong coding default** | Fine everyday model. |

## Illustrative list-price cost per task (10K tokens in / 2K out)

| Model | Est. cost/task (list price) |
|---|---|
| `claude-haiku-mini` | $0.080 |
"""

CHAT_FIXTURE = {
    "data": [
        {"id": "rits/deepseek-mini", "type": "model",
         "display_name": "DeepSeek Mini", "owned_by": "rits"},
        {"id": "rits/unmatched-live-model", "type": "model",
         "display_name": "Unmatched", "owned_by": "rits"},
        {"id": "gpt-mini", "type": "model", "display_name": "GPT Mini"},
    ]
}

ANTHROPIC_FIXTURE = {
    "data": [
        {"id": "claude-haiku-mini", "type": "model",
         "display_name": "Claude Haiku Mini"},
    ]
}


def write_json(path: Path, payload: dict) -> None:
    path.write_text(json.dumps(payload), encoding="utf-8")


class CatalogRefreshTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.fixtures = self.tmp / "fixtures"
        self.fixtures.mkdir()
        write_json(self.fixtures / "chat_models.json", CHAT_FIXTURE)
        write_json(self.fixtures / "anthropic_models.json", ANTHROPIC_FIXTURE)
        self.bench = self.tmp / "benchmarks.md"
        self.bench.write_text(MINI_BENCHMARKS, encoding="utf-8")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    # -- helpers ---------------------------------------------------------
    def run_cli(self, out: Path, *extra: str, env: dict | None = None,
                bench: Path | None = None):
        cmd = [sys.executable, str(SCRIPT),
               "--offline", str(self.fixtures),
               "--benchmarks", str(bench or self.bench),
               "--out", str(out)] + list(extra)
        run_env = dict(os.environ)
        if env:
            run_env.update(env)
        return subprocess.run(cmd, capture_output=True, text=True, env=run_env)

    def run_offline(self, out: Path) -> dict:
        proc = self.run_cli(out)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return json.loads(out.read_text(encoding="utf-8"))

    # -- a ---------------------------------------------------------------
    def test_parses_master_table(self) -> None:
        rows = cr.parse_master_table(MINI_BENCHMARKS)
        self.assertEqual(
            sorted(rows), ["claude-haiku-mini", "gpt-mini", "rits/deepseek-mini"]
        )
        # two-tier cell -> <=100K pair, raw cell preserved
        haiku = rows["claude-haiku-mini"]
        self.assertEqual(haiku["price"]["in"], 0.10)
        self.assertEqual(haiku["price"]["out"], 0.50)
        self.assertIn("<=100K", haiku["price"]["note"])
        self.assertIn(">100K", haiku["price"]["note"])
        # en-dash range -> lower bounds
        ds = rows["rits/deepseek-mini"]
        self.assertEqual(ds["price"]["in"], 0.22)
        self.assertEqual(ds["price"]["out"], 0.66)
        self.assertEqual(
            ds["price"]["note"],
            "~$0.22–0.30 / $0.66–1.20 (reasoning-effort tunable)",
        )
        # plain pair, bold stripped from tier
        self.assertEqual(rows["gpt-mini"]["price"]["in"], 2.0)
        self.assertEqual(rows["gpt-mini"]["price"]["out"], 10.0)
        self.assertEqual(rows["gpt-mini"]["routing_tier"], "Strong coding default")

        # the non-master tables must not leak in
        catalog = self.run_offline(self.tmp / "catalog.json")
        self.assertEqual(
            sorted(catalog["models"]),
            ["claude-haiku-mini", "gpt-mini", "rits/deepseek-mini",
             "rits/unmatched-live-model"],
        )
        self.assertEqual(
            catalog["models"]["claude-haiku-mini"]["price_usd_per_mtok"]["out"],
            0.50,
        )

    # -- b ---------------------------------------------------------------
    def test_provider_derivation(self) -> None:
        catalog = self.run_offline(self.tmp / "catalog.json")
        models = catalog["models"]
        self.assertEqual(models["claude-haiku-mini"]["provider"], "enmaas-anthropic")
        self.assertEqual(models["gpt-mini"]["provider"], "enmaas-responses")
        self.assertEqual(models["rits/deepseek-mini"]["provider"], "enmaas-chat")
        self.assertEqual(cr.derive_provider("gemini-3.8-flash"), "enmaas-responses")
        self.assertIsNone(cr.derive_provider("weird-id"))

    # -- c ---------------------------------------------------------------
    def test_loe_unstated_by_default(self) -> None:
        rows = cr.parse_master_table(MINI_BENCHMARKS)
        self.assertEqual(rows["gpt-mini"]["price"]["note"], "$2 / $10")
        self.assertEqual(cr.derive_loe_support(rows["gpt-mini"]), "unstated")
        self.assertEqual(
            cr.derive_loe_support(rows["rits/deepseek-mini"]),
            ["low", "medium", "high"],
        )
        # real benchmarks.md DeepSeek row says "reasoning-effort tunable"
        if not REAL_BENCHMARKS.exists():
            self.skipTest("real benchmarks.md not present")
        real = cr.parse_master_table(REAL_BENCHMARKS.read_text(encoding="utf-8"))
        ds_id = "rits/deepseek-ai/DeepSeek-V4.1-Flash-1017"
        self.assertIn(ds_id, real)
        self.assertEqual(
            cr.derive_loe_support(real[ds_id]), ["low", "medium", "high"]
        )
        self.assertEqual(
            cr.derive_loe_support(real["claude-opus-5-5"]), "unstated"
        )
        # silence is never an inference: no effort wording -> unstated
        self.assertEqual(cr.derive_loe_support({"price_cell": "$2 / $10",
                                                "notes": "quiet"}), "unstated")

    # -- d ---------------------------------------------------------------
    def test_unmatched_and_missing(self) -> None:
        # extra row: present in benchmarks.md, absent from both wires
        bench_extra = self.tmp / "benchmarks_extra.md"
        bench_extra.write_text(
            MINI_BENCHMARKS.replace(
                "\n## Illustrative",
                "| `claude-bench-only` | 1M | undisclosed | GPQA n/p | "
                "$3 / $15 | **Bench-only tier** | Not on any wire. |\n"
                "\n## Illustrative",
            ),
            encoding="utf-8",
        )
        out = self.tmp / "catalog.json"
        proc = self.run_cli(out, bench=bench_extra)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        catalog = json.loads(out.read_text(encoding="utf-8"))

        self.assertIn("rits/unmatched-live-model", catalog["unmatched_live_models"])
        entry = catalog["models"]["rits/unmatched-live-model"]
        self.assertTrue(entry["in_live_catalog"])
        self.assertFalse(entry["in_benchmarks_table"])
        self.assertEqual(entry["price_basis"], "absent")
        self.assertIsNone(entry["routing_tier"])

        self.assertIn("claude-bench-only", catalog["benchmarked_not_live"])
        bench_only = catalog["models"]["claude-bench-only"]
        self.assertFalse(bench_only["in_live_catalog"])
        self.assertTrue(bench_only["in_benchmarks_table"])
        self.assertEqual(bench_only["wires"], [])
        self.assertEqual(bench_only["provider"], "enmaas-anthropic")
        self.assertEqual(bench_only["price_usd_per_mtok"]["in"], 3.0)

        self.assertTrue(catalog["models"]["gpt-mini"]["in_live_catalog"])
        self.assertEqual(catalog["models"]["gpt-mini"]["wires"], ["chat"])

    # -- e ---------------------------------------------------------------
    def test_no_secret_leak(self) -> None:
        sentinel = "SENTINEL_KEY_DO_NOT_EMIT"
        out = self.tmp / "secure" / "catalog.json"
        proc = self.run_cli(out, env={
            "ENMAAS_API_KEY": sentinel,
            "ENMAAS_ANTHROPIC_API_KEY": sentinel,
        })
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertNotIn(sentinel, proc.stdout)
        self.assertNotIn(sentinel, proc.stderr)
        self.assertNotIn(sentinel, out.read_text(encoding="utf-8"))
        for path in self.tmp.rglob("*"):
            if path.is_file():
                data = path.read_bytes()
                self.assertNotIn(sentinel.encode(), data, str(path))
        # keys are referenced by env var name only
        catalog = json.loads(out.read_text(encoding="utf-8"))
        payload = json.dumps(catalog)
        self.assertNotIn(sentinel, payload)

    # -- f ---------------------------------------------------------------
    def test_output_permissions_0600(self) -> None:
        out = self.tmp / "perm" / "catalog.json"
        self.assertEqual(self.run_cli(out).returncode, 0)
        self.assertEqual(stat.S_IMODE(out.stat().st_mode), 0o600)

    # -- g ---------------------------------------------------------------
    def test_deterministic(self) -> None:
        first = self.tmp / "a.json"
        second = self.tmp / "b.json"
        self.assertEqual(self.run_cli(first).returncode, 0)
        self.assertEqual(self.run_cli(second).returncode, 0)
        a = first.read_text(encoding="utf-8")
        b = second.read_text(encoding="utf-8")
        strip = lambda s: re.sub(r'"generated_at": "[^"]*"',
                                 '"generated_at": "X"', s)
        self.assertEqual(strip(a), strip(b))
        # also confirm the raw payloads differ only in generated_at
        da, db = json.loads(a), json.loads(b)
        da.pop("generated_at")
        db.pop("generated_at")
        self.assertEqual(da, db)

    # -- h ---------------------------------------------------------------
    def run_online(self, out: Path, env: dict | None = None, **extra):
        """Run without --offline, with provider keys stripped from the env."""
        flags = [f"--{k}" for k, v in extra.items() if v is True]
        cmd = [sys.executable, str(SCRIPT),
               "--benchmarks", str(self.bench),
               "--out", str(out)] + flags
        run_env = {k: v for k, v in os.environ.items()
                   if k not in ("ENMAAS_API_KEY", "ENMAAS_ANTHROPIC_API_KEY")}
        run_env["GEARBOX_NO_KEYCHAIN"] = "1"  # never touch the real keychain
        if env:
            run_env.update(env)
        return subprocess.run(cmd, capture_output=True, text=True, env=run_env)

    def test_degraded_run_exits_4(self) -> None:
        """No keys + no fixtures must not look like success.

        A hollow catalog with exit 0 is indistinguishable from a healthy
        refresh to any cron wrapper, so total wire failure exits 4.
        """
        out = self.tmp / "degraded" / "catalog.json"
        proc = self.run_online(out)
        self.assertEqual(proc.returncode, 4, proc.stderr)
        self.assertIn("degraded", proc.stderr)
        self.assertTrue(out.exists(), "degraded catalog must still be written")
        catalog = json.loads(out.read_text(encoding="utf-8"))
        self.assertTrue(catalog["degraded"])
        self.assertEqual(catalog["health"]["wires_ok"], 0)
        self.assertFalse(catalog["sources"]["chat_wire"].get("count"))
        # benchmarks-only entries survive, live ones are absent
        self.assertEqual(sorted(catalog["models"]),
                         sorted(cr.parse_master_table(MINI_BENCHMARKS)))

    def test_offline_run_is_not_degraded(self) -> None:
        out = self.tmp / "ok" / "catalog.json"
        catalog = self.run_offline(out)
        self.assertFalse(catalog["degraded"])
        self.assertEqual(catalog["health"]["wires_ok"], 2)

    def test_degraded_run_does_not_clobber_healthy_catalog(self) -> None:
        """A keyless cron tick must not replace a good catalog with a hollow one."""
        out = self.tmp / "guard" / "catalog.json"
        self.run_offline(out)
        before = out.read_text(encoding="utf-8")
        proc = self.run_online(out)
        self.assertEqual(proc.returncode, 4, proc.stderr)
        self.assertIn("refusing to overwrite", proc.stderr)
        self.assertEqual(out.read_text(encoding="utf-8"), before)
        # --force is the documented escape hatch
        forced = self.run_online(out, force=True)
        self.assertEqual(forced.returncode, 4, forced.stderr)
        self.assertTrue(json.loads(out.read_text(encoding="utf-8"))["degraded"])

    def test_guard_protects_old_schema_catalog(self) -> None:
        """Catalogs written before the 'degraded' key existed must still be safe.

        Regression: an old-schema file has no 'degraded' field, so a naive
        check treats it as absent rather than healthy and overwrites it.
        """
        out = self.tmp / "old" / "catalog.json"
        out.parent.mkdir(parents=True)
        old_schema = {
            "schema_version": 1,
            "models": {
                "claude-haiku-mini": {"id": "claude-haiku-mini",
                                      "in_live_catalog": True},
            },
        }
        out.write_text(json.dumps(old_schema), encoding="utf-8")
        proc = self.run_online(out)
        self.assertEqual(proc.returncode, 4, proc.stderr)
        self.assertIn("refusing to overwrite", proc.stderr)
        self.assertEqual(json.loads(out.read_text(encoding="utf-8")), old_schema)

    def test_guard_allows_overwrite_of_degraded_catalog(self) -> None:
        out = self.tmp / "degraded-in" / "catalog.json"
        self.run_online(out)                      # first keyless run: writes
        self.assertTrue(json.loads(out.read_text(encoding="utf-8"))["degraded"])
        second = self.run_online(out)             # second: degraded over degraded
        self.assertEqual(second.returncode, 4)
        self.assertNotIn("refusing to overwrite", second.stderr)


    # -- i: keychain fallback (cron children have no provider env vars) --
    def test_resolve_key_prefers_env(self) -> None:
        from unittest import mock
        with mock.patch.dict(os.environ, {"ENMAAS_API_KEY": "from-env"}), \
             mock.patch("subprocess.run") as run:
            self.assertEqual(cr.resolve_key("ENMAAS_API_KEY"), "from-env")
            run.assert_not_called()

    def test_resolve_key_falls_back_to_keychain(self) -> None:
        from unittest import mock
        env = {k: v for k, v in os.environ.items()
               if k not in ("ENMAAS_API_KEY", "GEARBOX_NO_KEYCHAIN")}
        fake = subprocess.CompletedProcess([], 0, stdout="from-keychain\n", stderr="")
        with mock.patch.dict(os.environ, env, clear=True), \
             mock.patch.object(cr.sys, "platform", "darwin"), \
             mock.patch("subprocess.run", return_value=fake) as run:
            self.assertEqual(cr.resolve_key("ENMAAS_API_KEY"), "from-keychain")
            args = run.call_args[0][0]
            self.assertEqual(args[:2], ["/usr/bin/security", "find-generic-password"])
            self.assertIn("enmaas-api-key", args)

    def test_anthropic_wire_falls_back_to_shared_key(self) -> None:
        from unittest import mock
        env = {k: v for k, v in os.environ.items()
               if k not in ("ENMAAS_ANTHROPIC_API_KEY", "GEARBOX_NO_KEYCHAIN")}
        calls = []
        def fake_run(args, **kw):
            calls.append(args[args.index("-s") + 1])
            ok = args[args.index("-s") + 1] == "enmaas-api-key"
            return subprocess.CompletedProcess(args, 0 if ok else 44,
                                               stdout="shared\n" if ok else "", stderr="")
        with mock.patch.dict(os.environ, env, clear=True), \
             mock.patch.object(cr.sys, "platform", "darwin"), \
             mock.patch("subprocess.run", side_effect=fake_run):
            self.assertEqual(cr.resolve_key("ENMAAS_ANTHROPIC_API_KEY"), "shared")
        self.assertEqual(calls, ["enmaas-anthropic-api-key", "enmaas-api-key"])

    def test_keychain_disabled_returns_none(self) -> None:
        from unittest import mock
        env = {k: v for k, v in os.environ.items() if k != "ENMAAS_API_KEY"}
        env["GEARBOX_NO_KEYCHAIN"] = "1"
        with mock.patch.dict(os.environ, env, clear=True), \
             mock.patch("subprocess.run") as run:
            self.assertIsNone(cr.resolve_key("ENMAAS_API_KEY"))
            run.assert_not_called()


class SunsetWatchTests(unittest.TestCase):
    """DeepSeek-V4.1-Flash sunset capture (2026-12-09)."""

    DS_ID = "rits/deepseek-ai/DeepSeek-V4.1-Flash-1017"

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.bench = self.tmp / "benchmarks.md"
        # Mini table + the real sunset-watch model row.
        self.bench.write_text(
            MINI_BENCHMARKS.replace(
                "\n## Illustrative",
                "| `" + self.DS_ID + "` | 1M | 763B | Terminal-Bench 2.1 **90.6** "
                "| ~$0.22–0.30 / $0.66–1.20 (reasoning-effort tunable) "
                "| **Best cost/throughput** | Sunset watch. |\n"
                "\n## Illustrative",
            ),
            encoding="utf-8",
        )
        self.log = self.tmp / "sunset-log.jsonl"

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def fixtures_with_ds(self) -> Path:
        d = self.tmp / "fx-with-ds"
        d.mkdir(exist_ok=True)
        chat = dict(CHAT_FIXTURE)
        chat["data"] = chat["data"] + [
            {"id": self.DS_ID, "type": "model", "owned_by": "rits"}]
        write_json(d / "chat_models.json", chat)
        write_json(d / "anthropic_models.json", ANTHROPIC_FIXTURE)
        return d

    def fixtures_without_ds(self) -> Path:
        d = self.tmp / "fx-without-ds"
        d.mkdir(exist_ok=True)
        write_json(d / "chat_models.json", CHAT_FIXTURE)
        write_json(d / "anthropic_models.json", ANTHROPIC_FIXTURE)
        return d

    def run_cli(self, fixtures: Path, out: Path):
        cmd = [sys.executable, str(SCRIPT),
               "--offline", str(fixtures),
               "--benchmarks", str(self.bench),
               "--out", str(out),
               "--sunset-log", str(self.log)]
        return subprocess.run(cmd, capture_output=True, text=True)

    def read_log(self) -> list:
        if not self.log.exists():
            return []
        return [json.loads(l) for l in
                self.log.read_text(encoding="utf-8").splitlines() if l.strip()]

    def test_sunset_recorded_once_when_model_drops(self) -> None:
        out = self.tmp / "catalog.json"
        # 1. healthy run WITH the watched model live: no log, no entry
        proc = self.run_cli(self.fixtures_with_ds(), out)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.read_log(), [])
        catalog = json.loads(out.read_text(encoding="utf-8"))
        self.assertTrue(catalog["models"][self.DS_ID]["in_live_catalog"])

        # 2. healthy run WITHOUT it: exactly one entry, correct fields
        proc = self.run_cli(self.fixtures_without_ds(), out)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("sunset: %s" % self.DS_ID, proc.stderr)
        entries = self.read_log()
        self.assertEqual(len(entries), 1)
        e = entries[0]
        self.assertEqual(e["model"], self.DS_ID)
        self.assertIn("sunset_detected_at", e)
        self.assertIn("last_seen_live_at", e)
        catalog = json.loads(out.read_text(encoding="utf-8"))
        self.assertFalse(catalog["models"][self.DS_ID]["in_live_catalog"])

        # 3. re-run: never duplicated
        proc = self.run_cli(self.fixtures_without_ds(), out)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(self.read_log()), 1)

    def test_no_prior_live_state_records_nothing(self) -> None:
        # Fresh catalog path (no prior): model absent now but never seen
        # live before -> nothing recorded (silence is not a sunset).
        out = self.tmp / "fresh" / "catalog.json"
        proc = self.run_cli(self.fixtures_without_ds(), out)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.read_log(), [])

    def test_record_sunset_watch_unit(self) -> None:
        # unit-level: already-seen model is never re-recorded
        prior = {self.DS_ID: True}
        catalog = {"models": {self.DS_ID: {"in_live_catalog": False}}}
        log = self.tmp / "unit-log.jsonl"
        log.write_text(json.dumps({"model": self.DS_ID}) + "\n",
                       encoding="utf-8")
        self.assertEqual(
            cr.record_sunset_watch(catalog, prior, "2026-12-09T00:00:00Z",
                                   str(log)),
            [])
        # watched model still live -> nothing
        self.assertEqual(
            cr.record_sunset_watch(
                {"models": {self.DS_ID: {"in_live_catalog": True}}},
                prior, "2026-12-09T00:00:00Z", str(log)),
            [])


if __name__ == "__main__":
    unittest.main()
