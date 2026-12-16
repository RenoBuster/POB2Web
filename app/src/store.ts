import { create } from "zustand";
import { api, ApiError, type RpcReply } from "./api";
import { library, newBuildKey, type SavedBuild } from "./library";
import type { EngineInfo, Summary, TreeState, TreeStatic, UpdateStatus } from "./types";

export type Tab = "tree" | "skills" | "items" | "config" | "calcs" | "notes";

export interface Toast {
	id: number;
	text: string;
	kind: "info" | "error";
	action?: { label: string; run: () => void };
}

interface AppState {
	info?: EngineInfo;
	update?: UpdateStatus;
	/** Which saved build is open (key in the browser library). */
	buildKey?: string;
	sessionId?: string;
	summary?: Summary;
	canUndo: boolean;
	canRedo: boolean;
	tree?: TreeStatic;
	treeState?: TreeState;
	tab: Tab;
	opening: boolean;
	pending: number;
	toasts: Toast[];
	advisorOpen: boolean;
	/** Increases whenever the build may have changed outside the usual call results. */
	epoch: number;

	boot: () => Promise<void>;
	setTab: (tab: Tab) => void;
	toggleAdvisor: (open?: boolean) => void;
	notify: (text: string, kind?: Toast["kind"], action?: Toast["action"]) => void;
	dismiss: (id: number) => void;
	startBuild: (init: { input?: string; preset?: string; name?: string; classId?: number; ascendClassId?: number }) => Promise<void>;
	openSaved: (key: string) => Promise<void>;
	closeBuild: () => void;
	call: <T>(method: string, params?: unknown, options?: { quiet?: boolean }) => Promise<T>;
	step: (direction: "undo" | "redo") => Promise<void>;
	restoreXml: (xml: string) => Promise<void>;
	saveNow: () => Promise<SavedBuild | undefined>;
}

let toastId = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function setRoute(buildKey?: string) {
	const target = buildKey ? `#/b/${buildKey}` : "#/";
	if (location.hash !== target) history.pushState(null, "", target);
}

export const useApp = create<AppState>((set, get) => {
	const applyResult = (result: unknown) => {
		if (!result || typeof result !== "object") return;
		const data = result as { summary?: Summary; tree?: TreeState };
		const patch: Partial<AppState> = {};
		// A summary is recognisable by its stat rows; other results are returned untouched.
		if (data.summary?.stats) patch.summary = data.summary;
		else if ((result as Summary).stats && (result as Summary).className) patch.summary = result as Summary;
		if (data.tree?.allocated) patch.treeState = data.tree;
		if (Object.keys(patch).length) set(patch);
	};

	const loadTreeFor = async (summary: Summary) => {
		if (get().tree?.version === summary.treeVersion) return;
		set({ tree: undefined });
		const tree = await api.tree(summary.treeVersion);
		set({ tree });
	};

	const scheduleSave = () => {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void get().saveNow(), 1200);
	};

	const enterBuild = async (sessionId: string, summary: Summary, buildKey: string) => {
		set({ sessionId, summary, buildKey, canUndo: false, canRedo: false, treeState: undefined, epoch: get().epoch + 1 });
		setRoute(buildKey);
		await Promise.all([loadTreeFor(summary), get().call<TreeState>("tree.state", {}, { quiet: true }).then((treeState) => set({ treeState }))]);
	};

	return {
		tab: "tree",
		canUndo: false,
		canRedo: false,
		opening: false,
		pending: 0,
		toasts: [],
		advisorOpen: localStorage.getItem("pob2.advisor") === "open",
		epoch: 0,

		boot: async () => {
			try {
				const { engine, update } = await api.info();
				set({ info: engine, update });
			} catch (error) {
				get().notify(error instanceof Error ? error.message : String(error), "error");
			}
			const match = location.hash.match(/^#\/b\/([\w-]+)/);
			if (match?.[1]) await get().openSaved(match[1]);
		},

		setTab: (tab) => set({ tab }),

		toggleAdvisor: (open) => {
			const next = open ?? !get().advisorOpen;
			localStorage.setItem("pob2.advisor", next ? "open" : "closed");
			set({ advisorOpen: next });
		},

		notify: (text, kind = "info", action) => {
			const id = ++toastId;
			set({ toasts: [...get().toasts.slice(-2), { id, text, kind, action }] });
			setTimeout(() => get().dismiss(id), kind === "error" ? 9000 : 5000);
		},

		dismiss: (id) => set({ toasts: get().toasts.filter((toast) => toast.id !== id) }),

		startBuild: async (init) => {
			set({ opening: true });
			try {
				const created = await api.createSession(init);
				const key = newBuildKey();
				// Before loading, so that a click on another tab in the meantime is not undone.
				set({ tab: "tree" });
				await enterBuild(created.sessionId, created.summary, key);
				await get().saveNow();
			} catch (error) {
				get().notify(error instanceof Error ? error.message : String(error), "error");
				throw error;
			} finally {
				set({ opening: false });
			}
		},

		openSaved: async (key) => {
			const saved = await library.get(key);
			if (!saved) {
				setRoute();
				return;
			}
			set({ opening: true });
			try {
				// Prefer the server's working copy; fall back to the copy kept in this browser.
				if (saved.sessionId) {
					try {
						const reply = await api.rpc<Summary>(saved.sessionId, "build.summary");
						await enterBuild(saved.sessionId, reply.result, key);
						set({ canUndo: reply.canUndo, canRedo: reply.canRedo });
						return;
					} catch (error) {
						if (!(error instanceof ApiError) || error.status !== 404) throw error;
					}
				}
				const created = await api.createSession({ input: saved.xml, name: saved.name });
				await library.put({ ...saved, sessionId: created.sessionId });
				await enterBuild(created.sessionId, created.summary, key);
			} catch (error) {
				get().notify(error instanceof Error ? error.message : String(error), "error");
				setRoute();
			} finally {
				set({ opening: false });
			}
		},

		closeBuild: () => {
			void get().saveNow();
			set({ sessionId: undefined, summary: undefined, buildKey: undefined, treeState: undefined, canUndo: false, canRedo: false });
			setRoute();
		},

		call: async <T,>(method: string, params: unknown = {}, options?: { quiet?: boolean }): Promise<T> => {
			const attempt = async (): Promise<RpcReply<T>> => {
				const sessionId = get().sessionId;
				if (!sessionId) throw new ApiError("No build is open.", "no_build", 0);
				return api.rpc<T>(sessionId, method, params);
			};
			set({ pending: get().pending + 1 });
			try {
				let reply: RpcReply<T>;
				try {
					reply = await attempt();
				} catch (error) {
					// The server forgot the session (restart, cleanup): put the build back from this browser.
					const key = get().buildKey;
					if (error instanceof ApiError && error.status === 404 && key) {
						const saved = await library.get(key);
						if (!saved) throw error;
						const created = await api.createSession({ input: saved.xml, name: saved.name });
						await library.put({ ...saved, sessionId: created.sessionId });
						set({ sessionId: created.sessionId });
						reply = await attempt();
					} else {
						throw error;
					}
				}
				applyResult(reply.result);
				set({ canUndo: reply.canUndo, canRedo: reply.canRedo });
				if (reply.changed) scheduleSave();
				return reply.result;
			} catch (error) {
				if (!options?.quiet) get().notify(error instanceof Error ? error.message : String(error), "error");
				throw error;
			} finally {
				set({ pending: get().pending - 1 });
			}
		},

		step: async (direction) => {
			const sessionId = get().sessionId;
			if (!sessionId) return;
			try {
				const reply = await api.history(sessionId, direction);
				set({ summary: reply.summary, canUndo: reply.canUndo, canRedo: reply.canRedo, epoch: get().epoch + 1 });
				const treeState = await get().call<TreeState>("tree.state", {}, { quiet: true });
				set({ treeState });
				scheduleSave();
			} catch (error) {
				get().notify(error instanceof Error ? error.message : String(error), "error");
			}
		},

		restoreXml: async (xml) => {
			const sessionId = get().sessionId;
			if (!sessionId) return;
			const reply = await api.restore(sessionId, xml);
			set({ summary: reply.summary, canUndo: reply.canUndo, canRedo: reply.canRedo, epoch: get().epoch + 1 });
			const treeState = await get().call<TreeState>("tree.state", {}, { quiet: true });
			set({ treeState });
			scheduleSave();
		},

		saveNow: async () => {
			clearTimeout(saveTimer);
			const { sessionId, buildKey, summary } = get();
			if (!sessionId || !buildKey || !summary) return undefined;
			try {
				const exported = await api.exportBuild(sessionId);
				const latest = get().summary ?? summary;
				const saved: SavedBuild = {
					key: buildKey,
					name: exported.name || latest.name,
					className: latest.className,
					ascendClassName: latest.ascendClassName,
					level: latest.level,
					mainSkill: latest.mainSkillName,
					updated: Date.now(),
					sessionId,
					xml: exported.xml,
				};
				await library.put(saved);
				return saved;
			} catch {
				return undefined; // saving again after the next change is good enough
			}
		},
	};
});

window.addEventListener("popstate", () => {
	const match = location.hash.match(/^#\/b\/([\w-]+)/);
	const state = useApp.getState();
	if (match?.[1]) {
		if (match[1] !== state.buildKey) void state.openSaved(match[1]);
	} else if (state.buildKey) {
		state.closeBuild();
	}
});
