import type { FastifyInstance } from "fastify";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { config } from "../config.js";
import { SessionNotFoundError, type SessionManager } from "../sessions.js";
import { ActionError, runActions, type Action } from "./actions.js";
import { systemPrompt } from "./prompt.js";
import { listAnthropicModels, listOpenAiModels, ProviderError, runAnthropicTurn, runOpenAiTurn, type ProviderConfig } from "./providers.js";
import { ToolRunner, type AssistantEvent, type AssistantMode } from "./tools.js";

function isPrivateAddress(address: string): boolean {
	if (address.includes(":")) {
		const lower = address.toLowerCase();
		return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80") || lower.startsWith("::ffff:127.") || lower.startsWith("::ffff:10.") || lower.startsWith("::ffff:192.168.");
	}
	const parts = address.split(".").map(Number);
	const [a = 0, b = 0] = parts;
	return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/**
 * The person names the service their key belongs to. Make sure the address is a web address,
 * and that this server is only sent to its own network when the operator allows that
 * (needed for a local Ollama or LM Studio).
 */
async function checkProvider(raw: unknown): Promise<ProviderConfig> {
	const provider = raw as Partial<ProviderConfig> | undefined;
	if (!provider || (provider.kind !== "anthropic" && provider.kind !== "openai")) throw new ProviderError("Choose a model service in the assistant settings.");
	if (typeof provider.apiKey !== "string" || provider.apiKey.length > 400) throw new ProviderError("Enter your API key in the assistant settings.");
	if (typeof provider.model !== "string" || !provider.model.trim() || provider.model.length > 200) throw new ProviderError("Choose a model in the assistant settings.");
	const clean: ProviderConfig = { kind: provider.kind, apiKey: provider.apiKey.trim(), model: provider.model.trim() };
	if (provider.kind === "anthropic") {
		if (!clean.apiKey) throw new ProviderError("Enter your Anthropic API key in the assistant settings.");
		return clean;
	}
	let url: URL;
	try {
		url = new URL(String(provider.baseUrl ?? "https://api.openai.com/v1"));
	} catch {
		throw new ProviderError("The API address in the assistant settings is not a valid web address.");
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new ProviderError("The API address must start with https:// or http://.");
	if (url.username || url.password) throw new ProviderError("The API address must not contain a user name or password.");
	const host = url.hostname.replace(/^\[|\]$/g, "");
	const addresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((entry) => entry.address);
	if (addresses.length === 0) throw new ProviderError(`The address ${url.host} could not be found from this server.`);
	const local = addresses.some(isPrivateAddress);
	if (local && !config.allowPrivateAiHosts) throw new ProviderError("This server is not allowed to reach model services on its own network.");
	if (!local && url.protocol !== "https:") throw new ProviderError("Model services on the internet must be reached over https://.");
	clean.baseUrl = url.toString().replace(/\/+$/, "");
	return clean;
}

export function registerAssistantRoutes(app: FastifyInstance, sessions: SessionManager): void {
	/** Which models the person's key can use, for the settings dialog. */
	app.post<{ Body: { provider?: unknown } }>("/api/assistant/models", async (request, reply) => {
		try {
			const provider = await checkProvider({ model: "-", ...(request.body?.provider as object) });
			const models = provider.kind === "anthropic" ? await listAnthropicModels(provider.apiKey) : await listOpenAiModels(provider);
			return { models };
		} catch (error) {
			if (error instanceof ProviderError) return reply.code(400).send({ error: { message: error.message, code: "provider" } });
			app.log.error(error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
			return reply.code(500).send({ error: { message: "The model list could not be loaded.", code: "internal" } });
		}
	});

	/** Apply the actions of a proposal the person accepted. One undo step, all or nothing. */
	app.post<{ Params: { id: string }; Body: { actions?: Action[] } }>("/api/session/:id/actions", async (request, reply) => {
		try {
			const classes = (await sessions.shared<{ classes: { id: number; name: string; ascendancies: { id: number; name: string }[] }[] }>("sys.info", {})).classes;
			const done = await sessions.batch(request.params.id, async (call) => {
				await runActions(call, request.body?.actions ?? [], classes);
				return { summary: await call("build.summary"), tree: await call("tree.state") };
			});
			return { ...done.result, canUndo: done.canUndo, canRedo: done.canRedo };
		} catch (error) {
			if (error instanceof SessionNotFoundError) return reply.code(404).send({ error: { message: "This session no longer exists.", code: "session_not_found" } });
			if (error instanceof ActionError) return reply.code(400).send({ error: { message: `${error.message}. Nothing was changed.`, code: "action_failed" } });
			app.log.error(error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
			return reply.code(500).send({ error: { message: "The changes could not be applied.", code: "internal" } });
		}
	});

	/**
	 * One turn of the conversation, streamed as server-sent events. The conversation itself is
	 * kept by the browser and sent along; this server keeps neither it nor the key.
	 */
	app.post<{ Params: { id: string }; Body: { provider?: unknown; history?: unknown[]; message?: string; mode?: AssistantMode } }>("/api/session/:id/assistant", async (request, reply) => {
		const body = request.body ?? {};
		const mode: AssistantMode = body.mode === "edit" ? "edit" : "suggest";
		const message = typeof body.message === "string" ? body.message.trim() : "";
		let provider: ProviderConfig;
		try {
			if (!message) throw new ProviderError("The message is empty.");
			if (message.length > 20_000) throw new ProviderError("The message is too long.");
			provider = await checkProvider(body.provider);
			await sessions.call(request.params.id, "build.summary", { output: false });
		} catch (error) {
			if (error instanceof SessionNotFoundError) return reply.code(404).send({ error: { message: "This session no longer exists.", code: "session_not_found" } });
			if (error instanceof ProviderError) return reply.code(400).send({ error: { message: error.message, code: "provider" } });
			throw error;
		}

		reply.hijack();
		const raw = reply.raw;
		raw.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
		const abort = new AbortController();
		raw.on("close", () => abort.abort());
		const emit = (event: AssistantEvent) => {
			if (!raw.writableEnded) raw.write(`data: ${JSON.stringify(event)}\n\n`);
		};
		const keepAlive = setInterval(() => !raw.writableEnded && raw.write(": keep-alive\n\n"), 15_000);

		const runner = new ToolRunner(sessions, request.params.id, mode, emit);
		const turn = { provider, system: systemPrompt(mode, { pobVersion: sessions.engineVersion, variant: sessions.variant }), history: Array.isArray(body.history) ? body.history : [], userText: message, runner, emit, signal: abort.signal };
		try {
			const history = provider.kind === "anthropic" ? await runAnthropicTurn(turn) : await runOpenAiTurn(turn);
			emit({ type: "done", history, buildChanged: runner.buildChanged });
		} catch (error) {
			if (error instanceof ProviderError) {
				emit({ type: "error", message: error.message });
			} else {
				app.log.error(error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
				emit({ type: "error", message: "The assistant ran into an unexpected error." });
			}
			emit({ type: "done", history: turn.history, buildChanged: runner.buildChanged });
		} finally {
			clearInterval(keepAlive);
			raw.end();
		}
	});
}
