// NeverSink's filter for Path of Exile 2, the part of our filters that knows what things are worth
// (https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2, MIT licence).
//
// A copy ships with the app. As its tiers follow the economy of the game, the server looks for a
// newer version every few hours. A download is only used if it reads like a complete filter; until
// then, and whenever the source cannot be reached, the last good copy stays.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "../config.js";
import { judge, parseFilter } from "./syntax.js";

export const STRICTNESS = ["0-SOFT", "1-REGULAR", "2-SEMI-STRICT", "3-STRICT", "4-VERY-STRICT", "5-UBER-STRICT", "6-UBER-PLUS-STRICT"] as const;

export interface BaseFilter {
	text: string;
	version: string;
}

const SOURCE = "https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/main/";
const FRESH_MS = 6 * 60 * 60 * 1000;
const PATIENCE_MS = 8000;
const shipped = join(config.repoRoot, "web", "filters", "neversink");
const kept = join(config.dataDir, "filters");

const known = new Map<string, BaseFilter>();
const asked = new Map<string, number>();

const versionOf = (text: string) => /^# VERSION:\s*(\S+)/m.exec(text)?.[1];

/** Throws unless the text is a whole filter that treats a few well-known items sensibly. */
export function readBase(text: string): BaseFilter {
	const clean = text.replace(/\r\n/g, "\n");
	const version = versionOf(clean);
	const parsed = parseFilter(clean);
	if (!version || parsed.blocks.length < 200) throw new Error("this is not a complete filter");
	if (!/^[\w.-]{1,40}$/.test(version)) throw new Error("the version cannot be read");
	for (const BaseType of ["Divine Orb", "Mirror of Kalandra"]) {
		const verdict = judge(parsed, { Class: "Stackable Currency", BaseType, AreaLevel: 80, StackSize: 1 });
		if (!verdict.shown || !verdict.block || !verdict.look.PlayAlertSound) throw new Error(`it does not point out ${BaseType}`);
	}
	return { text: clean, version };
}

async function download(level: string): Promise<BaseFilter> {
	const answer = await fetch(SOURCE + encodeURIComponent(`NeverSink's filter 2 - ${level}.filter`), { signal: AbortSignal.timeout(PATIENCE_MS) });
	if (!answer.ok) throw new Error(`the source answered ${answer.status}`);
	const text = await answer.text();
	if (text.length > 4 * 1024 * 1024) throw new Error("the file is too large");
	return readBase(text);
}

export async function baseFilter(strictness: number): Promise<BaseFilter> {
	const level = STRICTNESS[strictness] ?? STRICTNESS[2];
	if (!known.has(level)) {
		const read = async (folder: string) => readBase(await readFile(join(folder, `${level}.filter`), "utf8"));
		// After an update of the app the copy that came with it may be the newer one.
		const [own, stored] = await Promise.all([read(shipped), read(kept).catch(() => undefined)]);
		known.set(level, stored && stored.version.localeCompare(own.version, undefined, { numeric: true }) > 0 ? stored : own);
	}
	if (config.filterUpdates && Date.now() - (asked.get(level) ?? 0) > FRESH_MS) {
		asked.set(level, Date.now());
		try {
			const fresh = await download(level);
			known.set(level, fresh);
			await mkdir(kept, { recursive: true });
			await writeFile(join(kept, `${level}.filter`), fresh.text);
		} catch (error) {
			console.warn(`item filter: keeping version ${known.get(level)!.version} of ${level}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	return known.get(level)!;
}

/** The licence asks for its text to travel with every copy. */
export async function licence(): Promise<string> {
	return readFile(join(shipped, "LICENSE"), "utf8");
}
