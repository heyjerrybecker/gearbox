#!/bin/bash
#
# Gearbox installer — step 3 of the 3-step onboarding (see ONBOARDING.md):
#   1. clone
#   2. one key: EnMaaS only (AIR is fetched on cron — no key needed here)
#   3. run this script
#
# Exactly ONE prompt: "Main Orchestrator name? [Scotty]"
# Budget defaults to $300 — override with: ./scripts/install.sh --budget 450
# Rename any agent later: hermes profile rename <old> <new>
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

usage() {
  echo "usage: ./scripts/install.sh [--budget 450]"
  exit 1
}

# --- Budget: $300 default, --budget N override --------------------------------
BUDGET=300
while [[ $# -gt 0 ]]; do
  case "$1" in
    --budget)
      [[ $# -ge 2 && "$2" =~ ^[0-9]+([.][0-9]+)?$ ]] || usage
      BUDGET="$2"
      shift 2
      ;;
    *)
      usage
      ;;
  esac
done

python3 - "$BUDGET" <<'PY'
import json, pathlib, sys

budget = float(sys.argv[1])
if budget <= 0:
    sys.exit("budget must be > 0")

p = pathlib.Path("workforce-budget/baseline.json")
d = json.loads(p.read_text())
d["total_monthly_limit_usd"] = f"{budget:.2f}"
p.write_text(json.dumps(d, indent=2) + "\n")

t80, t90, t95 = (budget * f for f in (0.80, 0.90, 0.95))
print(f"Budget: ${budget:g}/mo (thresholds ${t80:g}/${t90:g}/${t95:g} at 80/90/95%)")
PY

# --- Key check: EnMaaS only ----------------------------------------------------
# AIR needs no key at install — the budget poller cron fetches AIR spend.
if ! security find-generic-password -s enmaas-api-key -a "${USER:-$(id -un)}" -w >/dev/null 2>&1; then
  echo "! enmaas-api-key not found in keychain. Add it (never paste keys in chat):"
  echo "    security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY"
fi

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
p.write_text(json.dumps(d, indent=2) + "\n")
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
