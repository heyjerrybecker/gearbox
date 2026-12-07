#!/usr/bin/env python3
"""draft_approval_card.py — render a pending-model-change proposal into a
reviewable markdown card plus the proposal JSON, and produce the approval
artifact that scripts/apply_model_change.py consumes.

CLI:
    draft_approval_card.py create  <proposal.json> [--cards-dir DIR] [--catalog PATH]
    draft_approval_card.py approve <proposal.json> --by jerry [--at ISO8601] [--cards-dir DIR]

Exit codes (aligned with apply_model_change.py where the meanings overlap):
    0  success
    1  unexpected error
    2  invalid proposal (schema / catalog sanity / cost-delta check)
    4  orchestrator target refused (independent of the schema)

This tool only ever writes inside the cards directory (default
docs/review-cards/). It never touches the ledger, profiles, or
~/.hermes/workforce-budget/.
"""

import argparse
import copy
import json
import os
import sys
import tempfile
from datetime import datetime, timezone

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA_PATH = os.path.join(REPO_ROOT, "docs", "pending-model-change.schema.json")
RULES_DOC = "docs/pending-model-change.md"
DEFAULT_CARDS_DIR = os.path.join(REPO_ROOT, "docs", "review-cards")
DEFAULT_CATALOG = os.path.expanduser(
    "~/.hermes/workforce-budget/live-catalog.json"
)

# Mirrors apply_model_change.py's guard and docs/pending-model-change.md
# 'The scotty guard'. Defence in depth: checked here even though the schema
# also rejects these aliases.
ORCHESTRATOR_ALIASES = {"scotty", "pike", "scotty-orchestrator", "orchestrator"}

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_INVALID = 2
EXIT_BAD_TARGET = 4

BASIS_MEANINGS = {
    "measured": "ran on our harness (MLflow hermes-budget-trends); real cost per successful task",
    "list_price": "published per-1M-token price; relative tiers, not invoices",
    "estimated": "derived from the above by arithmetic; rough ordering only",
    "unknown": "at least one side unpriced; trust it for nothing, delta must be 0, approval mandatory",
}

SCOTTY_NOTE = (
    "Note from scotty (#3): the orchestrator profile (scotty / Pike) is never a "
    "target of these cards. It is pinned by Jerry's explicit rule and any change "
    "to it is Jerry's decision, made by Jerry, outside this pipeline."
)

ORCHESTRATOR_REMINDER = (
    "Security note: the orchestrator (scotty, shown as Pike in team.json — also "
    "pike / scotty-orchestrator / orchestrator) is pinned to "
    "rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4 via enmaas-chat by Jerry's "
    "explicit rule and is never a valid target for a model change. See the "
    "'scotty guard' section of %s." % RULES_DOC
)


def eprint(*a):
    print(*a, file=sys.stderr)


def load_json(path):
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def validate_proposal(proposal, *, draft_without_approval=False):
    """Validate against the draft-07 schema. Returns list of error strings."""
    import jsonschema

    schema = load_json(SCHEMA_PATH)
    validator = jsonschema.Draft7Validator(schema)
    errs = list(validator.iter_errors(proposal))
    if draft_without_approval:
        errs = [e for e in errs if "'approval' is a required property" not in e.message]
    return sorted(
        "%s: %s" % ("/".join(str(p) for p in e.absolute_path) or "<root>", e.message)
        for e in errs
    )


def orchestrator_guard(proposal):
    """Independent of the schema: refuse orchestrator targets."""
    agent = proposal.get("agent")
    if isinstance(agent, str) and agent.lower() in ORCHESTRATOR_ALIASES:
        return (
            "agent %r is the orchestrator (reserved aliases: %s); the orchestrator "
            "route is pinned by Jerry and is never a target. Refused independently "
            "of the schema."
            % (agent, ", ".join(sorted(ORCHESTRATOR_ALIASES)))
        )
    return None


def resolve_prices(proposal, catalog):
    """Resolve current/proposed model prices from the live catalog.

    Returns (current_price, proposed_price, catalog_generated_at, warnings)
    where each price is {"in": float|None, "out": float|None} or None when the
    model is absent from the catalog.
    """
    warnings = []
    models = catalog.get("models", {}) if isinstance(catalog, dict) else {}
    prices = {}
    for side in ("current", "proposed"):
        route = proposal.get(side, {})
        model = route.get("model")
        entry = models.get(model) if model else None
        if entry is None:
            warnings.append(
                "%s model %r not found in live catalog; price unresolved"
                % (side, model)
            )
            prices[side] = None
            continue
        p = entry.get("price_usd_per_mtok") or {}
        prices[side] = {"in": p.get("in"), "out": p.get("out")}
        declared = route.get("price_usd_per_mtok") or {}
        for tok in ("in", "out"):
            d = declared.get(tok)
            c = p.get(tok)
            if d is not None and c is not None and abs(float(d) - float(c)) > 1e-9:
                warnings.append(
                    "%s model %r declares %s price $%s but live catalog says $%s "
                    "(catalog basis: %s)"
                    % (side, model, tok, d, c, entry.get("price_basis"))
                )
    return prices["current"], prices["proposed"], catalog.get("generated_at"), warnings


def catalog_sanity(proposal, catalog):
    """Cheap sanity checks against the live catalog. Returns list of issues."""
    issues = []
    models = catalog.get("models", {})
    for side in ("current", "proposed"):
        model = proposal.get(side, {}).get("model")
        if model and model not in models:
            issues.append(
                "%s model %r is not in the live catalog" % (side, model)
            )
    return issues


def check_cost_delta(proposal, cur_price, prop_price):
    """Warn when est_cost_delta_usd disagrees with catalog list-price math.

    Costs on these routes are roughly $0.22–$0.30 / $0.66–1.20 per 1M
    (DeepSeek-Flash) vs $1.20 / $4.00 (glm-5-3) vs $2 / $10 (sol, sonnet-5-5).
    Arithmetic on list prices is a signal, not billing. Returns list of
    warning strings (never a refusal — only the schema refuses).
    """
    warnings = []
    delta = proposal.get("est_cost_delta_usd") or {}
    per_task = delta.get("per_task")
    if per_task is None or cur_price is None or prop_price is None:
        return warnings
    if cur_price.get("in") is None or prop_price.get("in") is None:
        return warnings
    # 10K in / 2K out convention used by the reference proposals.
    computed = (
        (prop_price["in"] - cur_price["in"]) * 10.0
        + (prop_price["out"] - cur_price["out"]) * 2.0
    ) / 1000.0
    if abs(computed - float(per_task)) > 0.005 + 0.25 * abs(computed):
        warnings.append(
            "est_cost_delta_usd.per_task (%s) disagrees with catalog list-price "
            "arithmetic (~%.4f USD per task at 10K in / 2K out). List-price math "
            "is a signal, not billing — check the basis before approving."
            % (per_task, computed)
        )
    return warnings


def proposal_id(proposal):
    pid = proposal.get("id")
    if pid:
        return pid
    # Deterministic fallback so create is idempotent on id-less proposals.
    import hashlib

    payload = json.dumps(proposal, sort_keys=True).encode("utf-8")
    return "draft-" + hashlib.sha256(payload).hexdigest()[:12]


def fmt_price(price):
    if price is None:
        return "*(unresolved in catalog)*"
    def one(v):
        return "unpriced" if v is None else "$%.4g / 1M" % v
    return "%s in, %s out" % (one(price.get("in")), one(price.get("out")))


def render_card(proposal, pid, cur_price, prop_price, catalog_generated_at,
                warnings, validation_status, approval_path, cards_dir):
    cur = proposal["current"]
    prop = proposal["proposed"]
    delta = proposal["est_cost_delta_usd"]
    basis = delta.get("basis", "unknown")
    basis_meaning = BASIS_MEANINGS.get(basis, "unrecognised basis")

    def row(side, route, price):
        re_ = route.get("reasoning_effort")
        return (
            "| %s | %s | %s | %s | %s |"
            % (
                side,
                route.get("provider", "*(missing)*"),
                route.get("model", "*(missing)*"),
                re_ if re_ is not None else "*(none)*",
                fmt_price(price),
            )
        )

    lines = []
    a = lines.append
    a("# Proposed model change: %s (%s -> %s)"
      % (proposal.get("agent", "?"), cur.get("model", "?"), prop.get("model", "?")))
    a("")
    a("## Current vs proposed")
    a("")
    a("| side | provider | model | reasoning_effort | price (live catalog `%s`) |"
      % (catalog_generated_at or "n/a"))
    a("|---|---|---|---|---|")
    a(row("current", cur, cur_price))
    a(row("proposed", prop, prop_price))
    a("")
    a("Price basis: live-catalog.json list-price reference. EnMaaS billing is not "
      "the public list price — these are tier signals, not invoice figures.")
    a("")
    a("## Direction, task, reason")
    a("")
    a("- **Direction:** %s" % proposal.get("direction"))
    a("- **Task:** %s" % proposal.get("task"))
    a("- **Reason (verbatim from proposal):** %s" % proposal.get("reason"))
    a("")
    a("## Est. cost delta")
    a("")
    a("- **per_task:** %s USD (negative = cheaper)" % delta.get("per_task"))
    a("- **basis:** %s" % basis)
    a("- **What `%s` means:** %s." % (basis, basis_meaning))
    if delta.get("note"):
        a("- **proposal note:** %s" % delta["note"])
    for w in warnings:
        a("- **warning:** %s" % w)
    a("")
    a("Arithmetic is not billing: list-price math (10K in / 2K out) is a sanity "
      "check on the declared delta, not an invoice prediction.")
    a("")
    a("## Approval gate")
    a("")
    if proposal.get("direction") == "up":
        a("Direction: up — needs Jerry approval before apply. Approval lives in "
          "`%s`; an up-change without it cannot be applied (exit 3). This check "
          "is a string match on approved_by, not proof that Jerry approved — "
          "per %s, 'Approval is not authentication': approved_by is a claim, not "
          "proof. What the gate buys is deliberateness (an accidental up-change "
          "fails without a second explicit artifact), not protection from the "
          "proposal author."
          % (os.path.basename(approval_path), RULES_DOC))
    else:
        a("Direction: down — no approval required before apply (down-changes may "
          "go draft -> applied directly, per %s). An up-change would need "
          "`%s` with approved_by 'jerry'; the applier's approval check is a "
          "string match on approved_by, not proof that Jerry approved — see "
          "'Approval is not authentication' in %s."
          % (RULES_DOC, os.path.basename(approval_path), RULES_DOC))
    a("")
    a("## Instructions")
    a("")
    a("**How Jerry approves:** create `%s` containing at minimum "
      "`{\"approved_by\": \"jerry\", \"approved_at\": \"<ISO8601 UTC>\"}` "
      "(a `note` is welcome), or run "
      "`python3 scripts/draft_approval_card.py approve <proposal.json> --by jerry`. "
      "Approval is a claim recorded in a file, not authentication — anyone with "
      "write access to that path could write it. The controls that actually hold "
      "are the JSONL ledger and byte-exact rollback."
      % os.path.basename(approval_path))
    a("")
    a("**How scotty applies:** "
      "`python3 scripts/apply_model_change.py apply %s.json --approval %s "
      "[--profiles-root DIR] [--ledger PATH]` (or `--dry-run` first; "
      "`validate %s.json` to re-check)." % (pid, os.path.basename(approval_path), pid))
    a("")
    a("**Rollback path:** apply records `rollback.config_backup_path`, an absolute "
      "path to a byte-exact copy of the target's config.yaml taken before the "
      "edit. `python3 scripts/apply_model_change.py rollback %s` restores it "
      "byte-for-byte." % pid)
    a("")
    a("## " + ORCHESTRATOR_REMINDER.split(":", 1)[0].strip())
    a("")
    a(ORCHESTRATOR_REMINDER.split(":", 1)[1].strip())
    a("")
    a("---")
    a("")
    a("- proposal id: `%s`" % pid)
    a("- created_at: %s" % proposal.get("created_at"))
    a("- validation: **%s** (schema draft-07 + live-catalog sanity check)" % validation_status)
    if warnings:
        a("- warnings: %s" % "; ".join(warnings))
    a("- " + SCOTTY_NOTE)
    a("")
    return "\n".join(lines)


def cmd_create(args):
    try:
        proposal = load_json(args.proposal)
    except (OSError, ValueError) as e:
        eprint("ERROR: cannot read proposal %s: %s" % (args.proposal, e))
        return EXIT_INVALID
    if not isinstance(proposal, dict):
        eprint("ERROR: proposal is not a JSON object")
        return EXIT_INVALID

    guard = orchestrator_guard(proposal)
    if guard:
        eprint("REFUSED: %s" % guard)
        return EXIT_BAD_TARGET

    errors = validate_proposal(proposal, draft_without_approval=True)
    if errors:
        eprint("REFUSED: proposal is invalid against %s:" % SCHEMA_PATH)
        for e in errors:
            eprint("  - %s" % e)
        return EXIT_INVALID

    if args.catalog:
        catalog = load_json(args.catalog)
    else:
        catalog = load_json(DEFAULT_CATALOG)

    cur_price, prop_price, generated_at, warnings = resolve_prices(proposal, catalog)
    warnings = list(warnings) + check_cost_delta(proposal, cur_price, prop_price)
    sanity_issues = catalog_sanity(proposal, catalog)
    if sanity_issues:
        eprint("ERROR: live-catalog sanity check failed:")
        for i in sanity_issues:
            eprint("  - %s" % i)
        return EXIT_INVALID

    validation_status = "pass" if not warnings else "pass (with warnings)"

    pid = proposal_id(proposal)
    cards_dir = args.cards_dir or DEFAULT_CARDS_DIR
    os.makedirs(cards_dir, exist_ok=True)

    card_path = os.path.join(cards_dir, "%s.md" % pid)
    json_path = os.path.join(cards_dir, "%s.json" % pid)
    approval_path = os.path.join(cards_dir, "%s.approval.json" % pid)

    card = render_card(proposal, pid, cur_price, prop_price, generated_at,
                       warnings, validation_status, approval_path, cards_dir)

    # Public template: 0644. Never log key material; we only write the
    # proposal itself, which contains none by schema.
    for path, data in ((card_path, card + "\n"), (json_path, None)):
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(data if data is not None else
                     json.dumps(proposal, indent=2, sort_keys=False) + "\n")
        os.chmod(path, 0o644)

    print("card:     %s" % card_path)
    print("proposal: %s" % json_path)
    print("approval: %s (create with `approve` once Jerry signs off)" % approval_path)
    print("validation: %s" % validation_status)
    for w in warnings:
        print("warning: %s" % w)
    return EXIT_OK


def cmd_approve(args):
    try:
        proposal = load_json(args.proposal)
    except (OSError, ValueError) as e:
        eprint("ERROR: cannot read proposal %s: %s" % (args.proposal, e))
        return EXIT_INVALID
    if not isinstance(proposal, dict):
        eprint("ERROR: proposal is not a JSON object")
        return EXIT_INVALID

    # Refuse a scotty target independently of the schema.
    guard = orchestrator_guard(proposal)
    if guard:
        eprint("REFUSED: %s" % guard)
        return EXIT_BAD_TARGET

    if args.by != "jerry":
        eprint("REFUSED: the only recognised human approver is 'jerry' "
               "(got %r); see %s" % (args.by, RULES_DOC))
        return EXIT_INVALID

    errors = validate_proposal(proposal, draft_without_approval=True)
    if errors:
        eprint("REFUSED: proposal is invalid against %s:" % SCHEMA_PATH)
        for e in errors:
            eprint("  - %s" % e)
        return EXIT_INVALID

    approved_at = args.at or datetime.now(timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")
    approval = {
        "approved_by": "jerry",
        "approved_at": approved_at,
        "note": ("Created by draft_approval_card.py approve; approval is a "
                 "recorded claim, not authentication — see %s."
                 % RULES_DOC),
    }

    pid = proposal_id(proposal)
    cards_dir = args.cards_dir or DEFAULT_CARDS_DIR
    os.makedirs(cards_dir, exist_ok=True)
    approval_path = os.path.join(cards_dir, "%s.approval.json" % pid)

    # Sensitive-ish artifact: mode 0600, written via a private temp file then
    # atomically renamed so no 0644 intermediate ever exists.
    fd, tmp = tempfile.mkstemp(dir=cards_dir, prefix=".approval-", text=True)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(approval, fh, indent=2)
            fh.write("\n")
        os.chmod(tmp, 0o600)
        os.replace(tmp, approval_path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise

    print("approval: %s (mode 0600)" % approval_path)
    print("approved_by: jerry  approved_at: %s" % approved_at)
    return EXIT_OK


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Draft approval cards for pending model changes.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_create = sub.add_parser("create", help="render a review card from a proposal")
    p_create.add_argument("proposal")
    p_create.add_argument("--cards-dir", default=None)
    p_create.add_argument("--catalog", default=None)

    p_approve = sub.add_parser("approve", help="write the approval JSON")
    p_approve.add_argument("proposal")
    p_approve.add_argument("--by", required=True,
                           help="human approver; only 'jerry' is recognised")
    p_approve.add_argument("--at", default=None, help="ISO8601 UTC timestamp")
    p_approve.add_argument("--cards-dir", default=None)

    args = parser.parse_args(argv)
    try:
        if args.cmd == "create":
            return cmd_create(args)
        return cmd_approve(args)
    except Exception as e:  # noqa: BLE001
        eprint("ERROR: %s" % e)
        return EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())
