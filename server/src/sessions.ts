import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "./config.js";
import { EngineError, EngineWorker, WorkerLostError } from "./engine/worker.js";

const UNDO_LIMIT = 60;

/** Engine calls that only read. Everything else may change the build and is tracked for undo. */
const READ_ONLY_PREFIXES = ["filter.facts", "combos.get", "minions.library", "minions.rank", "army.get", "army.plan", "skills.interactions", "config.scan", "tree.static", "tree.state", "tree.path", "tree.tooltip", "tree.search", "tree.rank", "build.summary", "build.saveXml", "build.notes.get", "build.violations", "items.affixes", "items.craft", "items.checkPossible", "items.searchUniques", "items.searchBases", "items.types", "items.effects", "items.checkUniques", "skills.searchGems", "skills.previewGem", "skills.gemTooltip", "skills.compare", "skills.rankSupports", "skills.rankAll"];
const READ_ONLY_PATTERN = /\.(list|get|search|tooltip|schema|sections|breakdown|preview|options|describe|compare|state|static|path|summary|power|info)$/;

export function isReadOnly(method: string): boolean {
	return READ_ONLY_PREFIXES.includes(method) || READ_ONLY_PATTERN.test(method);
}

/** A direct line to the engine of one session, valid only inside `trial` or `batch`. */
export type EngineCall = <T = any>(method: string, params?: unknown) => Promise<T>;

export class SessionNotFoundError extends Error {
	constructor() {
		super("session not found");
		this.name = "SessionNotFoundError";
	}
}

export interface BuildInit {
	kind: "new" | "xml" | "planner";
	xml?: string;
	planner?: { plan: unknown; name: string; date?: string };
	name?: string;
	classId?: number;
	ascendClassId?: number;
	level?: number;
}

interface StoredSession {
	xml: string;
	name: string;
	updated: number;
}

class Session {
	worker: EngineWorker | undefined;
	/** The last saved state of the build. The worker is only a cache of this. */
	xml = "";
	name = "";
	undo: string[] = [];
	redo: string[] = [];
	lastUsed = Date.now();
	private chain: Promise<unknown> = Promise.resolve();
	saveTimer: NodeJS.Timeout | undefined;

	constructor(readonly id: string) {}

	/** Everything that touches one session runs one after another. */
	exclusive<T>(task: () => Promise<T>): Promise<T> {
		const result = this.chain.then(task, task);
		this.chain = result.catch(() => undefined);
		return result;
	}
}

export class SessionManager {
	private readonly sessions = new Map<string, Session>();
	private spare: EngineWorker | undefined;
	private readonly sessionDir = join(config.dataDir, "sessions");
	engineVersion = "?";
	/** Set when the engine runs with changed game data (a preview site), see web/engine/overlay.lua. */
	variant: { name: string; title: string; about: string } | undefined;

	async start(): Promise<void> {
		await mkdir(this.sessionDir, { recursive: true });
		await this.pruneStored();
		this.warmSpare();
		if (this.spare) {
			const ready = await this.spare.ready;
			this.engineVersion = ready.version;
			this.variant = ready.variant;
		}
		setInterval(() => this.evictIdle(), 60_000).unref();
	}

	private warmSpare(): void {
		if (this.spare && !this.spare.dead) return;
		if (this.activeWorkers() >= config.maxWorkers) return;
		this.spare = new EngineWorker();
		this.spare.ready.catch((error) => console.error("spare worker failed to start:", error.message));
	}

	private activeWorkers(): number {
		let count = 0;
		for (const session of this.sessions.values()) {
			if (session.worker && !session.worker.dead) count++;
		}
		return count;
	}

	private evictIdle(): void {
		const limit = Date.now() - config.idleMinutes * 60_000;
		for (const session of this.sessions.values()) {
			if (session.worker && session.lastUsed < limit) this.park(session);
		}
		// Sessions without a worker only cost their XML; drop them from memory after a day.
		const dayAgo = Date.now() - 24 * 3600_000;
		for (const [id, session] of this.sessions) {
			if (!session.worker && session.lastUsed < dayAgo) this.sessions.delete(id);
		}
	}

	/** Free a session's worker. The build stays available through its saved XML. */
	private park(session: Session): void {
		session.worker?.kill();
		session.worker = undefined;
	}

	private async takeWorker(forSession: Session): Promise<EngineWorker> {
		while (this.activeWorkers() >= config.maxWorkers) {
			let oldest: Session | undefined;
			for (const session of this.sessions.values()) {
				if (session === forSession || !session.worker || session.worker.dead) continue;
				if (!oldest || session.lastUsed < oldest.lastUsed) oldest = session;
			}
			if (!oldest) break;
			this.park(oldest);
		}
		let worker = this.spare;
		this.spare = undefined;
		if (!worker || worker.dead) worker = new EngineWorker();
		await worker.ready;
		setTimeout(() => this.warmSpare(), 50);
		return worker;
	}

	/** Make sure the session has a live worker holding its build. */
	private async ensureWorker(session: Session): Promise<EngineWorker> {
		if (session.worker && !session.worker.dead) return session.worker;
		const worker = await this.takeWorker(session);
		try {
			if (session.xml) {
				await worker.call("build.loadXml", { xml: session.xml, name: session.name });
			} else {
				await worker.call("build.new", { name: session.name });
			}
		} catch (error) {
			worker.kill();
			throw error;
		}
		session.worker = worker;
		return worker;
	}

	private scheduleSave(session: Session): void {
		if (session.saveTimer) return;
		session.saveTimer = setTimeout(() => {
			session.saveTimer = undefined;
			const stored: StoredSession = { xml: session.xml, name: session.name, updated: Date.now() };
			writeFile(join(this.sessionDir, `${session.id}.json`), JSON.stringify(stored)).catch((error) => {
				console.error("could not store session", session.id, error.message);
			});
		}, 1500);
		session.saveTimer.unref();
	}

	private async pruneStored(): Promise<void> {
		const limit = Date.now() - config.sessionRetentionDays * 24 * 3600_000;
		for (const file of await readdir(this.sessionDir).catch(() => [] as string[])) {
			const path = join(this.sessionDir, file);
			const info = await stat(path).catch(() => undefined);
			if (info && info.mtimeMs < limit) await rm(path, { force: true });
		}
	}

	private async find(id: string): Promise<Session> {
		if (!/^[a-f0-9]{32}$/.test(id)) throw new SessionNotFoundError();
		const known = this.sessions.get(id);
		if (known) return known;
		const raw = await readFile(join(this.sessionDir, `${id}.json`), "utf8").catch(() => undefined);
		if (!raw) throw new SessionNotFoundError();
		const stored = JSON.parse(raw) as StoredSession;
		// Another request may have loaded it while we were reading.
		const raced = this.sessions.get(id);
		if (raced) return raced;
		const session = new Session(id);
		session.xml = stored.xml;
		session.name = stored.name;
		this.sessions.set(id, session);
		return session;
	}

	private async snapshot(session: Session, worker: EngineWorker): Promise<boolean> {
		const saved = await worker.call<{ xml: string; name: string }>("build.saveXml");
		session.name = saved.name;
		if (saved.xml === session.xml) return false;
		if (session.xml) {
			session.undo.push(session.xml);
			if (session.undo.length > UNDO_LIMIT) session.undo.shift();
		}
		session.redo = [];
		session.xml = saved.xml;
		this.scheduleSave(session);
		return true;
	}

	async create(init: BuildInit): Promise<{ id: string; summary: unknown }> {
		const session = new Session(randomBytes(16).toString("hex"));
		session.name = init.name ?? "";
		return session.exclusive(async () => {
			const worker = await this.takeWorker(session);
			let summary: unknown;
			try {
				summary =
					init.kind === "xml"
						? await worker.call("build.loadXml", { xml: init.xml, name: init.name })
						: init.kind === "planner"
						? await worker.call("build.fromPlanner", { ...init.planner, name: init.name || init.planner?.name })
						: await worker.call("build.new", { name: init.name, classId: init.classId, ascendClassId: init.ascendClassId, level: init.level });
			} catch (error) {
				worker.kill();
				throw error;
			}
			session.worker = worker;
			this.sessions.set(session.id, session);
			await this.snapshot(session, worker);
			session.undo = [];
			return { id: session.id, summary };
		});
	}

	/** Run an engine call for a session. A lost worker is replaced once, transparently. */
	async call<T = unknown>(id: string, method: string, params: unknown): Promise<{ result: T; canUndo: boolean; canRedo: boolean; changed: boolean }> {
		const session = await this.find(id);
		session.lastUsed = Date.now();
		return session.exclusive(async () => {
			const attempt = async () => {
				const worker = await this.ensureWorker(session);
				const result = await worker.call<T>(method, params);
				const changed = isReadOnly(method) ? false : await this.snapshot(session, worker);
				return { result, canUndo: session.undo.length > 0, canRedo: session.redo.length > 0, changed };
			};
			try {
				return await attempt();
			} catch (error) {
				if (error instanceof WorkerLostError) {
					session.worker = undefined;
					return await attempt();
				}
				if (error instanceof EngineError && !isReadOnly(method) && session.worker && !session.worker.dead) {
					// A failed change may have been applied halfway. Go back to the last good state.
					await session.worker.call("build.loadXml", { xml: session.xml, name: session.name }).catch(() => this.park(session));
				}
				throw error;
			}
		});
	}

	/**
	 * Try something on the build and put everything back afterwards. Nothing is saved and the
	 * undo history is left alone. Used to measure what a proposed change would do.
	 */
	async trial<T>(id: string, work: (call: EngineCall) => Promise<T>): Promise<T> {
		const session = await this.find(id);
		session.lastUsed = Date.now();
		return session.exclusive(async () => {
			const worker = await this.ensureWorker(session);
			await this.snapshot(session, worker);
			try {
				return await work((method, params) => worker.call(method, params ?? {}));
			} finally {
				await worker.call("build.loadXml", { xml: session.xml, name: session.name }).catch(() => this.park(session));
			}
		});
	}

	/** Apply several changes as one step: all of them or none, and a single undo entry. */
	async batch<T>(id: string, work: (call: EngineCall) => Promise<T>): Promise<{ result: T; canUndo: boolean; canRedo: boolean }> {
		const session = await this.find(id);
		session.lastUsed = Date.now();
		return session.exclusive(async () => {
			const worker = await this.ensureWorker(session);
			await this.snapshot(session, worker);
			try {
				const result = await work((method, params) => worker.call(method, params ?? {}));
				await this.snapshot(session, worker);
				return { result, canUndo: session.undo.length > 0, canRedo: session.redo.length > 0 };
			} catch (error) {
				await worker.call("build.loadXml", { xml: session.xml, name: session.name }).catch(() => this.park(session));
				throw error;
			}
		});
	}

	async step(id: string, direction: "undo" | "redo"): Promise<{ summary: unknown; canUndo: boolean; canRedo: boolean }> {
		const session = await this.find(id);
		session.lastUsed = Date.now();
		return session.exclusive(async () => {
			const from = direction === "undo" ? session.undo : session.redo;
			const to = direction === "undo" ? session.redo : session.undo;
			const target = from.pop();
			if (target === undefined) {
				const worker = await this.ensureWorker(session);
				return { summary: await worker.call("build.summary"), canUndo: session.undo.length > 0, canRedo: session.redo.length > 0 };
			}
			to.push(session.xml);
			session.xml = target;
			this.scheduleSave(session);
			const worker = await this.ensureWorker(session);
			const summary = await worker.call("build.loadXml", { xml: target, name: session.name });
			return { summary, canUndo: session.undo.length > 0, canRedo: session.redo.length > 0 };
		});
	}

	/** Replace the session's build with a saved state (used to discard a batch of changes). */
	async restore(id: string, xml: string): Promise<{ summary: unknown; canUndo: boolean; canRedo: boolean }> {
		const session = await this.find(id);
		return session.exclusive(async () => {
			const worker = await this.ensureWorker(session);
			const summary = await worker.call("build.loadXml", { xml, name: session.name });
			await this.snapshot(session, worker);
			return { summary, canUndo: session.undo.length > 0, canRedo: session.redo.length > 0 };
		});
	}

	async exportXml(id: string): Promise<{ xml: string; name: string }> {
		const session = await this.find(id);
		return session.exclusive(async () => {
			const worker = await this.ensureWorker(session);
			await this.snapshot(session, worker);
			return { xml: session.xml, name: session.name };
		});
	}

	async remove(id: string): Promise<void> {
		const session = this.sessions.get(id);
		if (session) {
			this.park(session);
			clearTimeout(session.saveTimer);
			this.sessions.delete(id);
		}
		if (/^[a-f0-9]{32}$/.test(id)) await rm(join(this.sessionDir, `${id}.json`), { force: true });
	}

	/** A worker that is not tied to a build, for data that is the same for everyone. */
	async shared<T>(method: string, params: unknown): Promise<T> {
		this.warmSpare();
		const worker = this.spare ?? new EngineWorker();
		if (!this.spare) this.spare = worker;
		return worker.call<T>(method, params);
	}

	stats() {
		return { sessions: this.sessions.size, workers: this.activeWorkers(), maxWorkers: config.maxWorkers, spare: Boolean(this.spare && !this.spare.dead) };
	}

	shutdown(): void {
		for (const session of this.sessions.values()) session.worker?.kill();
		this.spare?.kill();
	}
}
