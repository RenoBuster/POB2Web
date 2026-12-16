import { useEffect, useState } from "react";
import { t } from "../i18n";
import { copyText } from "../format";
import type { AssistantSettings } from "./settings";

/** Make sure this browser has a connector address and that it points at the open build. */
export async function syncConnector(settings: AssistantSettings, sessionId: string | undefined, update: (patch: Partial<AssistantSettings>) => void): Promise<string | undefined> {
	const body = JSON.stringify({ sessionId, mode: settings.mode });
	const headers = { "content-type": "application/json" };
	if (settings.connectorToken) {
		const response = await fetch(`/api/connector/${settings.connectorToken}`, { method: "PUT", headers, body }).catch(() => undefined);
		if (response?.ok) return settings.connectorToken;
		if (response && response.status !== 404) return settings.connectorToken;
	}
	const created = await fetch("/api/connector", { method: "POST", headers, body })
		.then((response) => (response.ok ? (response.json() as Promise<{ token: string }>) : undefined))
		.catch(() => undefined);
	if (created?.token) update({ connectorToken: created.token });
	return created?.token;
}

export function connectorUrl(token: string): string {
	return `${location.origin}/mcp/${token}`;
}

/** How to plug the build into a chat application the person already uses. */
export function ConnectorPanel({ token, lastCall, clientName, onBack }: { token: string | undefined; lastCall?: number; clientName?: string; onBack: () => void }) {
	const [copied, setCopied] = useState(false);
	const [, tick] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => tick((value) => value + 1), 5000);
		return () => clearInterval(timer);
	}, []);

	const url = token ? connectorUrl(token) : "";
	const reachable = location.protocol === "https:";
	const connected = lastCall !== undefined && Date.now() - lastCall < 10 * 60_000;

	return (
		<div className="connector">
			<h3>{t("Use an external chat app")}</h3>
			<p className="hint">{t("For people without an API key: chat subscriptions (Claude, ChatGPT) cannot be used from inside another website, so the conversation takes place in that app. It gets the same tools as the chat here and works on the build that is open on this page.")}</p>
			<label className="eyebrow" htmlFor="connector-url">
				{t("Your connector address")}
			</label>
			<div className="start-row">
				<input id="connector-url" className="grow" readOnly value={url || t("Loading …")} onFocus={(event) => event.target.select()} spellCheck={false} />
				<button
					disabled={!url}
					onClick={() => {
						void copyText(url);
						setCopied(true);
						setTimeout(() => setCopied(false), 1600);
					}}
				>
					{copied ? t("Copied") : t("Copy")}
				</button>
			</div>
			<p className="legend">{t("Treat this address like a password: whoever has it can read and change the build you have open.")}</p>
			<ol className="connector-steps">
				<li>{t("In your chat application, add a custom connector (also called a remote MCP server) and paste the address. No sign-in is needed.")}</li>
				<li>{t("Keep this page open with the build you want to talk about.")}</li>
				<li>{t("Ask in your chat application, for example: \"Analyse my Path of Building build.\"")}</li>
			</ol>
			{!reachable && (
				<p className="legend warn">
					{t("This page is opened at {0}, which chat services on the internet (claude.ai, ChatGPT) cannot reach. They need this site to be available under a public https:// address. Programs running on your own computer or network, such as Claude Desktop or Claude Code, can use the address as it is.", location.host)}
				</p>
			)}
			<button className="link" onClick={onBack}>
				{t("← Chat on this page with an API key instead")}
			</button>
			<p className={connected ? "connector-state on" : "connector-state"}>
				{connected ? t("Connected{0}. Proposals and changes from your chat appear below.", clientName ? ` (${clientName})` : "") : t("Waiting for your chat application to connect …")}
			</p>
		</div>
	);
}
