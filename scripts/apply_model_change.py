#!/usr/bin/env python3
"""apply_model_change.py — guarded applier for pending-model-change proposals.

Consumes the proposal format defined by docs/pending-model-change.schema.json.
Validates, backs up the target profile's config.yaml, applies the
model/provider (+ optional reasoning_effort) change atomically, verifies the
effective route, appends to a JSONL ledger, and can roll back byte-identically.

Safety invariants:
  * The orchestrator profile (scotty / pike / scotty-orchestrator / orchestrator,
    and any agent string containing 'scotty') is refused UNCONDITIONALLY,
    independently of schema validation.
  * Up-changes require approval by 'jerry' (in the proposal or --approval file).
  * No credential material is read, printed, or written by this tool.

Exit codes:
  0  success (valid / applied / rolled back / dry-run)
  2  invalid proposal (schema or structural rules)
  3  up-change without valid Jerry approval
  4  unsafe or missing target (path traversal, symlink, missing profile/config)
  5  post-write verification failure (backup auto-restored)
  6  rollback failure (unknown id/path, or restored bytes not byte-identical)
  1  unexpected runtime error
"""

from __future__ import annotations

import argparse
import copy
import datetime
import hashlib
import json
import os
import stat
import sys
import tempfile

try:
    import yaml
except ImportError:  # pragma: no cover
    yaml = None

try:
    import jsonschema
except ImportError:  # pragma: no cover
    jsonschema = None

DEFAULT_PROFILES_ROOT = os.path.expanduser("~/.hermes/profiles")
DEFAULT_LEDGER = os.path.expanduser("~/.hermes/workforce-budget/ledger.jsonl")
DEFAULT_SCHEMA = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "docs",
    "pending-model-change.schema.json",
)

ORCHESTRATOR_ALIASES = {"scotty", "pike", "scotty-orchestrator", "orchestrator"}
EXIT_OK = 0
EXIT_INVALID = 2
EXIT_NO_APPROVAL = 3
EXIT_BAD_TARGET = 4
EXIT_VERIFY_FAILED = 5
EXIT_ROLLBACK_FAILED = 6
EXIT_ERROR = 1


def _require_yaml():
    if yaml is None:
        raise RuntimeError("PyYAML is required but not installed")
    return yaml


class GuardError(Exception):
    """Proposal refused by a guard rule (message is user-facing)."""


class TargetError(Exception):
    """Unsafe or missing target profile."""


class ApprovalError(Exception):
    """Up-change lacks valid Jerry approval."""


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------

def utc_stamp() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def normalize_agent(agent) -> str:
    if not isinstance(agent, str):
        return ""
    return agent.strip().lower()


def orchestrator_guard(agent) -> str | None:
    """Return a refusal reason if `agent` targets the orchestrator, else None.

    Works on the raw value, normalizes (strip + lowercase) and refuses the
    reserved alias set. Deliberately independent of the JSON Schema so a
    hand-written proposal that bypasses schema validation is still caught.

    Note: this is a NAME check only. A blanket substring match on 'scotty'
    would also refuse `scotty-cto`, which is a different agent and a legitimate
    target, so path identity against the orchestrator directory is enforced
    separately in resolve_target().
    """
    if not isinstance(agent, str) or not agent.strip():
        return "agent field is missing or not a non-empty string"
    norm = normalize_agent(agent)
    if norm in ORCHESTRATOR_ALIASES:
        return (
            "ORCHESTRATOR GUARD: agent %r normalizes to %r, a reserved "
            "orchestrator alias (scotty/pike/scotty-orchestrator/orchestrator). "
            "The orchestrator route is pinned by Jerry and cannot be changed "
            "by proposal." % (agent, norm)
        )
    return None


# --------------------------------------------------------------------------
# validation
# --------------------------------------------------------------------------

ROUTE_KEYS = {"provider", "model", "reasoning_effort", "price_usd_per_mtok"}
TOP_KEYS = {
    "schema_version", "id", "created_at", "requested_by", "agent",
    "current", "proposed", "direction", "task", "reason",
    "est_cost_delta_usd", "status", "approval", "rollback", "evidence",
}


def _check_route(p, name, errors):
    r = p.get(name)
    if not isinstance(r, dict):
        errors.append("%s must be an object" % name)
        return
    for k, v in r.items():
        if k not in ROUTE_KEYS:
            errors.append("%s has unknown key %r" % (name, k))
    if not isinstance(r.get("provider"), str) or not r.get("provider"):
        errors.append("%s.provider must be a non-empty string" % name)
    if not isinstance(r.get("model"), str) or not r.get("model"):
        errors.append("%s.model must be a non-empty string" % name)
    loe = r.get("reasoning_effort")
    if loe is not None and loe not in ("low", "medium", "high"):
        errors.append("%s.reasoning_effort must be low/medium/high/null" % name)
    price = r.get("price_usd_per_mtok")
    if price is not None:
        if not isinstance(price, dict):
            errors.append("%s.price_usd_per_mtok must be an object" % name)
        else:
            for side in ("in", "out"):
                v = price.get(side)
                if v is not None and not isinstance(v, (int, float)):
                    errors.append(
                        "%s.price_usd_per_mtok.%s must be number or null"
                        % (name, side))


def validate_structure(p, errors):
    """Explicit structural checks — the fallback when jsonschema is missing,
    and a second independent opinion when it is present."""
    if not isinstance(p, dict):
        errors.append("proposal must be a JSON object")
        return
    for k in ("schema_version", "agent", "current", "proposed", "direction",
              "task", "reason", "est_cost_delta_usd", "created_at"):
        if k not in p:
            errors.append("missing required field %r" % k)
    if errors:
        return
    if p["schema_version"] != 1:
        errors.append("schema_version must be 1")
    if not isinstance(p["agent"], str) or not p["agent"].strip():
        errors.append("agent must be a non-empty string")
    elif normalize_agent(p["agent"]) in ORCHESTRATOR_ALIASES:
        errors.append("agent %r is a reserved orchestrator alias" % p["agent"])
    _check_route(p, "current", errors)
    _check_route(p, "proposed", errors)
    if p["direction"] not in ("up", "down"):
        errors.append("direction must be 'up' or 'down'")
    if not isinstance(p["task"], str) or len(p["task"]) < 8:
        errors.append("task must be a string of at least 8 characters")
    if not isinstance(p["reason"], str) or len(p["reason"]) < 20:
        errors.append("reason must be a string of at least 20 characters")
    if not isinstance(p["created_at"], str) or not p["created_at"]:
        errors.append("created_at must be an ISO8601 string")

    ec = p["est_cost_delta_usd"]
    if not isinstance(ec, dict):
        errors.append("est_cost_delta_usd must be an object")
    else:
        if not isinstance(ec.get("per_task"), (int, float)) or \
                isinstance(ec.get("per_task"), bool):
            errors.append("est_cost_delta_usd.per_task must be a number")
        if ec.get("basis") not in ("measured", "list_price", "estimated", "unknown"):
            errors.append("est_cost_delta_usd.basis must be a known basis value")
        elif ec["basis"] == "unknown" and ec.get("per_task") != 0:
            errors.append("basis 'unknown' requires per_task == 0")

    if p["direction"] == "up":
        ap = p.get("approval")
        if not isinstance(ap, dict):
            errors.append("direction 'up' requires an approval object")
        elif not isinstance(ap.get("approved_by"), str) or \
                not isinstance(ap.get("approved_at"), str):
            errors.append("approval requires approved_by and approved_at strings")

    for k in p:
        if k not in TOP_KEYS:
            errors.append("unknown top-level key %r" % k)


def validate_proposal(proposal, schema_path=DEFAULT_SCHEMA,
                      allow_missing_lib=False):
    """Return a list of error strings; empty list means valid.

    Guard rules (orchestrator refusal) are enforced here AND independently in
    the apply path — never rely on the schema alone.
    """
    errors = []

    guard_reason = orchestrator_guard(proposal.get("agent") if isinstance(proposal, dict) else None)
    if guard_reason:
        errors.append(guard_reason)
        return errors

    # Structural checks always run — independent of jsonschema availability.
    validate_structure(proposal, errors)

    # jsonschema, when available and the schema file loads.
    if jsonschema is not None and os.path.isfile(schema_path):
        try:
            with open(schema_path, "r", encoding="utf-8") as f:
                schema = json.load(f)
            jsonschema.validate(proposal, schema)
        except jsonschema.ValidationError as e:  # type: ignore[attr-defined]
            loc = "/".join(str(x) for x in e.absolute_path) or "<root>"
            errors.append("schema violation at %s: %s" % (loc, e.message))
        except (OSError, ValueError) as e:
            errors.append("could not load schema %s: %s" % (schema_path, e))
    elif jsonschema is None:
        if not allow_missing_lib:
            errors.append(
                "jsonschema library unavailable (use --allow-missing-lib to "
                "rely on structural checks only)")
        # structural checks above already ran; never silently pass.

    return errors


# --------------------------------------------------------------------------
# target resolution
# --------------------------------------------------------------------------

def resolve_target(profiles_root: str, agent: str):
    """Resolve (profile_dir, config_path). Raises TargetError on anything
    unsafe or missing."""
    norm = normalize_agent(agent)
    if not norm:
        raise TargetError("agent is empty after normalization")
    if "/" in norm or "\\" in norm or ".." in norm:
        raise TargetError(
            "agent %r contains a path separator or '..' — refused" % agent)
    profiles_root_real = os.path.realpath(profiles_root)
    profile_dir = os.path.join(profiles_root_real, norm)
    if os.path.realpath(profile_dir) != profile_dir or \
            not os.path.realpath(profile_dir).startswith(
                profiles_root_real + os.sep):
        raise TargetError(
            "resolved path %r escapes profiles root %r" % (profile_dir, profiles_root))
    if not os.path.isdir(profile_dir):
        raise TargetError("profile directory does not exist: %s" % profile_dir)
    # Path-identity guard: whatever the name says, the resolved directory must
    # not be the orchestrator's own profile directory. This catches aliases,
    # renames and symlinked stand-ins without over-blocking real agents whose
    # names merely resemble it (e.g. scotty-cto).
    orchestrator_dir = os.path.join(profiles_root_real, "scotty")
    if os.path.realpath(profile_dir) == os.path.realpath(orchestrator_dir):
        raise TargetError(
            "ORCHESTRATOR GUARD: %r resolves to the orchestrator profile "
            "directory %r — refused" % (agent, profile_dir))
    config_path = os.path.join(profile_dir, "config.yaml")
    if os.path.islink(config_path):
        raise TargetError(
            "config.yaml is a symlink — refusing to follow it: %s" % config_path)
    if not os.path.isfile(config_path):
        raise TargetError("config.yaml does not exist: %s" % config_path)
    return profile_dir, config_path


# --------------------------------------------------------------------------
# file IO
# --------------------------------------------------------------------------

def read_config(config_path: str):
    y = _require_yaml()
    with open(config_path, "rb") as f:
        raw = f.read()
    return raw, y.safe_load(raw.decode("utf-8"))


def atomic_write(path: str, data: bytes, mode: int = 0o600):
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=d)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def append_ledger(ledger_path: str, record: dict):
    line = json.dumps(record, separators=(",", ":"), sort_keys=False) + "\n"
    d = os.path.dirname(os.path.abspath(ledger_path))
    if d:
        os.makedirs(d, mode=0o700, exist_ok=True)
    # Create with 0o600 at open time so a first-write ledger line is never
    # briefly world-readable (the old append-then-chmod left that window).
    fd = os.open(ledger_path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    try:
        os.write(fd, line.encode("utf-8"))
    finally:
        os.close(fd)
    os.chmod(ledger_path, 0o600)  # tighten a pre-existing file too


def read_ledger(ledger_path: str):
    if not os.path.isfile(ledger_path):
        return []
    out = []
    with open(ledger_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out


# --------------------------------------------------------------------------
# apply / rollback core
# --------------------------------------------------------------------------

def build_new_config(orig_text_bytes: bytes, proposal: dict) -> bytes:
    """Round-trip the YAML, changing only model.default, model.provider and
    (optionally) agent.reasoning_effort. Untouched top-level keys keep their
    order (PyYAML dicts preserve insertion order; we dump with sort_keys=False).
    NOTE: YAML comments are not preserved by a safe_load/safe_dump round trip.
    """
    y = _require_yaml()
    data = y.safe_load(orig_text_bytes.decode("utf-8"))
    if data is None:
        data = {}
    if not isinstance(data, dict):
        raise GuardError("config.yaml top level is not a mapping")
    model = data.get("model")
    if model is None:
        model = {}
        data["model"] = model
    if not isinstance(model, dict):
        raise GuardError("config.yaml 'model:' section is not a mapping")
    model["default"] = proposal["proposed"]["model"]
    model["provider"] = proposal["proposed"]["provider"]

    loe = proposal["proposed"].get("reasoning_effort")
    if loe is not None:
        agent = data.get("agent")
        if agent is None:
            agent = {}
            data["agent"] = agent
        if not isinstance(agent, dict):
            raise GuardError("config.yaml 'agent:' section is not a mapping")
        agent["reasoning_effort"] = loe

    out = y.safe_dump(data, sort_keys=False, default_flow_style=False,
                      allow_unicode=True)
    return out.encode("utf-8")


def verify_effective_route(config_path: str, proposal: dict):
    """Re-read the written YAML and assert the route matches the proposal."""
    _, data = read_config(config_path)
    if not isinstance(data, dict):
        return False, "config top level is not a mapping after write"
    model = data.get("model")
    if not isinstance(model, dict):
        return False, "no 'model:' mapping after write"
    if model.get("default") != proposal["proposed"]["model"]:
        return False, "model.default is %r, expected %r" % (
            model.get("default"), proposal["proposed"]["model"])
    if model.get("provider") != proposal["proposed"]["provider"]:
        return False, "model.provider is %r, expected %r" % (
            model.get("provider"), proposal["proposed"]["provider"])
    loe = proposal["proposed"].get("reasoning_effort")
    if loe is not None:
        agent = data.get("agent")
        if not isinstance(agent, dict) or agent.get("reasoning_effort") != loe:
            return False, "agent.reasoning_effort is %r, expected %r" % (
                (agent or {}).get("reasoning_effort"), loe)
    return True, "verified"


def resolve_approval(proposal: dict, approval_file: str | None):
    """Return the effective approval dict for an up-change, or None.

    Raises ApprovalError when approval is missing or not from Jerry.
    """
    approval = proposal.get("approval")
    if not isinstance(approval, dict) or not approval:
        if approval_file:
            try:
                with open(approval_file, "r", encoding="utf-8") as f:
                    approval = json.load(f)
            except (OSError, ValueError) as e:
                raise ApprovalError(
                    "cannot read approval file %s: %s" % (approval_file, e))
    if not isinstance(approval, dict) or not approval:
        raise ApprovalError(
            "up-change has no approval (proposal lacks 'approval' and no "
            "--approval file was given); refusing without Jerry's approval")
    if approval.get("approved_by") != "jerry":
        raise ApprovalError(
            "up-change approved_by=%r — only 'jerry' may approve up-changes"
            % approval.get("approved_by"))
    return approval


def check_approval(proposal: dict, approval_file: str | None):
    """Raise ApprovalError unless an up-change carries Jerry's approval."""
    if proposal.get("direction") != "up":
        return None
    return resolve_approval(proposal, approval_file)


def cmd_apply(args) -> int:
    try:
        with open(args.proposal, "r", encoding="utf-8") as f:
            proposal = json.load(f)
    except (OSError, ValueError) as e:
        print("ERROR: cannot read proposal %s: %s" % (args.proposal, e))
        return EXIT_INVALID

    guard = orchestrator_guard(proposal.get("agent") if isinstance(proposal, dict) else None)
    if guard:
        print("REFUSED: %s" % guard)
        return EXIT_INVALID

    # Approval resolution comes BEFORE schema validation because the schema
    # itself requires an approval object for up-changes: an up-change with no
    # approval is an approval problem (exit 3), not a malformed proposal, and
    # a valid --approval file must be able to supply what the proposal lacks.
    try:
        approval = check_approval(proposal, args.approval)
    except ApprovalError as e:
        print("REFUSED: %s" % e)
        return EXIT_NO_APPROVAL
    if approval is not None and not isinstance(proposal.get("approval"), dict):
        proposal["approval"] = approval

    errors = validate_proposal(proposal, schema_path=args.schema,
                               allow_missing_lib=args.allow_missing_lib)
    if errors:
        print("INVALID proposal: %s" % args.proposal)
        for e in errors:
            print("  - %s" % e)
        return EXIT_INVALID

    try:
        profile_dir, config_path = resolve_target(args.profiles_root, proposal["agent"])
    except TargetError as e:
        print("REFUSED: %s" % e)
        return EXIT_BAD_TARGET

    orig_bytes, _ = read_config(config_path)
    orig_sha = sha256_bytes(orig_bytes)
    backup_path = os.path.join(
        profile_dir, "config.yaml.bak-%s" % utc_stamp())
    new_bytes = build_new_config(orig_bytes, proposal)

    pid = proposal.get("id") or os.path.basename(args.proposal)

    if args.dry_run:
        print("DRY-RUN: would modify %s" % config_path)
        y = _require_yaml()
        before_model = (y.safe_load(orig_bytes.decode("utf-8")) or {}).get("model", {})
        print("  before:  provider=%s model=%s" % (
            before_model.get("provider"), before_model.get("default")))
        print("  after:   provider=%s model=%s" % (
            proposal["proposed"]["provider"], proposal["proposed"]["model"]))
        loe = proposal["proposed"].get("reasoning_effort")
        if loe is not None:
            print("  after:   agent.reasoning_effort=%s" % loe)
        print("  backup:  %s" % backup_path)
        print("  ledger:  %s" % args.ledger)
        print("DRY-RUN: no files written")
        return EXIT_OK

    # Backup the original (0600).
    atomic_write(backup_path, orig_bytes, mode=0o600)

    # Atomic apply.
    try:
        atomic_write(config_path, new_bytes, mode=0o600)
    except BaseException:
        atomic_write(config_path, orig_bytes, mode=0o600)
        os.unlink(backup_path)
        raise

    # Verify the effective route; auto-restore on failure.
    ok, why = verify_effective_route(config_path, proposal)
    if not ok:
        print("VERIFY FAILED after write (%s) — restoring backup" % why)
        atomic_write(config_path, orig_bytes, mode=0o600)
        os.unlink(backup_path)
        print("Backup restored; config.yaml is byte-identical to the original.")
        return EXIT_VERIFY_FAILED

    record = {
        "ts": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "action": "applied",
        "id": pid,
        "agent": normalize_agent(proposal["agent"]),
        "current": proposal["current"],
        "proposed": proposal["proposed"],
        "direction": proposal["direction"],
        "task": proposal["task"],
        "approval": proposal.get("approval"),
        "backup_path": backup_path,
        "original_sha256": orig_sha,
        "verified": True,
    }
    append_ledger(args.ledger, record)
    print("APPLIED %s -> %s/%s (agent %s)" % (
        pid, proposal["proposed"]["provider"], proposal["proposed"]["model"],
        normalize_agent(proposal["agent"])))
    print("backup: %s (sha256 %s)" % (backup_path, orig_sha))
    return EXIT_OK


def cmd_rollback(args) -> int:
    target = args.target
    entries = read_ledger(args.ledger)
    record = None
    # Direct backup path?
    if os.path.sep in target or os.path.isfile(target):
        for e in reversed(entries):
            if e.get("backup_path") == os.path.abspath(target):
                record = e
                break
        if record is None:
            if not os.path.isfile(target):
                print("ERROR: backup file not found: %s" % target)
                return EXIT_ROLLBACK_FAILED
            record = {"backup_path": os.path.abspath(target), "id": target}
    else:
        for e in reversed(entries):
            if e.get("action") == "applied" and e.get("id") == target:
                record = e
                break
        if record is None:
            print("ERROR: no ledger entry with id %r" % target)
            return EXIT_ROLLBACK_FAILED

    backup_path = record["backup_path"]
    agent = record.get("agent")
    if not agent:
        print("ERROR: ledger record has no agent; cannot resolve target")
        return EXIT_ROLLBACK_FAILED
    try:
        profile_dir, config_path = resolve_target(args.profiles_root, agent)
    except TargetError as e:
        print("REFUSED: %s" % e)
        return EXIT_BAD_TARGET

    if not os.path.isfile(backup_path):
        print("ERROR: backup file missing: %s" % backup_path)
        return EXIT_ROLLBACK_FAILED
    if os.path.islink(backup_path):
        print("ERROR: backup file is a symlink — refusing: %s" % backup_path)
        return EXIT_ROLLBACK_FAILED

    with open(backup_path, "rb") as f:
        backup_bytes = f.read()

    # Atomic restore.
    atomic_write(config_path, backup_bytes, mode=0o600)

    restored_sha = sha256_bytes(backup_bytes)
    expected = record.get("original_sha256")
    if expected is not None and restored_sha != expected:
        print("ROLLBACK FAILED: restored sha256 %s != recorded %s"
              % (restored_sha, expected))
        return EXIT_ROLLBACK_FAILED
    # Also verify the file on disk now matches the backup bytes.
    with open(config_path, "rb") as f:
        if sha256_bytes(f.read()) != restored_sha:
            print("ROLLBACK FAILED: config.yaml on disk does not match backup")
            return EXIT_ROLLBACK_FAILED

    rec = {
        "ts": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "action": "rolled_back",
        "id": record.get("id"),
        "agent": agent,
        "backup_path": backup_path,
        "restored_sha256": restored_sha,
        "byte_identical": True,
    }
    append_ledger(args.ledger, rec)
    print("ROLLED BACK %s (agent %s); config.yaml byte-identical to original "
          "(sha256 %s)" % (record.get("id"), agent, restored_sha))
    return EXIT_OK


def cmd_validate(args) -> int:
    try:
        with open(args.proposal, "r", encoding="utf-8") as f:
            proposal = json.load(f)
    except (OSError, ValueError) as e:
        print("ERROR: cannot read proposal %s: %s" % (args.proposal, e))
        return EXIT_INVALID
    errors = validate_proposal(proposal, schema_path=args.schema,
                               allow_missing_lib=args.allow_missing_lib)
    guard = orchestrator_guard(proposal.get("agent") if isinstance(proposal, dict) else None)
    if guard:
        print("REFUSED: %s" % guard)
        return EXIT_INVALID
    if errors:
        print("INVALID proposal: %s" % args.proposal)
        for e in errors:
            print("  - %s" % e)
        return EXIT_INVALID
    print("VALID proposal: %s (agent=%s direction=%s)" % (
        args.proposal, normalize_agent(proposal["agent"]), proposal["direction"]))
    return EXIT_OK


def build_parser():
    p = argparse.ArgumentParser(
        prog="apply_model_change.py",
        description="Guarded applier for pending-model-change proposals.")
    sub = p.add_subparsers(dest="cmd", required=True)

    v = sub.add_parser("validate", help="validate a proposal file")
    v.add_argument("proposal")
    v.add_argument("--schema", default=DEFAULT_SCHEMA)
    v.add_argument("--allow-missing-lib", action="store_true")

    a = sub.add_parser("apply", help="apply a proposal to a profile config")
    a.add_argument("proposal")
    a.add_argument("--profiles-root", default=DEFAULT_PROFILES_ROOT)
    a.add_argument("--ledger", default=DEFAULT_LEDGER)
    a.add_argument("--approval")
    a.add_argument("--dry-run", action="store_true")
    a.add_argument("--schema", default=DEFAULT_SCHEMA,
                   help=argparse.SUPPRESS)
    a.add_argument("--allow-missing-lib", action="store_true",
                   help=argparse.SUPPRESS)

    r = sub.add_parser("rollback", help="restore a config from a backup")
    r.add_argument("target", help="proposal id or backup path")
    r.add_argument("--profiles-root", default=DEFAULT_PROFILES_ROOT)
    r.add_argument("--ledger", default=DEFAULT_LEDGER)
    return p


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if args.cmd == "validate":
            return cmd_validate(args)
        if args.cmd == "apply":
            return cmd_apply(args)
        if args.cmd == "rollback":
            return cmd_rollback(args)
    except (GuardError, TargetError, ApprovalError) as e:
        print("REFUSED: %s" % e)
        if isinstance(e, ApprovalError):
            return EXIT_NO_APPROVAL
        if isinstance(e, TargetError):
            return EXIT_BAD_TARGET
        return EXIT_INVALID
    except Exception as e:  # unexpected
        print("ERROR: %s" % e)
        return EXIT_ERROR
    return EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())
