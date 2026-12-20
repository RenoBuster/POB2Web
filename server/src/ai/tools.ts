import type { SessionManager } from "../sessions.js";
import { ActionError, describeAction, diffSummaries, runActions, type Action, type StatDiff } from "./actions.js";

/** A tool the assistant can call, described once and translated for each provider. */
export interface ToolDef {
	name: string;
	description: string;
	schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
}

export type AssistantMode = "suggest" | "edit";

/** Something the assistant did that the person should see next to its text. */
export type AssistantEvent =
	| { type: "text"; delta: string }
	| { type: "tool"; name: string; label: string }
	| { type: "proposal"; id: string; title: string; reason: string; steps: string[]; actions: Action[]; changes: StatDiff[]; warnings: string[] }
	| { type: "applied"; title: string; steps: string[]; changes: StatDiff[] }
	| { type: "notice"; text: string }
	| { type: "error"; message: string }
	| { type: "done"; history: unknown[]; buildChanged: boolean };

const ACTION_SCHEMA = {
	type: "array",
	minItems: 1,
	description: "Changes, applied in order as one step.",
	items: {
		type: "object",
		properties: {
			type: {
				type: "string",
				enum: ["allocate_passives", "remove_passives", "balance_attributes", "take_quest_rewards", "set_class", "set_ascendancy", "set_level", "add_skill", "add_gem", "update_gem", "choose_monster", "remove_gem", "remove_skill", "set_main_skill", "copy_set", "add_set", "rename_set", "use_set", "remove_set", "set_note", "add_item", "unequip_item", "set_config", "set_notes"],
			},
			node_ids: { type: "array", items: { type: "integer" }, description: "allocate_passives / remove_passives: passive ids from search_passives or rank_passives. The path to each passive is allocated automatically." },
			weapon_set: { type: "integer", description: "allocate_passives: 0 (default) = always active, 1 or 2 = only with that Weapon Set." },
			attribute: { type: "string", enum: ["str", "dex", "int"], description: "allocate_passives: which attribute the small '+5 to any Attribute' passives on the path give. With the ids of such passives that are already allocated, they switch to it. balance_attributes (no fields) does it for you: it switches passives that are not needed where they are, so that every requirement is met." },
			choices: { type: "array", items: { type: "object", properties: { node_id: { type: "integer" }, option: { type: "integer" } }, required: ["node_id", "option"] }, description: "take_quest_rewards: for rewards with a choice, which option (from quest_rewards in get_build). Those without a choice are taken in any case, up to the character's level." },
			class_name: { type: "string", description: "set_class. Resets the passive tree." },
			ascendancy: { type: "string", description: "set_class / set_ascendancy: ascendancy name." },
			level: { type: "integer", description: "set_level: character level 1-100. add_skill / add_gem / update_gem: gem level (for add_skill, of the skill gem). A gem level needs a matching character level; rank_skills shows the gem level each skill can have at the current character level." },
			gems: { type: "array", items: { type: "string" }, description: "add_skill: gem names, the skill gem first, then its support gems." },
			make_main: { type: "boolean", description: "add_skill: make it the main skill used for the DPS numbers." },
			group: { type: "integer", description: "Skill group number from get_build." },
			gem: { type: "string", description: "add_gem: gem name." },
			gem_index: { type: "integer", description: "update_gem / remove_gem: position of the gem in its group, starting at 1." },
			quality: { type: "integer" },
			enabled: { type: "boolean" },
			count: { type: "integer", description: "add_skill / update_gem: for a gem that summons persistent minions, how many of them. Each one reserves Spirit." },
			set_kind: { type: "string", enum: ["skills", "items", "tree"], description: "copy_set / add_set / rename_set / use_set / remove_set: skill set, item set or passive tree." },
			set: { type: "integer", description: "use_set / remove_set / copy_set / rename_set: id of the set from get_build (copy and rename: the open one if left out). Everything else you change goes into the sets that are open." },
			note: { type: "string", description: "set_note: a short note shown in the game at one place: a gem (group and gem_index), an item slot (slot) or an allocated passive (node_id). Say what to do there and from which level on. Empty text removes it." },
			node_id: { type: "integer", description: "set_note: passive id." },
			monster: { type: "string", description: "add_skill (Spectre and Companion gems) / choose_monster: which monster the gem summons, the `monster` value from search_monsters or rank_monsters. A Spectre gem does nothing without one." },
			item_text: { type: "string", description: "add_item: the item_text returned by craft_item (magic and rare items) or by search_uniques (unique items), unchanged. Items written by hand are refused." },
			slot: { type: "string", description: "add_item / unequip_item: slot name from get_build, e.g. 'Weapon 1', 'Helmet', 'Ring 2'." },
			option: { type: "string", description: "set_config: the option's var name from get_config." },
			value: { description: "set_config: true/false, a number, or one of the listed choices." },
			text: { type: "string", description: "set_notes: the notes text." },
		},
		required: ["type"],
	},
} as const;

const READ_TOOLS: ToolDef[] = [
	{
		name: "get_build",
		description:
			"The current build: class, level, passive points, main skill, the character sheet (the same numbers the person sees), warnings, all skill groups with their gems, all equipped items with their modifiers, and the config options that are set. Call this first, and again after changes.",
		schema: { type: "object", properties: { include_items: { type: "boolean", description: "Include full item modifiers (default true)." } } },
	},
	{
		name: "get_calc_details",
		description:
			"Detailed calculation values for the main skill, as in Path of Building's Calcs tab: damage by type, increased/more totals, crit, speed, ailments, defences, recovery, resistances, maximum hit taken. Use `search` to get only matching sections or rows (e.g. 'crit', 'resist', 'energy shield', 'ailment').",
		schema: { type: "object", properties: { search: { type: "string" } } },
	},
	{
		name: "search_passives",
		description: "Find passives in the tree by name or by modifier text. Returns id, name, type, modifiers, whether it is allocated and how many points it takes to reach from the current tree.",
		schema: {
			type: "object",
			properties: {
				query: { type: "string", description: "Part of a name or modifier, e.g. 'spell damage', 'energy shield', 'Raw Power'." },
				ascendancy_only: { type: "boolean", description: "List the passives of the chosen ascendancy (query may then be left out)." },
				types: { type: "array", items: { type: "string", enum: ["Normal", "Notable", "Keystone", "Socket"] } },
				limit: { type: "integer" },
			},
		},
	},
	{
		name: "rank_passives",
		description:
			"Run every reachable unallocated passive through the calculator and rank them by how much they improve the given stats per point spent (path included). This is the reliable way to find the best next passives. Stats are Path of Building output names, e.g. TotalDPS, FullDPS, CombinedDPS, ComboDPS (only with a modelled skill pair, see measure_combos), ArmyDPS (minion builds, see measure_army), ArmyElementalMaximumHitTaken (minion builds: the elemental hit that kills a minion), AverageHit, Speed, CritChance, Life, Mana, EnergyShield, Spirit, Armour, Evasion, TotalEHP, PhysicalMaximumHitTaken, FireResist, ColdResist, LightningResist, ChaosResist.",
		schema: {
			type: "object",
			properties: {
				stats: { type: "array", items: { type: "string" }, description: "One or more stats; percentage gains are added up." },
				max_points: { type: "integer", description: "How far away a passive may be, in points (default 6, at most 12)." },
				types: { type: "array", items: { type: "string", enum: ["Normal", "Notable", "Keystone"] }, description: "Default: Notable and Keystone." },
				include_ascendancy: { type: "boolean", description: "Rank the chosen ascendancy's passives instead of the main tree." },
				limit: { type: "integer" },
			},
			required: ["stats"],
		},
	},
	{
		name: "preview_passives",
		description: "What allocating and/or removing passives would change on the character sheet, and how many points it costs or frees. Nothing is changed.",
		schema: { type: "object", properties: { add: { type: "array", items: { type: "integer" } }, remove: { type: "array", items: { type: "integer" } } } },
	},
	{
		name: "search_gems",
		description: "Find skill gems or support gems by name or tag. With `group`, support gems that cannot support that group's skills are marked applies=false. cannotBeCut marks supports that no uncut gem gives (mostly removed from the game); do not recommend them.",
		schema: {
			type: "object",
			properties: {
				query: { type: "string" },
				kind: { type: "string", enum: ["active", "support", "any"] },
				tags: { type: "array", items: { type: "string" }, description: "Gem tags that must all be present, e.g. 'lightning', 'projectile', 'minion', 'aoe'." },
				group: { type: "integer" },
				limit: { type: "integer" },
			},
		},
	},
	{
		name: "rank_skills",
		description:
			"Screen every skill gem for this character as it is now: each skill is socketed alone as the main skill, at the gem level the character's level allows, calculated with the current passives and gear, and removed again. Returns the strongest ones with DPS, rate, cooldown and mana cost. Attack skills only show up when a weapon they work with is equipped; spells and minions do not need one. `max_tier` limits the result to skills available early (tier 1 skills are available from the start). A skill with a cooldown or a high mana cost per second may look better here than it plays. Nothing is changed.",
		schema: { type: "object", properties: { tags: { type: "array", items: { type: "string" }, description: "Only skills with all these tags, e.g. 'spell', 'projectile', 'minion', 'cold'." }, max_tier: { type: "integer" }, limit: { type: "integer" }, weapon_type: { type: "string", description: "Hold a plain weapon of this type for the screening (e.g. 'Bow', 'Crossbow', 'Quarterstaff', 'Two Hand Mace', 'Spear', 'Talisman'), the best base the character's level allows, instead of the equipped weapon. Use the same level for every type to compare weapon types fairly." } } },
	},
	{
		name: "find_interactions",
		description:
			"What the game's own text says about how a skill works together with other gems. The damage number rates one skill alone and shows none of this. Searches the descriptions and stat lines of every gem for: gems that name this skill or are named by it, game data stats of one skill about the other, things one skill makes and another uses (charges, ground effects, marks, ailments, objects left behind), and tags a text refers to ('Detonator skills'). Each hit comes with the original sentences from both gems and a `link` hint; the hint is a guess from the wording, so read the sentences and judge yourself. `not_in_the_number` lists stat lines of the skill the calculation has no rule for. Results are candidates from the text, not measurements: where a `config` option is named the effect can be measured by setting it, a few pairs can be measured with measure_combos, otherwise say that the interaction is not in the numbers. Use it before settling on a main skill and before choosing a second skill for it. For passives and uniques that mention the same term, use search_passives and search_uniques with that term. Nothing is changed.",
		schema: { type: "object", properties: { skill: { type: "string", description: "Name of the skill gem, e.g. 'Lightning Arrow'." }, limit: { type: "integer", description: "How many skills and how many supports to return (default 8)." } }, required: ["skill"] },
	},
	{
		name: "measure_combos",
		description:
			"The damage of two skills used in turn, for the pairs in this build that can be modelled: Lightning Arrow setting off Lightning Rod arrows, and a Detonator skill setting off Gas Arrow clouds. Put both skills in the build first (as two skill groups). Each skill is rated by the original calculator; the interplay (arrows or clouds left behind, limits, charges, chains, delays) is simulated and the best rotation is searched. Returns the total, the rotation, what each part contributes, each skill alone, the mana per second of the rotation, the assumptions and what the total becomes if an assumption is wrong. The same total is on the character sheet as 'Combo DPS' when one of the two is the main skill, and it can be used as the stat `ComboDPS` in rank_supports, rank_passives and the previews, which is the right measure for supports, passives and gear of such a pair. It is a model, not part of Path of Building: when you quote it, say so and name the assumption that matters most. Nothing is changed.",
		schema: { type: "object", properties: {} },
	},
	{
		name: "measure_army",
		description:
			"Minion builds: the damage of ALL persistent minions in the build together. The normal numbers show one minion using one ability. Here every ability of every minion is rated by the original calculator, then a model works out the whole army: how many there are, which commands are worth the player's time (each use takes about a second), gas clouds that a Detonator sets off, Ice Armour that a warcry shatters, and buffs that depend on how often commands are given (Puppet Master, Archon of Undeath). Returns the total, each kind of minion with count, Spirit and damage, what each part contributes, the assumptions, and the total if an assumption is wrong. The same total is on the character sheet as 'Army DPS' when a minion skill is the main skill, and works as the stat `ArmyDPS` in rank_supports, rank_passives and the previews; use it there for everything in a minion build, or `ArmyBestDPS`, which adjusts the number of minions to the Spirit and so also shows what Spirit and reservation efficiency are worth. The model has nobody hitting back, so damage alone favours minions that die at once: look at `survives_elemental_hit` of each minion as well ('Minion Elemental Max Hit' on the sheet, the stat `ArmyElementalMaximumHitTaken` in the rankings). Level 80 to 90 characters of other players have about 7,000 to 17,000 for their main minion; far below that, minion Life and minion resistances on the tree are worth more than another few percent of damage. It is a model, not part of Path of Building: say so when you quote it. Nothing is changed.",
		schema: { type: "object", properties: {} },
	},
	{
		name: "plan_army",
		description:
			"How many of each minion to summon for the most damage with the Spirit there is. Considers the persistent minion gems that are in the build (add the candidates with count 1 first, and the supports you want) and tries every combination. Returns the best numbers next to the present ones. Nothing is changed; set the numbers with update_gem and `count`.",
		schema: { type: "object", properties: { spirit: { type: "integer", description: "Plan for this much Spirit instead of what the build has for its minions now." } } },
	},
	{
		name: "search_monsters",
		description:
			"The monsters a Spectre gem (kind spectre) or a Companion gem (kind beast) can summon, by name, category or ability. Only monsters that can be bound are listed; unique monsters cannot. Returns the Spirit each one reserves, its abilities and where it lives. `abilities_without_data` counts abilities the calculator knows nothing about, so what they do is in no number. Use the `monster` value in an add_skill or choose_monster action.",
		schema: { type: "object", properties: { query: { type: "string", description: "Part of a name, category or ability, e.g. 'vaal', 'undead', 'grenade'. Leave out for the ones the game data recommends." }, kind: { type: "string", enum: ["spectre", "beast"] }, limit: { type: "integer" } } },
	},
	{
		name: "rank_monsters",
		description:
			"Put every monster in the place of the one a Spectre or Companion gem in this build summons, with the supports, passives and gear as they are, and rank them by damage or by damage per Spirit. This is how to choose a spectre: add the gem with any monster first, then rank. Supports change the order (a projectile support only helps monsters that shoot), so rank again after changing them. The ranking only covers abilities the calculator has data for; about two thirds of all monster abilities have none, so a monster low on the list may be better than it looks, and buffs for the army are not rated. Takes some seconds. Nothing is changed.",
		schema: { type: "object", properties: { group: { type: "integer", description: "Skill group with the Spectre or Companion gem." }, by: { type: "string", enum: ["dps", "dps_per_spirit"], description: "Default dps_per_spirit: Spirit limits how many there can be." }, category: { type: "string", enum: ["Undead", "Beast", "Humanoid", "Construct", "Demon"] }, limit: { type: "integer" } }, required: ["group"] },
	},
	{
		name: "rank_conditions",
		description:
			"Measure every on/off condition the main skill and the defences react to (the options the Config tab shows for this build: 'Is the enemy Shocked?', 'Have you Killed Recently?', buffs like Onslaught): each is switched once, calculated and put back. Returns what each one changes, largest damage change first. Conditions that are currently on are measured as 'without it', which shows how much of the displayed number rests on that assumption. A condition is only worth something if the build really brings it about in play: for each one that matters, find what causes it (a skill, support, passive or item; find_interactions and the search tools help), and only then set it with set_config and say that you did. `numeric_options` are number or choice options that also apply but are not measured here. Nothing is changed.",
		schema: { type: "object", properties: { limit: { type: "integer" } } },
	},
	{
		name: "compare_skills",
		description: "The damage numbers of every skill group in the build side by side (DPS, average hit, rate, cooldown, mana cost), each calculated as if it were the main skill. Use it to decide which skill should be the main one. Nothing is changed.",
		schema: { type: "object", properties: {} },
	},
	{
		name: "rank_supports",
		description: "Socket every support gem that can support a skill group, one at a time, and rank them by how much they improve the given stats (default TotalDPS; use ComboDPS for a modelled skill pair, ArmyDPS for minions). Shows what each does to the mana cost too. The reliable way to choose supports. Each support is measured alone, so measure again after adding one, because supports interact. `not_in_the_number` lists lines of the support the calculation ignores; read them before choosing, because a drawback can hide there (a support may only allow the skill after moving 10 metres, or add a long cooldown, and still top this list). Nothing is changed.",
		schema: { type: "object", properties: { group: { type: "integer" }, stats: { type: "array", items: { type: "string" } }, limit: { type: "integer" } }, required: ["group"] },
	},
	{
		name: "gem_details",
		description: "The full description of a gem: what it does, costs, requirements and its stats at its level.",
		schema: { type: "object", properties: { gem: { type: "string" } }, required: ["gem"] },
	},
	{
		name: "preview_gem",
		description: "What adding a gem to a skill group (or replacing the gem at gem_index) would change on the character sheet. Nothing is changed.",
		schema: { type: "object", properties: { group: { type: "integer" }, gem: { type: "string" }, gem_index: { type: "integer" } }, required: ["group", "gem"] },
	},
	{
		name: "search_uniques",
		description: "Find unique items by name, base type or modifier text. Returns each item's text, which can be passed to preview_item or used in an add_item action.",
		schema: { type: "object", properties: { query: { type: "string" }, slot: { type: "string", description: "Only uniques that fit this slot." }, limit: { type: "integer" } }, required: ["query"] },
	},
	{
		name: "list_item_bases",
		description: "Base item types of one kind (for example Wand, Helmet, Body Armour, Ring), highest level first, with their level and attribute requirements, their implicit modifier and what the plain base brings (weapon damage and speed, or armour, evasion and energy shield). A magic or rare item starts from one of these.",
		schema: { type: "object", properties: { type: { type: "string", description: "Item type, e.g. 'Wand', 'Staff', 'Bow', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring', 'Belt', 'Shield', 'Focus', 'Quiver'." }, sub_type: { type: "string", description: "For armour: which defence the base has, e.g. 'Armour', 'Evasion', 'Energy Shield', 'Armour/Evasion', 'Armour/Energy Shield', 'Evasion/Energy Shield'." }, max_level: { type: "integer", description: "Only bases a character of this level can wear. Use it when planning gear for a lower level." }, query: { type: "string", description: "Part of a base name." }, limit: { type: "integer" } } },
	},
	{
		name: "list_item_modifiers",
		description:
			"The modifiers that can appear on a base item type according to the game data: prefixes and suffixes, each as a family with its best tier allowed at the item level (id, required item level, value range). This is the complete set of what a magic or rare item of that base can have. Use `search` to narrow it (e.g. 'life', 'resistance', 'spell').",
		schema: {
			type: "object",
			properties: {
				base: { type: "string", description: "Base type name from list_item_bases." },
				search: { type: "string" },
				kind: { type: "string", enum: ["prefix", "suffix"] },
				item_level: { type: "integer", description: "Item level of the item (default 82). Higher tiers need a higher item level." },
				all_tiers: { type: "boolean", description: "List every tier of each family, not only the best one." },
				tier: { type: "integer", description: "Also return, as `pick`, the modifier of this tier in each family (1 = best). Use 4-5 for a Low item, 3 for Mid, 2 for Good, 1 for Top." },
			},
			required: ["base"],
		},
	},
	{
		name: "craft_item",
		description:
			"Build a magic or rare item from a base type and modifier ids, following the game's rules: a rare item has at most 3 prefixes and 3 suffixes (jewels 2 and 2), a magic item 1 and 1; only modifiers that exist for that base; one modifier per group; tiers limited by the item level. Anything else is refused with the reason. Returns the finished item with its grade (Low, Mid, Good or Top, judged by the tiers of its modifiers) and its item_text, which you can pass to preview_item or an add_item action. Nothing is changed in the build.",
		schema: {
			type: "object",
			properties: {
				base: { type: "string", description: "Base type name from list_item_bases." },
				rarity: { type: "string", enum: ["RARE", "MAGIC"] },
				name: { type: "string", description: "A name for a rare item." },
				item_level: { type: "integer", description: "Default 82." },
				quality: { type: "integer", description: "0 to 20." },
				prefixes: { type: "array", items: { type: "object", properties: { id: { type: "string", description: "Modifier id from list_item_modifiers." }, roll: { type: "number", description: "Where the value lies in its range: 0 = lowest, 1 = highest. Default 0.5." } }, required: ["id"] } },
				suffixes: { type: "array", items: { type: "object", properties: { id: { type: "string" }, roll: { type: "number" } }, required: ["id"] } },
			},
			required: ["base"],
		},
	},
	{
		name: "preview_item",
		description: "What equipping an item would change on the character sheet compared with what is in that slot now. Nothing is changed. `breaks` names what would stop working (Spirit in use, requirements of gems and items): such an item is no replacement, whatever its numbers say, unless you solve that too. For a main hand weapon in place of a Sceptre, `otherHand` shows the same with the Sceptre moved into the other hand (unequip_item the Focus or shield, then add_item twice). For a unique, `uncounted` lists the lines that are missing in these numbers; measure_unique tells what they are worth. Takes the item_text from craft_item or search_uniques; items written by hand are refused.",
		schema: { type: "object", properties: { item_text: { type: "string" }, slot: { type: "string" } }, required: ["item_text"] },
	},
	{
		name: "measure_unique",
		description:
			"What every line of a unique item is worth in this build, measured one by one, and what the normal numbers leave out. Path of Building does not know some lines of uniques and counts others only if a situation is switched on in the Config, so preview_item alone makes many uniques look worse than they are. Returns up to four comparisons with the item worn now: `path_of_building` (its own numbers), `with_additions` (plus what follows from the build, a model), `with_estimates_too` (plus rough estimates in a sample fight) and `best_moments` (every situation applies), and for each line its state, its effect and why. Effects that hand out something by chance, such as Headhunter, come as `by_luck` for several counts. Takes the item_text from search_uniques, or only a slot for the unique worn there. Flasks and charms are measured while they are in effect, for `lasts_seconds`. Not for jewels.",
		schema: { type: "object", properties: { item_text: { type: "string" }, slot: { type: "string", description: "Slot name from get_build. Without item_text: measure what is worn there." } } },
	},
	{
		name: "get_config",
		description:
			"The assumptions the numbers are calculated under (enemy type, charges, conditions like 'enemy is shocked', buffs). Returns each option's var name, label, type, current value and choices. Only options relevant to this build are listed unless all=true.",
		schema: { type: "object", properties: { all: { type: "boolean" }, search: { type: "string" } } },
	},
];

const PROPOSE_TOOL: ToolDef = {
	name: "propose_changes",
	description:
		"Show the person a concrete proposal as a card with an Apply button. The proposal is measured with the real calculator first, and you get the resulting character sheet changes back. The build itself is not changed until the person clicks Apply. Use one proposal per decision the person should make.",
	schema: {
		type: "object",
		properties: {
			title: { type: "string", description: "Short name of the proposal, e.g. 'Take Raw Power'." },
			reason: { type: "string", description: "One or two sentences on why, in plain words." },
			actions: ACTION_SCHEMA,
		},
		required: ["title", "reason", "actions"],
	},
};

const APPLY_TOOL: ToolDef = {
	name: "apply_changes",
	description: "Change the build. All actions are applied as one step (all or none) that the person can undo. Returns the resulting character sheet changes.",
	schema: { type: "object", properties: { title: { type: "string", description: "Short description of what this step does." }, actions: ACTION_SCHEMA }, required: ["title", "actions"] },
};

export function toolsFor(mode: AssistantMode): ToolDef[] {
	return [...READ_TOOLS, mode === "edit" ? APPLY_TOOL : PROPOSE_TOOL];
}

const TOOL_LABELS: Record<string, string> = {
	get_build: "Reading the build",
	get_calc_details: "Reading calculation details",
	search_passives: "Searching passives",
	rank_passives: "Ranking passives with the calculator",
	preview_passives: "Calculating a passive change",
	search_gems: "Searching gems",
	gem_details: "Reading a gem",
	compare_skills: "Comparing the skills",
	rank_skills: "Screening all skills with the calculator",
	find_interactions: "Reading how skills work together",
	measure_combos: "Calculating the skills together",
	measure_army: "Calculating the whole army",
	plan_army: "Trying every army for the Spirit",
	search_monsters: "Looking up monsters",
	rank_monsters: "Measuring every monster",
	rank_conditions: "Measuring the conditions",
	rank_supports: "Ranking support gems with the calculator",
	preview_gem: "Calculating a gem change",
	search_uniques: "Searching uniques",
	list_item_bases: "Looking up base items",
	list_item_modifiers: "Looking up possible modifiers",
	craft_item: "Building an item by the game's rules",
	preview_item: "Calculating an item change",
	measure_unique: "Measuring every line of a unique",
	get_config: "Reading the config",
	propose_changes: "Measuring a proposal",
	apply_changes: "Changing the build",
};

const strip = (text: string | undefined) => (text ?? "").replace(/\^(?:x[0-9A-Fa-f]{6}|\d)/g, "");
const MAX_RESULT = 14_000;

function clip(value: unknown): string {
	const text = typeof value === "string" ? value : JSON.stringify(value);
	return text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n…(truncated; narrow the request)` : text;
}

function checkInput(tool: ToolDef, input: unknown): Record<string, any> {
	if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("INVALID_JSON: the tool input must be an object");
	const record = input as Record<string, any>;
	for (const key of tool.schema.required ?? []) {
		if (record[key] === undefined || record[key] === null) throw new Error(`INVALID_JSON: missing required field "${key}"`);
	}
	return record;
}

/** Runs the assistant's tool calls against one build session. */
export class ToolRunner {
	readonly tools: ToolDef[];
	buildChanged = false;
	private proposalCounter = 0;
	private classes: { id: number; name: string; ascendancies: { id: number; name: string }[] }[] | undefined;

	constructor(
		private readonly sessions: SessionManager,
		private readonly sessionId: string,
		readonly mode: AssistantMode,
		private readonly emit: (event: AssistantEvent) => void,
	) {
		this.tools = toolsFor(mode);
	}

	private async call<T = any>(method: string, params: unknown = {}): Promise<T> {
		return (await this.sessions.call<T>(this.sessionId, method, params)).result;
	}

	private async classList() {
		this.classes ??= (await this.sessions.shared<{ classes: { id: number; name: string; ascendancies: { id: number; name: string }[] }[] }>("sys.info", {})).classes;
		return this.classes;
	}

	/** Execute one tool call. Never throws: failures come back as text for the model to react to. */
	async run(name: string, input: unknown): Promise<{ content: string; isError: boolean }> {
		const tool = this.tools.find((entry) => entry.name === name);
		if (!tool) return { content: `Unknown tool "${name}".`, isError: true };
		this.emit({ type: "tool", name, label: TOOL_LABELS[name] ?? name });
		try {
			const args = checkInput(tool, input);
			return { content: clip(await this.execute(name, args)), isError: false };
		} catch (error) {
			return { content: error instanceof Error ? error.message : String(error), isError: true };
		}
	}

	private async execute(name: string, args: Record<string, any>): Promise<unknown> {
		switch (name) {
			case "get_build":
				return this.describeBuild(args.include_items !== false);
			case "get_calc_details":
				return this.calcDetails(args.search);
			case "search_passives":
				return this.call("tree.search", { query: args.query ?? "", types: args.types, ascendancyOnly: args.ascendancy_only, limit: Math.min(args.limit ?? 25, 60) });
			case "rank_passives": {
				const reply = await this.call<any>("tree.rank", { stats: args.stats, maxPoints: args.max_points, types: args.types, ascendancy: args.include_ascendancy, limit: args.limit });
				const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
				return {
					evaluated: reply.evaluated,
					complete: reply.complete,
					note: !reply.complete
						? "Time ran out before every candidate was measured; lower max_points for a complete ranking."
						: reply.ranked.length === 0
							? "Nothing within reach improves these stats. If the main skill summons minions, the damage is not in TotalDPS: use ArmyDPS or ArmyBestDPS."
							: undefined,
					ranked: reply.ranked.map((entry: any) => ({
						id: entry.id,
						name: entry.name,
						type: entry.type,
						points: entry.points,
						modifiers: entry.stats,
						gain_percent_per_point: round(entry.scorePerPoint, 2),
						gains: Object.fromEntries(Object.entries(entry.gains as Record<string, { before: number; after: number; percent: number }>).map(([stat, gain]) => [stat, `${round(gain.before, 1)} -> ${round(gain.after, 1)} (${gain.percent >= 0 ? "+" : ""}${round(gain.percent, 1)}%)`])),
					})),
				};
			}
			case "preview_passives":
				return this.call("tree.preview", { add: args.add ?? [], remove: args.remove ?? [] });
			case "search_gems":
				return this.call("skills.searchGems", { query: args.query ?? "", kind: args.kind ?? "any", tags: args.tags, group: args.group, limit: Math.min(args.limit ?? 25, 60) });
			case "rank_skills": {
				const reply = await this.call<any>("skills.rankAll", { tags: args.tags, maxTier: args.max_tier, limit: args.limit, weaponType: args.weapon_type });
				const round = (value: unknown) => (typeof value === "number" ? Math.round(value * 10) / 10 : undefined);
				return {
					evaluated: reply.evaluated,
					usable_now: reply.usable,
					weapon_held_for_screening: reply.weaponBase,
					skills: reply.skills.map((row: any) => ({
						name: row.name,
						type: row.gemType,
						tags: row.tags,
						tier: row.tier,
						gem_level: row.gemLevel,
						needs: [row.reqStr && "Str", row.reqDex && "Dex", row.reqInt && "Int"].filter(Boolean).join("/") || undefined,
						hit_dps: round(row.hitDPS),
						dps_with_ailments: round(row.combinedDPS),
						minion_dps: round(row.minionDPS),
						average_hit: round(row.averageHit),
						rate_per_second: round(row.rate),
						cooldown: round(row.cooldown),
						mana_cost: round(row.manaCost),
						mana_per_second: round(row.manaPerSecond),
					})),
				};
			}
			case "compare_skills": {
				const reply = await this.call<any>("skills.compare");
				const round = (value: unknown) => (typeof value === "number" ? Math.round(value * 100) / 100 : undefined);
				return reply.skills.map((row: any) => ({
					group: row.group,
					skill: row.skill,
					main: row.group === reply.mainSocketGroup || undefined,
					supports: row.supports,
					total_dps: round(row.totalDPS),
					dps_with_ailments: round(row.combinedDPS),
					average_hit: round(row.averageHit),
					rate_per_second: round(row.rate),
					cooldown: round(row.cooldown) || undefined,
					mana_cost: round(row.manaCost),
					not_usable: row.disabled,
					one_minion: row.minionDPS !== undefined ? `${row.minion}: ${round(row.minionDPS)} DPS each with its selected ability (see measure_army for all of them)` : undefined,
				}));
			}
			case "find_interactions": {
				const reply = await this.call<any>("skills.interactions", { name: args.skill, limit: Math.min(args.limit ?? 8, 20) });
				const partner = (entry: any) => ({
					name: entry.name,
					tags: entry.tags,
					weapon: entry.weapon,
					names_this_skill: entry.namesThisSkill,
					named_by_this_skill: entry.namedByThisSkill,
					game_data_stat: entry.dataStat,
					shared: entry.shared.map((item: any) => ({
						term: item.term,
						link: item.link,
						this_skill: item.here,
						other: item.there,
						config: item.config?.map((option: any) => `${option.label} (${option.var})`),
					})),
				});
				return {
					skill: reply.skill.name,
					description: reply.skill.description,
					not_in_the_number: reply.notCounted,
					skills: reply.skills.map(partner),
					supports: reply.supports.map(partner),
					note: "Candidates from the game text, strongest link first. Read the sentences; the calculator does not rate these links unless a config option is named.",
				};
			}
			case "measure_combos": {
				const reply = await this.call<any>("combos.get");
				const whole = (value: number) => Math.round(value);
				if (!reply.combos.length) return { combos: [], note: "No pair in this build can be modelled. Supported: Lightning Arrow with Lightning Rod, and a Detonator skill without cooldown with Gas Arrow, each as its own enabled skill group with a bow equipped." };
				return {
					combos: reply.combos.map((combo: any) => ({
						skills: combo.title,
						combo_dps: whole(combo.dps),
						compared_to_best_skill_alone: combo.gainPercent === undefined ? undefined : `${combo.gainPercent >= 0 ? "+" : ""}${whole(combo.gainPercent)}%`,
						rotation: `${combo.rotation.text}, repeat (${combo.rotation.seconds} s)`,
						mana_per_second: combo.manaPerSecond,
						parts: combo.parts.map((part: any) => `${part.label}: ${whole(part.dps)}`),
						alone: { [combo.trigger]: whole(combo.alone.trigger), [combo.planter]: whole(combo.alone.planter) },
						assumptions: combo.assumptions,
						if_that_turns_out_differently: combo.variants.map((variant: any) => `${variant.label}: ${whole(variant.dps)}`),
						not_included: combo.notIncluded,
						numbers_used: combo.facts.map((entry: any) => `${entry.label}: ${entry.value} (${entry.source})`),
					})),
				};
			}
			case "measure_army": {
				const reply = await this.call<any>("army.get");
				const whole = (value: number) => Math.round(value);
				if (!reply.army) return { army: null, note: "There is no persistent minion in this build. Add minion gems (for example Skeletal Sniper) as skill groups first." };
				return {
					army_dps: whole(reply.dps),
					one_minion_dps: whole(reply.oneMinion),
					spirit_used: reply.spirit,
					spirit_left: reply.spiritFree,
					minions: reply.units.map((unit: any) => ({ name: unit.name, group: unit.group, count: unit.count, at_a_time: unit.bodies === undefined ? undefined : Math.round(unit.bodies), [unit.bodies === undefined ? "dps_each" : "dps_together"]: whole(unit.dpsEach), attack: unit.attack, spirit_each: unit.spiritEach, free_of_charge: unit.free || undefined, life: unit.life && whole(unit.life), survives_elemental_hit: unit.survivesElementalHit && whole(unit.survivesElementalHit), fights_next_to_target: unit.near, commands: unit.commands.map((command: any) => `${command.name}${command.damage ? `: ${whole(command.damage)} damage` : ""}, cooldown ${command.cooldown} s`) })),
					parts: reply.parts.map((part: any) => `${part.label}: ${whole(part.dps)}${part.perSecond ? ` (${part.perSecond} per second)` : ""}`),
					command_uses_per_second: reply.usesPerSecond,
					mana_for_commands_per_second: reply.manaPerSecond,
					mana_regenerated_per_second: reply.manaRegen,
					puppet_master_stacks: reply.puppetMasterStacks || undefined,
					archon_of_undeath_uptime: reply.archonUptime || undefined,
					assumptions: reply.assumptions,
					if_that_turns_out_differently: reply.variants.map((variant: any) => `${variant.label}: ${whole(variant.dps)}`),
					not_included: reply.notIncluded,
				};
			}
			case "plan_army": {
				const reply = await this.call<any>("army.plan", { spirit: args.spirit });
				return {
					spirit: reply.spirit,
					spirit_used: reply.spiritUsed,
					army_dps: `${Math.round(reply.dpsNow)} -> ${Math.round(reply.dps)}`,
					minions: reply.units.map((unit: any) => ({ name: unit.name, group: unit.group, now: unit.now, best: unit.best, spirit_each: unit.spiritEach, free_of_charge: unit.free || undefined })),
					armies_tried: reply.armiesTried,
				};
			}
			case "search_monsters":
			case "rank_monsters": {
				const ranked = name === "rank_monsters";
				const byDps = args.by === "dps";
				const reply = ranked
					? await this.call<any>("minions.rank", { group: args.group, by: byDps ? "dps" : "perSpirit", category: args.category, limit: Math.min(args.limit ?? 15, 40) })
					: await this.call<any>("minions.library", { kind: args.kind ?? "spectre", query: args.query ?? "", limit: Math.min(args.limit ?? 20, 40) });
				return {
					total: reply.total,
					monsters: reply.monsters.map((entry: any) => ({
						monster: entry.nameIsEnough ? entry.name : entry.id,
						name: entry.nameIsEnough ? undefined : entry.name,
						category: entry.category,
						dps_of_one: entry.dps === undefined ? undefined : Math.round(entry.dps),
						main_attack: entry.attack,
						dps_per_spirit: entry.perSpirit,
						spirit_each: entry.cost ?? entry.spirit,
						spirit_percent: entry.spiritPercent,
						abilities: entry.skills,
						abilities_without_data: entry.unknown || undefined,
						not_counted: entry.left,
						lives_in: entry.found,
					})),
					note: ranked && reply.next ? "Time ran out before every monster was measured; choose a category for a complete ranking." : undefined,
				};
			}
			case "rank_conditions": {
				const reply = await this.call<any>("config.scan", { limit: Math.min(args.limit ?? 20, 40) });
				const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
				return {
					evaluated: reply.evaluated,
					conditions: reply.conditions.map((entry: any) => ({
						option: entry.var,
						label: entry.label,
						section: entry.section,
						currently: entry.currently ? "on" : "off",
						measured: entry.measured,
						dps: entry.dpsPercent ? `${round(entry.dpsBefore, 0)} -> ${round(entry.dpsAfter, 0)} (${entry.dpsPercent >= 0 ? "+" : ""}${round(entry.dpsPercent)}%)` : undefined,
						other_changes: entry.changes.filter((change: any) => !/DPS|Average Damage/.test(change.label)).slice(0, 5).map((change: any) => `${change.label} ${change.text}`),
						explanation: strip(entry.tooltip)?.slice(0, 220) || undefined,
					})),
					numeric_options: reply.numericOptions.map((entry: any) => `${entry.label} (${entry.var})`),
					note: "Only count a condition the build really causes in play. Name every condition you rely on when you quote a number.",
				};
			}
			case "rank_supports": {
				const reply = await this.call<any>("skills.rankSupports", { group: args.group, stats: args.stats, limit: args.limit });
				const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
				return {
					evaluated: reply.evaluated,
					ranked: reply.ranked.map((entry: any) => ({
						name: entry.name,
						tags: entry.tags,
						lineage: entry.lineage,
						needs: [entry.reqStr && "Str", entry.reqDex && "Dex", entry.reqInt && "Int"].filter(Boolean).join("/") || undefined,
						gains: Object.fromEntries(Object.entries(entry.gains as Record<string, { before: number; after: number; percent: number }>).map(([stat, gain]) => [stat, `${round(gain.before)} -> ${round(gain.after)} (${gain.percent >= 0 ? "+" : ""}${round(gain.percent)}%)`])),
						not_in_the_number: entry.notCounted?.length ? entry.notCounted.map(strip) : undefined,
						mana_cost: entry.manaCost !== undefined ? `${round(entry.manaCostBefore ?? 0, 0)} -> ${round(entry.manaCost, 0)}` : undefined,
					})),
				};
			}
			case "gem_details": {
				const reply = await this.call<{ name: string; lines: { text?: string; sep?: boolean }[] }>("skills.gemTooltip", { name: args.gem });
				return reply.lines.map((line) => (line.sep ? "---" : strip(line.text).trim())).join("\n");
			}
			case "preview_gem":
				return this.call("skills.previewGem", { group: args.group, name: args.gem, gem: args.gem_index });
			case "search_uniques": {
				const reply = await this.call<{ total: number; uniques: any[] }>("items.searchUniques", { query: args.query, slot: args.slot, limit: Math.min(args.limit ?? 8, 20) });
				return { total: reply.total, uniques: reply.uniques.map((item) => ({ name: item.name, type: item.type, levelReq: item.levelReq, item_text: item.text, path_of_building: item.ahead === "new" ? "does not have this item yet; it was added here from the game's data" : item.ahead === "changed" ? "still has an older version of this item; this is the current one" : undefined })) };
			}
			case "list_item_bases":
				return this.call("items.searchBases", { type: args.type, subType: args.sub_type, maxLevel: args.max_level, query: args.query ?? "", limit: Math.min(args.limit ?? 30, 80) });
			case "list_item_modifiers":
				return this.call("items.affixes", { base: args.base, search: args.search, kind: args.kind, itemLevel: args.item_level, allTiers: args.all_tiers, tier: args.tier });
			case "craft_item": {
				const crafted = await this.call<any>("items.craft", { base: args.base, rarity: args.rarity, name: args.name, itemLevel: args.item_level, quality: args.quality, prefixes: args.prefixes, suffixes: args.suffixes });
				return { name: crafted.name, type: crafted.type, grade: crafted.grade, tiers: crafted.tiers, level_requirement: crafted.levelRequirement, implicits: crafted.implicits, modifiers: crafted.modifiers, item_text: crafted.text };
			}
			case "preview_item": {
				const checked = await this.call<{ text: string }>("items.checkPossible", { text: args.item_text });
				return this.call("items.preview", { text: checked.text, slot: args.slot });
			}
			case "measure_unique": {
				let itemId: number | undefined;
				let text: string | undefined;
				if (args.item_text) text = (await this.call<{ text: string }>("items.checkPossible", { text: args.item_text })).text;
				else {
					itemId = (await this.call<any>("items.list")).slots.find((slot: any) => slot.slot === args.slot)?.itemId;
					if (!itemId) throw new Error("Nothing is worn in that slot. Give an item_text or the slot of a unique.");
				}
				const reply = await this.call<any>("items.effects", { text, itemId, slot: args.slot });
				const words = (changes?: any[]) => changes?.slice(0, 8).map((change) => `${change.label} ${change.text}${change.percent !== undefined ? ` (${change.percent > 0 ? "+" : ""}${change.percent.toFixed(1)}%)` : ""}`);
				const states: Record<string, string> = { counted: "counted by Path of Building", added: "added by this site", estimate: "a rough estimate: say so, and name what it assumes", situation: "only in a situation, not counted now", counter: "counts once a number is set in the Config", elsewhere: "counted by Path of Building in a way of its own", nothing: "changes none of the numbers shown", waiting: "not in these numbers, `why` says what it asks for", unread: "no number fits: explain it by its text and by `why`", chance: "depends on luck: see by_luck, not part of the three comparisons", explained: "put into words with this build's numbers, not part of the three comparisons" };
				const spread = (value: any) => `${Math.round(value.average)}% on average, ${Math.round(value.low)}% to ${Math.round(value.high)}% in eight of ten fights`;
				return {
					name: reply.name,
					slot: reply.slot,
					replaces: reply.replaces,
					lasts_seconds: reply.during,
					path_of_building: words(reply.original),
					with_additions: words(reply.expected),
					with_estimates_too: words(reply.estimated),
					best_moments: words(reply.everything),
					no_longer_works: reply.breaks?.map((entry: any) => entry.text),
					with_the_sceptre_in_the_other_hand: reply.otherHand && { instead_of: reply.otherHand.instead, changes: words(reply.otherHand.changes), no_longer_works: reply.otherHand.breaks?.map((entry: any) => entry.text) },
					if_taken_off: reply.without && { changes: words(reply.without), no_longer_works: reply.holds?.map((entry: any) => entry.text) },
					lines: reply.lines.map((line: any) => ({ line: line.line, state: states[line.state] ?? line.state, effect: words(line.changes), share_of_the_time: line.share === undefined ? undefined : Math.round(line.share * 100) / 100, config: line.config, if_that_applies: words(line.more), why: line.why || undefined, note: line.note, between: line.span?.low && line.span.high ? `${words([line.span.low])![0]} and ${words([line.span.high])![0]}, if what it assumes is off by half or by double` : undefined, by_luck: line.pool && { counted: line.pool.unit, drawn_from: `${line.pool.size} modifiers, all equally likely; ${line.pool.known} of them have a number, the others count as nothing`, results: line.pool.rows.map((row: any) => ({ count: row.count, damage: spread(row.damage), effective_hit_pool: spread(row.survival) })), worth_most: line.pool.best.map((entry: any) => `${entry.text} (${words(entry.changes)?.[0] ?? ""})`) } })),
				};
			}
			case "get_config":
				return this.describeConfig(Boolean(args.all), args.search);
			case "propose_changes":
				return this.propose(args.title, args.reason, args.actions);
			case "apply_changes":
				return this.apply(args.title, args.actions);
			default:
				throw new Error(`Unknown tool "${name}".`);
		}
	}

	private async describeBuild(includeItems: boolean) {
		const [summary, skills, items, config, sets, quests] = await Promise.all([
			this.call<any>("build.summary", { output: false }),
			this.call<any>("skills.list"),
			this.call<any>("items.list"),
			this.call<any>("config.get"),
			this.call<any>("sets.get"),
			this.call<any>("tree.quests.get"),
		]);
		const listSets = (kind: string) => (sets[kind].sets.length > 1 ? sets[kind].sets.map((set: any) => `${set.id}. ${set.title}${set.id === sets[kind].active ? " (open)" : ""}`) : undefined);
		const sheet: string[] = [];
		for (const row of summary.stats) {
			if (row.gap) continue;
			sheet.push(row.value === undefined ? strip(row.label) : `${strip(row.label).replace(/:\s*$/, "")}: ${strip(row.value)}`);
		}
		return {
			name: summary.name,
			class: summary.className,
			ascendancy: summary.ascendClassName,
			level: summary.level,
			passive_points: summary.points.passives,
			weapon_set_points: summary.points.weaponSets,
			attributes: summary.attributes && {
				...Object.fromEntries(summary.attributes.rows.map((row: any) => [row.name, `${row.have}, needed ${row.need}${row.needFor ? ` (${row.needFor})` : ""}; ${row.gear} of it from items, ${row.passives} small attribute passives, ${row.free} of them not needed for requirements${row.missing ? `; ${row.missing} cannot be covered by switching passives` : ""}`])),
				switch_passives: summary.attributes.switches.length ? summary.attributes.switches.map((entry: any) => `${entry.count} from ${entry.from} to ${entry.to}`) : undefined,
			},
			ascendancy_points: summary.points.ascendancy,
			quest_rewards: quests.rewards.length
				? {
						not_taken_for_this_level: summary.quests?.missing.length ? summary.quests.missing : undefined,
						with_a_choice: quests.rewards.filter((reward: any) => reward.options && (reward.level ?? 100) <= summary.level).map((reward: any) => `${reward.name} (node_id ${reward.id}): ${reward.options.map((option: any, index: number) => `${index + 1} = ${option.stats.join(" and ")}`).join("; ")}. ${reward.option ? `Chosen: ${reward.option}` : "Nothing chosen"}`),
					}
				: undefined,
			main_skill: summary.mainSkillName,
			warnings: summary.warnings,
			skill_sets: listSets("skills"),
			item_sets: listSets("items"),
			passive_trees: listSets("tree"),
			character_sheet: sheet,
			skill_groups: skills.groups.map((group: any) => ({
				group: group.index,
				main: group.index === skills.mainSocketGroup || undefined,
				enabled: group.enabled,
				from_item: group.fromItem,
				gems: group.gems.map((gem: any) => `${gem.index}. ${gem.name} (${gem.kind}${gem.summons ? `, summons ${gem.monster?.name ?? "NOTHING: no monster chosen"}` : ""}${gem.countable ? `, ${gem.count} minions` : ""}, level ${gem.level}${gem.quality ? `, quality ${gem.quality}` : ""}${gem.enabled ? "" : ", disabled"}${gem.notSupporting ? ", SUPPORTS NOTHING HERE" : ""}${gem.cannotBeCut ? ", NO UNCUT GEM GIVES IT" : ""}${gem.everyWeaponSet ? ", takes its Spirit in every weapon set" : ""})${gem.note ? ` Note: ${gem.note}` : ""}`),
			})),
			items: items.slots.map((slot: any) => {
				const item = slot.itemId ? items.items.find((entry: any) => entry.id === slot.itemId) : undefined;
				if (!item) return { slot: slot.slot, empty: true };
				return includeItems
					? { slot: slot.slot, name: item.name, rarity: item.rarity, note: slot.note, modifiers: [...(item.implicits ?? []), ...(item.enchants ?? []), ...(item.runes ?? []), ...(item.mods ?? [])] }
					: { slot: slot.slot, name: item.name, rarity: item.rarity };
			}),
			config_set: config.set.map((entry: any) => `${entry.var} = ${JSON.stringify(entry.valueLabel ?? entry.value)}`),
			custom_modifiers: config.customMods || undefined,
		};
	}

	private async calcDetails(search?: string) {
		const data = await this.call<any>("calcs.sections");
		const query = search?.toLowerCase().trim();
		const lines: string[] = [`Skill: ${data.skillName ?? "?"}`];
		for (const section of data.sections) {
			if (section.id === "SkillSelect") continue;
			for (const sub of section.subSections) {
				const whole = !query || String(sub.label).toLowerCase().includes(query);
				const rows = sub.rows.filter((row: any) => whole || strip(row.label).toLowerCase().includes(query!));
				if (rows.length === 0) continue;
				lines.push(`## ${sub.label}${sub.extra ? ` (${strip(sub.extra)})` : ""}`);
				for (const row of rows) {
					const values = row.cells.map((cell: any) => strip(cell.text)).filter(Boolean).join(" | ");
					if (row.label || values) lines.push(`${strip(row.label)}: ${values}`);
				}
			}
		}
		return lines.join("\n");
	}

	private async describeConfig(all: boolean, search?: string) {
		const schema = await this.call<any>("config.schema", { all });
		const query = search?.toLowerCase().trim();
		const sections = [];
		for (const section of schema.sections) {
			const options = section.options
				.filter((option: any) => option.var !== "customMods" && (!query || String(section.name).toLowerCase().includes(query) || option.label.toLowerCase().includes(query) || option.var.toLowerCase().includes(query)))
				.map((option: any) => ({
					var: option.var,
					label: strip(option.label),
					type: option.type,
					value: option.value ?? null,
					choices: option.options?.map((entry: any) => entry.value),
					help: option.tooltip ? strip(option.tooltip).slice(0, 220) : undefined,
				}));
			if (options.length) sections.push({ section: section.name, options });
		}
		return { sections, custom_modifiers: schema.customMods || undefined };
	}

	private async passiveNames(actions: Action[]): Promise<Map<number, string>> {
		const names = new Map<number, string>();
		const ids = actions.flatMap((action) => (action.type === "allocate_passives" || action.type === "remove_passives" ? (action.node_ids ?? []) : []));
		for (const id of ids.slice(0, 80)) {
			if (names.has(id)) continue;
			const tip = await this.call<{ name: string }>("tree.tooltip", { nodeId: id, compare: false }).catch(() => undefined);
			if (tip?.name) names.set(id, tip.name);
		}
		return names;
	}

	private async propose(title: string, reason: string, actions: Action[]) {
		const classes = await this.classList();
		const names = await this.passiveNames(actions);
		try {
			const measured = await this.sessions.trial(this.sessionId, async (call) => {
				const before = await call("build.summary", { output: false });
				await runActions(call, actions, classes);
				const after = await call("build.summary", { output: false });
				return { changes: diffSummaries(before, after), warnings: after.warnings as string[] };
			});
			const steps = actions.map((action) => describeAction(action, names));
			this.emit({ type: "proposal", id: `p${++this.proposalCounter}`, title: String(title), reason: String(reason), steps, actions, changes: measured.changes, warnings: measured.warnings });
			return { shown_to_user: true, note: "The build is unchanged until the person clicks Apply.", character_sheet_changes: measured.changes, warnings_after: measured.warnings };
		} catch (error) {
			if (error instanceof ActionError) throw new Error(`${error.message}. Nothing was shown to the person; fix the proposal and try again.`);
			throw error;
		}
	}

	private async apply(title: string, actions: Action[]) {
		const classes = await this.classList();
		const names = await this.passiveNames(actions);
		const before = await this.call<any>("build.summary", { output: false });
		try {
			await this.sessions.batch(this.sessionId, (call) => runActions(call, actions, classes));
		} catch (error) {
			if (error instanceof ActionError) throw new Error(`${error.message}. None of the actions in this step were applied.`);
			throw error;
		}
		const after = await this.call<any>("build.summary", { output: false });
		const changes = diffSummaries(before, after);
		this.buildChanged = true;
		this.emit({ type: "applied", title: String(title), steps: actions.map((action) => describeAction(action, names)), changes });
		return { applied: true, character_sheet_changes: changes, warnings_after: after.warnings, passive_points: after.points.passives, ascendancy_points: after.points.ascendancy };
	}
}
