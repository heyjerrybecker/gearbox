#!/bin/bash
# #2 Continuous Improvement - AIR Hub poller (12m) - NEVER logs Bearer value
# Reads gitlab.cee + linear via MCP are separate; this handles AIR spend only
set -e
TOKEN=$(security find-generic-password -s air-hub-token -a air-api -w 2>/dev/null || true)
if [ -z "$TOKEN" ]; then
  echo '{"source":"air_hub","status":"no_token","at":"'$(date -u +%Y-%m-%dT%H:%M:%SZ)'","msg":"Run store_air_token.sh after /auth/login - token expired after 15m"}'
  exit 0
fi
# Fetch budget - only mtd_spend/today spend are needed for #2 mode logic
RESP=$(curl -sS --max-time 10 -H "Authorization: Bearer $TOKEN" https://air-hub-733987688013.us-east4.run.app/api/v1/ai/budget 2>&1)
unset TOKEN
# Sanitize - only keep numeric spend, drop cost_center PII
echo "$RESP" | python3 -c "
import json, sys
try:
  d=json.loads(sys.stdin.read())
  data=d.get('data',{})
  print(json.dumps({'source':'air_hub','at':data.get('generated_at') or '', 'mtd_spend':data.get('mtd_spend'),'today_spend':data.get('today_spend'),'days_left':data.get('days_left'),'mtd_target':data.get('mtd_target')}))
except Exception as e:
  print(json.dumps({'source':'air_hub','error':'parse_failed','raw_snippet': sys.stdin.read()[:200]}))
"
echo "---ENMAAS---"
~/.hermes/profiles/scotty/scripts/enmaas_poller.sh
