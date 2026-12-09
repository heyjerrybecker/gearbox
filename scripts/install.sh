#!/bin/bash
#
# Gearbox installer — step 3 of the 3-step onboarding (see ONBOARDING.md):
#   1. clone
#   2. register with EnMaaS + one key: EnMaaS only (AIR is fetched on cron)
#   3. run this script
#
# Exactly ONE prompt: "Main Orchestrator name? [Scotty]"
# Budget defaults to $300 — override with: ./scripts/install.sh --budget 450
# Rename any agent later: hermes profile rename <old> <new>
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
  echo "usage: ./scripts/install.sh [--budget 450] [--skip-registration-gate]"
  exit 1
}

# --- Args ----------------------------------------------------------------------
BUDGET=300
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
      shift
      ;;
    *)
      usage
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

# Everyone else keeps the skill defaults from team.json (profile IDs unchanged).
python3 - "$ORCH" <<'PY'
import json, pathlib, sys

orch = sys.argv[1].strip() or "Scotty"
p = pathlib.Path("team.json")
d = json.loads(p.read_text())
d["defaults"]["scotty"]["display"] = orch
p.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
PY

echo "Team: $ORCH (Main Orchestrator) + skill defaults:"
echo "  Router Agent · Tribble Bot Spawner · Iris CXO · Scotty-CTO ·"
echo "  Kirk PM (Product+Project) · Worf Security · O'Brien Ops · Uhura Comms"
echo "Rename any agent later: hermes profile rename <old> <new>"

# --- Link runtime files + pollers into ~/.hermes -------------------------------
mkdir -p ~/.hermes/workforce-budget
cp workforce-budget/modes.json workforce-budget/baseline.json ~/.hermes/workforce-budget/
cp scripts/budget_poller_cron.sh scripts/enmaas_poller.sh scripts/store_air_token.sh \
  ~/.hermes/workforce-budget/

echo "Pollers linked. Add the budget poller to cron (12m) for AIR + EnMaaS meters:"
echo "    */12 * * * * ~/.hermes/workforce-budget/budget_poller_cron.sh >> ~/.hermes/workforce-budget/poller.log 2>&1"

echo "Installed. Tell your agent: Read ~/gearbox/ONBOARDING.md + ROUTER_SPEC.md + docs/architecture.html"
echo "Not on Hermes Agent? hosts/README.md is the cross-platform path (MCP core + CLI)."
