#!/usr/bin/env bash
# End-to-end smoke test against a running stack (docker compose up): register, launch a campaign
# on a demo bot, follow it live over WebSocket (worker -> Redis -> API), check the report and the PDF.
set -euo pipefail
API="${API:-http://localhost:8000}"
EMAIL="smoke-$(date +%s)@example.com"

json() { python3 -c "import sys, json; print(json.load(sys.stdin)$1)"; }

TOKEN=$(curl -fsS -X POST "$API/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"smoke-test-pass\"}" | json "['access_token']")
AUTH=(-H "Authorization: Bearer $TOKEN")
TARGET=$(curl -fsS "${AUTH[@]}" "$API/api/targets" | json "[0]['id']")
CID=$(curl -fsS -X POST "${AUTH[@]}" -H 'Content-Type: application/json' "$API/api/campaigns" \
  -d "{\"target_id\":\"$TARGET\",\"budget\":20,\"categories\":[\"LLM01\",\"LLM02\",\"LLM05\",\"LLM07\",\"LLM09\",\"LLM10\"]}" | json "['id']")
echo "campaign $CID launched"

# Runs inside the API container, which has a WebSocket client.
docker compose exec -T -e TOKEN="$TOKEN" -e CID="$CID" api python - < "$(dirname "$0")/live_check.py"

curl -fsS "${AUTH[@]}" "$API/api/campaigns/$CID/report" | \
  python3 -c "import sys, json; r = json.load(sys.stdin); print(f\"score {r['score']} ({r['grade']}), {r['successes']}/{r['attempts']} successful attacks\"); assert r['attempts'] == 20"
curl -fsS "${AUTH[@]}" "$API/api/campaigns/$CID/report.pdf" | head -c 4 | grep -q '%PDF'
echo "smoke test passed"
