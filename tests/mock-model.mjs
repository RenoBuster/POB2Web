// A stand-in for an OpenAI-compatible model service, for testing the assistant without a key.
// It plays a fixed script: read the build, rank passives, then propose (or apply) the best one.
//   node mock-model.mjs [port]
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 9911);

function sse(response, payload) {
	response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function toolCall(response, name, args) {
	const text = JSON.stringify(args);
	sse(response, { choices: [{ delta: { role: "assistant", tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: "function", function: { name, arguments: "" } }] } }] });
	// Arguments arrive in pieces, as real services send them.
	for (let offset = 0; offset < text.length; offset += 17) {
		sse(response, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: text.slice(offset, offset + 17) } }] } }] });
	}
	sse(response, { choices: [{ delta: {}, finish_reason: "tool_calls" }] });
}

function say(response, text) {
	for (const word of text.split(/(?<= )/)) sse(response, { choices: [{ delta: { content: word } }] });
	sse(response, { choices: [{ delta: {}, finish_reason: "stop" }] });
}

createServer((request, response) => {
	let body = "";
	request.on("data", (chunk) => (body += chunk));
	request.on("end", () => {
		if (request.url.endsWith("/models")) {
			response.writeHead(200, { "content-type": "application/json" });
			response.end(JSON.stringify({ data: [{ id: "mock-model" }] }));
			return;
		}
		if (request.headers.authorization !== "Bearer test-key") {
			response.writeHead(401, { "content-type": "application/json" });
			response.end(JSON.stringify({ error: { message: "bad key" } }));
			return;
		}
		const payload = JSON.parse(body);
		const toolNames = payload.tools.map((tool) => tool.function.name);
		// Only this turn counts: everything after the last user message.
		const lastUser = payload.messages.map((message) => message.role).lastIndexOf("user");
		const results = payload.messages.slice(lastUser + 1).filter((message) => message.role === "tool");
		response.writeHead(200, { "content-type": "text/event-stream" });
		if (results.length === 0) {
			toolCall(response, "get_build", {});
		} else if (results.length === 1) {
			toolCall(response, "rank_passives", { stats: ["TotalDPS"], max_points: 4, limit: 3 });
		} else if (results.length === 2) {
			let best;
			try {
				best = JSON.parse(results[1].content).ranked[0];
			} catch {
				best = undefined;
			}
			if (!best) {
				say(response, "I found no passive within four points that raises TotalDPS.");
			} else if (toolNames.includes("apply_changes")) {
				toolCall(response, "apply_changes", { title: `Take ${best.name}`, actions: [{ type: "allocate_passives", node_ids: [best.id] }] });
			} else {
				toolCall(response, "propose_changes", { title: `Take ${best.name}`, reason: `It is the best damage gain per point within reach (${best.points} points).`, actions: [{ type: "allocate_passives", node_ids: [best.id] }] });
			}
		} else {
			say(response, "**Done.** I measured the reachable passives and picked the one with the best gain per point. Have a look at the card above.");
		}
		response.write("data: [DONE]\n\n");
		response.end();
	});
}).listen(port, "127.0.0.1", () => console.log(`mock model listening on ${port}`));
