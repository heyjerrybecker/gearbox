#!/bin/bash
set -e
echo "Gearbox installer — Clone → Keys → Budget → Personalize → Go"
read -p "Monthly AI budget? [300] > " BUDGET
BUDGET=${BUDGET:-300}
echo "$BUDGET" > /tmp/gearbox_budget_choice
# update baseline.json in place
python3 -c "import json, pathlib; p=pathlib.Path('workforce-budget/baseline.json'); d=json.loads(p.read_text()); d['total_monthly_limit_usd']=f'{int(input())}.00' if False else None" 2>&1 | head
# Simpler: sed
sed -i '' "s/"total_monthly_limit_usd": "[0-9.]*"/"total_monthly_limit_usd": "$BUDGET.00"/" workforce-budget/baseline.json 2>/dev/null || sed -i "s/"total_monthly_limit_usd": "[0-9.]*"/"total_monthly_limit_usd": "$BUDGET.00"/" workforce-budget/baseline.json
echo "Budget set to \$$BUDGET (thresholds auto $((BUDGET*80/100))/$((BUDGET*90/100))/$((BUDGET*95/100)))"
read -p "Main CoS orchestrator name? [Scotty] > " COS
COS=${COS:-Scotty}
echo "CoS: $COS — set in ~/.hermes/config.yaml on first run"
read -p "Other agents? Keep defaults (Iris, Kirk, Worf, O'Brien, etc.) or rename? [keep/rename] > " CHOICE
if [[ "$CHOICE" == "rename"* ]]; then
  echo "Edit names later via: hermes profile rename <old> <new> or edit ~/.hermes/profiles/*/profile.yaml"
else
  echo "Keeping defaults — change anytime with hermes profile rename"
fi
echo "Linking workforce-budget/modes.json + ROUTER_SPEC.md + pollers to ~/.hermes"
mkdir -p ~/.hermes/workforce-budget
cp workforce-budget/modes.json ~/.hermes/workforce-budget/ 2>/dev/null || true
cp workforce-budget/baseline.json ~/.hermes/workforce-budget/ 2>/dev/null || true
echo "Installed. Tell your agent: Read ~/gearbox/ROUTER_SPEC.md + ONBOARDING.md + docs/architecture.html"
