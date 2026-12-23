// Writes an item filter for one build.
//
// Our part stands on top and only speaks about what this build wants (engine/api/filter.lua says what
// that is): its uniques, lineage supports, runes, jewels and charms, and gear of its own kind, stage
// by stage. Below it follows NeverSink's filter (base.ts), or the person's own one, which decides
// about everything else. So nothing valuable gets lost because a build has no use for it.
//
// What our part marks is pink: a colour the base filter only has for items it does not know.
import { STRICTNESS, baseFilter, licence, type BaseFilter } from "./base.js";
import { judge, parseFilter, type GroundItem, type ParsedFilter } from "./syntax.js";

interface Profile {
	armour: number;
	evasion: number;
	energyShield: number;
}

interface Gear {
	slot: string;
	type: string;
	subType: string;
	base: string;
	level: number;
	unique?: string;
	profile?: Profile;
	equals: string[];
	itemLevel?: number;
	modifierLevel?: number;
	runes: string[];
}

export interface FilterFacts {
	stages: { title?: string; from: number; to: number; whole?: boolean; gear: Gear[] }[];
	jewels: Gear[];
	supports: { name: string; skill?: string }[];
	notes: string[];
	/** Type of every base of the game, "Type" or "Type/subType", to tell the item class of a unique by its base. */
	kinds?: Record<string, string>;
}

export interface FilterWishes {
	name: string;
	/** 0 (shows nearly everything) to 6, see STRICTNESS. */
	strictness: number;
	/** What happens on the way to maps to gear the build has no use for. */
	others: "show" | "small" | "hide";
	/** File name of a filter in the same folder that takes the place of NeverSink's. */
	own?: string;
}

type Look = "best" | "good" | "mark" | "base" | "plain" | "small";

const LOOKS: Record<Look, { border: number[]; background: number[]; size: number; more: string[] }> = {
	best: { border: [255, 120, 190], background: [120, 15, 75], size: 45, more: ["PlayAlertSound 8 300", "PlayEffect Pink", "MinimapIcon 0 Pink UpsideDownHouse"] },
	good: { border: [255, 120, 190], background: [72, 12, 46], size: 42, more: ["PlayAlertSound 2 200", "PlayEffect Pink Temp", "MinimapIcon 1 Pink UpsideDownHouse"] },
	mark: { border: [255, 120, 190], background: [38, 10, 26], size: 40, more: ["PlayEffect Pink Temp", "MinimapIcon 2 Pink UpsideDownHouse"] },
	base: { border: [165, 80, 125], background: [24, 12, 19], size: 36, more: [] },
	plain: { border: [140, 130, 105], background: [20, 20, 0, 240], size: 36, more: [] },
	small: { border: [0, 0, 0, 0], background: [0, 0, 0, 130], size: 26, more: ["DisableDropSound True"] },
};

export interface Mark {
	section: string;
	look: Look;
	text: string;
	detail?: string;
}

export interface MadeFilter {
	file: string;
	fileName: string;
	marks: Mark[];
	looks: Record<Look, { border: number[]; background: number[]; size: number }>;
	notes: string[];
	base: { kind: "neversink"; version: string; strictness: number } | { kind: "own"; file: string };
}

const ARMOUR: Record<string, string> = { "Body Armour": "Body Armours", Helmet: "Helmets", Gloves: "Gloves", Boots: "Boots" };
const JEWELLERY: Record<string, string> = { Amulet: "Amulets", Ring: "Rings", Belt: "Belts" };
const HELD: Record<string, string> = {
	Bow: "Bows", Crossbow: "Crossbows", Claw: "Claws", Dagger: "Daggers", Flail: "Flails", Focus: "Foci", Quiver: "Quivers", Sceptre: "Sceptres", Spear: "Spears",
	Staff: "Staves", "Staff/Warstaff": "Quarterstaves", Talisman: "Talismans", TrapTool: "Traps", Wand: "Wands",
	"One Hand Axe": "One Hand Axes", "One Hand Mace": "One Hand Maces", "One Hand Sword": "One Hand Swords", "Two Hand Axe": "Two Hand Axes", "Two Hand Mace": "Two Hand Maces", "Two Hand Sword": "Two Hand Swords",
	"Shield/Armour": "Tower Shields", "Shield/Evasion": "Bucklers", "Shield/Armour/Evasion": "Targes", "Shield/Armour/Energy Shield": "Crest Shields",
};
/** These have two rune sockets by nature, all others one. One more makes an item exceptional. */
const TWO_SOCKETS = new Set(["Body Armours", "Bows", "Crossbows", "Quarterstaves", "Staves", "Talismans", "Traps", "Two Hand Axes", "Two Hand Maces", "Two Hand Swords"]);

/** First area level of each step of the campaign; gear should keep up with them. */
const STEPS = [1, 10, 17, 25, 34, 43, 52, 59];
const LAST_CAMPAIGN_AREA = 64;
const FIRST_MAP_AREA = 65;
/**
 * Up to which area level a character cannot wear the last bases yet, so that lesser ones count too.
 * The stricter the filter, the sooner that ends; the strictest is for characters that are done.
 */
const LAST_EARLY_MAP_AREA = [74, 74, 74, 74, 70, 68, 0];
/** From here on there is a bench to salvage on, and slots are filled. */
const FIRST_SALVAGE_AREA = 5;
const FILLED_SLOTS_AREA = 10;

const heldClass = (item: Gear) => HELD[`${item.type}/${item.subType}`] ?? HELD[item.type];
const OTHER: Record<string, string> = { Charm: "Charms", Jewel: "Jewels", "Flask/Life": "Life Flasks", "Flask/Mana": "Mana Flasks" };
/** The item class of a base as the game names it in filters, or "" where it is not known. */
const classOfKind = (kind?: string) => {
	if (!kind) return "";
	const type = kind.split("/")[0]!;
	return ARMOUR[type] ?? JEWELLERY[type] ?? HELD[kind] ?? HELD[type] ?? OTHER[kind] ?? OTHER[type] ?? "";
};
const unique = <T>(list: T[]) => [...new Set(list)];
const sorted = (list: string[]) => unique(list).sort((a, b) => a.localeCompare(b, "en"));
const quoted = (list: string[]) => sorted(list).map((name) => `"${name.replace(/"/g, "")}"`).join(" ");
const comment = (text: string) => text.replace(/[\r\n]+/g, " ");

/** Gear that is looked for in the same way: everything held, or armour with the same defences. */
interface Group {
	classes: string[];
	profile?: Profile;
	/** The bases the build uses, with the item level their modifiers need. */
	planned: Map<string, number>;
	/** The class of each of them: without it the base filter takes an item for an unknown one. */
	classOf: Map<string, string>;
	equals: string[];
}

function plan(group: Group, item: Gear, Class: string): void {
	if (item.unique) return;
	group.classOf.set(item.base, Class);
	const level = item.modifierLevel ?? Math.min(item.itemLevel ?? 75, 82);
	group.planned.set(item.base, Math.max(group.planned.get(item.base) ?? 0, level));
	group.equals.push(...item.equals);
}

function groupsOf(gear: Gear[], known: Set<string>): { held?: Group; armour: Group[]; jewellery: Group } {
	const make = (profile?: Profile): Group => ({ classes: [], profile, planned: new Map(), classOf: new Map(), equals: [] });
	const held = make();
	const jewellery = make();
	const armour = new Map<string, Group>();
	const keyOf = (profile: Profile) => `${profile.armour}${profile.evasion}${profile.energyShield}`;
	const pieces = gear.filter((item) => ARMOUR[item.type] && item.profile);
	for (const item of gear) {
		const hand = heldClass(item);
		if (hand && known.has(hand)) {
			held.classes.push(hand);
			plan(held, item, hand);
		} else if (JEWELLERY[item.type]) {
			jewellery.classes.push(JEWELLERY[item.type]!);
			plan(jewellery, item, JEWELLERY[item.type]!);
		}
	}
	for (const item of pieces.filter((piece) => !piece.unique)) {
		const key = keyOf(item.profile!);
		const group = armour.get(key) ?? make(item.profile);
		armour.set(key, group);
		group.classes.push(ARMOUR[item.type]!);
		plan(group, item, ARMOUR[item.type]!);
	}
	// A slot that is empty or holds a unique takes armour like the rest of the build until then.
	const main = [...armour.values()].sort((a, b) => b.classes.length - a.classes.length)[0];
	const worn = new Set([...armour.values()].flatMap((group) => group.classes));
	if (main) main.classes.push(...Object.values(ARMOUR).filter((name) => !worn.has(name)));
	for (const group of [held, jewellery, ...armour.values()]) {
		group.classes = sorted(group.classes);
		group.equals = sorted(group.equals);
	}
	return { held: held.classes.length ? held : undefined, armour: [...armour.values()], jewellery };
}

const profileLines = (profile?: Profile) =>
	profile ? ([["BaseArmour", profile.armour], ["BaseEvasion", profile.evasion], ["BaseEnergyShield", profile.energyShield]] as const).map(([key, value]) => (value ? `${key} > 0` : `${key} 0`)) : [];

const profileName = (profile?: Profile) =>
	profile ? [profile.armour ? "Armour" : "", profile.evasion ? "Evasion" : "", profile.energyShield ? "Energy Shield" : ""].filter(Boolean).join(" and ") : "";

const listed = (names: string[]) => sorted(names).join(", ");
const kindName = (group: Group) => `${listed(group.classes)}${group.profile ? ` with ${profileName(group.profile)}` : ""}`;

class Writer {
	readonly lines: string[] = [];
	readonly marks: Mark[] = [];

	private heading: string[] = [];

	/** Written with the first rule under it, so that nothing stands above an empty part. */
	title(text: string): void {
		this.heading = ["", `#${"-".repeat(60)}`, `# ${comment(text)}`, `#${"-".repeat(60)}`];
	}

	rule(look: Look | "hide", about: string, conditions: string[]): void {
		this.lines.push(...this.heading);
		this.heading = [];
		this.lines.push("", `${look === "hide" ? "Hide" : "Show"} # ${comment(about)}`, ...conditions.map((line) => `\t${line}`));
		if (look === "hide") return;
		const { size, border, background, more } = LOOKS[look];
		for (const line of [`SetFontSize ${size}`, `SetBorderColor ${border.join(" ")}`, `SetBackgroundColor ${background.join(" ")}`, ...more]) this.lines.push(`\t${line}`);
	}

	mark(section: string, look: Look, text: string, detail?: string): void {
		this.marks.push({ section, look, text, detail });
	}
}

/**
 * A quiet look must not silence what the base filter rings the bell for, such as a plain charm that
 * people buy to turn it into a unique. Splits names into those and the rest. What the base filter
 * shouts about (a plain Heavy Belt, for example) is in neither: nothing of ours is as loud.
 */
function byWorth(base: ParsedFilter, names: string[], classOf: (name: string) => string, Rarity: "Normal" | "Magic" | "Rare", area = 81): { loud: string[]; quiet: string[] } {
	const looks = new Map(names.map((BaseType) => [BaseType, judge(base, { ItemLevel: area + 1, AreaLevel: area, Class: classOf(BaseType), Rarity, BaseType }).look]));
	const rings = (name: string) => Boolean(looks.get(name)!.PlayAlertSound);
	const shouts = (name: string) => rings(name) && Number(looks.get(name)!.SetFontSize?.[0] ?? 0) >= LOOKS.best.size;
	return { loud: names.filter((name) => rings(name) && !shouts(name)), quiet: names.filter((name) => !rings(name)) };
}

function writeAlways(out: Writer, facts: FilterFacts, base: ParsedFilter, strictness: number): void {
	const section = "Everywhere";
	out.title("Uniques, gems, runes, jewels and charms of this build");

	// A unique lies on the ground under the name of its base, and several can share one.
	const uniques = new Map<string, { names: string[]; until: number }>();
	for (const [items, until] of [...facts.stages.map((stage) => [stage.gear, stage.to] as const), [facts.jewels, 100] as const]) {
		for (const item of items) {
			if (!item.unique) continue;
			const entry = uniques.get(item.base) ?? { names: [], until: 0 };
			entry.names = unique([...entry.names, item.unique]);
			entry.until = Math.max(entry.until, until);
			uniques.set(item.base, entry);
		}
	}
	for (const [base, { names, until }] of uniques) {
		out.rule("best", names.join(", "), ["Rarity Unique", `BaseType == ${quoted([base])}`, ...(until < FIRST_MAP_AREA ? [`AreaLevel <= ${until}`] : [])]);
		out.mark(section, "best", `Unique ${base}`, `could be ${names.join(" or ")}${until < FIRST_MAP_AREA ? `, up to level ${until}` : ""}`);
	}

	const gems = facts.supports.map((support) => support.name);
	if (gems.length) {
		out.rule("best", "Lineage supports", ['Class == "Skill Gems" "Support Gems"', `BaseType == ${quoted(gems)}`]);
		for (const support of facts.supports) out.mark(section, "best", support.name, support.skill ? `lineage support for ${support.skill}` : "lineage support");
	}

	const runes = sorted(facts.stages.flatMap((stage) => stage.gear.flatMap((item) => item.runes)));
	const common = runes.filter((name) => /^((Lesser|Greater) )?\w+ Rune$/.test(name));
	const special = runes.filter((name) => !common.includes(name));
	for (const [look, names] of [["best", special], ["good", common]] as const) {
		if (!names.length) continue;
		out.rule(look, "Runes and soul cores in its sockets", ['Class == "Augment"', `BaseType == ${quoted(names)}`]);
		out.mark(section, look, listed(names), "socketed in its gear");
	}

	const jewels = sorted(facts.jewels.filter((item) => !item.unique).map((item) => item.base));
	if (jewels.length) {
		out.rule("good", "Jewels like those in its passive tree", ["Rarity Magic Rare", 'Class == "Jewels"', `BaseType == ${quoted(jewels)}`]);
		out.mark(section, "good", `Magic and rare jewels: ${listed(jewels)}`);
	}

	const charms = sorted(facts.stages.flatMap((stage) => stage.gear.filter((item) => item.type === "Charm" && !item.unique).map((item) => item.base)));
	if (charms.length) {
		// On the way any of them will do; in maps a strict filter waits for one with the best modifiers.
		const stretches = [[LAST_CAMPAIGN_AREA, [`AreaLevel <= ${LAST_CAMPAIGN_AREA}`]], [81, [`AreaLevel >= ${FIRST_MAP_AREA}`, ...(strictness >= 4 ? ["ItemLevel >= 80"] : [])]]] as const;
		for (const [area, when] of stretches) {
			for (const Rarity of ["Normal", "Magic"] as const) {
				const { loud, quiet } = byWorth(base, charms, () => "Charms", Rarity, area);
				for (const [look, names] of [["good", loud], ["mark", quiet]] as const) {
					if (names.length) out.rule(look, `${Rarity} charms it uses`, [`Rarity ${Rarity}`, 'Class == "Charms"', `BaseType == ${quoted(names)}`, ...when]);
				}
			}
		}
		out.mark(section, "mark", listed(charms), strictness >= 4 ? "in maps from item level 80 on" : undefined);
	}
}

function writeMaps(out: Writer, gear: Gear[], base: ParsedFilter, known: Set<string>, strictness: number): void {
	const section = "In maps";
	const { held, armour, jewellery } = groupsOf(gear, known);
	out.title("Gear in maps");
	const inMaps = `AreaLevel >= ${FIRST_MAP_AREA}`;

	for (const group of [...(held ? [held] : []), ...armour]) {
		const kind = [`Class == ${quoted(group.classes)}`, ...profileLines(group.profile)];
		const what = kindName(group);
		const twice = group.classes.filter((name) => TWO_SOCKETS.has(name));
		const once = group.classes.filter((name) => !TWO_SOCKETS.has(name) && name !== "Quivers");
		for (const [classes, sockets] of [[twice, 3], [once, 2]] as const) {
			if (classes.length) out.rule("best", `Exceptional, one more socket: ${what}`, ["Corrupted False", "Rarity Normal Magic Rare", `Sockets >= ${sockets}`, `Class == ${quoted(classes)}`, ...profileLines(group.profile)]);
		}
		out.rule("best", `Exceptional quality: ${what}`, ["Corrupted False", "Rarity Normal Magic Rare", "Quality >= 21", ...kind]);

		const names = sorted([...group.planned.keys(), ...group.equals]);
		if (names.length) {
			out.rule("best", `High tier, best bases: ${what}`, ["Rarity Rare", "UnidentifiedItemTier >= 3", `BaseType == ${quoted(names)}`, inMaps]);
			out.mark(section, "best", `Rare ${listed(names)}`, "unidentified tier 3 or higher");
		}
		if (names.length) out.rule("good", `High tier, magic: ${what}`, ["Rarity Magic", "UnidentifiedItemTier >= 3", `BaseType == ${quoted(names)}`, inMaps]);
		out.rule("best", `Very high tier: ${what}`, ["Rarity Rare", "UnidentifiedItemTier >= 4", ...kind, inMaps]);
		out.mark(section, "best", `Any rare ${what}`, "unidentified tier 4 or higher, or exceptional");
		if (names.length) {
			const least = strictness >= 4 ? ["UnidentifiedItemTier >= 2"] : [];
			out.rule("mark", `Best bases: ${what}`, ["Rarity Rare", ...least, `BaseType == ${quoted(names)}`, inMaps]);
			out.mark(section, "mark", "The same bases at a lower tier", least.length ? "tier 2" : undefined);
		}
		const early = LAST_EARLY_MAP_AREA[strictness]!;
		if (early) {
			const wearable = ["Rarity Rare", "DropLevel >= 55", ...kind, inMaps, `AreaLevel <= ${early}`];
			out.rule("good", `Wearable in early maps, high tier: ${what}`, ["UnidentifiedItemTier >= 3", ...wearable]);
			out.rule("mark", `Wearable in early maps: ${what}`, wearable);
			out.mark(section, "mark", `Rare ${what} from level 55 on`, `in early maps, up to area level ${early}`);
		}
	}

	if (jewellery.planned.size) {
		const names = [...jewellery.planned.keys()];
		out.rule("best", "High tier: its jewellery", ["Rarity Rare", "UnidentifiedItemTier >= 3", `BaseType == ${quoted(names)}`, inMaps]);
		out.rule("good", "High tier, magic: its jewellery", ["Rarity Magic", "UnidentifiedItemTier >= 2", `BaseType == ${quoted(names)}`, inMaps]);
		if (strictness >= 4) out.rule("good", "Its jewellery, higher tier", ["Rarity Rare", "UnidentifiedItemTier >= 2", `BaseType == ${quoted(names)}`, inMaps]);
		const { loud, quiet } = strictness <= 3 ? { loud: names, quiet: [] } : byWorth(base, names, (name) => jewellery.classOf.get(name)!, "Rare");
		for (const [look, some] of [["good", loud], ["mark", quiet]] as const) {
			if (some.length) out.rule(look, "Its jewellery", ["Rarity Rare", `BaseType == ${quoted(some)}`, inMaps]);
		}
		out.mark(section, strictness <= 3 ? "good" : "mark", `Rare ${listed(names)}`, "stands out more from unidentified tier 3 on");
	}

	// Bases to craft on, as soon as every modifier the plan has can appear on them.
	if (strictness <= 4) {
		const least = [0, 0, 75, 80, 80][strictness]!;
		const byLevel = new Map<number, string[]>();
		for (const item of gear) {
			const group = [held, ...armour, jewellery].find((candidate) => candidate?.planned.has(item.base));
			if (!group || item.unique) continue;
			const needed = Math.max(group.planned.get(item.base)!, least, FIRST_MAP_AREA);
			byLevel.set(needed, unique([...(byLevel.get(needed) ?? []), item.base]));
		}
		const classOf = (name: string) => [held, ...armour, jewellery].map((group) => group?.classOf.get(name)).find(Boolean)!;
		for (const [level, names] of [...byLevel].sort((a, b) => b[0] - a[0])) {
			for (const Rarity of ["Normal", "Magic"] as const) {
				const { loud, quiet } = byWorth(base, names, classOf, Rarity);
				for (const [look, some] of [["good", loud], ["base", quiet]] as const) {
					if (some.length) out.rule(look, `${Rarity}, to craft on`, ["Mirrored False", "Corrupted False", `Rarity ${Rarity}`, `ItemLevel >= ${level}`, `BaseType == ${quoted(some)}`, inMaps]);
				}
			}
			out.mark(section, "base", `To craft on: ${listed(names)}`, `normal or magic, item level ${level} or higher`);
		}
	}
}

function writeCampaign(out: Writer, stage: { from: number; to: number; gear: Gear[] }, base: ParsedFilter, known: Set<string>, strictness: number): void {
	const last = Math.min(stage.to, LAST_CAMPAIGN_AREA);
	// Gear for the next stage is picked up a little earlier.
	const first = stage.from <= 1 ? 1 : stage.from - 3;
	const section = `On the way, level ${stage.from}-${last}`;
	const { held, armour, jewellery } = groupsOf(stage.gear, known);
	if (!held && !armour.length && !jewellery.planned.size) return;
	out.title(`Gear on the way, level ${stage.from}-${last}`);

	for (const group of [...(held ? [held] : []), ...armour]) {
		const kind = [`Class == ${quoted(group.classes)}`, ...profileLines(group.profile)];
		const what = kindName(group);
		// Who wants it strict does not turn plain armour into something better on the way.
		const plain = strictness <= 2 || !group.profile;
		STEPS.forEach((start, index) => {
			const from = Math.max(start, first);
			const to = Math.min((STEPS[index + 1] ?? LAST_CAMPAIGN_AREA + 1) - 1, last);
			if (from > to) return;
			const here = [...(from > 1 ? [`AreaLevel >= ${from}`] : []), `AreaLevel <= ${to}`];
			// Bases far below the area are no step forward any more.
			const recent = (levels: number) => (start - levels > 0 ? [`DropLevel >= ${start - levels}`] : []);
			out.rule("good", `Rare ${what}`, ["Rarity Rare", ...recent(10), ...kind, ...here]);
			out.rule("base", `To craft on: ${what}`, [plain ? "Rarity Normal Magic" : "Rarity Magic", ...recent(5), ...kind, ...here]);
		});
		out.mark(section, "good", `Rare ${what}`, "as long as the base fits the area");
		out.mark(section, "base", `${plain ? "Normal and magic" : "Magic"} ${what}`, "newest bases only");
	}
	const names = [...jewellery.planned.keys()];
	if (names.length) {
		const here = [...(first > 1 ? [`AreaLevel >= ${first}`] : []), `AreaLevel <= ${last}`];
		out.rule("good", "Its jewellery", ["Rarity Rare", `BaseType == ${quoted(names)}`, ...here]);
		for (const Rarity of ["Normal", "Magic"] as const) {
			const { loud, quiet } = byWorth(base, names, (name) => jewellery.classOf.get(name)!, Rarity, last);
			for (const [look, some] of [["good", loud], ["base", quiet]] as const) {
				if (some.length) out.rule(look, `${Rarity} jewellery, to craft on`, [`Rarity ${Rarity}`, `BaseType == ${quoted(some)}`, ...here]);
			}
		}
		out.mark(section, "good", `Rare ${listed(names)}`, "normal and magic ones are marked more quietly");
	}
}

/** What is no gear: money of all kinds, runes, gems, and keys to the trials. */
const SUPPLY_CLASSES = ["Stackable Currency", "Augment", "Omen", "Skill Gems", "Support Gems"];
const SUPPLIES_BY_NAME = ["Uncut Skill Gem", "Uncut Spirit Gem", "Uncut Support Gem", "Verisium", "Djinn Barya", "Inscribed Ultimatum"];
const SAMPLE_AREAS = [1, 5, 10, 20, 35, 50, LAST_CAMPAIGN_AREA];

/**
 * The base filters are made for maps. All but the mildest hide currency, scrolls, charms and small
 * piles of gold, which a character lives on while levelling, and the strictest even uniques and the
 * first waystones. Until maps none of that is hidden, whatever the strictness: every such item is
 * sent through the base filter, and what it would hide gets a plain label here.
 */
function writeSupplies(out: Writer, base: ParsedFilter, kinds: Record<string, string>): void {
	const section = "On the way";
	out.title("Nothing of this is hidden before maps");
	const shown = (item: GroundItem) => judge(base, { ItemLevel: Number(item.AreaLevel), GemLevel: 1, Rarity: "Normal", ...item }).shown;

	const names = new Map<string, Set<string>>(SUPPLY_CLASSES.map((name) => [name, new Set()]));
	names.set("", new Set(SUPPLIES_BY_NAME));
	for (const block of base.blocks) {
		const classes = block.conditions.filter((condition) => condition.key === "Class").flatMap((condition) => condition.values);
		for (const condition of block.conditions) {
			if (condition.key !== "BaseType" || condition.operator !== "==") continue;
			for (const name of classes) for (const value of condition.values) names.get(name)?.add(value);
		}
	}
	let found = false;
	for (const [Class, all] of names) {
		const spans = new Map<string, string[]>();
		for (const BaseType of all) {
			const hidden = SAMPLE_AREAS.filter((AreaLevel) => !shown({ Class, BaseType, AreaLevel, StackSize: 1 }));
			if (!hidden.length) continue;
			const next = SAMPLE_AREAS[SAMPLE_AREAS.indexOf(hidden.at(-1)!) + 1];
			const key = `${hidden[0]}-${next ? next - 1 : LAST_CAMPAIGN_AREA}`;
			spans.set(key, [...(spans.get(key) ?? []), BaseType]);
		}
		for (const [span, some] of spans) {
			const [from, to] = span.split("-").map(Number) as [number, number];
			out.rule("plain", `${Class || "Uncut gems and keys"}`, [...(Class ? [`Class == "${Class}"`] : []), `BaseType ${Class ? "== " : ""}${quoted(some)}`, ...(from > 1 ? [`AreaLevel >= ${from}`] : []), `AreaLevel <= ${to}`]);
			found = true;
		}
	}
	if (found) out.mark(section, "plain", "All currency, runes and uncut gems", `none of it is hidden up to area level ${LAST_CAMPAIGN_AREA}`);

	const uniques = new Set(base.blocks.filter((block) => block.conditions.some((condition) => condition.key === "Rarity" && condition.values.includes("Unique"))).flatMap((block) => block.conditions.filter((condition) => condition.key === "BaseType" && condition.operator === "==").flatMap((condition) => condition.values)));
	// With its class: a base filter may show all uniques of a class whatever their base, such as unique rings.
	const buried = [...uniques].filter((BaseType) => SAMPLE_AREAS.some((AreaLevel) => !shown({ Class: classOfKind(kinds[BaseType]), BaseType, Rarity: "Unique", AreaLevel })));
	if (buried.length) {
		out.rule("plain", "Uniques", ["Rarity Unique", `BaseType == ${quoted(buried)}`, `AreaLevel <= ${LAST_CAMPAIGN_AREA}`]);
		out.mark(section, "plain", "Every unique", `up to area level ${LAST_CAMPAIGN_AREA}`);
	}
	if (!shown({ Class: "Waystones", BaseType: "Waystone (Tier 1)", WaystoneTier: 1, AreaLevel: LAST_CAMPAIGN_AREA })) out.rule("plain", "The first waystones", ['Class == "Waystones"', `AreaLevel <= ${LAST_CAMPAIGN_AREA}`]);
	for (const Class of ["Life Flasks", "Mana Flasks"]) {
		const BaseType = `Lesser ${Class.slice(0, -1)}`;
		if (!shown({ Class, BaseType, AreaLevel: 1 })) out.rule("plain", "The first flasks", [`Class == "${Class}"`, "AreaLevel <= 3"]);
	}

	if (["Ruby Charm", "Silver Charm", "Staunching Charm"].some((BaseType) => !shown({ Class: "Charms", BaseType, AreaLevel: 30 }))) {
		out.rule("plain", "Charms", ["Rarity Normal Magic", 'Class == "Charms"', `AreaLevel <= ${LAST_CAMPAIGN_AREA}`]);
		out.mark(section, "plain", "Any charm", `up to area level ${LAST_CAMPAIGN_AREA}`);
	}
	// Larger piles have a look of their own in the base filter, the size from which depends on the area.
	for (const [from, to] of [[1, 16], [17, 34], [35, LAST_CAMPAIGN_AREA]] as const) {
		const least = [100, 250, 500, 650, 1000, 2000].find((StackSize) => shown({ Class: "", BaseType: "Gold", AreaLevel: to, StackSize }));
		if (shown({ Class: "", BaseType: "Gold", AreaLevel: to, StackSize: 1 }) || !least) continue;
		out.rule("plain", "Gold", ['BaseType == "Gold"', `StackSize < ${least}`, ...(from > 1 ? [`AreaLevel >= ${from}`] : []), `AreaLevel <= ${to}`]);
	}
}

/**
 * Gear of other builds before maps. A weapon of another kind is of no use from the first area on;
 * armour and jewellery only once the empty slots are filled. Normal and magic items with sockets or
 * quality are left to the base filter as soon as they can be salvaged. Rare ones are never hidden:
 * they bring gold and currency, but they need no attention either.
 */
function writeOthers(out: Writer, gear: Gear[], known: Set<string>, strictness: number, others: "small" | "hide"): void {
	const own = unique(gear.map(heldClass).filter((name): name is string => Boolean(name && known.has(name))));
	if (!own.length) return;
	const foreign = unique(Object.values(HELD)).filter((name) => known.has(name) && !own.includes(name));
	const armour = Object.values(ARMOUR);
	// Boots stay: movement speed helps everybody.
	const barefoot = armour.filter((name) => name !== "Boots");
	const areas = (from: number, to = LAST_CAMPAIGN_AREA) => [...(from > 1 ? [`AreaLevel >= ${from}`] : []), `AreaLevel <= ${to}`];
	const worthless = ["Quality 0", "Sockets 0"];
	const look = others === "hide" ? "hide" : "small";
	// The strict ones among the base filters hide such things themselves, normal and magic gear from
	// "very strict" on and rare gear from "uber strict" on. A small label would bring them back.
	const strict = others === "small" && strictness >= 4;
	const section = "On the way, for other builds";
	out.title("Gear on the way that is of no use to this build");
	if (!strict) {
		out.rule(look, "Normal weapons for other builds, before there is a salvage bench", ["Rarity Normal", `Class == ${quoted(foreign)}`, ...areas(1, FIRST_SALVAGE_AREA - 1)]);
		out.rule(look, "Normal weapons for other builds", ["Rarity Normal", `Class == ${quoted(foreign)}`, ...worthless, ...areas(FIRST_SALVAGE_AREA)]);
		out.rule(look, "Normal items that are not among its newest bases", ["Rarity Normal", `Class == ${quoted([...own, ...armour])}`, ...worthless, ...areas(3)]);
		out.rule(look, "Normal jewellery it does not use", ["Rarity Normal", `Class == ${quoted(Object.values(JEWELLERY))}`, ...areas(FILLED_SLOTS_AREA)]);
		out.rule(look, "Magic weapons for other builds", ["Rarity Magic", `Class == ${quoted(foreign)}`, ...worthless, ...areas(4)]);
		// In the first areas every one of them is worth its gold.
		out.rule("small", "Magic weapons for other builds, first areas", ["Rarity Magic", `Class == ${quoted(foreign)}`, ...areas(1, 3)]);
		out.rule(look, "Magic armour for other builds", ["Rarity Magic", `Class == ${quoted(barefoot)}`, ...worthless, ...areas(FILLED_SLOTS_AREA)]);
	}
	if (strictness <= 4) {
		out.rule("small", "Rare weapons for other builds", ["Rarity Rare", `Class == ${quoted(foreign)}`, ...areas(1)]);
		out.rule("small", "Rare gear for other builds, and what the build has outgrown", ["Rarity Rare", `Class == ${quoted([...own, ...barefoot])}`, ...areas(FILLED_SLOTS_AREA)]);
	}
	const gone = others === "hide" || strict;
	out.mark(section, "small", `Normal and magic gear${gone ? " is hidden" : ""}`, `weapons from the start, armour and normal jewellery once the first slots are filled; not magic boots or jewellery, nor items with sockets or quality from area level ${FIRST_SALVAGE_AREA} on`);
	if (strictness <= 4) out.mark(section, "small", "Rare gear", "still worth picking up to sell or disenchant");
}

const knownClasses = (filter: ParsedFilter) => new Set(filter.blocks.flatMap((block) => block.conditions.filter((condition) => condition.key === "Class" && condition.operator === "==").flatMap((condition) => condition.values)));

/** Our second part goes in front of the rules for levelling, behind everything that is valuable. */
function insertBeforeLevelling(text: string, part: string): string | undefined {
	const place = /\n#=+\n# \[\[\d+\]\] Leveling/.exec(text);
	return place ? `${text.slice(0, place.index)}\n${part}\n${text.slice(place.index)}` : undefined;
}

export function fileNameOf(name: string): string {
	const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").trim().replace(/[\s.]+$/, "");
	return `${clean || "Build"}.filter`;
}

export async function makeFilter(facts: FilterFacts, wishes: FilterWishes, given?: BaseFilter): Promise<MadeFilter> {
	const strictness = Math.min(Math.max(Math.round(wishes.strictness), 0), STRICTNESS.length - 1);
	const base = given ?? (await baseFilter(strictness));
	const parsed = parseFilter(base.text);
	const known = knownClasses(parsed);
	const notes = unique(facts.notes);
	// With no plan for the first levels, the earliest stage counts from the start.
	const stages = facts.stages.map((stage, index) => ({ ...stage, from: index === 0 ? 1 : stage.from }));
	const gear = stages.flatMap((stage) => stage.gear);

	const top = new Writer();
	writeAlways(top, facts, parsed, strictness);
	const final = stages.filter((stage) => stage.to >= FIRST_MAP_AREA).flatMap((stage) => stage.gear);
	if (final.some((item) => heldClass(item) || ARMOUR[item.type] || JEWELLERY[item.type])) writeMaps(top, final, parsed, known, strictness);
	if (!wishes.own) writeSupplies(top, parsed, facts.kinds ?? {});
	for (const stage of stages) if (stage.from <= LAST_CAMPAIGN_AREA) writeCampaign(top, stage, parsed, known, strictness);

	const later = new Writer();
	if (wishes.others !== "show") writeOthers(later, gear, known, strictness, wishes.own ? "small" : wishes.others);
	if (wishes.own && wishes.others === "hide") notes.push("On top of your own filter, gear for other builds is shown small instead of hidden, so that nothing your filter values disappears.");

	if (!gear.length) notes.push("This build has no items yet, so there is little to look for. Equip some, and make the filter again.");
	else if (stages.length < 2) notes.push("This build has one set of items for all levels. With item sets named after levels, such as “Level 1-30”, the filter follows them on the way.");

	const line = `#${"=".repeat(100)}`;
	const head = [
		line,
		`# Item filter for the build: ${comment(wishes.name)}`,
		line,
		"# Made with the web version of Path of Building 2. Pink is for this build; everything else is up to",
		wishes.own ? `# your own filter, which is loaded at the end: ${wishes.own}` : `# NeverSink's filter ${base.version} (${STRICTNESS[strictness]}), which follows below.`,
		"#",
		"# Put this file into   Documents\\My Games\\Path of Exile 2",
		"# In the game, open the options, find Item Filter and choose it there. Reload it there after a change.",
		line,
	];
	let body: string;
	if (wishes.own) {
		body = [...top.lines, ...later.lines, "", line, "# Your own filter", line, "", `Import "${wishes.own}"`, ""].join("\n");
	} else {
		const credits = [line, "# NeverSink's filter from here on, https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2", "# It comes under this licence:", "#", ...(await licence()).trim().split(/\r?\n/).map((text) => `# ${text}`.trimEnd()), line, ""];
		const placed = later.lines.length ? insertBeforeLevelling(base.text, later.lines.join("\n")) : base.text;
		if (!placed) notes.push("The base filter has no part for levelling where it is expected, so gear for other builds looks as usual.");
		if (!placed) later.marks.length = 0;
		body = [...top.lines, "", ...credits, placed ?? base.text].join("\n");
	}
	const file = `${head.join("\n")}\n${body}`;
	const { problems } = parseFilter(file);
	if (problems.length) throw new Error(`the filter would not load: ${problems.slice(0, 3).join("; ")}`);

	const looks = Object.fromEntries(Object.entries(LOOKS).map(([key, { border, background, size }]) => [key, { border, background, size }])) as MadeFilter["looks"];
	return {
		file,
		fileName: fileNameOf(wishes.name),
		marks: [...top.marks, ...later.marks],
		looks,
		notes,
		base: wishes.own ? { kind: "own", file: wishes.own } : { kind: "neversink", version: base.version, strictness },
	};
}
