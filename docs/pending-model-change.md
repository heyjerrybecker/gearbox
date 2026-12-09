# Pending model change — schema and rules

Canonical schema: [`pending-model-change.schema.json`](./pending-model-change.schema.json)
(JSON Schema draft-07). Worked examples: [`examples/`](./examples/).

A *pending model change* is one proposed route swap for one teammate profile —
produced by the Router Agent (`data`) from the live catalog plus the measured model/LoE matrix,
and consumed by `scripts/apply_model_change.py`.

## Why this exists

The Router Agent selects model + LoE per task. Downgrades should not need a human in the loop;
anything that raises spend should. This file format is the boundary between those
two cases, so the rule has to be mechanical, not a judgement call at apply time.

## Required fields

| Field | Meaning |
|---|---|
| `schema_version` | Always `1`. |
| `agent` | Target profile id (`picard`, `obrien`, `worf`, `uhura`, `default`, `tribble`, `data`, `scotty-cto`). **Never the orchestrator.** |
| `current` | Route object: `provider`, `model`, optional `reasoning_effort`, optional `price_usd_per_mtok`. |
| `proposed` | Route object, same shape. |
| `direction` | `"up"` or `"down"`. See the rule below. |
| `task` | Task class or concrete job the change serves, e.g. `ops_summary`. |
| `reason` | At least 20 chars. Must cite evidence — a measured bench row, a failure cause, a capability gap. Not branding. |
| `est_cost_delta_usd` | `{ per_task, basis }`. Negative means cheaper. |
| `created_at` | ISO8601 UTC. |

Optional: `id`, `requested_by`, `status`, `approval`, `rollback`, `evidence`.

## The `direction` rule — no loopholes

`direction: "down"` is permitted **only** when the proposed route is provably
cheaper on **both** input and output list price, using a `basis` that is not
`unknown`. Everything else is `"up"`.

There is deliberately **no `"lateral"` value.** A same-price switch to a
different provider is an approval event, not a free action — otherwise "swap to
a provider I control, same headline price" becomes a silent escalation path.
If the delta cannot be proven, the change is `up`.

Consequences enforced by the schema:

- `direction: "up"` **must** carry an `approval` object, or the proposal is invalid.
- `basis: "unknown"` **must** have `per_task: 0` — an unpriced comparison may not
  carry an invented number.

## The `scotty` guard

Scotty Orchestrator is pinned to `rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4`
via `enmaas-chat` by Jerry's explicit rule, revisable only by Jerry. The schema
rejects `agent` values `scotty`, `pike`, `scotty-orchestrator`, and `orchestrator`
(the default display name in `team.json` is Scotty, and renames like `pike` stay
in the alias list — rejecting only the literal string `scotty` would leave a
trivial bypass).

This is a schema-level rejection, and `apply_model_change.py` must **also** refuse
independently. Defence in depth: a caller that never validates the schema must
still be unable to target the orchestrator.

## Approval is not authentication

`approval.approved_by` is a **claim, not proof**. The applier verifies that the
field says `jerry`; it cannot verify that Jerry said it. Concretely, any of these
satisfies the up-change gate:

- a proposal that carries its own `approval` object (the author self-certifies);
- an `--approval FILE` containing `{"approved_by": "jerry", ...}`, written by
  anyone with write access to that path.

Raised by Worf as F-1 during the M2.4 review, severity HIGH, accepted rather than
fixed because the plan specifies no authentication mechanism and the mechanism
matches the stated design. Recorded here so nobody later reads "requires Jerry's
approval" as an enforced authorisation.

**What the gate does buy:** it makes an up-change deliberate. An accidental or
careless up-change fails without a second, explicit artifact. That is real value
and it is the whole of the value.

**What it does not buy:** protection from the proposal author. The Router Agent writes the
proposal, so the Router Agent can write the approval field. The control that actually holds is
that applied changes are logged to the JSONL ledger and roll back byte-identically
— detection and reversal, not prevention.

**To make it mean something stronger**, the approval artifact needs something the Router Agent
cannot forge: a signature Jerry produces, a file outside Router Agent's write reach, or a
human-run step with its own credentials. That is future work and needs Jerry's
decision, not a code change filed quietly.

## Cost basis — say what you know

| `basis` | Means | Trust it for |
|---|---|---|
| `measured` | Ran on our harness (MLflow `hermes-budget-trends`) | Real cost per successful task |
| `list_price` | Published per-1M-token price | Relative tiers, not invoices |
| `estimated` | Derived from the above by arithmetic | Rough ordering only |
| `unknown` | At least one side unpriced | Nothing. Approval mandatory, delta 0. |

EnMaaS billing is not the public list price. A `list_price` basis is a cost
*signal*; it is not what Red Hat invoices.

## Lifecycle

```
draft ──> pending_approval ──> approved ──> applied ──> rolled_back
                   │
                   └──> rejected
```

`down` changes may go `draft -> applied` directly. `up` changes may not skip
`approved`, and `approval.approved_by` must be `jerry`.

## Rollback

Every applied change records `rollback.config_backup_path`, an absolute path to a
byte-exact copy of the target's `config.yaml` taken **before** the edit. Acceptance
for `apply_model_change.py` requires that restoring from it reproduces the original
file byte-for-byte (not merely "a valid config").

## Worked example — a down-change, no approval needed

```json
{
  "schema_version": 1,
  "agent": "picard",
  "current": {
    "provider": "enmaas-responses",
    "model": "gpt-6.1-sol",
    "reasoning_effort": "medium",
    "price_usd_per_mtok": { "in": 2.0, "out": 10.0 }
  },
  "proposed": {
    "provider": "enmaas-responses",
    "model": "gpt-6-luna",
    "reasoning_effort": "low",
    "price_usd_per_mtok": { "in": 0.1, "out": 0.5 }
  },
  "direction": "down",
  "task": "pm_triage",
  "reason": "gpt-6-luna is the cheapest credible tier on the live catalog ($0.10/$0.50 list) and a matrix alternate for pm_triage/ops_summary; 20x cheaper than Sol on input, 20x on output at list price.",
  "est_cost_delta_usd": { "per_task": -0.038, "basis": "list_price" },
  "created_at": "2026-12-02T19:40:00Z"
}
```

## Worked example — an up-change, approval mandatory

Note the `approval` object and that the schema rejects this file without it.
