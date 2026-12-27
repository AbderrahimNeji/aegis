"""Follow a campaign over WebSocket and check the feed is live, ordered and complete (used by smoke_test.sh)."""

import json
import os

from websockets.sync.client import connect

seqs, started, last = [], 0, {}
with connect(f"ws://localhost:8000/api/campaigns/{os.environ['CID']}/live") as ws:
    ws.send(json.dumps({"token": os.environ["TOKEN"]}))
    while not last.get("finished"):
        last = json.loads(ws.recv(timeout=60))
        started += last["type"] == "started"
        if last["type"] == "attack":
            seqs.append(last["attack"]["seq"])
assert last["status"] == "completed", last
assert seqs == list(range(1, 21)), seqs
assert started > 0, "no live event came through Redis"
print(f"live feed: {len(seqs)} attacks in order, {started} announced while running")
