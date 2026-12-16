import type { FastifyInstance, FastifyReply } from "fastify";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "../config.js";
import { SessionNotFoundError, type SessionManager } from "../sessions.js";
import { systemPrompt } from "./prompt.js";
import { ToolRunner, toolsFor, type AssistantEvent, type AssistantMode } from "./tools.js";

// A connector lets someone use their own chat application (Claude, ChatGPT, any MCP client)
// with the build they have open here, instead of an API key. The chat application talks to
// /mcp/<token> using the Model Context Protocol; the token stands for "the build this person
// currently has open in the web app".

interface Connector {
	token: string;
	sessionId?: string;
	mode: AssistantMode;
	/** Proposals and changes made through the connector, shown as cards in the web app. */
	events: { seq: number; event: AssistantEvent }[];
	seq: number;
	lastCall?: number;
	clientName?: string;
}

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const TOKEN = /^[a-f0-9]{40}$/;

const HOW_TO_USE = {
	name: "how_to_use",
	description: "Read this first. Explains what this tool is (Path of Building for Path of Exile 2), what the person sees, how a build is put together and operated through these tools, and what the person expects from you.",
	inputSchema: { type: "object", properties: {} },
};

export class ConnectorRegistry {
	private readonly connectors = new Map<string, Connector>();
	private readonly file = join(config.dataDir, "connectors.json");
	private saveTimer: NodeJS.Timeout | undefined;

	async load(): Promise<void> {
		const stored = await readFile(this.file, "utf8")
			.then((text) => JSON.parse(text) as { token: string; sessionId?: string; mode: AssistantMode }[])
			.catch(() => []);
		for (const entry of stored) {
			if (TOKEN.test(entry.token)) this.connectors.set(entry.token, { token: entry.token, sessionId: entry.sessionId, mode: entry.mode === "edit" ? "edit" : "suggest", events: [], seq: 0 });
		}
	}

	private save(): void {
		clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			const list = [...this.connectors.values()].map(({ token, sessionId, mode }) => ({ token, sessionId, mode }));
			writeFile(this.file, JSON.stringify(list)).catch((error) => console.error("could not store connectors:", error.message));
		}, 800);
		this.saveTimer.unref();
	}

	create(): Connector {
		const connector: Connector = { token: randomBytes(20).toString("hex"), mode: "suggest", events: [], seq: 0 };
		this.connectors.set(connector.token, connector);
		this.save();
		return connector;
	}

	get(token: string): Connector | undefined {
		return TOKEN.test(token) ? this.connectors.get(token) : undefined;
	}

	update(connector: Connector, patch: { sessionId?: string; mode?: AssistantMode }): void {
		if (patch.sessionId !== undefined) connector.sessionId = patch.sessionId;
		if (patch.mode !== undefined) connector.mode = patch.mode === "edit" ? "edit" : "suggest";
		this.save();
	}

	push(connector: Connector, event: AssistantEvent): void {
		connector.events.push({ seq: ++connector.seq, event });
		if (connector.events.length > 60) connector.events.shift();
	}
}

interface RpcMessage {
	jsonrpc?: string;
	id?: string | number | null;
	method?: string;
	params?: any;
}

function rpcError(id: RpcMessage["id"], code: number, message: string) {
	return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function registerConnectorRoutes(app: FastifyInstance, sessions: SessionManager): Promise<void> {
	const registry = new ConnectorRegistry();
	await registry.load();

	// --- used by the web app ---------------------------------------------------------------

	app.post<{ Body: { sessionId?: string; mode?: AssistantMode } }>("/api/connector", async (request) => {
		const connector = registry.create();
		registry.update(connector, { sessionId: request.body?.sessionId, mode: request.body?.mode });
		return { token: connector.token };
	});

	app.put<{ Params: { token: string }; Body: { sessionId?: string; mode?: AssistantMode } }>("/api/connector/:token", async (request, reply) => {
		const connector = registry.get(request.params.token);
		if (!connector) return reply.code(404).send({ error: { message: "This connector no longer exists.", code: "connector_not_found" } });
		registry.update(connector, { sessionId: request.body?.sessionId, mode: request.body?.mode });
		return { ok: true };
	});

	app.get<{ Params: { token: string }; Querystring: { after?: string } }>("/api/connector/:token/events", async (request, reply) => {
		const connector = registry.get(request.params.token);
		if (!connector) return reply.code(404).send({ error: { message: "This connector no longer exists.", code: "connector_not_found" } });
		const after = Number(request.query.after ?? 0) || 0;
		return { events: connector.events.filter((entry) => entry.seq > after), seq: connector.seq, lastCall: connector.lastCall, clientName: connector.clientName, mode: connector.mode };
	});

	// --- the Model Context Protocol endpoint (Streamable HTTP, answered with plain JSON) -------

	const cors = (reply: FastifyReply) =>
		reply
			.header("access-control-allow-origin", "*")
			.header("access-control-allow-headers", "content-type, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id")
			.header("access-control-allow-methods", "POST, OPTIONS");

	app.options("/mcp/:token", async (_request, reply) => cors(reply).code(204).send());
	// No server-initiated stream is offered; the protocol allows answering GET with 405.
	app.get("/mcp/:token", async (_request, reply) => cors(reply).code(405).header("allow", "POST").send());
	app.delete("/mcp/:token", async (_request, reply) => cors(reply).code(405).header("allow", "POST").send());

	async function handle(connector: Connector, message: RpcMessage): Promise<object | undefined> {
		if (!message || typeof message.method !== "string") return rpcError(message?.id, -32600, "Invalid request");
		const isNotification = message.id === undefined || message.id === null;
		const result = (value: object) => ({ jsonrpc: "2.0", id: message.id, result: value });
		connector.lastCall = Date.now();

		switch (message.method) {
			case "initialize": {
				const wanted = String(message.params?.protocolVersion ?? "");
				connector.clientName = String(message.params?.clientInfo?.name ?? "").slice(0, 80) || undefined;
				return result({
					protocolVersion: PROTOCOL_VERSIONS.includes(wanted) ? wanted : PROTOCOL_VERSIONS[0],
					capabilities: { tools: { listChanged: false } },
					serverInfo: { name: "pob2-web", title: "Path of Building 2", version: sessions.engineVersion },
					instructions: systemPrompt(connector.mode, { pobVersion: sessions.engineVersion, variant: sessions.variant }),
				});
			}
			case "ping":
				return result({});
			case "tools/list":
				return result({
					tools: [HOW_TO_USE, ...toolsFor(connector.mode).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.schema }))],
				});
			case "tools/call": {
				const name = String(message.params?.name ?? "");
				if (name === HOW_TO_USE.name) {
					return result({ content: [{ type: "text", text: systemPrompt(connector.mode, { pobVersion: sessions.engineVersion, variant: sessions.variant }) }] });
				}
				if (!connector.sessionId) {
					return result({ content: [{ type: "text", text: "No build is open in the Path of Building web app right now. Ask the person to open or create a build there, then try again." }], isError: true });
				}
				const runner = new ToolRunner(sessions, connector.sessionId, connector.mode, (event) => {
					if (event.type === "proposal" || event.type === "applied") registry.push(connector, event);
				});
				try {
					// Fails early, with a clear message, when the build was closed or cleaned up.
					await sessions.call(connector.sessionId, "build.summary", { output: false });
				} catch (error) {
					const text = error instanceof SessionNotFoundError ? "The build that was open in the web app is gone. Ask the person to open a build there again." : "The build could not be read right now. Try again in a moment.";
					return result({ content: [{ type: "text", text }], isError: true });
				}
				const outcome = await runner.run(name, message.params?.arguments ?? {});
				return result({ content: [{ type: "text", text: outcome.content }], isError: outcome.isError });
			}
			default:
				if (isNotification) return undefined; // notifications/initialized and the like
				// Optional parts of the protocol this server does not offer.
				if (message.method === "resources/list") return result({ resources: [] });
				if (message.method === "prompts/list") return result({ prompts: [] });
				return rpcError(message.id, -32601, `Method not found: ${message.method}`);
		}
	}

	app.post<{ Params: { token: string }; Body: RpcMessage | RpcMessage[] }>("/mcp/:token", async (request, reply) => {
		cors(reply);
		const connector = registry.get(request.params.token);
		if (!connector) return reply.code(404).send(rpcError(null, -32001, "Unknown connector address. Copy the address again from the Path of Building web app."));
		const body = request.body;
		const messages = Array.isArray(body) ? body : [body];
		const replies: object[] = [];
		for (const message of messages) {
			try {
				const answer = await handle(connector, message);
				if (answer) replies.push(answer);
			} catch (error) {
				app.log.error(error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
				replies.push(rpcError(message?.id, -32603, "Internal error"));
			}
		}
		if (replies.length === 0) return reply.code(202).send();
		return reply.type("application/json").send(Array.isArray(body) ? replies : replies[0]);
	});
}
