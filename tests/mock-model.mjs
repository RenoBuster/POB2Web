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

/** All points of a finished build are spent: one more needs a higher level, or the rules refuse the step. */
function levelUp(build, points, wanted) {
	const level = JSON.parse(build).level;
	return wanted && level + points <= 100 ? [{ type: "set_level", level: level + points }] : [];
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
		// A question about minions that die is measured by what they survive, everything else by damage.
		const survival = JSON.stringify(payload.messages[lastUser]?.content ?? "").includes("minions die");
		const stat = survival ? "ArmyElementalMaximumHitTaken" : "TotalDPS";
		response.writeHead(200, { "content-type": "text/event-stream" });
		if (results.length === 0) {
			toolCall(response, "get_build", {});
		} else if (results.length === 1) {
			toolCall(response, "rank_passives", { stats: [stat], max_points: 4, limit: 3 });
		} else if (results.length === 2) {
			let best;
			try {
				const ranked = JSON.parse(results[1].content).ranked;
				// A keystone takes something away as well, so the stand-in stays with the notables.
				best = (survival && ranked.find((entry) => entry.type === "Notable")) || ranked[0];
			} catch {
				best = undefined;
			}
			if (!best) {
				say(response, `I found no passive within four points that raises ${stat}.`);
			} else if (toolNames.includes("apply_changes")) {
				toolCall(response, "apply_changes", { title: `Take ${best.name}`, actions: [{ type: "allocate_passives", node_ids: [best.id] }] });
			} else {
				toolCall(response, "propose_changes", { title: `Take ${best.name}`, reason: survival ? `The notable that adds most to what your minions survive, for ${best.points === 1 ? "one point" : `${best.points} points`}.` : `It is the best damage gain per point within reach (${best.points} points).`, actions: [...levelUp(results[0].content, best.points, survival), { type: "allocate_passives", node_ids: [best.id] }] });
			}
		} else {
			if (survival) say(response, "I measured every passive within reach by the hardest elemental hit your minions survive. Of the notables this one gives the most per point, and you lose nothing for it. It needs one more level, so I put that into the same step.\n\nThe card shows everything that changes. Nothing happens until you press **Apply**.");
			else say(response, "**Done.** I measured the reachable passives and picked the one with the best gain per point. Have a look at the card above.");
		}
		response.write("data: [DONE]\n\n");
		response.end();
	});
}).listen(port, "127.0.0.1", () => console.log(`mock model listening on ${port}`));
