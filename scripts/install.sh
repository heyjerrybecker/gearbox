#!/bin/bash
#
# Gearbox Magic Onboarding installer — "Wow! That was easy!"
#
#   1. clone (done — you're reading this from the repo)
#   2. register with EnMaaS + one key: EnMaaS only (AIR is fetched on cron)
#   3. run this script
#
# Exactly ONE prompt: "Main Orchestrator name? [Scotty]"
# Everything else happens automatically (see src/onboarding.js):
#   - your harness is auto-detected (Hermes / Claude Code / Pi / Codex /
#     ChatGPT desktop / OpenCode / Goose) — it only asks if ambiguous
#   - the Orchestrator creates the Bot Spawner, the Spawner provisions the
#     whole team with directions + workflow protocol + learning loop
#   - model availability × industry benchmarks → Router reference table
#   - personal skills library review → skills activation map
#   - end-to-end self-test, then the "You're live!" summary
#
# Budget defaults to $300 — override with: ./scripts/install.sh --budget 450
# Rename any agent later: hermes profile rename <old> <new>
#
# Context Engine linking (opt-in): ./scripts/install.sh --with-context
#   Detects Context Engine at ~/.context-engine (mcp_server.py + config.yaml).
#   Present  → the context-engine MCP server is auto-wired into every Hermes
#              fleet profile config — no manual step. Other harnesses get the
#              exact wiring written into their staged fleet pack.
#   Missing  → prints the one-liner (clone heyjerrybecker/context-engine +
#              python3 setup.py); in a terminal it asks and runs it on consent.
#   Repos stay separate — Gearbox detects and links CE, it never owns it.
#
# EnMaaS REGISTRATION GATE (Jerry, 2026-12-09): Gearbox does not activate for
# an Associate who is not registered with EnMaaS. We detect the locally
# verifiable signal (ENMAAS_API_KEY/ENMAAS_KEY in env, or the macOS keychain
# item). If it is absent we surface the registration destination and stop —
# nothing is written. Escape hatch for CI/sandboxes: --skip-registration-gate.
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

usage() {
  echo "usage: ./scripts/install.sh [--budget 450] [--with-context] [--skip-registration-gate] [extra onboarding flags]"
  exit 1
}

# --- Args ----------------------------------------------------------------------
BUDGET=300
EXTRA=()
SKIP_GATE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --budget)
      [[ $# -ge 2 && "$2" =~ ^[0-9]+([.][0-9]+)?$ ]] || usage
      BUDGET="$2"
      shift 2
      ;;
    --skip-registration-gate)
      SKIP_GATE=1
      EXTRA+=("--skip-registration-gate")
      shift
      ;;
    --with-context)
      EXTRA+=("--with-context")
      shift
      ;;
    --orch)
      # the prompt owns the orchestrator choice; pre-passed --orch is dropped
      shift
      [[ $# -gt 0 && "$1" != -* ]] && shift
      ;;
    -y|--yes|--json|--offline|--harness|--fleet-root|--budget-dir|--team-file|--refresh-souls)
      EXTRA+=("$1")
      shift
      ;;
    *)
      EXTRA+=("$1")
      shift
      ;;
  esac
done

# --- EnMaaS registration gate (BEFORE any write — activation is blocked) --------
# Presence-only check: the key value is never read, echoed, or logged.
registered=0
if [[ -n "${ENMAAS_API_KEY:-}" || -n "${ENMAAS_KEY:-}" ]]; then
  registered=1
elif security find-generic-password -s enmaas-api-key -a "${USER:-$(id -un)}" >/dev/null 2>&1; then
  registered=1
fi

if [[ "$registered" -ne 1 && "$SKIP_GATE" -ne 1 ]]; then
  echo "!"
  echo "! EnMaaS registration not detected — Gearbox will not activate yet."
  echo "!"
  echo "!   1. Register with EnMaaS (Atlas onboarding flow, corporate VPN):"
  echo "!        https://harness-configs-b6ab21.pages.redhat.com/"
  echo "!      That page also carries tested client configs for Claude Code, Pi,"
  echo "!      Codex, ChatGPT desktop, OpenCode, and Goose."
  echo "!   2. Store the key it issues (never paste keys in chat):"
  echo "!        security add-generic-password -s enmaas-api-key -a ${USER:-$(id -un)} -w YOUR_ENMAAS_KEY"
  echo "!   3. Re-run: ./scripts/install.sh"
  echo "!"
  echo "! CI/sandbox only: ./scripts/install.sh --skip-registration-gate"
  exit 1
fi

# --- Budget: $300 default, --budget N override ---------------------------------
python3 - "$BUDGET" <<'PY'
import json, pathlib, sys

budget = float(sys.argv[1])
if budget <= 0:
    sys.exit("budget must be > 0")

p = pathlib.Path("workforce-budget/baseline.json")
d = json.loads(p.read_text())
d["total_monthly_limit_usd"] = f"{budget:.2f}"
# ensure_ascii=False keeps the file byte-stable across re-runs (em-dashes etc.
# stay as-is instead of being re-escaped), so install is idempotent.
p.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")

t80, t90, t95 = (budget * f for f in (0.80, 0.90, 0.95))
print(f"Budget: ${budget:g}/mo (thresholds ${t80:g}/${t90:g}/${t95:g} at 80/90/95%)")
PY

# --- One prompt: Main Orchestrator name ----------------------------------------
read -r -p "Main Orchestrator name? [Scotty] > " ORCH || true
ORCH=${ORCH:-Scotty}

# --- Link runtime files + pollers into ~/.hermes -------------------------------
mkdir -p ~/.hermes/workforce-budget
cp workforce-budget/modes.json workforce-budget/baseline.json ~/.hermes/workforce-budget/
cp scripts/budget_poller_cron.sh scripts/enmaas_poller.sh scripts/store_air_token.sh \
  ~/.hermes/workforce-budget/

echo "Pollers linked. Add the budget poller to cron (12m) for AIR + EnMaaS meters:"
echo "    */12 * * * * ~/.hermes/workforce-budget/budget_poller_cron.sh >> ~/.hermes/workforce-budget/poller.log 2>&1"
echo

# --- Magic: everything else is automatic (Node engine) --------------------------
command -v node >/dev/null 2>&1 || {
  echo "!" >&2
  echo "! Node.js (>= 18) is required for the magic onboarding." >&2
  echo "! Install it (https://nodejs.org) and re-run: ./scripts/install.sh" >&2
  echo "! The fleet name is saved; team files link fine without Node." >&2
  exit 1
}
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)' || {
  echo "! Node >= 18 required (found $(node --version))" >&2
  exit 1
}

node src/onboarding.js --orch "$ORCH" "${EXTRA[@]+"${EXTRA[@]}"}"

