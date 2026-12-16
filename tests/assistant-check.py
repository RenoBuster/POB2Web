# Exercises the assistant endpoint against the mock model service (tests/mock-model.mjs).
#   python assistant-check.py <base url> <build file> [mode]
import json
import sys
import urllib.request

base, source = sys.argv[1], sys.argv[2]
mode = sys.argv[3] if len(sys.argv) > 3 else "suggest"
mock = "http://127.0.0.1:9911/v1"


def post(path, body, stream=False):
    request = urllib.request.Request(base + path, data=json.dumps(body).encode(), headers={"content-type": "application/json"})
    try:
        response = urllib.request.urlopen(request, timeout=180)
    except urllib.error.HTTPError as error:
        return {"http": error.code, "body": json.loads(error.read() or b"{}")}
    if not stream:
        return json.loads(response.read())
    events = []
    for raw in response:
        line = raw.decode("utf-8").strip()
        if line.startswith("data:"):
            events.append(json.loads(line[5:]))
    return events


def short(value, size=260):
    text = json.dumps(value, ensure_ascii=False)
    return text if len(text) <= size else text[:size] + "…"


session = post("/api/session", {"input": open(source, encoding="utf-8").read()})
sid = session["sessionId"]
before = session["summary"]["points"]["passives"]
print("build:", session["summary"]["className"], session["summary"]["ascendClassName"], "passives", before)

print("models:", short(post("/api/assistant/models", {"provider": {"kind": "openai", "apiKey": "test-key", "baseUrl": mock}})))
print("wrong key:", short(post(f"/api/session/{sid}/assistant", {"provider": {"kind": "openai", "apiKey": "nope", "model": "mock-model", "baseUrl": mock}, "message": "hi"}, stream=True)))
print("public http refused:", short(post(f"/api/session/{sid}/assistant", {"provider": {"kind": "openai", "apiKey": "x", "model": "m", "baseUrl": "http://example.com/v1"}, "message": "hi"})))

events = post(f"/api/session/{sid}/assistant", {"provider": {"kind": "openai", "apiKey": "test-key", "model": "mock-model", "baseUrl": mock}, "message": "What should I take next?", "mode": mode, "history": []}, stream=True)
text = "".join(event["delta"] for event in events if event["type"] == "text")
proposal = None
for event in events:
    if event["type"] == "text":
        continue
    if event["type"] == "done":
        print("done: history messages", len(event["history"]), "buildChanged", event["buildChanged"])
        continue
    if event["type"] == "proposal":
        proposal = event
    print(event["type"] + ":", short({key: value for key, value in event.items() if key not in ("type", "actions")}, 420))
print("text:", text)

after = post(f"/api/session/{sid}/rpc", {"method": "build.summary", "params": {"output": False}})["result"]["points"]["passives"]
print("passives after the turn:", after, "(unchanged)" if after == before else "(changed)")
if proposal:
    applied = post(f"/api/session/{sid}/actions", {"actions": proposal["actions"]})
    print("apply proposal:", applied["summary"]["points"]["passives"], "canUndo", applied["canUndo"])
    undone = post(f"/api/session/{sid}/history/undo", {})
    print("after undo:", undone["summary"]["points"]["passives"])
print("bad action:", short(post(f"/api/session/{sid}/actions", {"actions": [{"type": "allocate_passives", "node_ids": [999999]}]})))
