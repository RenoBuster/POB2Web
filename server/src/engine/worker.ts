import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { config } from "../config.js";

/** An error the engine raised on purpose, with a message meant for the person using the app. */
export class EngineError extends Error {
	constructor(
		message: string,
		readonly code: string | undefined,
		readonly userFacing: boolean,
	) {
		super(message);
		this.name = "EngineError";
	}
}

/** The worker process died or stopped answering. The build has to be loaded into a new one. */
export class WorkerLostError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "WorkerLostError";
	}
}

interface Pending {
	resolve: (value: unknown) => void;
	reject: (error: Error) => void;
	timer: NodeJS.Timeout;
}

let workerCounter = 0;

/**
 * One LuaJIT process running the original Path of Building engine with exactly one build.
 * Calls are answered strictly one after another.
 */
export class EngineWorker {
	readonly name = `w${++workerCounter}`;
	readonly ready: Promise<{ version: string; bootSeconds: number; variant?: { name: string; title: string; about: string } }>;
	private readonly proc: ChildProcessWithoutNullStreams;
	private readonly pending = new Map<number, Pending>();
	private nextId = 1;
	private tail: Promise<unknown> = Promise.resolve();
	private stderrTail: string[] = [];
	dead = false;

	constructor() {
		const srcDir = join(config.repoRoot, "src");
		const workerEnv = {
			...process.env,
			HOME: process.env.HOME ?? "/tmp",
			LUA_PATH: "../runtime/lua/?.lua;../runtime/lua/?/init.lua;;",
			POB_ENGINE_PATH: "../web/engine",
		};
		this.proc = config.workerCommand
			? spawn(config.workerCommand, { shell: true, env: workerEnv })
			: spawn(config.luajit, ["../web/engine/worker.lua"], { cwd: srcDir, env: workerEnv });

		let resolveReady!: (value: { version: string; bootSeconds: number; variant?: { name: string; title: string; about: string } }) => void;
		let rejectReady!: (error: Error) => void;
		this.ready = new Promise((resolve, reject) => {
			resolveReady = resolve;
			rejectReady = reject;
		});
		// A caller may never look at `ready`; that must not crash the process.
		this.ready.catch(() => undefined);

		const lines = createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
		lines.on("line", (line) => {
			if (!line) return;
			let message: any;
			try {
				message = JSON.parse(line);
			} catch {
				return; // stray output; the protocol is JSON only
			}
			if (message.event === "ready") {
				resolveReady({ version: String(message.version), bootSeconds: Number(message.bootSeconds), variant: message.variant as { name: string; title: string; about: string } | undefined });
				return;
			}
			const entry = this.pending.get(message.id);
			if (!entry) return;
			this.pending.delete(message.id);
			clearTimeout(entry.timer);
			if (message.error) {
				entry.reject(new EngineError(String(message.error.message), message.error.code, Boolean(message.error.user)));
			} else {
				entry.resolve(message.result);
			}
		});

		this.proc.stderr.setEncoding("utf8");
		this.proc.stderr.on("data", (chunk: string) => {
			for (const line of chunk.split("\n")) {
				if (!line.trim()) continue;
				this.stderrTail.push(line);
				if (this.stderrTail.length > 40) this.stderrTail.shift();
				if (line.startsWith("rpc ") || line.includes("stack traceback") || line.startsWith("\t") || line.includes("failed")) {
					console.error(`[${this.name}] ${line}`);
				}
			}
		});

		const onGone = (reason: string) => {
			if (this.dead) return;
			this.dead = true;
			const error = new WorkerLostError(`engine worker ${this.name} stopped (${reason})`);
			rejectReady(error);
			for (const entry of this.pending.values()) {
				clearTimeout(entry.timer);
				entry.reject(error);
			}
			this.pending.clear();
		};
		this.proc.on("exit", (code, signal) => onGone(`exit ${code ?? signal}`));
		this.proc.on("error", (error) => onGone(error.message));
		// Writing to a worker that just died must surface as WorkerLostError, not as an unhandled stream error.
		this.proc.stdin.on("error", () => undefined);
	}

	/** Run one engine call. Calls are queued, so a slow one delays the ones behind it. */
	call<T = unknown>(method: string, params: unknown = {}, timeoutMs = config.callTimeoutMs): Promise<T> {
		const run = async (): Promise<T> => {
			await this.ready;
			if (this.dead) throw new WorkerLostError(`engine worker ${this.name} is gone`);
			const id = this.nextId++;
			return await new Promise<T>((resolve, reject) => {
				const timer = setTimeout(() => {
					this.pending.delete(id);
					// A call that does not return leaves the engine in an unknown state.
					this.kill();
					reject(new WorkerLostError(`engine call ${method} timed out`));
				}, timeoutMs);
				this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
				this.proc.stdin.write(JSON.stringify({ id, method, params }) + "\n");
			});
		};
		const result = this.tail.then(run, run);
		this.tail = result.catch(() => undefined);
		return result;
	}

	kill(): void {
		if (this.dead) return;
		this.proc.kill("SIGKILL");
	}

	lastLog(): string {
		return this.stderrTail.join("\n");
	}
}
