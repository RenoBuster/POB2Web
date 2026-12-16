import { resolve } from "node:path";

const env = process.env;

function num(value: string | undefined, fallback: number): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) && value !== undefined && value !== "" ? parsed : fallback;
}

/** All runtime settings in one place. Every value can be set through the environment. */
export const config = {
	port: num(env.PORT, 8092),
	host: env.HOST ?? "0.0.0.0",
	/** Repository root: holds the untouched upstream `src/` and `runtime/lua/`. */
	repoRoot: resolve(env.POB_REPO ?? "../.."),
	luajit: env.POB_LUAJIT ?? "luajit",
	/** Development only: a full shell command that starts a worker somewhere else (e.g. over ssh). */
	workerCommand: env.POB_WORKER_CMD,
	/** How many builds may be held in memory at once. Each costs roughly 300 MB. */
	maxWorkers: Math.max(1, num(env.POB_MAX_WORKERS, 6)),
	idleMinutes: num(env.POB_IDLE_MINUTES, 20),
	callTimeoutMs: num(env.POB_CALL_TIMEOUT_MS, 45_000),
	dataDir: resolve(env.POB_DATA_DIR ?? "./data"),
	appDir: resolve(env.POB_APP_DIR ?? "../app/dist"),
	/** Where the update task on the host leaves its status (see web/scripts/update.sh). */
	stateDir: resolve(env.POB_STATE_DIR ?? "./state"),
	/** Sessions that were not touched for this long are deleted from disk. */
	sessionRetentionDays: num(env.POB_SESSION_DAYS, 30),
	/** Look for newer versions of NeverSink's item filter, the base of the filters we make. */
	filterUpdates: (env.POB_FILTER_UPDATES ?? "true") !== "false",
	/** Let the assistant talk to endpoints on private networks (a local Ollama, LM Studio, ...). */
	allowPrivateAiHosts: (env.POB_AI_ALLOW_PRIVATE ?? "true") !== "false",
};

export type Config = typeof config;
