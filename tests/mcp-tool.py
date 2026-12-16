# Call one tool of the MCP connector by hand, the way a chat application would.
#   python mcp-tool.py <base url> new <build file>             -> prints a connector token bound to that build
#   python mcp-tool.py <base url> <token> <tool> ['<json arguments>'] [max characters]
import json
import sys
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")
base = sys.argv[1]


def post(path, body, method="POST"):
    request = urllib.request.Request(base + path, data=json.dumps(body).encode(), method=method, headers={"content-type": "application/json"})
    with urllib.request.urlopen(request, timeout=180) as response:
        raw = response.read()
        return json.loads(raw) if raw else None


if sys.argv[2] == "new":
    session = post("/api/session", {"input": open(sys.argv[3], encoding="utf-8").read()})
    token = post("/api/connector", {"sessionId": session["sessionId"], "mode": sys.argv[4] if len(sys.argv) > 4 else "suggest"})["token"]
    print(token)
else:
    token, tool = sys.argv[2], sys.argv[3]
    arguments = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {}
    limit = int(sys.argv[5]) if len(sys.argv) > 5 else 3000
    reply = post(f"/mcp/{token}", {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": arguments}})
    result = reply["result"]
    text = result["content"][0]["text"]
    print(("ERROR: " if result.get("isError") else "") + text[:limit] + (f"\n… ({len(text)} characters in total)" if len(text) > limit else ""))
