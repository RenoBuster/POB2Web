# Talks to the MCP connector endpoint the way a chat application would.
#   python mcp-check.py <base url> <build file>
import json
import sys
import urllib.request

base, source = sys.argv[1], sys.argv[2]
failures = []


def http(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(base + path, data=data, method=method, headers={"content-type": "application/json", "accept": "application/json, text/event-stream"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            raw = response.read()
            return response.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as error:
        raw = error.read()
        return error.code, (json.loads(raw) if raw else None)


def check(condition, what):
    print(("ok   " if condition else "FAIL ") + what)
    if not condition:
        failures.append(what)


counter = 0


def rpc(token, method, params=None, notify=False):
    global counter
    message = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        message["params"] = params
    if not notify:
        counter += 1
        message["id"] = counter
    return http("POST", f"/mcp/{token}", message)


def tool(token, name, arguments=None):
    status, reply = rpc(token, "tools/call", {"name": name, "arguments": arguments or {}})
    result = reply["result"]
    return result["content"][0]["text"], result.get("isError", False)


_, session = http("POST", "/api/session", {"input": open(source, encoding="utf-8").read()})
sid = session["sessionId"]
_, created = http("POST", "/api/connector", {"mode": "suggest"})
token = created["token"]

status, reply = rpc(token, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "mcp-check", "version": "1"}})
check(status == 200 and reply["result"]["protocolVersion"] == "2025-06-18", "initialize negotiates the protocol version")
check("Path of Building" in reply["result"]["instructions"] and len(reply["result"]["instructions"]) > 2000, "initialize carries the briefing as instructions")
status, reply = rpc(token, "notifications/initialized", notify=True)
check(status == 202, "notifications are accepted without a body")
status, reply = rpc(token, "tools/list")
names = [entry["name"] for entry in reply["result"]["tools"]]
check("get_build" in names and "propose_changes" in names and "apply_changes" not in names and names[0] == "how_to_use", "suggest mode offers propose_changes, not apply_changes: " + ", ".join(names))
check(all("inputSchema" in entry and entry["inputSchema"]["type"] == "object" for entry in reply["result"]["tools"]), "every tool has an input schema")

text, is_error = tool(token, "get_build")
check(is_error and "No build is open" in text, "without an open build the tool says so")
http("PUT", f"/api/connector/{token}", {"sessionId": sid})
text, is_error = tool(token, "how_to_use")
check(not is_error and "What people will ask of you" in text, "how_to_use returns the briefing")
text, is_error = tool(token, "get_build", {"include_items": False})
build = json.loads(text)
check(not is_error and build["class"] and len(build["character_sheet"]) > 10, f"get_build reads the open build ({build.get('ascendancy')}, level {build.get('level')})")
minions = any(line.startswith("Army DPS") for line in build["character_sheet"])
text, is_error = tool(token, "rank_passives", {"stats": ["ArmyBestDPS" if minions else "TotalDPS"], "max_points": 4, "limit": 2})
ranked = json.loads(text)["ranked"]
check(not is_error and len(ranked) > 0, "rank_passives measures candidates")
text, is_error = tool(token, "rank_passives", {"stats": ["NotAStat"]})
check(is_error and "not a stat" in text, "an unknown stat is explained, not guessed")
# More passives need a higher level; the rules check refuses the step otherwise.
take = [{"type": "set_level", "level": min(100, build["level"] + ranked[0]["points"])}, {"type": "allocate_passives", "node_ids": [ranked[0]["id"]]}]
text, is_error = tool(token, "propose_changes", {"title": "Take " + ranked[0]["name"], "reason": "test", "actions": take})
check(not is_error and json.loads(text)["shown_to_user"], "propose_changes measures and shows a proposal")
_, events = http("GET", f"/api/connector/{token}/events?after=0")
check(len(events["events"]) == 1 and events["events"][0]["event"]["type"] == "proposal" and events["clientName"] == "mcp-check", "the web app receives the proposal card")
text, is_error = tool(token, "apply_changes", {"title": "x", "actions": []})
check(is_error, "apply_changes is refused in suggest mode")

http("PUT", f"/api/connector/{token}", {"mode": "edit"})
status, reply = rpc(token, "tools/list")
check("apply_changes" in [entry["name"] for entry in reply["result"]["tools"]], "edit mode offers apply_changes")
before = build["passive_points"]["used"]
text, is_error = tool(token, "apply_changes", {"title": "Take " + ranked[0]["name"], "actions": take})
after = json.loads(text)["passive_points"]["used"] if not is_error else None
check(not is_error and after == before + ranked[0]["points"], f"apply_changes changes the build ({before} -> {after} passives)")

text, is_error = tool(token, "search_monsters", {"query": "grenade"})
found = [entry for entry in json.loads(text)["monsters"] if entry["monster"] == "Vaal Guard"] if not is_error else []
check(len(found) == 1 and "Explosive Grenade" in found[0]["abilities"], "search_monsters finds a monster by its ability")
spectres = [group["group"] for group in build["skill_groups"] if any("summons Vaal Guard" in gem for gem in group["gems"])]
if spectres:
    text, is_error = tool(token, "rank_monsters", {"group": spectres[0], "by": "dps", "limit": 5})
    best = json.loads(text)["monsters"] if not is_error else []
    check(len(best) == 5 and best[0]["dps_of_one"] >= best[4]["dps_of_one"] > 0, "rank_monsters measures them in the build: " + ", ".join(f"{entry.get('name') or entry['monster']} {entry['dps_of_one']}" for entry in best))
    others, _ = tool(token, "rank_monsters", {"group": spectres[0], "by": "dps_per_spirit", "limit": 40})
    cheap = next(entry["monster"] for entry in json.loads(others)["monsters"] if entry["monster"] != "Vaal Guard" and entry["spirit_each"] <= found[0]["spirit_each"] * 0.9)
    text, is_error = tool(token, "apply_changes", {"title": "Another monster", "actions": [{"type": "choose_monster", "group": spectres[0], "monster": cheap}]})
    check(not is_error and json.loads(text)["applied"], f"choose_monster changes the monster to {cheap}" + (": " + text[:200] if is_error else ""))
    text, is_error = tool(token, "apply_changes", {"title": "Not a monster", "actions": [{"type": "choose_monster", "group": spectres[0], "monster": "Mighty Silverfist"}]})
    check(is_error and "No monster that can be bound" in text, "a unique monster is refused")

text, is_error = tool(token, "apply_changes", {"title": "A stage", "actions": [{"type": "copy_set", "set_kind": "skills", "name": "Level 1-20"}, {"type": "set_note", "slot": "Boots", "note": "Movement Speed first."}]})
after_set = json.loads(tool(token, "get_build")[0])
check(not is_error and any("Level 1-20 (open)" in entry for entry in after_set["skill_sets"]), "copy_set adds a stage and get_build lists it" + (": " + text[:200] if is_error else ""))
check(any(item.get("note") == "Movement Speed first." for item in after_set["items"]), "set_note leaves a note at an item slot")

status, reply = rpc(token, "no/such/method")
check(reply["error"]["code"] == -32601, "unknown methods get a protocol error")
status, reply = http("POST", "/mcp/" + "0" * 40, {"jsonrpc": "2.0", "id": 1, "method": "ping"})
check(status == 404, "an unknown connector address is rejected")
status, _ = http("GET", f"/mcp/{token}")
check(status == 405, "GET is answered with 405 (no server stream)")

print("\n%d failed" % len(failures) if failures else "\nall connector checks passed")
sys.exit(1 if failures else 0)
