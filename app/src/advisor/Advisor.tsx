import { useEffect, useRef, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import type { Summary, TreeState } from "../types";
import { ConnectorPanel, syncConnector } from "./Connector";
import { Markdown } from "./Markdown";
import { isReady, loadSettings, PRESETS, providerOf, saveSettings, type AssistantSettings } from "./settings";

interface StatDiff {
	label: string;
	before: string;
	after: string;
}

type Entry =
	| { kind: "user"; text: string }
	| { kind: "assistant"; text: string }
	| { kind: "proposal"; title: string; reason: string; steps: string[]; actions: unknown[]; changes: StatDiff[]; warnings: string[]; state: "open" | "applied" | "dismissed" }
	| { kind: "applied"; title: string; steps: string[]; changes: StatDiff[] }
	| { kind: "notice"; text: string }
	| { kind: "error"; text: string };

interface Conversation {
	entries: Entry[];
	/** The model service's own record of the conversation; sent back with the next message. */
	history: unknown[];
	/** Which service the history belongs to. It cannot be continued on another one. */
	service: string;
}

// Conversations live as long as the page: one per build.
const conversations = new Map<string, Conversation>();

const STARTERS = [
	{ label: "Analyse this build", text: "Analyse this build. What are its biggest weaknesses, and what are the cheapest improvements?" },
	{ label: "What should I take next?", text: "Which passives should I take next for my main skill? Measure the options." },
	{ label: "Check my defences", text: "Check my defences for endgame: life or energy shield, resistances, mitigation and recovery. What is missing?" },
	{ label: "Design a build with me", text: "I want to design a new build step by step. Ask me what I have in mind, then suggest a class, ascendancy and main skill." },
];

export function Advisor() {
	const sessionId = useApp((state) => state.sessionId);
	const buildKey = useApp((state) => state.buildKey) ?? "none";
	const toggleAdvisor = useApp((state) => state.toggleAdvisor);
	const notify = useApp((state) => state.notify);
	const step = useApp((state) => state.step);
	const call = useApp((state) => state.call);

	const [settings, setSettings] = useState<AssistantSettings>(loadSettings);
	const [showSettings, setShowSettings] = useState(() => !isReady(loadSettings()));
	const [, redraw] = useState(0);
	const [draft, setDraft] = useState("");
	const [busy, setBusy] = useState(false);
	const [activity, setActivity] = useState<string | undefined>();
	const abortRef = useRef<AbortController | undefined>(undefined);
	const scrollRef = useRef<HTMLDivElement>(null);

	const viaConnector = settings.via === "connector";
	const [link, setLink] = useState<{ lastCall?: number; clientName?: string }>({});
	const seenRef = useRef<number | undefined>(undefined);

	const service = `${settings.kind}|${settings.baseUrl ?? ""}`;
	let conversation = conversations.get(buildKey);
	if (!conversation) {
		conversation = { entries: [], history: [], service };
		conversations.set(buildKey, conversation);
	}
	const entries = conversation.entries;
	const refresh = () => redraw((value) => value + 1);

	useEffect(() => {
		scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
	});

	useEffect(() => () => abortRef.current?.abort(), []);

	// Connector: keep its address pointed at the open build ...
	useEffect(() => {
		if (viaConnector) void syncConnector(settings, sessionId, update);
	}, [viaConnector, sessionId, settings.mode, settings.connectorToken]);

	// ... and show what the connected chat application proposes or changes.
	useEffect(() => {
		const token = settings.connectorToken;
		if (!viaConnector || !token) return;
		seenRef.current = undefined;
		const poll = async () => {
			const response = await fetch(`/api/connector/${token}/events?after=${seenRef.current ?? 0}`).catch(() => undefined);
			if (!response?.ok) return;
			const payload = (await response.json()) as { events: { seq: number; event: any }[]; seq: number; lastCall?: number; clientName?: string };
			setLink({ lastCall: payload.lastCall, clientName: payload.clientName });
			// What happened before this page was opened is not replayed.
			const fresh = seenRef.current === undefined ? [] : payload.events;
			seenRef.current = payload.seq;
			if (fresh.length === 0) return;
			const current = conversations.get(buildKey);
			if (!current) return;
			let changed = false;
			for (const { event } of fresh) {
				if (event.type === "proposal") {
					current.entries.push({ kind: "proposal", title: event.title, reason: event.reason, steps: event.steps, actions: event.actions, changes: event.changes, warnings: event.warnings, state: "open" });
				} else if (event.type === "applied") {
					current.entries.push({ kind: "applied", title: event.title, steps: event.steps, changes: event.changes });
					changed = true;
				}
			}
			if (changed) void refreshBuild();
			refresh();
		};
		void poll();
		const timer = setInterval(() => void poll(), 2500);
		return () => clearInterval(timer);
	}, [viaConnector, settings.connectorToken, buildKey]);

	async function refreshBuild() {
		const [summary, treeState] = await Promise.all([call<Summary>("build.summary", {}, { quiet: true }), call<TreeState>("tree.state", {}, { quiet: true })]);
		useApp.setState({ summary, treeState, epoch: useApp.getState().epoch + 1 });
		void useApp.getState().saveNow();
	}

	async function send(text: string) {
		const message = text.trim();
		if (!message || busy || !sessionId) return;
		if (!isReady(settings)) {
			setShowSettings(true);
			return;
		}
		const current = conversation!;
		if (current.service !== service) {
			// A conversation recorded by one service cannot be replayed to another.
			current.history = [];
			current.service = service;
		}
		current.entries.push({ kind: "user", text: message });
		setDraft("");
		setBusy(true);
		setActivity(t("Thinking …"));
		refresh();

		const abort = new AbortController();
		abortRef.current = abort;
		let buildChanged = false;
		try {
			const response = await fetch(`/api/session/${sessionId}/assistant`, {
				method: "POST",
				signal: abort.signal,
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ provider: providerOf(settings), history: current.history, message, mode: settings.mode }),
			});
			if (!response.ok || !response.body) {
				const payload = await response.json().catch(() => undefined);
				throw new Error(payload?.error?.message ?? `Error ${response.status}`);
			}
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				let split: number;
				while ((split = buffer.indexOf("\n\n")) >= 0) {
					const chunk = buffer.slice(0, split);
					buffer = buffer.slice(split + 2);
					if (!chunk.startsWith("data:")) continue;
					const event = JSON.parse(chunk.slice(5));
					const last = current.entries[current.entries.length - 1];
					if (event.type === "text") {
						if (last?.kind === "assistant") last.text += event.delta;
						else current.entries.push({ kind: "assistant", text: event.delta });
						setActivity(undefined);
					} else if (event.type === "tool") {
						setActivity(`${event.label} …`);
					} else if (event.type === "proposal") {
						current.entries.push({ kind: "proposal", title: event.title, reason: event.reason, steps: event.steps, actions: event.actions, changes: event.changes, warnings: event.warnings, state: "open" });
					} else if (event.type === "applied") {
						current.entries.push({ kind: "applied", title: event.title, steps: event.steps, changes: event.changes });
						void refreshBuild();
					} else if (event.type === "notice") {
						current.entries.push({ kind: "notice", text: event.text });
					} else if (event.type === "error") {
						current.entries.push({ kind: "error", text: event.message });
					} else if (event.type === "done") {
						current.history = event.history;
						buildChanged = event.buildChanged;
					}
					refresh();
				}
			}
		} catch (error) {
			if (!abort.signal.aborted) current.entries.push({ kind: "error", text: error instanceof Error ? error.message : String(error) });
		} finally {
			setBusy(false);
			setActivity(undefined);
			abortRef.current = undefined;
			if (buildChanged) void refreshBuild();
			refresh();
		}
	}

	async function applyProposal(entry: Extract<Entry, { kind: "proposal" }>) {
		if (!sessionId) return;
		try {
			const response = await fetch(`/api/session/${sessionId}/actions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actions: entry.actions }) });
			const payload = await response.json();
			if (!response.ok) throw new Error(payload?.error?.message ?? `Error ${response.status}`);
			useApp.setState({ summary: payload.summary, treeState: payload.tree, canUndo: payload.canUndo, canRedo: payload.canRedo, epoch: useApp.getState().epoch + 1 });
			entry.state = "applied";
			void useApp.getState().saveNow();
			notify(t("Applied: {0}", entry.title), "info", { label: t("Undo"), run: () => void step("undo") });
		} catch (error) {
			notify(error instanceof Error ? error.message : String(error), "error");
		}
		refresh();
	}

	function update(patch: Partial<AssistantSettings>) {
		const next = { ...settings, ...patch };
		setSettings(next);
		saveSettings(next);
	}

	return (
		<aside className="advisor">
			<div className="advisor-head">
				<h2>{t("AI Assistant")}</h2>
				<div className="detail-actions">
					<button className={showSettings ? "quiet on" : "quiet"} onClick={() => setShowSettings(!showSettings)} title={t("Which AI this chat uses")}>
						{viaConnector ? t("External chat app") : isReady(settings) ? <span className="linked">{settings.model}</span> : t("Connect")}
					</button>
					{entries.length > 0 && (
						<button
							className="quiet"
							onClick={() => {
								abortRef.current?.abort();
								conversations.delete(buildKey);
								refresh();
							}}
						>
							{t("New chat")}
						</button>
					)}
					<button className="quiet square" onClick={() => toggleAdvisor(false)} aria-label={t("Close")}>
						×
					</button>
				</div>
			</div>

			{viaConnector && (showSettings || entries.length === 0) && (
				<ConnectorPanel
					token={settings.connectorToken}
					lastCall={link.lastCall}
					clientName={link.clientName}
					onBack={() => {
						update({ via: "key" });
						setShowSettings(true);
					}}
				/>
			)}
			{!viaConnector && showSettings && <ConnectPanel settings={settings} update={update} onDone={() => setShowSettings(false)} />}

			<div className="advisor-log" ref={scrollRef}>
				{entries.length === 0 && !showSettings && !viaConnector && (
					<div className="advisor-empty">
						<p>{t("Ask about this build. The assistant reads it and measures every suggestion with the Path of Building calculator.")}</p>
						<div className="starters">
							{STARTERS.map((starter) => (
								<button key={starter.label} onClick={() => void send(starter.text)}>
									{t(starter.label)}
								</button>
							))}
						</div>
						<p className="legend">
							{settings.mode === "suggest" ? t("The assistant makes proposals. Nothing changes until you click Apply.") : t("The assistant may change the build directly. Every step can be undone.")}
						</p>
					</div>
				)}
				{entries.map((entry, index) => {
					if (entry.kind === "user") return <div key={index} className="msg user">{entry.text}</div>;
					if (entry.kind === "assistant")
						return (
							<div key={index} className="msg assistant">
								<Markdown text={entry.text} />
							</div>
						);
					if (entry.kind === "notice") return <div key={index} className="msg notice">{entry.text}</div>;
					if (entry.kind === "error") return <div key={index} className="msg error">{entry.text}</div>;
					if (entry.kind === "applied")
						return (
							<div key={index} className="card applied">
								<div className="eyebrow">{t("Changed by the assistant")}</div>
								<h3>{entry.title}</h3>
								<Steps steps={entry.steps} />
								<Diff changes={entry.changes} />
								<button className="link" onClick={() => void step("undo")}>
									{t("Undo")}
								</button>
							</div>
						);
					return (
						<div key={index} className={`card proposal ${entry.state}`}>
							<div className="eyebrow">{t("Proposal")}</div>
							<h3>{entry.title}</h3>
							<p>{entry.reason}</p>
							<Steps steps={entry.steps} />
							<Diff changes={entry.changes} />
							{entry.warnings.length > 0 && <p className="bad">{entry.warnings.join(" · ")}</p>}
							{entry.state === "open" ? (
								<div className="start-row">
									<button className="primary" onClick={() => void applyProposal(entry)}>
										{t("Apply")}
									</button>
									<button
										className="quiet"
										onClick={() => {
											entry.state = "dismissed";
											refresh();
										}}
									>
										{t("Dismiss")}
									</button>
								</div>
							) : (
								<div className="legend">{entry.state === "applied" ? t("Applied") : t("Dismissed")}</div>
							)}
						</div>
					);
				})}
				{activity && <div className="msg activity">{activity}</div>}
			</div>

			<form
				className="advisor-input"
				onSubmit={(event) => {
					event.preventDefault();
					void send(draft);
				}}
			>
				{viaConnector && <p className="legend">{t("Chat in your own application. Proposals and changes show up here.")}</p>}
				{!viaConnector && <textarea
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							void send(draft);
						}
					}}
					rows={3}
					placeholder={t("Ask about your build …")}
				/>}
				<div className="start-row">
					<label className="check" title={t("Off: the assistant only proposes and you apply. On: it changes the build itself, and you can undo each step.")}>
						<input type="checkbox" checked={settings.mode === "edit"} onChange={(event) => update({ mode: event.target.checked ? "edit" : "suggest" })} />
						{t("May edit the build")}
					</label>
					<span className="grow" />
					{viaConnector ? null : busy ? (
						<button type="button" onClick={() => abortRef.current?.abort()}>
							{t("Stop")}
						</button>
					) : (
						<button type="submit" className="primary" disabled={!draft.trim()}>
							{t("Send")}
						</button>
					)}
				</div>
			</form>
		</aside>
	);
}

function Steps({ steps }: { steps: string[] }) {
	const shown = steps.slice(0, 8);
	return (
		<ul className="steps-list">
			{shown.map((line, index) => (
				<li key={index}>{line}</li>
			))}
			{steps.length > shown.length && <li className="more">{t("and {0} more", steps.length - shown.length)}</li>}
		</ul>
	);
}

function Diff({ changes }: { changes: StatDiff[] }) {
	if (changes.length === 0) return <p className="legend">{t("No changes to the displayed stats.")}</p>;
	const shown = changes.slice(0, 14);
	return (
		<table className="diff">
			<tbody>
				{shown.map((change) => (
					<tr key={change.label}>
						<td>{change.label}</td>
						<td className="num before">{change.before}</td>
						<td className="num">→ {change.after}</td>
					</tr>
				))}
				{changes.length > shown.length && (
					<tr>
						<td colSpan={3} className="more">
							{t("and {0} more", changes.length - shown.length)}
						</td>
					</tr>
				)}
			</tbody>
		</table>
	);
}

/** Connect once: which service, which key, which model. Afterwards the chat just works. */
function ConnectPanel({ settings, update, onDone }: { settings: AssistantSettings; update: (patch: Partial<AssistantSettings>) => void; onDone: () => void }) {
	const [models, setModels] = useState<string[]>([]);
	const [status, setStatus] = useState<{ text: string; bad?: boolean } | undefined>();
	const [working, setWorking] = useState(false);
	const preset = PRESETS.find((entry) => entry.id === settings.preset) ?? PRESETS[0]!;
	const needsKey = settings.preset !== "local";

	async function connect() {
		setWorking(true);
		setStatus({ text: t("Checking …") });
		try {
			const response = await fetch("/api/assistant/models", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: { kind: settings.kind, apiKey: settings.apiKey.trim() || "none", baseUrl: settings.baseUrl } }) });
			const payload = await response.json();
			if (!response.ok) throw new Error(payload?.error?.message ?? `Error ${response.status}`);
			const available = payload.models as string[];
			setModels(available);
			const model = settings.model.trim();
			if (!model) {
				setStatus({ text: t("The key works. Now choose one of the {0} models.", available.length) });
				return;
			}
			if (available.length > 0 && !available.includes(model)) {
				setStatus({ text: t("The key works, but \"{0}\" is not among its {1} models. Choose one from the list.", model, available.length), bad: true });
				return;
			}
			update({ connected: true });
			onDone();
		} catch (error) {
			update({ connected: false });
			setStatus({ text: error instanceof Error ? error.message : String(error), bad: true });
		} finally {
			setWorking(false);
		}
	}

	return (
		<div className="advisor-settings">
			<h3>{settings.connected ? t("Connected AI") : t("Connect your AI")}</h3>
			<p className="hint">{t("The assistant is your own: it runs at the service you choose, on your account. This site does not provide an AI and keeps nothing: your messages go to your service and back, and neither they nor your key are stored here.")}</p>
			<label>
				<span>{t("Service")}</span>
				<select
					value={settings.preset}
					onChange={(event) => {
						const next = PRESETS.find((entry) => entry.id === event.target.value)!;
						setModels([]);
						setStatus(undefined);
						update({ preset: next.id, kind: next.kind, baseUrl: next.baseUrl, model: next.modelHint, connected: false });
					}}
				>
					{PRESETS.map((entry) => (
						<option key={entry.id} value={entry.id}>
							{entry.label}
						</option>
					))}
				</select>
			</label>
			{settings.kind === "openai" && (
				<label>
					<span>{t("API address")}</span>
					<input value={settings.baseUrl ?? ""} onChange={(event) => update({ baseUrl: event.target.value.replace(/^https?:\/\/(?=https?:\/\/)/i, ""), connected: false })} spellCheck={false} />
				</label>
			)}
			{preset.note && <p className="legend">{t(preset.note)}</p>}
			<label>
				<span>{t("API key")}</span>
				<input type="password" value={settings.apiKey} onChange={(event) => update({ apiKey: event.target.value, connected: false })} placeholder={preset.keyHint} autoComplete="off" spellCheck={false} />
			</label>
			<label>
				<span>{t("Model")}</span>
				<input value={settings.model} onChange={(event) => update({ model: event.target.value })} list="assistant-models" placeholder={preset.modelHint || t("choose after checking the key")} spellCheck={false} />
				<datalist id="assistant-models">
					{models.map((model) => (
						<option key={model} value={model} />
					))}
				</datalist>
			</label>
			<label className="check wide" title={t("Off: the key is forgotten when you close this tab.")}>
				<input type="checkbox" checked={settings.remember !== false} onChange={(event) => update({ remember: event.target.checked })} />
				{t("Remember on this device")}
			</label>
			<div className="start-row">
				<button className="primary" disabled={working || (needsKey && !settings.apiKey.trim())} onClick={() => void connect()}>
					{settings.connected ? t("Check again") : t("Connect")}
				</button>
				{settings.connected && (
					<button
						className="quiet danger"
						onClick={() => {
							update({ apiKey: "", connected: false });
							setStatus({ text: t("Disconnected. The key was removed from this browser.") });
						}}
					>
						{t("Disconnect")}
					</button>
				)}
				{settings.connected && (
					<button className="quiet" onClick={onDone}>
						{t("Close")}
					</button>
				)}
			</div>
			{status && <p className={status.bad ? "bad" : "legend"}>{status.text}</p>}
			<p className="legend">
				{t("No API key, only a chat subscription?")}{" "}
				<button className="link" onClick={() => update({ via: "connector" })}>
					{t("Use your chat app instead")}
				</button>
			</p>
		</div>
	);
}
