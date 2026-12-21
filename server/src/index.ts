import Fastify, { type FastifyReply } from "fastify";
import compress from "@fastify/compress";
import fastifyStatic from "@fastify/static";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { config } from "./config.js";
import { withIcons } from "./icons.js";
import { EngineError, WorkerLostError } from "./engine/worker.js";
import { SessionManager, SessionNotFoundError } from "./sessions.js";
import { ImportError, encodeBuildCode, resolveBuildInput } from "./buildcode.js";
import { registerAssistantRoutes } from "./ai/route.js";
import { registerConnectorRoutes } from "./ai/mcp.js";
import { fileNameOf, makeFilter, type FilterFacts } from "./filter/make.js";
import { askFacts, makeHighlights, type HighlightFacts, type Highlights } from "./highlight/make.js";

const sessions = new SessionManager();

const app = Fastify({
	logger: { level: process.env.LOG_LEVEL ?? "warn" },
	bodyLimit: 8 * 1024 * 1024,
	trustProxy: true,
});

await app.register(compress, { threshold: 2048 });

function sendError(reply: FastifyReply, error: unknown) {
	if (error instanceof SessionNotFoundError) {
		return reply.code(404).send({ error: { message: "This session no longer exists.", code: "session_not_found" } });
	}
	if (error instanceof ImportError) {
		return reply.code(400).send({ error: { message: error.message, code: error.code } });
	}
	if (error instanceof EngineError) {
		return reply.code(error.userFacing ? 400 : 500).send({
			error: { message: error.userFacing ? error.message : "The calculation ran into an error.", code: error.code ?? "engine_error", detail: error.userFacing ? undefined : error.message },
		});
	}
	if (error instanceof WorkerLostError) {
		return reply.code(503).send({ error: { message: "The calculation engine was restarted. Please try again.", code: "engine_restarted" } });
	}
	app.log.error(error);
	return reply.code(500).send({ error: { message: "Unexpected error.", code: "internal" } });
}

// --- General information -------------------------------------------------------------------

app.get("/api/health", async () => ({ ok: true, ...sessions.stats() }));

let infoCache: unknown;
app.get("/api/info", async (_request, reply) => {
	try {
		infoCache ??= await sessions.shared("sys.info", {});
		// Written by the update task on the host; absent when updates are done by hand.
		const update = await readFile(join(config.stateDir, "update.json"), "utf8")
			.then((text) => JSON.parse(text) as unknown)
			.catch(() => undefined);
		return { engine: infoCache, server: sessions.stats(), update };
	} catch (error) {
		return sendError(reply, error);
	}
});

const treeCache = new Map<string, { body: string; icons?: Buffer }>();
async function treeOf(version: string) {
	let found = treeCache.get(version);
	if (!found) {
		const { tree, pack } = await withIcons(version, await sessions.shared("tree.static", { version }));
		treeCache.set(version, (found = { body: JSON.stringify(tree), icons: pack?.data }));
	}
	return found;
}
app.get<{ Params: { version: string } }>("/api/tree/:version", async (request, reply) => {
	const version = request.params.version;
	if (!/^\d+_\d+(_\w+)?$/.test(version)) return reply.code(400).send({ error: { message: "bad version", code: "bad_tree_version" } });
	try {
		const { body } = await treeOf(version);
		// The tree of a game version never changes within one engine version.
		reply.header("cache-control", "public, max-age=3600").type("application/json");
		return body;
	} catch (error) {
		return sendError(reply, error);
	}
});

// The address carries a checksum, so it may be kept for good.
app.get<{ Params: { version: string } }>("/api/tree/:version/icons", async (request, reply) => {
	const version = request.params.version;
	if (!/^\d+_\d+(_\w+)?$/.test(version)) return reply.code(400).send({ error: { message: "bad version", code: "bad_tree_version" } });
	try {
		const { icons } = await treeOf(version);
		if (!icons) return reply.code(404).send({ error: { message: "This tree has no textures.", code: "no_icons" } });
		return reply.header("cache-control", "public, max-age=604800, immutable").type("application/octet-stream").send(icons);
	} catch (error) {
		return sendError(reply, error);
	}
});

// --- Sessions ------------------------------------------------------------------------------

// --- Saved builds that ship with the app (web/presets) ---------------------------------------

const presetDir = join(config.repoRoot, "web", "presets");

async function readPreset(id: string): Promise<{ meta: Record<string, unknown>; xml: string } | undefined> {
	if (!/^[a-z0-9-]{1,80}$/.test(id)) return undefined;
	const [meta, xml] = await Promise.all([readFile(join(presetDir, `${id}.json`), "utf8").catch(() => undefined), readFile(join(presetDir, `${id}.xml`), "utf8").catch(() => undefined)]);
	if (!meta || !xml) return undefined;
	return { meta: JSON.parse(meta) as Record<string, unknown>, xml };
}

app.get("/api/presets", async () => {
	const files = await readdir(presetDir).catch(() => [] as string[]);
	const presets = [];
	for (const file of files.filter((entry) => entry.endsWith(".json")).sort()) {
		const id = file.replace(/\.json$/, "");
		const preset = await readPreset(id);
		if (preset) presets.push({ id, ...preset.meta });
	}
	return { presets };
});

interface CreateBody {
	/** One of the saved builds that ship with the app. */
	preset?: string;
	/** A share link, a build code or build XML. Leave out to start an empty build. */
	input?: string;
	name?: string;
	classId?: number;
	ascendClassId?: number;
	level?: number;
}

app.post<{ Body: CreateBody }>("/api/session", async (request, reply) => {
	const body = request.body ?? {};
	try {
		if (typeof body.preset === "string") {
			const preset = await readPreset(body.preset);
			if (!preset) return reply.code(404).send({ error: { message: "This saved build does not exist.", code: "preset_not_found" } });
			const created = await sessions.create({ kind: "xml", xml: preset.xml, name: String(preset.meta.name ?? body.preset) });
			return { sessionId: created.id, summary: created.summary, source: "preset" };
		}
		if (typeof body.input === "string" && body.input.trim()) {
			const resolved = await resolveBuildInput(body.input);
			const created = "planner" in resolved ? await sessions.create({ kind: "planner", planner: resolved.planner, name: body.name }) : await sessions.create({ kind: "xml", xml: resolved.xml, name: body.name });
			return { sessionId: created.id, summary: created.summary, source: resolved.source };
		}
		const created = await sessions.create({ kind: "new", name: body.name, classId: body.classId, ascendClassId: body.ascendClassId, level: body.level });
		return { sessionId: created.id, summary: created.summary, source: "new" };
	} catch (error) {
		return sendError(reply, error);
	}
});

const RPC_METHOD = /^(build|tree|sets|skills|items|config|calcs|combos|army|minions|data)\.[A-Za-z.]+$/;
const RPC_BLOCKED = new Set(["build.loadXml", "build.new"]);

app.post<{ Params: { id: string }; Body: { method: string; params?: unknown } }>("/api/session/:id/rpc", async (request, reply) => {
	const { method, params } = request.body ?? ({} as { method: string; params?: unknown });
	if (typeof method !== "string" || !RPC_METHOD.test(method) || RPC_BLOCKED.has(method)) {
		return reply.code(400).send({ error: { message: "Unknown call.", code: "unknown_method" } });
	}
	try {
		return await sessions.call(request.params.id, method, params ?? {});
	} catch (error) {
		return sendError(reply, error);
	}
});

app.post<{ Params: { id: string; direction: string } }>("/api/session/:id/history/:direction", async (request, reply) => {
	const direction = request.params.direction;
	if (direction !== "undo" && direction !== "redo") return reply.code(400).send({ error: { message: "bad direction", code: "bad_request" } });
	try {
		return await sessions.step(request.params.id, direction);
	} catch (error) {
		return sendError(reply, error);
	}
});

app.post<{ Params: { id: string }; Body: { xml: string } }>("/api/session/:id/restore", async (request, reply) => {
	try {
		if (typeof request.body?.xml !== "string") return reply.code(400).send({ error: { message: "xml is missing", code: "bad_request" } });
		return await sessions.restore(request.params.id, request.body.xml);
	} catch (error) {
		return sendError(reply, error);
	}
});

app.get<{ Params: { id: string } }>("/api/session/:id/export", async (request, reply) => {
	try {
		const saved = await sessions.exportXml(request.params.id);
		return { xml: saved.xml, name: saved.name, code: encodeBuildCode(saved.xml) };
	} catch (error) {
		return sendError(reply, error);
	}
});

// A file for the build planner inside the game. Working out the order of the passives takes some
// seconds and switches sets around, so it runs on the side and the result is kept for a while.
const guides = new Map<string, unknown>();
app.post<{ Params: { id: string }; Body: { name?: string; author?: string; description?: string } }>("/api/session/:id/guide", async (request, reply) => {
	try {
		const text = (value: unknown, limit: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : undefined);
		const wishes = { name: text(request.body?.name, 80), author: text(request.body?.author, 60), description: text(request.body?.description, 1500) };
		const saved = await sessions.exportXml(request.params.id);
		const key = createHash("sha256").update(saved.xml).update(JSON.stringify(wishes)).digest("hex");
		const known = guides.get(key);
		if (known) return known;
		const seconds = Math.max(config.callTimeoutMs / 1000 - 15, 10);
		const made = await sessions.trial(request.params.id, (call) => call("guide.make", { ...wishes, name: wishes.name ?? saved.name, seconds }));
		guides.set(key, made);
		if (guides.size > 40) guides.delete(guides.keys().next().value!);
		return made;
	} catch (error) {
		return sendError(reply, error);
	}
});

// An item filter for the game that looks out for what this build needs.
app.post<{ Params: { id: string }; Body: { name?: string; strictness?: number; others?: string; own?: string } }>("/api/session/:id/filter", async (request, reply) => {
	try {
		const body = request.body ?? {};
		const name = (typeof body.name === "string" && body.name.trim().slice(0, 80)) || (await sessions.exportXml(request.params.id)).name || "Build";
		const others = body.others === "show" || body.others === "small" ? body.others : "hide";
		const strictness = typeof body.strictness === "number" && Number.isFinite(body.strictness) ? body.strictness : 2;
		const own = typeof body.own === "string" && body.own.trim() ? fileNameOf(body.own.trim().slice(0, 120).replace(/\.filter$/i, "")) : undefined;
		if (own && own.toLowerCase() === fileNameOf(name).toLowerCase()) {
			return reply.code(400).send({ error: { message: "The new file would have the same name as your own filter. Give it another name.", code: "same_name" } });
		}
		const { result } = await sessions.call<FilterFacts>(request.params.id, "filter.facts", {});
		return await makeFilter(result, { name, strictness, others, own });
	} catch (error) {
		return sendError(reply, error);
	}
});

// Search texts for the game's stash and vendor windows that light up what helps this build. Measuring
// every modifier at every stage takes half a minute, so it runs on the side and is kept like a guide.
const highlights = new Map<string, Promise<Highlights>>();
app.post<{ Params: { id: string } }>("/api/session/:id/highlights", async (request, reply) => {
	try {
		const key = createHash("sha256").update((await sessions.exportXml(request.params.id)).xml).digest("hex");
		let made = highlights.get(key);
		if (!made) {
			const seconds = Math.max(config.callTimeoutMs / 1000 - 15, 10);
			made = sessions.trial(request.params.id, (call) => askFacts((stage) => call<HighlightFacts>("highlight.facts", { stage, seconds }))).then(makeHighlights);
			highlights.set(key, made);
			made.catch(() => highlights.delete(key));
			if (highlights.size > 40) highlights.delete(highlights.keys().next().value!);
		}
		return await made;
	} catch (error) {
		return sendError(reply, error);
	}
});

app.delete<{ Params: { id: string } }>("/api/session/:id", async (request) => {
	await sessions.remove(request.params.id);
	return { ok: true };
});

registerAssistantRoutes(app, sessions);
await registerConnectorRoutes(app, sessions);

// --- Static files --------------------------------------------------------------------------

// Passive tree artwork ships with the upstream data; serve it as it is.
await app.register(fastifyStatic, {
	root: join(config.repoRoot, "src", "TreeData"),
	prefix: "/treedata/",
	decorateReply: false,
	maxAge: "7d",
	allowedPath: (pathName) => /\.(webp|png)$/i.test(pathName),
});

if (existsSync(config.appDir)) {
	await app.register(fastifyStatic, {
		root: config.appDir,
		prefix: "/",
		wildcard: false,
		cacheControl: false,
		// Files under assets/ carry a content hash in their name and never change; the page itself
		// must always be fetched fresh so that an update reaches everyone at once.
		setHeaders: (response, filePath) => {
			response.header("cache-control", /[\\/]assets[\\/]/.test(filePath) ? "public, max-age=31536000, immutable" : "no-cache");
		},
	});
	app.setNotFoundHandler((request, reply) => {
		if (request.method === "GET" && !request.url.startsWith("/api/") && !request.url.startsWith("/treedata/") && !request.url.startsWith("/mcp/")) return reply.sendFile("index.html");
		return reply.code(404).send({ error: { message: "not found", code: "not_found" } });
	});
}

await sessions.start();
await app.listen({ port: config.port, host: config.host });
console.log(`pob2-web listening on ${config.host}:${config.port} (engine ${sessions.engineVersion}, up to ${config.maxWorkers} builds in memory)`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => {
		sessions.shutdown();
		app.close().finally(() => process.exit(0));
	});
}

export { app, sessions };
