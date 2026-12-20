import type { EngineCall } from "../sessions.js";

/**
 * A change to the build, in the vocabulary the assistant uses. The same list is used to
 * measure a proposal, to apply it when the person accepts it, and for direct edits.
 */
export type Action =
	| { type: "allocate_passives"; node_ids: number[]; weapon_set?: number; attribute?: string }
	| { type: "remove_passives"; node_ids: number[] }
	| { type: "balance_attributes" }
	| { type: "take_quest_rewards"; choices?: { node_id: number; option: number }[] }
	| { type: "set_class"; class_name: string; ascendancy?: string }
	| { type: "set_ascendancy"; ascendancy: string }
	| { type: "set_level"; level: number }
	| { type: "add_skill"; gems: string[]; make_main?: boolean; level?: number; count?: number; monster?: string }
	| { type: "add_gem"; group: number; gem: string; level?: number; quality?: number }
	| { type: "update_gem"; group: number; gem_index: number; level?: number; quality?: number; enabled?: boolean; count?: number }
	| { type: "choose_monster"; group: number; monster: string }
	| { type: "remove_gem"; group: number; gem_index: number }
	| { type: "copy_set" | "add_set" | "rename_set"; set_kind: string; name: string; set?: number }
	| { type: "use_set" | "remove_set"; set_kind: string; set: number }
	| { type: "set_note"; note: string; group?: number; gem_index?: number; slot?: string; node_id?: number }
	| { type: "remove_skill"; group: number }
	| { type: "set_main_skill"; group: number }
	| { type: "add_item"; item_text: string; slot?: string }
	| { type: "unequip_item"; slot: string }
	| { type: "set_config"; option: string; value: unknown }
	| { type: "set_notes"; text: string };

export class ActionError extends Error {
	constructor(
		message: string,
		readonly index: number,
	) {
		super(message);
		this.name = "ActionError";
	}
}

interface ClassEntry {
	id: number;
	name: string;
	ascendancies: { id: number; name: string }[];
}

function isNumberList(value: unknown): value is number[] {
	return Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === "number" && Number.isFinite(entry));
}

function need(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

const ATTRIBUTE_WORDS: Record<string, string> = { str: "Strength", dex: "Dexterity", int: "Intelligence" };

const SET_WORDS: Record<string, string> = { skills: "skill set", items: "item set", tree: "passive tree" };

function setWord(kind: string): string {
	return SET_WORDS[kind] ?? "set";
}

/** Monsters are named by their name, or by their id in the game data when several share a name. */
function monsterName(monster: string): string {
	return String(monster).split("/").pop()!;
}

/** A one-line description of an action for the person reading a proposal. */
export function describeAction(action: Action, names?: Map<number, string>): string {
	const list = (ids: number[]) => ids.map((id) => names?.get(id) ?? `#${id}`).join(", ");
	switch (action.type) {
		case "allocate_passives":
			return `Allocate ${list(action.node_ids)}${action.weapon_set ? ` (Weapon Set ${action.weapon_set})` : ""}${action.attribute ? `, attribute passives give ${ATTRIBUTE_WORDS[action.attribute] ?? action.attribute}` : ""}`;
		case "remove_passives":
			return `Remove ${list(action.node_ids)}`;
		case "balance_attributes":
			return "Switch attribute passives so that every requirement is met";
		case "take_quest_rewards":
			return `Take the quest rewards of this level${action.choices?.length ? ` and choose ${list(action.choices.map((choice) => choice.node_id))}` : ""}`;
		case "set_class":
			return `Change class to ${action.class_name}${action.ascendancy ? ` / ${action.ascendancy}` : ""}`;
		case "set_ascendancy":
			return `Choose ascendancy ${action.ascendancy}`;
		case "set_level":
			return `Set level to ${action.level}`;
		case "add_skill":
			return `Add skill ${action.count && action.count > 1 ? `${action.count}× ` : ""}${action.gems[0]}${action.monster ? ` (${monsterName(action.monster)})` : ""}${action.gems.length > 1 ? ` with ${action.gems.slice(1).join(", ")}` : ""}`;
		case "add_gem":
			return `Add ${action.gem} to skill group ${action.group}`;
		case "update_gem":
			return action.count !== undefined ? `Set the number of minions in skill group ${action.group} to ${action.count}` : `Change gem ${action.gem_index} in skill group ${action.group}`;
		case "choose_monster":
			return `Summon ${monsterName(action.monster)} with skill group ${action.group}`;
		case "remove_gem":
			return `Remove gem ${action.gem_index} from skill group ${action.group}`;
		case "copy_set":
			return `Copy the ${setWord(action.set_kind)} as "${action.name}"`;
		case "add_set":
			return `Add an empty ${setWord(action.set_kind)} "${action.name}"`;
		case "rename_set":
			return `Name the ${setWord(action.set_kind)} "${action.name}"`;
		case "use_set":
			return `Switch to ${setWord(action.set_kind)} ${action.set}`;
		case "remove_set":
			return `Remove ${setWord(action.set_kind)} ${action.set}`;
		case "set_note": {
			const place = action.slot ?? (action.node_id !== undefined ? (names?.get(action.node_id) ?? "a passive") : `gem ${action.gem_index ?? 1} of skill group ${action.group}`);
			return `Note at ${place}: ${action.note}`;
		}
		case "remove_skill":
			return `Remove skill group ${action.group}`;
		case "set_main_skill":
			return `Make skill group ${action.group} the main skill`;
		case "add_item":
			return `Equip ${action.item_text.split("\n").filter((line) => line.trim() && !/^Rarity:/i.test(line))[0] ?? "item"}${action.slot ? ` in ${action.slot}` : ""}`;
		case "unequip_item":
			return `Unequip ${action.slot}`;
		case "set_config":
			return `Set config "${action.option}" to ${JSON.stringify(action.value)}`;
		case "set_notes":
			return "Write build notes";
	}
}

/**
 * Run the actions in order. Throws an ActionError naming the first action that failed; the
 * caller is responsible for undoing the earlier ones (SessionManager.batch/trial do that).
 */
export async function runActions(call: EngineCall, actions: Action[], classes: ClassEntry[]): Promise<void> {
	need(Array.isArray(actions) && actions.length > 0, "actions must be a non-empty list");
	need(actions.length <= 60, "too many actions in one step (at most 60)");
	const before = new Set<string>((await call("build.violations")).violations);
	for (const [index, action] of actions.entries()) {
		try {
			await runAction(call, action, classes);
		} catch (error) {
			throw new ActionError(`Action ${index + 1} (${action?.type ?? "unknown"}) failed: ${(error instanceof Error ? error.message : String(error)).replace(/\.$/, "")}`, index);
		}
	}
	// The rules of the game are fixed. A step may not leave the build in a state the game would
	// not allow that it was not already in before. The caller undoes the whole step on this error.
	const after: string[] = (await call("build.violations")).violations;
	const broken = after.filter((violation) => !before.has(violation));
	if (broken.length > 0) {
		throw new ActionError(`This step breaks the rules of the game: ${broken.slice(0, 8).join("; ")}`, actions.length - 1);
	}
}

async function runAction(call: EngineCall, action: Action, classes: ClassEntry[]): Promise<void> {
	need(action && typeof action === "object" && typeof action.type === "string", "each action needs a type");
	switch (action.type) {
		case "allocate_passives":
			need(isNumberList(action.node_ids), "node_ids must be a list of passive ids");
			for (const nodeId of action.node_ids) {
				await call("tree.alloc", { nodeId, weaponSet: action.weapon_set ?? 0, attribute: action.attribute }).catch((error: Error & { code?: string }) => {
					// A node that an earlier id in the list already picked up on its path is fine.
					if (error.code !== "already_allocated") throw error;
				});
			}
			return;
		case "remove_passives":
			need(isNumberList(action.node_ids), "node_ids must be a list of passive ids");
			for (const nodeId of action.node_ids) {
				await call("tree.dealloc", { nodeId }).catch((error: Error & { code?: string }) => {
					if (error.code !== "not_allocated") throw error;
				});
			}
			return;
		case "balance_attributes":
			await call("tree.balance");
			return;
		case "take_quest_rewards":
			need(!action.choices || action.choices.every((choice) => Number.isInteger(choice?.node_id) && Number.isInteger(choice?.option)), "choices must be a list of { node_id, option }");
			await call("tree.quests.take", { options: Object.fromEntries((action.choices ?? []).map((choice) => [String(choice.node_id), choice.option])) });
			return;
		case "set_class": {
			const entry = classes.find((candidate) => candidate.name.toLowerCase() === String(action.class_name).toLowerCase());
			need(entry, `unknown class "${action.class_name}". Classes: ${classes.map((candidate) => candidate.name).join(", ")}`);
			let ascendClassId: number | undefined;
			if (action.ascendancy) {
				const ascendancy = entry.ascendancies.find((candidate) => candidate.name.toLowerCase() === action.ascendancy!.toLowerCase());
				need(ascendancy, `${entry.name} has no ascendancy "${action.ascendancy}". Options: ${entry.ascendancies.map((candidate) => candidate.name).join(", ")}`);
				ascendClassId = ascendancy.id;
			}
			await call("build.setClass", { classId: entry.id, ascendClassId, force: true });
			return;
		}
		case "set_ascendancy": {
			const summary = await call("build.summary", { output: false });
			const entry = classes.find((candidate) => candidate.id === summary.classId);
			const ascendancy = entry?.ascendancies.find((candidate) => candidate.name.toLowerCase() === String(action.ascendancy).toLowerCase());
			need(ascendancy, `${entry?.name ?? "This class"} has no ascendancy "${action.ascendancy}". Options: ${entry?.ascendancies.map((candidate) => candidate.name).join(", ")}`);
			await call("build.setAscendancy", { ascendClassId: ascendancy.id });
			return;
		}
		case "set_level":
			need(Number.isFinite(action.level), "level must be a number");
			await call("build.setLevel", { level: action.level });
			return;
		case "add_skill": {
			need(Array.isArray(action.gems) && action.gems.length > 0 && action.gems.every((gem) => typeof gem === "string"), "gems must be a list of gem names, the skill gem first");
			// `level` is the gem level of the skill gem itself; supports keep their own default.
			const added = await call("skills.addGroup", { gems: action.gems.map((name, index) => (index === 0 ? { name, level: action.level, count: action.count } : { name })), makeMain: action.make_main });
			if (action.monster !== undefined) await call("minions.choose", { group: added.group, monster: String(action.monster) });
			return;
		}
		case "add_gem":
			need(typeof action.gem === "string", "gem must be a gem name");
			await call("skills.addGem", { group: action.group, name: action.gem, level: action.level, quality: action.quality });
			return;
		case "update_gem":
			await call("skills.updateGem", { group: action.group, gem: action.gem_index, level: action.level, quality: action.quality, enabled: action.enabled, count: action.count });
			return;
		case "choose_monster":
			need(typeof action.monster === "string", "monster must be the name or the id of a monster from search_monsters");
			await call("minions.choose", { group: action.group, monster: action.monster });
			return;
		case "copy_set":
		case "add_set":
		case "rename_set":
			need(typeof action.name === "string" && action.name.trim(), "name must be the name of the set, e.g. 'Level 14-42'");
			await call(`sets.${action.type.slice(0, -4)}`, { kind: action.set_kind, id: action.set, title: action.name });
			return;
		case "use_set":
		case "remove_set":
			need(Number.isFinite(action.set), "set must be the id of a set from get_build");
			await call(action.type === "use_set" ? "sets.use" : "sets.remove", { kind: action.set_kind, id: action.set });
			return;
		case "set_note":
			need(typeof action.note === "string", "note must be a text (empty removes the note)");
			if (action.slot !== undefined) await call("items.setNote", { slot: action.slot, note: action.note });
			else if (action.node_id !== undefined) await call("tree.setNote", { nodeId: action.node_id, note: action.note });
			else await call("skills.updateGem", { group: action.group, gem: action.gem_index ?? 1, note: action.note });
			return;
		case "remove_gem":
			await call("skills.removeGem", { group: action.group, gem: action.gem_index });
			return;
		case "remove_skill":
			await call("skills.removeGroup", { group: action.group });
			return;
		case "set_main_skill":
			await call("skills.setMain", { group: action.group });
			return;
		case "add_item":
			need(typeof action.item_text === "string" && action.item_text.trim(), "item_text must be the item's text");
			{
				// Only items that can exist in the game: uniques from the game data, magic and rare
				// items rebuilt from their modifier ids by the engine.
				const checked = await call("items.checkPossible", { text: action.item_text });
				await call("items.add", { text: checked.text, slot: action.slot });
			}
			return;
		case "unequip_item":
			await call("items.equip", { slot: action.slot, itemId: 0 });
			return;
		case "set_config":
			need(typeof action.option === "string", "option must be the option's var name from get_config");
			// Custom modifiers would let anything be added to the character out of thin air.
			need(action.option !== "customMods", "custom modifiers cannot be set by the assistant; everything on the character has to come from passives, gems and items");
			await call("config.set", { var: action.option, value: action.value });
			return;
		case "set_notes":
			await call("build.notes.set", { text: String(action.text ?? "") });
			return;
		default:
			throw new Error(`unknown action type "${(action as { type: string }).type}"`);
	}
}

export interface StatDiff {
	label: string;
	before: string;
	after: string;
}

interface SummaryLike {
	stats: { label?: string; value?: string }[];
	level: number;
	className: string;
	ascendClassName: string;
	warnings: string[];
	points: { passives?: { used: number; max: number }; ascendancy?: { used: number; max: number } };
}

const strip = (text: string | undefined) => (text ?? "").replace(/\^(?:x[0-9A-Fa-f]{6}|\d)/g, "").replace(/:\s*$/, "").trim();

/** Which lines of the character sheet differ between two summaries. */
export function diffSummaries(before: SummaryLike, after: SummaryLike): StatDiff[] {
	const rows = (summary: SummaryLike) => {
		const map = new Map<string, string>();
		for (const row of summary.stats) {
			const label = strip(row.label);
			if (label && row.value !== undefined && !map.has(label)) map.set(label, strip(row.value));
		}
		map.set("Passives", `${summary.points.passives?.used ?? 0} / ${summary.points.passives?.max ?? 0}`);
		map.set("Ascendancy points", `${summary.points.ascendancy?.used ?? 0} / ${summary.points.ascendancy?.max ?? 0}`);
		map.set("Level", String(summary.level));
		return map;
	};
	const beforeRows = rows(before);
	const afterRows = rows(after);
	// The sheet puts three equal lines into one. Where only one side does, take it apart again, or every
	// one of them looks as if it had come or gone.
	const merged = "Elemental Max Hit";
	if (beforeRows.has(merged) !== afterRows.has(merged)) {
		const side = beforeRows.has(merged) ? beforeRows : afterRows;
		for (const kind of ["Fire", "Cold", "Lightning"]) side.set(`${kind} Max Hit`, side.get(merged)!);
		side.delete(merged);
	}
	const changes: StatDiff[] = [];
	for (const [label, value] of afterRows) {
		const previous = beforeRows.get(label);
		if (previous !== value) changes.push({ label, before: previous ?? "–", after: value });
	}
	for (const [label, value] of beforeRows) {
		if (!afterRows.has(label)) changes.push({ label, before: value, after: "–" });
	}
	return changes;
}
