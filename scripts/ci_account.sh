#!/usr/bin/env bash
# Create a throwaway account and an API key on a local stack, and print the key as a GitHub Actions output.
set -euo pipefail
API="${API:-http://localhost:8000}"
json() { python3 -c "import sys, json; print(json.load(sys.stdin)$1)"; }
post() { curl -fsS -X POST "$API$1" -H 'Content-Type: application/json' -d "$2" "${@:3}"; }
TOKEN=$(post /api/auth/register "{\"email\":\"ci-$(date +%s)@example.com\",\"password\":\"$(openssl rand -hex 12)\"}" | json "['access_token']")
KEY=$(post /api/orgs/current/keys '{"name":"CI","expires_in_days":1}' -H "Authorization: Bearer $TOKEN" | json "['key']")
echo "::add-mask::$KEY" >&2
echo "api-key=$KEY"
