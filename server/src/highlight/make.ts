// Writes the search texts that highlight useful items in the stash and at vendors.
//
// What is useful is measured by the engine (engine/api/highlight.lua). The game's search box takes
// short patterns: "a|b" for one of several, two quoted parts for both, any upper or lower case, and at
// most 250 characters (game guides, December 2026; the game itself documents none of this). So the
// task is to say as much as possible with few letters, without lighting up anything else: every piece
// is held against every line an item of the game can have.

export interface HighlightFacts {
	stages: {
		title?: string;
		from: number;
		to: number;
		whole?: boolean;
		stat: string;
		modifiers: { text: string; sample: string; least?: number; damage: number; pool: number; minions: number; slots: string[] }[];
	}[];
	/** Every line an item can have, with the highest number it comes with. */
	lines: string[];
	notes: string[];
	measured: number;
	/** How many stages the build has, when only one was asked for. */
	count: number;
}

export interface Wanted {
	text: string;
	/** Percent, measured on a blank item in that slot. Nothing for what cannot be measured. */
	gain?: number;
	what: "damage" | "defence" | "minions" | "comfort";
	/** Lowest roll worth a look. */
	least?: number;
	/** From which number on the text finds it; nothing if it finds every roll. */
	from?: number;
	slots: string[];
}

export interface Search {
	id: "power" | "defence" | "both";
	text: string;
	finds: Wanted[];
	/** Useful too, but there was no room left for it. */
	left: string[];
}

export interface Highlights {
	stages: { title?: string; from: number; to: number; whole?: boolean; searches: Search[] }[];
	notes: string[];
	measured: number;
	limit: number;
}

export const LIMIT = 250;
/** Less than this many percent is not worth a second look. */
const WORTH = { damage: 2, defence: 2.5, minions: 8 };
/** What a piece that also finds low rolls is worth next to one that does not. */
const LOOSE = 0.5;

// What else is written on an item, beside its modifiers.
const FRAME = [
	"Item Class: Sceptres", "Rarity: Rare", "Rarity: Magic", "Rarity: Unique", "Quality: +# (augmented)", "Armour: #", "Evasion Rating: #", "Energy Shield: #", "Block chance: #%", "Spirit: # (augmented)",
	"Physical Damage: #-#", "Fire Damage: #-#", "Cold Damage: #-#", "Lightning Damage: #-#", "Elemental Damage: #-#", "Critical Hit Chance: #%", "Attacks per Second: #", "Reload Time: #", "Weapon Range: #",
	"Requires: Level #, # Str, # Dex, # Int", "Requirements:", "Sockets: S S", "Item Level: #", "Charm Slots: #", "Corrupted", "Unidentified", "Mirrored", "Grants Skill: Level # Discipline", "Grants Skill: Level # Skeletal Warrior Minion", "Limited to: #", "Radius: Medium",
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** A pattern for "this number or more", rounded down to its first digit. `most` is the highest there is. */
export function atLeast(value: number, most = 999): string {
	const whole = Math.floor(value);
	if (whole < 5) return "";
	const digit = (from: number) => (from === 9 ? "9" : from <= 1 ? "\\d" : `[${from}-9]`);
	if (whole < 10) return most < 10 ? digit(whole) : `(${digit(whole)}|\\d\\d)`;
	if (whole < 100) {
		const tens = digit(Math.floor(whole / 10));
		return most < 100 || tens === "\\d" ? `${tens}\\d` : `(${tens}\\d|\\d\\d\\d)`;
	}
	return `${digit(Math.min(Math.floor(whole / 100), 9))}\\d\\d`;
}

/** The number `atLeast` rounds to. */
function roundedDown(value: number): number | undefined {
	const whole = Math.floor(value);
	if (whole < 5) return undefined;
	const unit = whole < 10 ? 1 : whole < 100 ? 10 : 100;
	return Math.floor(whole / unit) * unit;
}

interface Piece {
	pattern: string;
	covers: Set<Wanted>;
	/** Finds low rolls as well. */
	loose: boolean;
}

const templateOf = (line: string) => line.replace(/\d+(\.\d+)?/g, "#");

/** All lines of the game, quick to look up by a part of them. */
class Lines {
	private readonly all: { line: string; name: string }[];
	private readonly holding = new Map<string, { line: string; name: string }[]>();
	private readonly highest = new Map<string, number>();

	constructor(lines: string[]) {
		this.all = [...lines, ...FRAME.map((line) => line.replace(/#/g, "50"))].map((line) => ({ line: line.toLowerCase(), name: templateOf(line) }));
		for (const { line, name } of this.all) this.highest.set(name, Number(/\d+(\.\d+)?/.exec(line)?.[0] ?? 0));
	}

	with(part: string) {
		let near = this.holding.get(part);
		if (!near) this.holding.set(part, (near = this.all.filter(({ line }) => line.includes(part))));
		return near;
	}

	most(name: string) {
		return this.highest.get(name);
	}
}

function piecesFor(wanted: Wanted[], samples: Map<Wanted, string>, lines: Lines): Piece[] {
	// Lines of wanted modifiers are fine to hit, whichever of them a piece was made for.
	const names = new Set(wanted.map((one) => one.text));
	const found = new Map<string, Piece>();
	const consider = (wish: string, literal: string, loose: boolean) => {
		const pattern = wish.replaceAll(".+.+", ".+");
		if (pattern.length < 3 || pattern.includes('"') || found.has(pattern)) return;
		const test = new RegExp(pattern);
		// Only lines with the plain part of the piece can match at all.
		if (lines.with(literal).some(({ line, name }) => !names.has(name) && test.test(line))) return;
		const covers = new Set(wanted.filter((one) => test.test(samples.get(one)!)));
		if (covers.size > 0) found.set(pattern, { pattern, covers, loose });
	};
	for (const one of wanted) {
		const text = one.text.toLowerCase();
		const number = atLeast(one.least ?? 0, lines.most(one.text));
		const parts = text.split("#");
		const [before, after] = [parts[0]!, parts[1] ?? ""];
		// A word or two of the end tells most modifiers apart.
		const last = parts[parts.length - 1]!;
		const tails: string[] = [];
		for (let size = 3; size <= Math.min(last.length, 14); size++) {
			tails.push(last.slice(-size));
			for (let start = Math.max(last.length - 16, 0); start + size < last.length && size <= 8; start++) tails.push(last.slice(start, start + size));
		}
		const ends = (tail: string) => [escape(tail), ...(last.endsWith(tail) ? [`${escape(tail)}$`] : [])];
		const starts = [...(before.length <= 3 ? [`^${escape(before)}`] : []), ...[3, 4, 5, 6, 8, 10].filter((size) => size <= before.length).map((size) => escape(before.slice(-size))), ...(before.length > 4 ? [`^${escape(before.slice(0, 2))}.+`] : [])];
		if (number && parts.length > 1) {
			for (let size = 2; size <= after.length; size++) {
				const piece = after.slice(0, size);
				for (const start of ["", ...starts]) for (const end of ["", ...(size === after.length ? ["$"] : [])]) consider(start + number + escape(piece) + end, piece, false);
			}
			for (const start of starts) consider(start + number, before.slice(-Math.min(3, before.length)), false);
			if (last === after) for (const tail of tails) for (const end of ends(tail)) for (const start of ["", ...starts]) consider(`${start}${number}.+${end}`, tail, false);
		}
		const loose = number !== "";
		for (const part of parts) {
			for (let size = 4; size <= Math.min(part.length, 20); size++) {
				for (let start = 0; start + size <= part.length; start++) {
					const piece = part.slice(start, start + size);
					if (piece.trim() === piece) consider(escape(piece), piece, loose);
				}
			}
		}
		if (parts.length > 1) for (const tail of tails) for (const end of ends(tail)) for (const start of starts) consider(`${start}.+${end}`, tail, loose);
	}
	return [...found.values()];
}

const worthOf = (one: Wanted) => one.gain ?? 6;

/** Fills the room with the pieces that say the most per letter. */
function fill(pieces: Piece[], wanted: Wanted[], room: number): { text: string; finds: Wanted[]; left: Wanted[] } {
	const open = new Set(wanted);
	const finds = new Map<Wanted, Wanted>();
	const chosen: string[] = [];
	let used = 2;
	for (;;) {
		let best: Piece | undefined;
		let score = 0;
		for (const piece of pieces) {
			const cost = piece.pattern.length + (chosen.length > 0 ? 1 : 0);
			if (used + cost > room) continue;
			let value = 0;
			for (const one of piece.covers) if (open.has(one)) value += worthOf(one);
			if (piece.loose) value *= LOOSE;
			if (value > 0 && (value / cost > score || (value / cost === score && best && piece.pattern.length < best.pattern.length))) [best, score] = [piece, value / cost];
		}
		if (!best) break;
		used += best.pattern.length + (chosen.length > 0 ? 1 : 0);
		chosen.push(best.pattern);
		for (const one of best.covers) {
			if (open.delete(one) || best.loose) finds.set(one, { ...one, from: best.loose ? undefined : roundedDown(one.least ?? 0) });
		}
	}
	return { text: chosen.length > 0 ? `"${chosen.join("|")}"` : "", finds: wanted.flatMap((one) => finds.get(one) ?? []), left: [...open] };
}

/** Whether the game would highlight an item with these lines, as far as its rules are known. */
export function highlights(search: string, item: string[]): boolean {
	const lines = item.map((line) => line.toLowerCase());
	return [...search.matchAll(/"([^"]*)"/g)].every(([, pattern]) => {
		const test = new RegExp(pattern!);
		return lines.some((line) => test.test(line));
	});
}

/** Asks stage by stage, so that no single question takes too long. */
export async function askFacts(ask: (stage: number) => Promise<HighlightFacts>): Promise<HighlightFacts> {
	const facts = await ask(1);
	for (let stage = 2; stage <= facts.count; stage++) {
		const more = await ask(stage);
		facts.stages.push(...more.stages);
		facts.measured += more.measured;
		for (const note of more.notes) if (!facts.notes.includes(note)) facts.notes.push(note);
	}
	return facts;
}

export async function makeHighlights(facts: HighlightFacts): Promise<Highlights> {
	const lines = new Lines(facts.lines);
	const stages: Highlights["stages"] = [];
	for (const stage of facts.stages) {
		// Some hundred milliseconds each: let others have their turn in between.
		await new Promise((resolve) => setImmediate(resolve));
		const samples = new Map<Wanted, string>();
		const power: Wanted[] = [];
		const defence: Wanted[] = [];
		for (const one of stage.modifiers) {
			const base = { text: one.text, least: one.least, slots: one.slots };
			let entry: Wanted | undefined;
			let list = power;
			// Minions that live count for half of what damage does.
			if (one.damage >= WORTH.damage && one.damage >= one.pool) entry = { ...base, what: "damage", gain: one.damage };
			else if (one.minions >= WORTH.minions && one.minions / 2 >= one.pool) entry = { ...base, what: "minions", gain: one.minions };
			else if (one.pool >= WORTH.defence) [entry, list] = [{ ...base, what: "defence", gain: one.pool }, defence];
			else if (/increased movement speed$/i.test(one.text)) [entry, list] = [{ ...base, what: "comfort" }, defence];
			if (!entry) continue;
			samples.set(entry, one.sample.toLowerCase());
			list.push(entry);
		}
		// One element at its maximum, and its resistance looks useless. On the next item it is another one.
		const elemental = /^\+#% to (Fire|Cold|Lightning) Resistance$/;
		const most = Math.max(0, ...stage.modifiers.filter((one) => elemental.test(one.text)).map((one) => one.pool));
		if (most >= WORTH.defence) {
			for (const one of stage.modifiers.filter((entry) => elemental.test(entry.text) && !defence.some((other) => other.text === entry.text))) {
				const entry: Wanted = { text: one.text, least: one.least, slots: one.slots, what: "defence", gain: most };
				samples.set(entry, one.sample.toLowerCase());
				defence.push(entry);
			}
		}
		for (const list of [power, defence]) list.sort((a, b) => worthOf(b) - worthOf(a));
		const all = piecesFor([...power, ...defence], samples, lines);
		const of = (list: Wanted[]) => {
			const own = new Set(list);
			// A piece that also finds something of the other kind would blur the two searches.
			return all.filter((piece) => [...piece.covers].every((one) => own.has(one)));
		};
		const [strong, safe] = [of(power), of(defence)];
		const searches: Search[] = [];
		const add = (id: Search["id"], parts: { text: string; finds: Wanted[]; left: Wanted[] }[]) => {
			if (parts.some((part) => !part.text)) return;
			searches.push({ id, text: parts.map((part) => part.text).join(" "), finds: parts.flatMap((part) => part.finds), left: parts.flatMap((part) => part.left.map((one) => one.text)) });
		};
		const first = fill(strong, power, LIMIT);
		const second = fill(safe, defence, LIMIT);
		add("power", [first]);
		add("defence", [second]);
		// Both in one box: what one half does not need, the other may use.
		if (first.text.length + second.text.length < LIMIT) add("both", [first, second]);
		else {
			const small = first.text.length < second.text.length ? Math.min(first.text.length, LIMIT / 2) : LIMIT - 1 - Math.min(second.text.length, LIMIT / 2);
			const half = fill(strong, power, small);
			add("both", [half, fill(safe, defence, LIMIT - 1 - half.text.length)]);
		}
		stages.push({ title: stage.title, from: stage.from, to: stage.to, whole: stage.whole, searches });
	}
	return { stages, notes: facts.notes, measured: facts.measured, limit: LIMIT };
}
