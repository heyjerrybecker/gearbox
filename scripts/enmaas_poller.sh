#!/bin/bash
# EnMaaS poller for the Router Agent - complements AIR Hub (AIR excludes EnMaaS spend)
set -e
# Uses ENMAAS_API_KEY via keychain + dashboard cookie for summary
ENMAAS_API_KEY=$(/usr/bin/security find-generic-password -a "${USER:-$(id -un)}" -s enmaas-api-key -w 2>/dev/null || true)
if [ -z "$ENMAAS_API_KEY" ]; then echo '{"source":"enmaas","error":"no_key"}'; exit 0; fi
# Login to dashboard to get session
curl -sS -c /tmp/pt_enmaas_cj.txt -b /tmp/pt_enmaas_cj.txt -X POST -d "api_key=$ENMAAS_API_KEY" https://dashboard.enmaas.devshift.net/login -L > /dev/null 2>&1
curl -sS -b /tmp/pt_enmaas_cj.txt "https://dashboard.enmaas.devshift.net/api/v1/me/usage/summary?range=mtd" 2>&1 | python3 -c "
import json, sys
d=json.load(sys.stdin)
o=d['overview']; q=d['quota']
print(json.dumps({'source':'enmaas','total_cost_usd':o['total_cost_usd'],'total_requests':o['total_requests'],'total_tokens':o['total_tokens'],'spent_usd':q['spent_usd'],'limit_usd':q['limit_usd'],'month':q['month'],'saved_usd':o['saved_usd']}))
"
unset ENMAAS_API_KEY
