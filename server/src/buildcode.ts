import { deflateSync, inflateSync } from "node:zlib";

/** Build share codes are zlib-deflated XML in URL-safe base64, exactly as the desktop app writes them. */
export function decodeBuildCode(code: string): string {
	const cleaned = code.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
	if (!/^[A-Za-z0-9+/]+=*$/.test(cleaned) || cleaned.length < 40) {
		throw new Error("not a build code");
	}
	const xml = inflateSync(Buffer.from(cleaned, "base64"), { maxOutputLength: 32 * 1024 * 1024 }).toString("utf8");
	return xml;
}

export function encodeBuildCode(xml: string): string {
	return deflateSync(Buffer.from(xml, "utf8"), { level: 9 }).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
}

interface BuildSite {
	label: string;
	match: RegExp;
	rawUrl: (id: string) => string;
}

/** The same sharing sites the desktop app knows (see src/Modules/BuildSiteTools.lua). */
const BUILD_SITES: BuildSite[] = [
	{ label: "Maxroll", match: /^https:\/\/maxroll\.gg\/poe2\/pob\/([\w-]+)/, rawUrl: (id) => `https://maxroll.gg/poe2/api/pob/${id}` },
	{ label: "pob.codes", match: /^https:\/\/pob\.codes\/b\/([\w-]+)/, rawUrl: (id) => `https://api.pob.codes/${id}/raw` },
	{ label: "pobb.in", match: /^https:\/\/pobb\.in\/(?:pob\/)?([\w-]+)/, rawUrl: (id) => `https://pobb.in/pob/${id}` },
	{ label: "poe.ninja", match: /^https:\/\/poe2?\.ninja\/(?:poe2\/)?pob\/([\w-]+)/, rawUrl: (id) => `https://poe.ninja/poe2/pob/raw/${id}` },
	{ label: "poe2db.tw", match: /^https:\/\/poe2db\.tw\/pob\/([\w-]+)/, rawUrl: (id) => `https://poe2db.tw/pob/${id}/raw` },
	{ label: "Pastebin", match: /^https:\/\/pastebin\.com\/(?:raw\/)?(\w+)/, rawUrl: (id) => `https://pastebin.com/raw/${id}` },
	{ label: "Rentry", match: /^https:\/\/rentry\.co\/(\w+)/, rawUrl: (id) => `https://rentry.co/paste/${id}/raw` },
];

/** A planner of maxroll.gg is no build but a list of the game's ids; engine/api/planner.lua turns it into one. */
const PLANNER = /^https:\/\/maxroll\.gg\/poe2\/planner\/(\w+)/;

export interface Planner {
	plan: unknown;
	name: string;
	date?: string;
}

export class ImportError extends Error {
	constructor(
		message: string,
		readonly code: string,
	) {
		super(message);
		this.name = "ImportError";
	}
}

/**
 * Turns whatever someone pasted (a share link, a build code or the XML itself) into build XML.
 * Only the known sharing sites are ever fetched.
 */
export async function resolveBuildInput(input: string): Promise<{ xml: string; source: string } | { planner: Planner; source: string }> {
	const text = input.trim();
	if (!text) throw new ImportError("Nothing to import.", "empty");
	if (text.startsWith("<")) return { xml: text, source: "xml" };

	if (/^https?:\/\//i.test(text)) {
		const url = text.replace(/^http:/i, "https:").split(/[?#\s]/)[0] ?? "";
		const planner = url.match(PLANNER)?.[1];
		if (planner) {
			const response = await fetch(`https://planners.maxroll.gg/profiles/poe2/${planner}`, { headers: { "user-agent": "pob2-web", accept: "application/json" }, signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
			if (!response || !response.ok) throw new ImportError(`Maxroll did not return this planner (${response?.status ?? "no answer"}).`, "fetch_failed");
			const body = (await response.json().catch(() => undefined)) as { name?: string; date?: string; data?: string } | undefined;
			let plan: unknown;
			try {
				plan = JSON.parse(body?.data ?? "");
			} catch {
				throw new ImportError("Maxroll returned something that is not a planner.", "bad_build");
			}
			return { planner: { plan, name: body?.name ?? "Maxroll planner", date: body?.date?.slice(0, 10) }, source: "Maxroll planner" };
		}
		for (const site of BUILD_SITES) {
			const found = url.match(site.match);
			if (!found?.[1]) continue;
			const response = await fetch(site.rawUrl(found[1]), {
				headers: { "user-agent": "pob2-web", accept: "text/plain,*/*" },
				signal: AbortSignal.timeout(15_000),
				redirect: "follow",
			}).catch(() => undefined);
			if (!response || !response.ok) {
				throw new ImportError(`${site.label} did not return this build (${response?.status ?? "no answer"}).`, "fetch_failed");
			}
			const body = (await response.text()).trim();
			if (body.startsWith("<")) return { xml: body, source: site.label };
			try {
				return { xml: decodeBuildCode(body), source: site.label };
			} catch {
				throw new ImportError(`${site.label} returned something that is not a build.`, "bad_build");
			}
		}
		throw new ImportError("This link is not from a build sharing site this tool knows.", "unknown_site");
	}

	try {
		return { xml: decodeBuildCode(text), source: "code" };
	} catch {
		throw new ImportError("This is neither a build code, a build link nor a build file.", "bad_build");
	}
}
