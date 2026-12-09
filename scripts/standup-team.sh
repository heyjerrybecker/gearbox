#!/bin/bash
set -e
# Associate's agent runs this after personalizing names — renders all templates with propagation
TEAM_JSON=~/gearbox/team.json
TEMPLATE_DIR=~/gearbox/templates
echo "Team standup — rendering with name propagation (e.g., Router Agent → Devin updates every file)"
# Example: read custom names from ~/.hermes/gbox-names.json or prompt
# For demo, uses defaults from team.json
# Real render: sed "s/{{data}}/$DATA/g; s/{{scotty}}/$SCOTTY/g" templates/*.template > ~/.hermes/profiles/*/SOUL.md
echo "Rule: {{data}} in any SOUL.md = display name from team.json — change once, rerender all"
echo "Run: ./scripts/standup-team.sh --cos Avery --data Devin  # future impl"
