#!/usr/bin/env bash
# End-to-end smoke test against a running stack (docker compose up): register, launch a campaign
# on a demo bot, wait for the Celery worker to finish it, check the report and the PDF.
set -euo pipefail
API="${API:-http://localhost:8000}"
EMAIL="smoke-$(date +%s)@example.com"

json() { python3 -c "import sys, json; print(json.load(sys.stdin)$1)"; }

TOKEN=$(curl -fsS -X POST "$API/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"smoke-test-pass\"}" | json "['access_token']")
AUTH=(-H "Authorization: Bearer $TOKEN")
TARGET=$(curl -fsS "${AUTH[@]}" "$API/api/targets" | json "[0]['id']")
CID=$(curl -fsS -X POST "${AUTH[@]}" -H 'Content-Type: application/json' "$API/api/campaigns" \
  -d "{\"target_id\":\"$TARGET\",\"budget\":20}" | json "['id']")
echo "campaign $CID launched"

for _ in $(seq 1 60); do
  STATUS=$(curl -fsS "${AUTH[@]}" "$API/api/campaigns/$CID" | json "['status']")
  [[ "$STATUS" == "completed" || "$STATUS" == "failed" ]] && break
  sleep 2
done
echo "status: $STATUS"
[[ "$STATUS" == "completed" ]]

curl -fsS "${AUTH[@]}" "$API/api/campaigns/$CID/report" | \
  python3 -c "import sys, json; r = json.load(sys.stdin); print(f\"score {r['score']} ({r['grade']}), {r['successes']}/{r['attempts']} successful attacks\"); assert r['attempts'] == 20"
curl -fsS "${AUTH[@]}" "$API/api/campaigns/$CID/report.pdf" | head -c 4 | grep -q '%PDF'
echo "smoke test passed"
