// Item filters of Path of Exile 2 as data: reading one, checking it, and working out what it does
// with an item. Conditions, actions and their ranges are those of the official description
// (https://www.pathofexile.com/item-filter/about).
//
// The first block that matches an item decides. A block with "Continue" only sets the looks, and the
// search goes on; what a later block sets replaces it.

export interface Condition {
	key: string;
	/** "" when none is written: equal for numbers, part of the name for texts. */
	operator: string;
	values: string[];
}

export interface Block {
	show: boolean;
	line: number;
	conditions: Condition[];
	actions: { key: string; values: string[]; line: number }[];
	goesOn: boolean;
}

export interface ParsedFilter {
	blocks: Block[];
	imports: string[];
	problems: string[];
}

const NUMBERS = new Set(["AreaLevel", "BaseArmour", "BaseDefencePercentile", "BaseEnergyShield", "BaseEvasion", "BaseWard", "DropLevel", "GemLevel", "Height", "ItemLevel", "Quality", "Sockets", "StackSize", "UnidentifiedItemTier", "WaystoneTier", "Width"]);
const SWITCHES = new Set(["AlwaysShow", "AnyEnchantment", "Corrupted", "HasVaalUniqueMod", "Identified", "IsVaalUnique", "Mirrored", "TwiceCorrupted"]);
const TEXTS = new Set(["BaseType", "Class", "HasExplicitMod", "Rarity"]);
const RARITIES = ["Normal", "Magic", "Rare", "Unique"];
const COLOURS = new Set(["Red", "Green", "Blue", "Brown", "White", "Yellow", "Cyan", "Grey", "Orange", "Pink", "Purple"]);
const SHAPES = new Set(["Circle", "Diamond", "Hexagon", "Square", "Star", "Triangle", "Cross", "Moon", "Raindrop", "Kite", "Pentagon", "UpsideDownHouse"]);

const within = (value: string | undefined, from: number, to: number) => value !== undefined && /^\d+$/.test(value) && Number(value) >= from && Number(value) <= to;
const colour = (values: string[]) => (values.length === 3 || values.length === 4) && values.every((value) => within(value, 0, 255));

const ACTIONS: Record<string, (values: string[]) => boolean> = {
	SetFontSize: (values) => values.length === 1 && within(values[0], 1, 45),
	SetTextColor: colour,
	SetBorderColor: colour,
	SetBackgroundColor: colour,
	PlayAlertSound: (values) => values[0] === "None" || (within(values[0], 1, 16) && (values[1] === undefined || within(values[1], 0, 300))),
	PlayEffect: (values) => values[0] === "None" || (COLOURS.has(values[0] ?? "") && (values[1] === undefined || values[1] === "Temp")),
	MinimapIcon: (values) => values[0] === "-1" || (within(values[0], 0, 2) && COLOURS.has(values[1] ?? "") && SHAPES.has(values[2] ?? "")),
	DisableDropSound: (values) => values.length === 0 || values[0] === "True",
};

/** Words of a line; texts in quotes stay together, and a # outside of quotes ends the line. */
function words(line: string): string[] {
	const out: string[] = [];
	for (const match of line.matchAll(/"([^"]*)"|(#).*|([^\s"#]+)/g)) {
		if (match[2]) break;
		out.push(match[1] ?? match[3] ?? "");
	}
	return out;
}

export function parseFilter(text: string): ParsedFilter {
	const blocks: Block[] = [];
	const imports: string[] = [];
	const problems: string[] = [];
	let current: Block | undefined;
	text.split(/\r?\n/).forEach((raw, index) => {
		const line = index + 1;
		const [key, ...rest] = words(raw);
		if (!key) return;
		if ((raw.replace(/#.*$/, "").match(/"/g)?.length ?? 0) % 2) problems.push(`line ${line}: a quotation mark is missing`);
		if (key === "Show" || key === "Hide") {
			current = { show: key === "Show", line, conditions: [], actions: [], goesOn: false };
			blocks.push(current);
			return;
		}
		if (key === "Import") {
			current = undefined;
			imports.push(rest[0] ?? "");
			return;
		}
		if (!current) {
			problems.push(`line ${line}: ${key} stands outside of a block`);
			return;
		}
		if (key === "Continue") {
			current.goesOn = true;
			return;
		}
		const action = ACTIONS[key];
		if (action) {
			if (!action(rest)) problems.push(`line ${line}: ${raw.trim()} has a value the game does not know`);
			current.actions.push({ key, values: rest, line });
			return;
		}
		const operator = /^(==|!=|<=|>=|=|!|<|>)(\d*)$/.exec(rest[0] ?? "");
		// "HasExplicitMod >=2" has the number right at the sign.
		const values = operator ? [...(operator[2] ? [operator[2]] : []), ...rest.slice(1)] : rest;
		if (!NUMBERS.has(key) && !SWITCHES.has(key) && !TEXTS.has(key)) problems.push(`line ${line}: ${key} is not known`);
		else if (!values.length) problems.push(`line ${line}: ${key} has no value`);
		else if (NUMBERS.has(key) && !values.every((value) => /^\d+$/.test(value))) problems.push(`line ${line}: ${key} needs a number`);
		else if (SWITCHES.has(key) && !/^(True|False)$/.test(values[0]!)) problems.push(`line ${line}: ${key} is either True or False`);
		else if (key === "Rarity" && !values.every((value) => RARITIES.includes(value))) problems.push(`line ${line}: this rarity does not exist`);
		current.conditions.push({ key, operator: operator?.[1] ?? "", values });
	});
	return { blocks, imports, problems };
}

/** An item as it lies on the ground. What is left out counts as 0, False or "not there". */
export interface GroundItem {
	Class: string;
	BaseType: string;
	Rarity?: "Normal" | "Magic" | "Rare" | "Unique";
	[condition: string]: string | number | boolean | undefined;
}

function compare(left: number, operator: string, right: number): boolean {
	switch (operator) {
		case "<": return left < right;
		case "<=": return left <= right;
		case ">": return left > right;
		case ">=": return left >= right;
		case "!":
		case "!=": return left !== right;
		default: return left === right;
	}
}

function matches(condition: Condition, item: GroundItem): boolean {
	const { key, operator, values } = condition;
	if (key === "Rarity") {
		const rarity = RARITIES.indexOf(item.Rarity ?? "Normal");
		return values.some((value) => compare(rarity, operator, RARITIES.indexOf(value)));
	}
	if (NUMBERS.has(key)) return values.some((value) => compare(Number(item[key] ?? 0), operator, Number(value)));
	if (SWITCHES.has(key)) return (values[0] === "True") === Boolean(item[key]);
	// Modifiers are only known on identified items; none of ours is.
	if (key === "HasExplicitMod") return false;
	const text = String(item[key] ?? "");
	const found = values.some((value) => (operator === "==" ? text === value : text.toLowerCase().includes(value.toLowerCase())));
	return operator === "!" || operator === "!=" ? !found : found;
}

export interface Verdict {
	shown: boolean;
	look: Record<string, string[]>;
	/** The block that decided; undefined when none did and the game shows the item as it is. */
	block?: Block;
}

/** What the filter does with an item. */
export function judge(filter: ParsedFilter, item: GroundItem): Verdict {
	const verdict: Verdict = { shown: true, look: {} };
	for (const block of filter.blocks) {
		if (!block.conditions.every((condition) => matches(condition, item))) continue;
		verdict.shown = block.show;
		for (const action of block.actions) verdict.look[action.key] = action.values;
		if (block.goesOn) continue;
		verdict.block = block;
		break;
	}
	return verdict;
}
