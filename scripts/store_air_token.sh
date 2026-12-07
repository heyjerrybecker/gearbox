#!/bin/bash
# Store AIR Hub JWT in macOS keychain without echoing it - run this in Terminal
# Only needed if your AIR hub requires a token (never at install - the poller
# cron fetches AIR spend; add this later if it reports no_token).
# Usage: ./store_air_token.sh  (then paste token when prompted - it won't echo)
set -e
echo "Paste your AIR Hub JWT from /api/v1/me/token (Ctrl+C to cancel):"
read -s TOKEN
security delete-generic-password -s air-hub-token -a air-api 2>/dev/null || true
security add-generic-password -s air-hub-token -a air-api -w "$TOKEN"
# Verify stored (without printing)
security find-generic-password -s air-hub-token -a air-api -w > /dev/null && echo "✓ Token stored in keychain (air-hub-token/air-api)"
unset TOKEN
echo "Next: poller will use 'security find-generic-password -s air-hub-token -a air-api -w' at runtime"
