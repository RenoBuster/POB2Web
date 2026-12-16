import Anthropic from "@anthropic-ai/sdk";
import type { AssistantEvent, ToolRunner } from "./tools.js";

/** How to reach the model the person brought. The key belongs to them and is never stored here. */
export interface ProviderConfig {
	kind: "anthropic" | "openai";
	apiKey: string;
	model: string;
	/** Only for OpenAI-compatible services: the API root, e.g. https://api.openai.com/v1 */
	baseUrl?: string;
}

export interface TurnInput {
	provider: ProviderConfig;
	system: string;
	/** The provider's own message list from earlier turns. Opaque to the browser. */
	history: unknown[];
	userText: string;
	runner: ToolRunner;
	emit: (event: AssistantEvent) => void;
	signal: AbortSignal;
}

/** A failure that should be shown to the person as it is (wrong key, unknown model, ...). */
export class ProviderError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ProviderError";
	}
}

const MAX_STEPS = 40;

// ---------------------------------------------------------------------------------------------
// Claude, through the official SDK
// ---------------------------------------------------------------------------------------------

/** Models that take the server-side refusal fallback; others are sent a plain request. */
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

export async function runAnthropicTurn(input: TurnInput): Promise<unknown[]> {
	const { provider, runner, emit, signal } = input;
	const client = new Anthropic({ apiKey: provider.apiKey, maxRetries: 2 });
	const tools: Anthropic.Tool[] = runner.tools.map((tool) => ({
		name: tool.name,
		description: tool.description,
		input_schema: tool.schema as Anthropic.Tool.InputSchema,
		// Inputs stream as they are written; the runner validates them before use.
		eager_input_streaming: true,
	}));
	const messages = [...(input.history as Anthropic.MessageParam[]), { role: "user", content: input.userText } satisfies Anthropic.MessageParam];
	const useFallback = FALLBACK_MODELS.has(provider.model);
	let jsonRetries = 0;

	try {
		for (let step = 0; step < MAX_STEPS; step++) {
			const request = {
				model: provider.model,
				max_tokens: 32_000,
				system: input.system,
				// The conversation grows by appending, so everything before the newest turn is reusable.
				cache_control: { type: "ephemeral" as const },
				tools,
				messages,
			};
			// A request the model's safety layer declines is retried on a fallback model by the API
			// itself where that is available.
			const onText = (delta: string) => emit({ type: "text", delta });
			let final: Promise<Anthropic.Message>;
			if (useFallback) {
				const stream = client.beta.messages.stream({ ...request, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as never, { signal });
				stream.on("text", onText);
				final = stream.finalMessage() as unknown as Promise<Anthropic.Message>;
			} else {
				const stream = client.messages.stream(request, { signal });
				stream.on("text", onText);
				final = stream.finalMessage();
			}

			let message: Anthropic.Message;
			try {
				message = await final;
				jsonRetries = 0;
			} catch (error) {
				// Not an API error: a tool input that could not be parsed, or a dropped connection.
				if (error instanceof Anthropic.APIError || signal.aborted || jsonRetries++ >= 2) throw error;
				continue;
			}

			if (message.stop_reason === "refusal") {
				emit({ type: "notice", text: "The model declined to answer this request." });
				break;
			}
			if (message.stop_reason === "pause_turn") {
				messages.push({ role: "assistant", content: message.content as Anthropic.ContentBlockParam[] });
				continue;
			}
			const toolUses = message.content.filter((block): block is Anthropic.ToolUseBlock => block.type === "tool_use");
			if (toolUses.length === 0) {
				messages.push({ role: "assistant", content: message.content as Anthropic.ContentBlockParam[] });
				if (message.stop_reason === "max_tokens") emit({ type: "notice", text: "The answer was cut off because it became too long." });
				break;
			}
			if (message.stop_reason === "max_tokens") {
				// A tool call cut off at the length limit may carry half an input; do not run it.
				emit({ type: "notice", text: "The model's reply was cut off in the middle of a step. Please ask again, perhaps for a smaller step." });
				break;
			}
			messages.push({ role: "assistant", content: message.content as Anthropic.ContentBlockParam[] });
			const results: Anthropic.ToolResultBlockParam[] = [];
			for (const toolUse of toolUses) {
				const result = await runner.run(toolUse.name, toolUse.input);
				results.push({ type: "tool_result", tool_use_id: toolUse.id, content: result.content, is_error: result.isError || undefined });
			}
			messages.push({ role: "user", content: results });
		}
	} catch (error) {
		if (signal.aborted) return messages;
		if (error instanceof Anthropic.AuthenticationError) throw new ProviderError("Anthropic rejected the API key. Check the key in the assistant settings.");
		if (error instanceof Anthropic.PermissionDeniedError) throw new ProviderError("This API key is not allowed to use the selected model.");
		if (error instanceof Anthropic.NotFoundError) throw new ProviderError(`Anthropic does not know the model "${provider.model}". Pick another model in the assistant settings.`);
		if (error instanceof Anthropic.RateLimitError) throw new ProviderError("Anthropic's rate limit for this key was reached. Wait a moment and try again.");
		if (error instanceof Anthropic.BadRequestError) throw new ProviderError(`Anthropic did not accept the request: ${error.message}`);
		if (error instanceof Anthropic.APIConnectionError) throw new ProviderError("Anthropic could not be reached from this server.");
		if (error instanceof Anthropic.APIError) throw new ProviderError(`Anthropic reported an error (${error.status ?? "?"}): ${error.message}`);
		throw error;
	}
	return messages;
}

export async function listAnthropicModels(apiKey: string): Promise<string[]> {
	const client = new Anthropic({ apiKey, maxRetries: 1 });
	const ids: string[] = [];
	try {
		for await (const model of client.models.list()) {
			ids.push(model.id);
			if (ids.length >= 60) break;
		}
	} catch (error) {
		if (error instanceof Anthropic.AuthenticationError) throw new ProviderError("Anthropic rejected the API key.");
		if (error instanceof Anthropic.APIError) throw new ProviderError(`Anthropic reported an error (${error.status ?? "?"}): ${error.message}`);
		throw error;
	}
	return ids;
}

// ---------------------------------------------------------------------------------------------
// Everything that speaks the OpenAI chat completions protocol: OpenAI, xAI, OpenRouter,
// Mistral, Groq, DeepSeek, Gemini's compatibility endpoint, Ollama, LM Studio ...
// ---------------------------------------------------------------------------------------------

interface ChatMessage {
	role: "system" | "user" | "assistant" | "tool";
	content: string | null;
	tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
	tool_call_id?: string;
}

function apiRoot(provider: ProviderConfig): string {
	return (provider.baseUrl ?? "https://api.openai.com/v1").replace(/\/+$/, "");
}

async function explain(response: Response, provider: ProviderConfig): Promise<ProviderError> {
	const body = await response.text().catch(() => "");
	let detail = body.slice(0, 300);
	try {
		const parsed = JSON.parse(body);
		detail = parsed?.error?.message ?? parsed?.message ?? detail;
	} catch {
		// keep the raw text
	}
	const host = new URL(apiRoot(provider)).host;
	if (response.status === 401 || response.status === 403) return new ProviderError(`${host} rejected the API key. Check the key in the assistant settings.`);
	if (response.status === 404) return new ProviderError(`${host} does not know the model "${provider.model}" or this address is not a chat completions API. ${detail}`);
	if (response.status === 429) return new ProviderError(`${host} is limiting requests for this key right now (rate limit or quota). ${detail}`);
	return new ProviderError(`${host} reported an error (${response.status}): ${detail}`);
}

export async function runOpenAiTurn(input: TurnInput): Promise<unknown[]> {
	const { provider, runner, emit, signal } = input;
	const history = input.history as ChatMessage[];
	const messages: ChatMessage[] = [...history, { role: "user", content: input.userText }];
	const tools = runner.tools.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.schema } }));

	for (let step = 0; step < MAX_STEPS; step++) {
		let response: Response;
		try {
			response = await fetch(`${apiRoot(provider)}/chat/completions`, {
				method: "POST",
				signal,
				headers: { "content-type": "application/json", authorization: `Bearer ${provider.apiKey}` },
				body: JSON.stringify({ model: provider.model, stream: true, tools, messages: [{ role: "system", content: input.system }, ...messages] }),
			});
		} catch {
			if (signal.aborted) return messages;
			throw new ProviderError(`${new URL(apiRoot(provider)).host} could not be reached from this server.`);
		}
		if (!response.ok || !response.body) throw await explain(response, provider);

		let text = "";
		let finishReason = "";
		const calls: { id: string; name: string; args: string }[] = [];
		const decoder = new TextDecoder();
		let buffer = "";
		try {
			for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
				buffer += decoder.decode(chunk, { stream: true });
				let newline: number;
				while ((newline = buffer.indexOf("\n")) >= 0) {
					const line = buffer.slice(0, newline).trim();
					buffer = buffer.slice(newline + 1);
					if (!line.startsWith("data:")) continue;
					const data = line.slice(5).trim();
					if (!data || data === "[DONE]") continue;
					let event: any;
					try {
						event = JSON.parse(data);
					} catch {
						continue;
					}
					if (event.error) throw new ProviderError(`The model service reported an error: ${event.error.message ?? JSON.stringify(event.error)}`);
					const choice = event.choices?.[0];
					if (!choice) continue;
					if (choice.finish_reason) finishReason = choice.finish_reason;
					const delta = choice.delta ?? {};
					if (typeof delta.content === "string" && delta.content) {
						text += delta.content;
						emit({ type: "text", delta: delta.content });
					}
					for (const part of delta.tool_calls ?? []) {
						const index = typeof part.index === "number" ? part.index : calls.length;
						const call = (calls[index] ??= { id: "", name: "", args: "" });
						if (part.id) call.id = part.id;
						if (part.function?.name) call.name += part.function.name;
						if (part.function?.arguments) call.args += part.function.arguments;
					}
				}
			}
		} catch (error) {
			if (signal.aborted) return messages;
			if (error instanceof ProviderError) throw error;
			throw new ProviderError("The connection to the model service was interrupted.");
		}

		const toolCalls = calls.filter((call) => call?.name);
		if (toolCalls.length === 0) {
			messages.push({ role: "assistant", content: text });
			if (finishReason === "length") emit({ type: "notice", text: "The answer was cut off because it became too long." });
			break;
		}
		if (finishReason === "length") {
			emit({ type: "notice", text: "The model's reply was cut off in the middle of a step. Please ask again, perhaps for a smaller step." });
			messages.push({ role: "assistant", content: text });
			break;
		}
		messages.push({
			role: "assistant",
			content: text || null,
			tool_calls: toolCalls.map((call, index) => ({ id: call.id || `call_${step}_${index}`, type: "function", function: { name: call.name, arguments: call.args || "{}" } })),
		});
		for (const [index, call] of toolCalls.entries()) {
			let parsed: unknown;
			let result: { content: string; isError: boolean };
			try {
				parsed = JSON.parse(call.args || "{}");
				result = await runner.run(call.name, parsed);
			} catch {
				result = { content: "INVALID_JSON: the tool arguments were not valid JSON.", isError: true };
			}
			messages.push({ role: "tool", tool_call_id: call.id || `call_${step}_${index}`, content: result.content });
		}
	}
	return messages;
}

export async function listOpenAiModels(provider: Pick<ProviderConfig, "apiKey" | "baseUrl">): Promise<string[]> {
	const root = apiRoot({ kind: "openai", model: "", ...provider });
	let response: Response;
	try {
		response = await fetch(`${root}/models`, { headers: { authorization: `Bearer ${provider.apiKey}` }, signal: AbortSignal.timeout(15_000) });
	} catch {
		throw new ProviderError(`${new URL(root).host} could not be reached from this server.`);
	}
	if (!response.ok) throw await explain(response, { kind: "openai", model: "", ...provider });
	const payload = (await response.json().catch(() => undefined)) as { data?: { id: string }[]; models?: { name?: string; id?: string }[] } | undefined;
	const ids = (payload?.data ?? payload?.models ?? []).map((entry: any) => String(entry.id ?? entry.name ?? "")).filter(Boolean);
	return ids.sort();
}
