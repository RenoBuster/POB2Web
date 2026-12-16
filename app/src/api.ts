import type { Summary } from "./types";

/** An error with a message that can be shown to the person as it is. */
export class ApiError extends Error {
	constructor(
		message: string,
		readonly code: string,
		readonly status: number,
	) {
		super(message);
		this.name = "ApiError";
	}
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	let response: Response;
	try {
		response = await fetch(path, { ...init, headers: init?.body ? { "content-type": "application/json", ...init.headers } : init?.headers });
	} catch {
		throw new ApiError("The server cannot be reached.", "offline", 0);
	}
	const payload = await response.json().catch(() => undefined);
	if (!response.ok) {
		throw new ApiError(payload?.error?.message ?? `Error ${response.status}`, payload?.error?.code ?? "http", response.status);
	}
	return payload as T;
}

export interface RpcReply<T> {
	result: T;
	canUndo: boolean;
	canRedo: boolean;
	changed: boolean;
}

export interface GuideStep {
	kind: "passive" | "ascendancy" | "skill" | "support" | "count" | "item";
	level: number;
	to?: number;
	step?: number;
	name: string;
	notable?: boolean;
	gain?: string;
	count?: number;
	skill?: string;
}

/** A file for the build planner in the game, and what is in it. */
export interface Guide {
	file: string;
	fileName: string;
	counts: { passives: number; skills: number; items: number };
	steps: GuideStep[];
	notes: string[];
	/** How many stages the skills have. */
	stretches: number;
}

/** How our part of an item filter marks things, from loud to quiet. */
export type FilterLook = "best" | "good" | "mark" | "base" | "plain" | "small";

export interface FilterMark {
	section: string;
	look: FilterLook;
	text: string;
	detail?: string;
}

/** An item filter for the game, and what it looks out for. */
/** Search texts for the game's stash and vendor windows, see web/server/src/highlight/make.ts. */
export interface Highlights {
	stages: {
		title?: string;
		from: number;
		to: number;
		whole?: boolean;
		searches: {
			id: "power" | "defence" | "both";
			text: string;
			finds: { text: string; gain?: number; what: "damage" | "defence" | "minions" | "comfort"; from?: number; slots: string[] }[];
			left: string[];
		}[];
	}[];
	notes: string[];
	measured: number;
	limit: number;
}

export interface ItemFilter {
	file: string;
	fileName: string;
	marks: FilterMark[];
	looks: Record<FilterLook, { border: number[]; background: number[]; size: number }>;
	notes: string[];
	base: { kind: "neversink"; version: string; strictness: number } | { kind: "own"; file: string };
}

export const api = {
	info: () => request<{ engine: import("./types").EngineInfo; update?: import("./types").UpdateStatus }>("/api/info"),
	tree: (version: string) => request<import("./types").TreeStatic>(`/api/tree/${version}`),
	presets: () => request<{ presets: import("./types").Preset[] }>("/api/presets"),
	createSession: (body: { input?: string; preset?: string; name?: string; classId?: number; ascendClassId?: number; level?: number }) =>
		request<{ sessionId: string; summary: Summary; source: string }>("/api/session", { method: "POST", body: JSON.stringify(body) }),
	rpc: <T>(sessionId: string, method: string, params: unknown = {}) =>
		request<RpcReply<T>>(`/api/session/${sessionId}/rpc`, { method: "POST", body: JSON.stringify({ method, params }) }),
	history: (sessionId: string, direction: "undo" | "redo") =>
		request<{ summary: Summary; canUndo: boolean; canRedo: boolean }>(`/api/session/${sessionId}/history/${direction}`, { method: "POST" }),
	restore: (sessionId: string, xml: string) =>
		request<{ summary: Summary; canUndo: boolean; canRedo: boolean }>(`/api/session/${sessionId}/restore`, { method: "POST", body: JSON.stringify({ xml }) }),
	guide: (sessionId: string, body: { name?: string; author?: string }) => request<Guide>(`/api/session/${sessionId}/guide`, { method: "POST", body: JSON.stringify(body) }),
	filter: (sessionId: string, body: { name?: string; strictness: number; others: string; own?: string }) =>
		request<ItemFilter>(`/api/session/${sessionId}/filter`, { method: "POST", body: JSON.stringify(body) }),
	highlights: (sessionId: string) => request<Highlights>(`/api/session/${sessionId}/highlights`, { method: "POST", body: "{}" }),
	exportBuild: (sessionId: string) => request<{ xml: string; code: string; name: string }>(`/api/session/${sessionId}/export`),
};
