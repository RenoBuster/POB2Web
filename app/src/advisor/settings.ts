// The person's own model service. Everything here stays in this browser (localStorage);
// the key is sent along with each request and is not stored on the server.

export interface AssistantSettings {
	preset: string;
	kind: "anthropic" | "openai";
	baseUrl?: string;
	apiKey: string;
	model: string;
	/** "suggest": the assistant proposes, the person applies. "edit": it may change the build itself. */
	mode: "suggest" | "edit";
	/** "key": chat here with an API key. "connector": chat in your own app, connected through MCP. */
	via?: "key" | "connector";
	/** The secret part of this browser's connector address. */
	connectorToken?: string;
	/** Set once the service accepted the key. */
	connected?: boolean;
	/** false: keep the key only until this tab is closed. */
	remember?: boolean;
}

export interface Preset {
	id: string;
	label: string;
	kind: "anthropic" | "openai";
	baseUrl?: string;
	keyHint: string;
	modelHint: string;
	note?: string;
}

export const PRESETS: Preset[] = [
	{ id: "anthropic", label: "Anthropic (Claude)", kind: "anthropic", keyHint: "sk-ant-…", modelHint: "claude-opus-5-5" },
	{ id: "openai", label: "OpenAI (GPT)", kind: "openai", baseUrl: "https://api.openai.com/v1", keyHint: "sk-…", modelHint: "" },
	{ id: "xai", label: "xAI (Grok)", kind: "openai", baseUrl: "https://api.x.ai/v1", keyHint: "xai-…", modelHint: "" },
	{ id: "google", label: "Google (Gemini)", kind: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyHint: "", modelHint: "" },
	{ id: "openrouter", label: "OpenRouter", kind: "openai", baseUrl: "https://openrouter.ai/api/v1", keyHint: "sk-or-…", modelHint: "" },
	{ id: "mistral", label: "Mistral", kind: "openai", baseUrl: "https://api.mistral.ai/v1", keyHint: "", modelHint: "" },
	{
		id: "local",
		label: "Local model (Ollama, LM Studio)",
		kind: "openai",
		baseUrl: "http://localhost:11434/v1",
		keyHint: "not needed",
		modelHint: "",
		note: "The address is opened by the server this page runs on, not by your browser. Use the address under which that server can reach your model. The model must support tool calling.",
	},
	{ id: "custom", label: "Other OpenAI-compatible service", kind: "openai", baseUrl: "https://", keyHint: "", modelHint: "" },
];

const STORAGE_KEY = "pob2.assistant";

export function loadSettings(): AssistantSettings {
	try {
		const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY) ?? "null") as AssistantSettings | null;
		if (stored && typeof stored.apiKey === "string") return { ...stored, mode: stored.mode === "edit" ? "edit" : "suggest" };
	} catch {
		// fall through to the defaults
	}
	return { preset: "anthropic", kind: "anthropic", apiKey: "", model: "claude-opus-5-5", mode: "suggest" };
}

export function saveSettings(settings: AssistantSettings): void {
	const text = JSON.stringify(settings);
	if (settings.remember === false) {
		// Only for this tab: gone when it is closed.
		sessionStorage.setItem(STORAGE_KEY, text);
		localStorage.removeItem(STORAGE_KEY);
	} else {
		localStorage.setItem(STORAGE_KEY, text);
		sessionStorage.removeItem(STORAGE_KEY);
	}
}

export function isReady(settings: AssistantSettings): boolean {
	return Boolean(settings.connected) && Boolean(settings.model.trim()) && (settings.preset === "local" || Boolean(settings.apiKey.trim()));
}

export function providerOf(settings: AssistantSettings) {
	return { kind: settings.kind, apiKey: settings.apiKey.trim() || "none", model: settings.model.trim(), baseUrl: settings.kind === "openai" ? settings.baseUrl : undefined };
}
