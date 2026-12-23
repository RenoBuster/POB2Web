// Self-check: starts the calculation engine and walks through everything the web app relies on,
// using the builds in web/tests/fixtures. Run inside the image before a new version goes live:
//   node dist/selfcheck.js
// Exit code 0 means every check passed. The update task only switches versions on 0.
import { LIMIT as SEARCH_LIMIT, highlights as lightsUp, makeHighlights, type HighlightFacts } from "./highlight/make.js";
import { steady } from "./steady.js";
import { withIcons } from "./icons.js";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

process.env.POB_DATA_DIR ??= mkdtempSync(join(tmpdir(), "pob2-selfcheck-"));
process.env.POB_MAX_WORKERS ??= "2";
// The check is about this version, not about what can be downloaded today.
process.env.POB_FILTER_UPDATES = "false";

const { config } = await import("./config.js");
const { SessionManager } = await import("./sessions.js");
const { runActions, diffSummaries } = await import("./ai/actions.js");
const { ToolRunner } = await import("./ai/tools.js");
const { makeFilter } = await import("./filter/make.js");
const { STRICTNESS, baseFilter } = await import("./filter/base.js");
const { judge, parseFilter } = await import("./filter/syntax.js");

const fixtureDir = process.env.POB_FIXTURES ?? join(config.repoRoot, "web", "tests", "fixtures");
const sessions = new SessionManager();
const failures: string[] = [];
const notes: string[] = [];
let checks = 0;

function check(condition: unknown, what: string): void {
	checks++;
	if (!condition) failures.push(what);
}

const num = (value: unknown) => typeof value === "number" && Number.isFinite(value);

async function attempt(what: string, work: () => Promise<void>): Promise<void> {
	try {
		await work();
	} catch (error) {
		checks++;
		failures.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
	}
}

async function checkBuild(name: string, xml: string): Promise<void> {
	const created = await sessions.create({ kind: "xml", xml, name });
	const id = created.id;
	const call = async <T = any>(method: string, params: unknown = {}) => (await sessions.call<T>(id, method, params)).result;
	const summary = created.summary as any;

	check(summary.className && summary.level >= 1, `${name}: summary has class and level`);
	check(summary.stats.length > 10, `${name}: character sheet has rows`);
	check(num(summary.output.Life) && summary.output.Life > 0, `${name}: Life is a positive number`);
	check(num(summary.output.TotalDPS) || num(summary.output.CombinedDPS), `${name}: DPS is a number`);
	check(summary.points.passives?.used > 0, `${name}: passive points are counted`);

	await attempt(`${name}: read views`, async () => {
		const skills = await call("skills.list");
		check(skills.groups.length > 0 && skills.groups.some((group: any) => group.gems.length > 0), `${name}: skills are listed`);
		const items = await call("items.list");
		check(items.slots.length >= 10 && items.items.length > 0, `${name}: items are listed`);
		const tree = await call("tree.state");
		check(tree.allocated.length > 20, `${name}: allocated passives are listed`);
		const schema = await call("config.schema");
		check(schema.sections.length >= 3, `${name}: config options are offered`);
		const calcs = await call("calcs.sections");
		check(calcs.sections.length >= 10, `${name}: calc sections are produced`);
		const firstCell = calcs.sections.flatMap((section: any) => section.subSections).flatMap((sub: any) => sub.rows).flatMap((row: any) => row.cells).find((cell: any) => cell.hasBreakdown);
		if (firstCell) await call("calcs.breakdown", { ref: firstCell.ref });
		const item = items.items.find((entry: any) => entry.equippedIn);
		const tip = await call("items.tooltip", { itemId: item.id, slot: item.equippedIn });
		check(tip.lines.length > 3, `${name}: item tooltip has content`);
	});

	await attempt(`${name}: tree editing`, async () => {
		const ranked = await call("tree.rank", { stats: [num(summary.output.FullDPS) && summary.output.FullDPS > 0 ? "FullDPS" : "TotalDPS"], maxPoints: 4, limit: 3, seconds: 20 });
		check(Array.isArray(ranked.ranked), `${name}: passives can be ranked`);
		const search = await call("tree.search", { query: "life", limit: 5 });
		check(search.nodes.length > 0, `${name}: passive search finds something`);
		const target = ranked.ranked[0] ?? search.nodes.find((node: any) => !node.allocated && node.pathDist);
		if (!target) return;
		const tip = await call("tree.tooltip", { nodeId: target.id });
		check(tip.lines.length > 0, `${name}: passive tooltip has content`);
		const path = await call("tree.path", { nodeId: target.id });
		check(path.path.length > 0, `${name}: a path to the passive exists`);
		const before = (await call("build.summary", { output: false })).points.passives.used;
		const alloc = await call("tree.alloc", { nodeId: target.id });
		check(alloc.summary.points.passives.used === before + path.path.length, `${name}: allocating spends exactly the path's points`);
		const undone = await sessions.step(id, "undo");
		check((undone.summary as any).points.passives.used === before, `${name}: undo restores the tree`);
	});

	await attempt(`${name}: previews and proposals`, async () => {
		const skills = await call("skills.list");
		const main = skills.groups.find((group: any) => group.index === skills.mainSocketGroup) ?? skills.groups[0];
		const supports = await call("skills.searchGems", { query: "", kind: "support", group: main.index, limit: 5 });
		check(supports.gems.length > 0, `${name}: support gems are found`);
		const preview = await call("skills.previewGem", { group: main.index, gemId: supports.gems[0].gemId });
		check(Array.isArray(preview.changes), `${name}: a gem can be previewed`);
		const uniques = await call("items.searchUniques", { query: "", slot: "Helmet", limit: 3 });
		check(uniques.uniques.length > 0, `${name}: uniques are found`);
		const itemPreview = await call("items.preview", { text: uniques.uniques[0].text });
		check(Array.isArray(itemPreview.changes), `${name}: an item can be previewed`);

		// Items brought in by the assistant must follow the game's modifier rules.
		const bases = await call("items.searchBases", { type: "Helmet", limit: 1 });
		const base = bases.bases[0].name;
		const families = (await call("items.affixes", { base })).families;
		const prefixes = families.filter((family: any) => family.kind === "Prefix").slice(0, 4).map((family: any) => ({ id: family.best.id }));
		const suffixes = families.filter((family: any) => family.kind === "Suffix").slice(0, 2).map((family: any) => ({ id: family.best.id }));
		check(prefixes.length === 4 && suffixes.length === 2, `${name}: ${base} offers prefixes and suffixes`);
		const crafted = await call("items.craft", { base, name: "Selfcheck", prefixes: prefixes.slice(0, 3), suffixes });
		check(crafted.modifiers.length >= 4 && crafted.text.includes("Crafted: true"), `${name}: a rare ${base} can be built from the modifier tables`);
		const ring = await call("items.craft", { base: "Ruby Ring", name: "Selfcheck ring" });
		check(ring.implicits.length === 1 && ring.implicits[0].includes("Fire Resistance"), `${name}: a built item has what its base type gives`);
		check((await call("items.checkPossible", { text: ring.text })).text.includes("Fire Resistance"), `${name}: the base's own modifier survives the check`);
		const refusal = async (params: unknown, method = "items.craft") => call(method, params).then(() => "", (error: Error) => error.message);
		check((await refusal({ base, prefixes, suffixes })).includes("at most 3 prefixes"), `${name}: a fourth prefix is refused`);
		check((await refusal({ base, suffixes: [prefixes[0]] })).includes("is a prefix"), `${name}: a prefix in a suffix place is refused`);
		check((await refusal({ text: `Rarity: RARE\nFree Text\n${base}\n--------\n+500 to maximum Life` }, "items.checkPossible")).includes("cannot be written freely"), `${name}: a hand-written rare item is refused`);
		check((await call("items.checkPossible", { text: crafted.text + "\n+500 to maximum Life" })).text.includes("+500") === false, `${name}: extra lines added to a built item are dropped`);

		// A step that breaks the game's rules is refused as a whole and leaves nothing behind.
		const stateBefore = (await sessions.exportXml(id)).xml;
		const overGemmed = await sessions
			.batch(id, (engine) => runActions(engine, [{ type: "set_level", level: 2 }, { type: "set_config", option: "customMods", value: "+500% more Damage" }], []))
			.then(() => "", (error: Error) => error.message);
		check(overGemmed.includes("custom modifiers cannot be set"), `${name}: the assistant cannot add custom modifiers`);
		const tooLow = await sessions
			.batch(id, (engine) => runActions(engine, [{ type: "set_level", level: 2 }], []))
			.then(() => "", (error: Error) => error.message);
		check(tooLow.includes("breaks the rules of the game") && tooLow.includes("needs character level"), `${name}: lowering the level below what gems and items need is refused`);
		check((await sessions.exportXml(id)).xml === stateBefore, `${name}: a refused step leaves the build untouched`);

		const xmlBefore = (await sessions.exportXml(id)).xml;
		const measured = await sessions.trial(id, async (engine) => {
			const before = await engine("build.summary", { output: false });
			await runActions(engine, [{ type: "set_level", level: 100 }, { type: "set_notes", text: "selfcheck" }], []);
			return diffSummaries(before, await engine("build.summary", { output: false }));
		});
		check(measured.some((change) => change.label === "Level"), `${name}: a trial measures its changes`);
		check((await sessions.exportXml(id)).xml === xmlBefore, `${name}: a trial leaves the build untouched`);
	});

	await attempt(`${name}: save and reload give the same numbers`, async () => {
		const first = await call("build.summary");
		const exported = await sessions.exportXml(id);
		const again = await sessions.create({ kind: "xml", xml: exported.xml, name });
		const second = again.summary as any;
		let differing = 0;
		for (const [key, value] of Object.entries(first.output)) {
			if (typeof value === "number" && Math.abs(value - (second.output[key] ?? NaN)) > Math.max(1e-6, Math.abs(value) * 1e-9)) differing++;
		}
		check(differing === 0, `${name}: ${differing} output values differ after save and reload`);
		await sessions.remove(again.id);
	});

	await sessions.remove(id);
}

/** Changed game data (web/engine/overlay.lua) only exists where it was asked for, and has to arrive in the calculation. */
async function checkVariant(): Promise<void> {
	await attempt("game data", async () => {
		const info = await sessions.shared<any>("sys.info", {});
		const wanted = process.env.POB_VARIANT ?? "";
		check((info.variant?.name ?? "") === wanted, `the engine runs ${wanted ? `the variant ${wanted}` : "unchanged game data"}`);
		if (!info.variant) return;
		check(info.variant.applied.length > 50, `${info.variant.applied.length} changes are applied`);
		for (const change of info.variant.skipped) {
			if (String(change.reason).startsWith("could not be applied")) failures.push(`${change.about}: ${change.reason}`);
			else notes.push(`${change.about}, ${change.what}: ${change.reason}`);
		}
		const measure = async (weapon: string, gems: string[], level = 15) => {
			const created = await sessions.create({ kind: "new", classId: info.classes[0].id, level: 90, name: "selfcheck variant" });
			const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(created.id, method, params)).result;
			await call("items.add", { text: `Rarity: NORMAL\n${weapon}` });
			await call("skills.addGroup", { gems: gems.map((name) => ({ name, level: name === gems[0] ? level : 1 })) });
			const summary = await call("build.summary");
			check(summary.mainSkillName === gems[0], `${gems[0]} becomes the main skill although the weapon brings an attack of its own`);
			await sessions.remove(created.id);
			return summary.output;
		};
		if (wanted === "reviewed") {
			// 1.4 seconds are added to each use of Spear of Solaris, so it cannot come near one use per second.
			const slow = await measure("Hardwood Spear", ["Spear of Solaris"]);
			check(slow.Speed > 0.2 && slow.Speed < 0.7, `Spear of Solaris takes its Added Attack Time (${slow.Speed?.toFixed(2)} per second)`);
			const plain = await measure("Crude Bow", ["Lightning Arrow"]);
			const brutal = await measure("Crude Bow", ["Lightning Arrow", "Brutality II"]);
			check(brutal.TotalDPS > plain.TotalDPS * 0.4 && brutal.TotalDPS < plain.TotalDPS, "Brutality II halves Elemental Damage instead of removing it");
		}
		if (wanted === "notes") {
			// Patch 1.0.1 on release 0.27.0. Fire Trap went from 158% to 160% at gem level 5 and from 398% to 449% at 20,
			// so the gap between the two levels grows from about 2.6 to about 2.8 times.
			const low = await measure("Crude Bow", ["Fire Trap"], 5);
			const high = await measure("Crude Bow", ["Fire Trap"], 20);
			const ratio = high.TotalDPS / low.TotalDPS;
			check(ratio > 2.7 && ratio < 2.9, `Fire Trap grows by its new values between gem levels 5 and 20 (${ratio.toFixed(2)} times)`);
			// A passive line changed in memory has to reach the passive tree that people see.
			const created = await sessions.create({ kind: "new", classId: info.classes[0].id, level: 90, name: "selfcheck variant" });
			const found = (await sessions.call<any>(created.id, "tree.search", { query: "Firestarter", limit: 3 })).result;
			const lines = found.nodes.flatMap((node: any) => node.stats ?? []);
			check(lines.includes("Enemies Ignited by you have -15% to Fire Resistance"), "Firestarter shows its new value on the passive tree");
			// And a changed range of an item modifier has to reach crafting.
			const affixes = (await sessions.call<any>(created.id, "items.affixes", { base: "Gold Amulet", itemLevel: 82, search: "Spell Damage" })).result;
			check(affixes.families.some((family: any) => family.best.text === "(42-48)% increased Spell Damage"), "Spell Damage on amulets rolls its new range when crafting");
			await sessions.remove(created.id);
		}
	});
}

async function checkNewBuild(): Promise<void> {
	await attempt("new build", async () => {
		const info = await sessions.shared<any>("sys.info", {});
		check(info.classes.length >= 6, "classes are listed");
		const tree = await sessions.shared<any>("tree.static", { version: info.latestTreeVersion });
		check(tree.nodes.length > 1000 && tree.connectors.length > 1000, "the passive tree has nodes and connections");
		check(tree.nodes.every((node: any) => num(node.x) && num(node.y)), "every passive has a position");
		// Without them the page still works, so nobody would notice: every passive has a picture (server/src/icons.ts).
		const drawn = await withIcons(info.latestTreeVersion, tree);
		const pictures = drawn.tree.icons ?? tree.sprites?.["skills.webp"] ?? {};
		const bare = tree.nodes.filter((node: any) => node.icon && !["OnlyImage", "ClassStart", "AscendClassStart"].includes(node.type) && !pictures[node.icon]);
		const fits = !drawn.pack || Object.values(drawn.pack.icons).every((icon) => icon.offset + Math.ceil(icon.w / 4) * Math.ceil(icon.h / 4) * (icon.format === 7 ? 16 : 8) <= drawn.pack!.data.length);
		check(Object.keys(pictures).length > 300 && fits && bare.length < tree.nodes.length * 0.01, `${Object.keys(pictures).length} pictures for the passives${bare.length ? `, missing for ${bare.length}: ${[...new Set(bare.map((node: any) => node.icon.split("/").pop()))].slice(0, 4).join(", ")}` : ""}`);
		const sorceress = info.classes.find((entry: any) => entry.name === "Sorceress") ?? info.classes[0];
		const created = await sessions.create({ kind: "new", classId: sorceress.id, ascendClassId: sorceress.ascendancies[0]?.id, name: "selfcheck" });
		const id = created.id;
		const base = (created.summary as any).output.TotalDPS;
		const gems = (await sessions.call<any>(id, "skills.searchGems", { query: "", kind: "active", limit: 40 })).result.gems;
		const spell = gems.find((gem: any) => gem.gemType === "Spell") ?? gems[0];
		const added = (await sessions.call<any>(id, "skills.addGroup", { gems: [{ gemId: spell.gemId }] })).result;
		check(added.summary.mainSkillName === spell.name, `adding ${spell.name} makes it the main skill`);
		check(added.summary.output.TotalDPS !== base || added.summary.output.AverageHit > 0, "a skill changes the damage numbers");
		const level = (await sessions.call<any>(id, "build.setLevel", { level: 60 })).result;
		check(level.level === 60 && level.output.Life > (created.summary as any).output.Life, "a higher level gives more Life");
		const config = (await sessions.call<any>(id, "config.set", { var: "enemyIsBoss", value: "None" })).result;
		check(config.summary.stats.length > 0, "a config option can be changed");
		// Reading how skills work together and measuring conditions: both only read.
		const xmlBeforeReading = (await sessions.exportXml(id)).xml;
		const links = (await sessions.call<any>(id, "skills.interactions", { name: spell.name })).result;
		check(links.searched > 100 && Array.isArray(links.skills) && Array.isArray(links.supports), `the texts of ${links.searched} gems can be searched for interactions`);
		check([...links.skills, ...links.supports].every((entry: any) => entry.namesThisSkill || entry.namedByThisSkill || entry.dataStat || entry.shared.length > 0), "every interaction found comes with its evidence");
		const scan = (await sessions.call<any>(id, "config.scan", {})).result;
		check(scan.evaluated > 0 && scan.conditions.every((entry: any) => entry.changes.length > 0), `${scan.evaluated} conditions are measured`);
		const granted = (await sessions.call<any>(id, "skills.addGroup", { gems: [{ name: "Into the Breach" }] })).result;
		check((await sessions.call<any>(id, "build.violations", {})).result.violations.some((text: string) => text.includes("not a gem that can be socketed")), "a skill that only an ascendancy grants is against the rules");
		await sessions.call<any>(id, "skills.removeGroup", { group: granted.group });
		check((await sessions.exportXml(id)).xml === xmlBeforeReading, "reading interactions and measuring conditions leaves the build untouched");
		await sessions.remove(id);
	});

	// All minions together (engine/api/army.lua).
	await attempt("army", async () => {
		const info = await sessions.shared<any>("sys.info", {});
		const witch = info.classes.find((entry: any) => entry.name === "Witch") ?? info.classes[0];
		const created = await sessions.create({ kind: "new", classId: witch.id, level: 90, name: "selfcheck army" });
		const id = created.id;
		const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(id, method, params)).result;
		for (const [name, count] of [["Skeletal Sniper", 2], ["Skeletal Arsonist", 1], ["Skeletal Brute", 1], ["Skeletal Frost Mage", 1], ["Skeletal Storm Mage", 1]] as const) await call("skills.addGroup", { gems: [{ name, level: 20, count }, ...(name === "Skeletal Storm Mage" ? [{ name: "Sacrificial Lamb II" }] : [])] });
		const before = (await sessions.exportXml(id)).xml;
		const army = await call("army.get");
		const shown = (await call("build.summary")).output;
		check(army.army && army.units.length === 5, `${army.units?.length} kinds of minions are found`);
		// What the model calls one minion's damage must be what the calculator shows for it.
		const single = (await call("skills.compare")).skills;
		check((await sessions.exportXml(id)).xml === before, "calculating the army leaves the build untouched");
		for (const unit of army.units) {
			const own = single.find((entry: any) => entry.group === unit.group)?.minionDPS ?? 0;
			// Without what the Storm Mage's Shock adds to all of them.
			check(own > 0 && Math.abs(own - unit.dpsEach / (army.shock?.factor ?? 1)) < 0.01, `one ${unit.name} is rated exactly as by the calculator`);
		}
		check(Math.abs(army.parts.reduce((sum: number, part: any) => sum + part.dps, 0) - army.dps) < 0.01, "the parts of the army add up");
		check(shown.ArmyDPS === undefined || Math.abs(shown.ArmyDPS - army.dps) < 0.01, "the character sheet shows the same army");
		if (!army.parts.some((part: any) => part.label.startsWith("Gas Arrow"))) notes.push("the gas cloud of the Skeletal Sniper is no longer recognised: look at engine/api/army.lua");
		const roar = army.facts.find((entry: any) => entry.label.startsWith("Shattering Roar: one"));
		// The engine reads the wrong line of this table (about 4 damage); corrected it is in the hundreds.
		check(roar === undefined || roar.value > 50, "the warcry of the Skeletal Brute uses the damage of its level");
		// A buff that only helps must never make the army weaker (it once did: the engine misreads decimals).
		const archon = (await call("tree.search", { query: "Archon of Undeath", limit: 3 })).nodes.find((node: any) => node.name === "Archon of Undeath");
		if (archon) {
			await call("tree.alloc", { nodeId: archon.id });
			const with_buff = await call("army.get");
			check(with_buff.archonUptime > 0 && with_buff.dps > army.dps, `Archon of Undeath helps the army (${Math.round(army.dps)} -> ${Math.round(with_buff.dps)})`);
			// A what-if that changes nothing must give the same army, also with buffs that feed themselves.
			const sniper = (await call("skills.list")).groups.find((group: any) => group.gems[0]?.name === "Skeletal Sniper");
			await call("skills.setMain", { group: sniper.index });
			const same = await call("skills.previewGem", { group: sniper.index, name: "Meat Shield I" });
			const shift = same.changes.find((change: any) => change.stat === "ArmyDPS");
			check(shift === undefined || shift.after < shift.before, "a support that lowers damage lowers the army, whatever buffs are running");
			await call("tree.reset");
		}
		const plan = await call("army.plan", { spirit: 250 });
		check(plan.spiritUsed <= 250 && plan.dps > 0, `${plan.armiesTried} armies are tried for a Spirit budget`);
		// The quick adjustment used for rankings must not promise more than the planner finds.
		const main = (await call("skills.list")).groups.find((group: any) => group.gems[0]?.name === "Skeletal Sniper");
		await call("skills.setMain", { group: main.index });
		const beforePlan = (await sessions.exportXml(id)).xml;
		const quick = (await call("build.summary")).output.ArmyBestDPS;
		const thorough = await call("army.plan");
		check(quick <= thorough.dps * 1.001, "the army adjusted to the Spirit is not better than the best one planned");
		check((await sessions.exportXml(id)).xml === beforePlan, "planning the army leaves the build untouched");
		await sessions.remove(id);
	});

	// Rewards of quests are passives of their own since 0.27.0 (engine/quests.lua, engine/api/quests.lua).
	await attempt("quest rewards", async () => {
		const { id } = await sessions.create({ kind: "new", classId: 1, level: 90, name: "selfcheck quests" });
		const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(id, method, params)).result;
		const list = async () => (await call("tree.quests.get")).rewards as any[];
		const all = await list();
		check(all.length >= 19 && all.every((entry) => entry.from && (entry.stats?.length || entry.options?.length > 1)), `${all.length} quest rewards are on the tree, each with where it comes from`);
		const fresh = await call("build.summary");
		check(fresh.output.Spirit === 100 && fresh.quests.missing.length === 0 && fresh.quests.open.length === 7 && fresh.points.passives.used === 0, "a new character has those without a choice, and they cost no point");
		const lesson = all.find((entry) => entry.name === "Karui Lesson");
		const chosen = async () => (await list()).find((entry) => entry.id === lesson.id)?.option;
		await call("tree.alloc", { nodeId: lesson.id, option: 2 });
		const second = await chosen();
		await call("tree.alloc", { nodeId: lesson.id, option: 1 });
		check(second === 2 && (await chosen()) === 1, "a reward with a choice gives what was chosen, and the choice can change");
		await call("tree.reset");
		check((await call("build.summary")).output.Spirit === 100 && (await chosen()) === 1, "refunding all passives does not take quest rewards away");
		const spirit = all.find((entry) => entry.stats?.[0] === "+40 to Spirit");
		await call("tree.dealloc", { nodeId: spirit.id });
		check((await call("build.summary")).quests.missing.length === 1, "a missing reward is named");
		await sessions.batch(id, (inner) => runActions(inner, [{ type: "take_quest_rewards", choices: [{ node_id: lesson.id, option: 2 }] }], []));
		check((await call("build.summary")).quests.missing.length === 0 && (await chosen()) === 2, "and the assistant can take it");
		const ranked = await call("tree.rank", { stats: ["Life"], types: ["Normal"], maxPoints: 1 });
		check(!ranked.ranked.some((entry: any) => all.some((reward) => reward.id === entry.id)), "they do not turn up among passives that cost a point");
		// Saved before 0.27.0: the rewards were options of the Config tab.
		const xml = (await sessions.exportXml(id)).xml;
		const bare = xml.replace(/(<Spec [^>]*nodes=")([^"]*)"/, (_, start, nodes) => `${start}${nodes.split(",").filter((node: string) => !all.some((reward) => String(reward.id) === node)).join(",")}"`).replace(/<VariantOverride [^>]*>/g, "");
		const inputs = '<Input name="questAct 2Valley of the TitansMedallion" string="30% increased Charm Effect Duration&#10;&#9;+1 Charm Slot"/><Input name="questAct 1ClearfellBeira" boolean="false"/>';
		const older = await sessions.create({ kind: "xml", xml: bare.replace(/<ConfigSet[^>]*>/, (tag: string) => tag + inputs), name: "selfcheck older quests" });
		const moved = (await sessions.call<any>(older.id, "tree.quests.get", {})).result.rewards as any[];
		const of = (name: string) => moved.find((entry) => all.find((reward) => reward.id === entry.id)?.name === name);
		check(of("Gembloom Skull")?.taken && !of("Head of the Winter Wolf")?.taken && of("Clan Relics")?.option === 2, "a build from before 0.27.0 keeps what it said about its quests");
		await sessions.remove(older.id);
		const unknown = await sessions.create({ kind: "xml", xml: bare, name: "selfcheck no quests" });
		check((await sessions.call<any>(unknown.id, "build.summary", {})).result.quests.missing.length === 9, "a build that says nothing about them is left as it is, and the page offers to take them");
		await sessions.remove(unknown.id);
		await sessions.remove(id);
	});

	// A planner of maxroll.gg holds the game's ids, which the engine looks up (engine/api/planner.lua). The same
	// shape as theirs, made up here so that the check needs no network.
	await attempt("maxroll planner", async () => {
		const ring = { base: "Metadata/Items/Rings/FourRing2", rarity: "rare", name: "Check Loop", quality: 0, flags: 0, sockets: [], stats: { rune: {} }, mods: { implicit: {}, explicit: { IncreasedLife6: { base_maximum_life: 95 } } } };
		const plan = {
			items: { "1": ring },
			profiles: [
				{ name: "Start", ascendancy: "Witch1", buildMetadata: { minLevel: 1 }, questMods: { QuestFlagRewardPassiveAct4Totem: 1 }, passives: { active: 0, variants: [{ history: [4739, { add: [18845, 1755] }], attributes: {} }] }, skills: { steps: [{ name: "Act 1", skills: [{ gems: [{ id: "Metadata/Items/Gems/SkillGemSkeletalWarriorWeaponSkill", level: 5, quality: 0 }] }] }, { name: "Later", skills: [{ gems: [{ id: "Metadata/Items/Gems/SkillGemRaiseZombie", level: 10, quality: 0 }, { id: "Metadata/Items/Gems/SupportGemFeedingFrenzyTwo", level: 1, quality: 0 }] }] }] }, equipment: { variants: [{ items: { Ring: 1 } }] } },
				{ name: "End", ascendancy: "Witch1", buildMetadata: { minLevel: 60 }, passives: { active: 0, variants: [{ history: [4739], attributes: {} }] }, skills: { steps: [{ name: "End", skills: [] }] }, equipment: { variants: [{ items: {} }] } },
			],
		};
		const created = await sessions.create({ kind: "planner", planner: { plan, name: "selfcheck planner" } });
		const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(created.id, method, params)).result;
		const sets = await call("sets.get");
		check(sets.tree.sets.map((set: any) => set.title).join("|") === "Start (Level 1-59)|End (Level 60+)" && sets.skills.sets.map((set: any) => set.title).join("|") === "Start: Act 1 (Level 1-15)|Start: Later (Level 16-59)|End (Level 60+)", "a planner becomes trees and sets named by their levels");
		await call("sets.use", { kind: "tree", id: 1 });
		await call("sets.use", { kind: "items", id: 1 });
		const tree = (await call("tree.state")).allocated.map((entry: any) => entry.id);
		// A reward with a choice takes the name of what was chosen.
		const lesson = (await call("tree.quests.get")).rewards.find((entry: any) => entry.options?.some((option: any) => option.name === "Rakiata's Lesson"));
		check([4739, 18845, 1755].every((id) => tree.includes(id)) && lesson?.option === 2, "with its passives and the quest rewards it chose");
		const items = await call("items.list");
		const worn = items.items.find((item: any) => item.equippedIn === "Ring 1");
		check(worn?.mods?.includes("+95 to maximum Life") && worn.base === "Lazuli Ring", "and its items, with the values they rolled");
		await call("sets.use", { kind: "skills", id: 2 });
		const groups = (await call("skills.list")).groups.filter((group: any) => !group.source);
		check(groups.length === 1 && groups[0].gems.map((gem: any) => gem.name).join("+") === "Raise Zombie+Feeding Frenzy II", "and the skills of each step");
		await sessions.remove(created.id);
	});

	// Monsters that fight for the player (engine/api/minions.lua, engine/minion_damage.lua).
	await attempt("spectres", async () => {
		const info = await sessions.shared<any>("sys.info", {});
		const witch = info.classes.find((entry: any) => entry.name === "Witch") ?? info.classes[0];
		const infernalist = witch.ascendancies.find((entry: any) => entry.name === "Infernalist");
		const created = await sessions.create({ kind: "new", classId: witch.id, ascendClassId: infernalist?.id, level: 90, name: "selfcheck spectres" });
		const id = created.id;
		const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(id, method, params)).result;
		const { group } = await call("skills.addGroup", { gems: [{ name: "Spectre", level: 20 }, { name: "Muster" }] });
		const missing = async () => (await call("build.violations")).violations.some((text: string) => text.includes("needs a monster"));
		check(await missing(), "a Spectre gem without a monster is against the rules");
		await call("minions.choose", { group, monster: "Vaal Guard" });
		check(!(await missing()), "with a monster chosen it is fine");
		const refused = await call("minions.choose", { group, monster: "Mighty Silverfist" }).then(() => false, () => true);
		check(refused, "a unique monster cannot be bound");
		const before = (await sessions.exportXml(id)).xml;
		const alone = (await call("army.get")).units[0];
		check(alone?.name === "Vaal Guard" && alone.dpsEach > 0, "the army rates the chosen monster");
		const ranked = await call("minions.rank", { group, by: "dps", limit: 5 });
		check(ranked.rated > 300 && ranked.monsters[0].dps > ranked.monsters[4].dps * 0.99 && ranked.monsters[4].dps > 0, `${ranked.rated} monsters are measured in one build`);
		check((await sessions.exportXml(id)).xml === before, "ranking monsters leaves the build untouched");
		const whole = await call("army.get");
		check(Math.abs(whole.parts.reduce((sum: number, part: any) => sum + part.dps, 0) - whole.dps) < 0.01, "the parts of an army of spectres add up, Muster included");
		// "Supported Spells deal 30% more" must not help a monster that attacks, whatever the engine says.
		await call("skills.addGem", { group, name: "Controlled Destruction" });
		check((await call("army.get")).units[0].dpsEach <= alone.dpsEach * 1.001, "a support for spells does not raise the attacks of a spectre");
		// Minions that come and go: Raging Spirits need a fire spell of one's own, swarms need nothing.
		await call("skills.addGroup", { gems: [{ name: "Raging Spirits", level: 10 }] });
		await call("skills.addGroup", { gems: [{ name: "Ravenous Swarm", level: 10 }] });
		const idle = (await call("army.get")).units as any[];
		check((idle.find((unit) => unit.name === "Raging Spirits")?.bodies ?? -1) === 0, "without a fire spell there are no Raging Spirits");
		check(idle.find((unit) => unit.name === "Ravenous Swarm")?.bodies >= 3, "Ravenous Swarm of level 10 has several swarms");
		await call("skills.addGroup", { gems: [{ name: "Flame Wall", level: 1 }] });
		const busy = await call("army.get");
		const spirits = busy.units.find((unit: any) => unit.name === "Raging Spirits");
		check(spirits.bodies > 4 && spirits.bodies <= 10 && spirits.dps > 0, `with Flame Wall there are ${Math.round(spirits.bodies)} Raging Spirits`);
		check(busy.assumptions.some((text: string) => text.includes("Raging Spirits at a time")) && busy.variants.some((entry: any) => entry.label.startsWith("You cast nothing")), "the army says what the spirits rest on");
		// A curse calls one spirit, with Spell Cascade two; and what a minion survives is told and rated.
		await call("skills.setMain", { group });
		await call("skills.addGroup", { gems: [{ name: "Elemental Weakness", level: 10 }] });
		const groups = (await call("skills.list")).groups as any[];
		const at = (name: string) => groups.find((entry) => entry.gems[0]?.name === name)!.index;
		await call("skills.updateGroup", { group: at("Flame Wall"), enabled: false });
		const perCast = async () => Number(/\((\d) of them each\)/.exec((await call("army.get")).assumptions.find((text: string) => text.includes("Raging Spirits at a time")) ?? "")?.[1]);
		const single = await perCast();
		await call("skills.addGem", { group: at("Elemental Weakness"), name: "Spell Cascade" });
		check(single === 1 && (await perCast()) === 2, "Elemental Weakness calls one Raging Spirit per cast, two with Spell Cascade");
		const tough = (await call("build.summary")).output.ArmyElementalMaximumHitTaken;
		const frenzy = (await call("skills.previewGem", { group, name: "Feeding Frenzy II" })).changes.find((change: any) => change.stat === "ArmyElementalMaximumHitTaken");
		check(tough > 0 && (frenzy === undefined || frenzy.after < frenzy.before), `the hit that kills a minion is known (${Math.round(tough)}) and Feeding Frenzy lowers it`);
		const own = (await call("tree.state")).own as { name: string }[];
		check(own.length > 0 && own.length < 200, `${own.length} passives have another name for a Witch, and the page is told`);
		const pack = infernalist && (await call("tree.search", { query: "Loyal Pack", ascendancyOnly: true, limit: 3 })).nodes.find((node: any) => node.name === "Loyal Pack");
		if (pack) {
			await call("tree.alloc", { nodeId: pack.id });
			const hounds = (await call("army.get")).units.find((unit: any) => unit.name === "Infernal Hound");
			check(hounds?.count === 3, "Loyal Pack brings two more Infernal Hounds");
			const planned = (await call("army.plan", { spirit: 100 })).units.find((unit: any) => unit.name === "Infernal Hound");
			check(planned?.best === 3, "the planner keeps all of them");
			// A passive that grants a skill takes it along when it goes (the engine's what-if keeps it).
			const hellhound = (await call("tree.search", { query: "Loyal Hellhound", ascendancyOnly: true, limit: 3 })).nodes.find((node: any) => node.name === "Loyal Hellhound");
			const gone = (await call("tree.preview", { remove: [hellhound.id] })).changes.find((change: any) => change.stat === "ArmyDPS");
			check(gone !== undefined && gone.after < gone.before, "without Loyal Hellhound the army has no Infernal Hounds");
			check((await call("army.get")).units.some((unit: any) => unit.name === "Infernal Hound" && unit.count === 3), "and looking at that changes nothing");
		} else notes.push("the passive Loyal Pack was not found: look at houndsOf in engine/api/army.lua");
		await sessions.remove(id);
	});

	// Sets, notes and the file for the planner in the game (engine/api/sets.lua, engine/api/guide.lua).
	await attempt("in-game guide", async () => {
		const xml = await readFile(join(config.repoRoot, "web", "presets", "vaal-guard-infernalist.xml"), "utf8");
		const { id } = await sessions.create({ kind: "xml", xml, name: "selfcheck guide" });
		const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(id, method, params)).result;
		const before = (await sessions.exportXml(id)).xml;
		const damage = (await call("build.summary")).output.ArmyDPS;
		const guide = await sessions.trial(id, (inner) => inner<any>("guide.make", { name: "Self: check?", seconds: 30 }));
		check(steady((await sessions.exportXml(id)).xml) === steady(before), "making a guide leaves the build untouched");
		check(guide.fileName === "Self- check-.build", "the file has a name Windows accepts");
		// The same build as it is on the way, for scripts/walk.py.
		const early = await sessions.trial(id, async (inner) => {
			const stand = await inner<any>("guide.at", { level: 20, steps: guide.steps });
			const { output } = await inner<any>("build.summary", {});
			const used = (await inner<any>("tree.state", {})).allocated.length;
			return { stand, output, used, rules: (await inner<any>("build.violations", {})).violations as string[] };
		});
		check(early.stand.level === 20 && early.stand.skills === "Level 11-42" && early.stand.monsterLife > 0, `at level 20 the build uses its set for that level (${early.stand.skills})`);
		check(early.used < 60 && early.output.ArmyDPS > 0 && early.output.ArmyDPS < damage / 10, `at level 20 it has ${early.used} passives and ${Math.round(early.output.ArmyDPS)} Army DPS`);
		check(!early.rules.some((text) => /gem level|passives need character level (2[3-9]|[3-9])/.test(text)), "and no gem or passive that comes later");
		const file = JSON.parse(guide.file);
		const tree = await call("tree.state");
		// Quest rewards are no step: the character has them anyway. They are not sent to the game either.
		const rewards = new Set((await call("tree.quests.get")).rewards.filter((entry: any) => entry.taken).map((entry: any) => entry.id));
		const own = tree.allocated.filter((entry: any) => !rewards.has(entry.id)).length;
		check(rewards.size > 0 && (file.passives.length === own || file.passives.length === own - 2), `${file.passives.length} passives of ${own} are in the guide`);
		const ids = file.passives.map((entry: any) => entry.id);
		check(new Set(ids).size === ids.length, "every passive is in it once");
		check(ids.every((name: string) => /^[A-Za-z_]+\w*$/.test(name)) && file.passives.filter((entry: any) => /\d/.test(entry.id)).length > ids.length * 0.9, "the passives carry the ids of the game, not their names");
		check(file.ascendancy === "Witch1", "the ascendancy carries the id of the game");
		// Switching an attribute passive there and back (it once only took effect after reloading).
		const choice = tree.allocated.find((entry: any) => entry.attr && entry.attr !== "Dexterity");
		const attributes = async () => { const { Str, Dex, Int } = (await call("build.summary")).output; return [Str, Dex, Int].join("/"); };
		const was = await attributes();
		await call("tree.setAttribute", { nodeId: choice.id, attribute: "dex" });
		const dexterous = await attributes();
		await call("tree.setAttribute", { nodeId: choice.id, attribute: "str" });
		const strong = await attributes();
		await call("tree.setAttribute", { nodeId: choice.id, attribute: choice.attr });
		check(dexterous !== was && strong !== dexterous && (await attributes()) === was, "an attribute passive can be switched back and forth");
		// Which attribute those passives should give depends on the gear (engine/api/attributes.lua).
		const told = guide.steps.filter((step: any) => step.attribute);
		check(told.length > 20 && told.filter((step: any) => /you need about .* in total/.test(step.choice ?? "")).length > told.length * 0.8, `${told.length} attribute passives say what is needed at that point`);
		const counted = (list: any[]) => ["Strength", "Dexterity", "Intelligence"].map((name) => list.filter((entry) => entry === name).length).join("/");
		check(counted(told.map((step: any) => step.name)) === counted(tree.allocated.filter((entry: any) => entry.attr).map((entry: any) => entry.attr)), "the guide gives the attributes in another order, not in another number");
		await sessions.trial(id, async (inner) => {
			const rows = async () => {
				const { attributes: now } = await inner<any>("build.summary", { output: false });
				return { switches: now.switches as any[], ...Object.fromEntries(now.rows.map((row: any) => [row.key, row])) } as Record<string, any>;
			};
			const before = await rows();
			for (const entry of tree.allocated.filter((node: any) => node.attr === "Strength")) await inner("tree.setAttribute", { nodeId: entry.id, attribute: "int" });
			const without = await rows();
			check(without.Str.short > 0 && without.switches.length === 1 && without.switches[0].from === "Intelligence", `without its Strength passives the build is ${without.Str.short} Strength short, and is told to switch ${without.switches[0]?.count}`);
			await runActions(inner, [{ type: "balance_attributes" }], []);
			const after = await rows();
			check(after.Str.short === 0 && after.Int.short === 0 && after.switches.length === 0, "balancing the attribute passives meets every requirement");
			await inner("items.add", { text: "Rarity: RARE\nCheck Choker\nLunar Amulet\n--------\nItem Level: 80\n--------\n+30 to Strength", slot: "Amulet" });
			const gifted = await rows();
			check(gifted.Str.gear === before.Str.gear + 30 && gifted.Str.free >= after.Str.free + 5, `an amulet with 30 Strength frees ${gifted.Str.free} Strength passives`);
		});
		check(file.skills.every((entry: any) => /^Metadata\/Items\/Gems?\//.test(entry.id) && entry.level_interval[0] <= entry.level_interval[1]), "skills have ids and levels");
		const steps = guide.steps.filter((step: any) => step.kind === "passive");
		check(steps.every((step: any, index: number) => step.step === index + 1 && (index === 0 || step.level >= steps[index - 1].level)), "the steps count up, and so do their levels");
		// The game only marks passives inside their level range: at every level the way to the next target
		// has to be among them, beyond what the character has taken already.
		const shownFrom = file.passives.filter((entry: any) => !/^Ascendancy/.test(entry.id)).map((entry: any) => entry.level_interval[0] as number);
		const lastLevel = steps[steps.length - 1].level as number;
		const blind = Array.from({ length: lastLevel - 1 }, (_, index) => index + 1).filter((level) => shownFrom.filter((from: number) => from <= level).length <= steps.filter((step: any) => step.level <= level).length);
		check(blind.length === 0, `the next passives are marked at every level${blind.length ? `, but not at ${blind.join(", ")}` : ""}`);
		// Every passive must touch one that was taken before it.
		const general = await sessions.shared<any>("tree.static", { version: tree.treeVersion });
		const start = general.classes.find((entry: any) => entry.id === tree.classId)?.startNodeId;
		const linked = new Map<number, number[]>();
		for (const link of general.connectors) for (const [a, b] of [[link.a, link.b], [link.b, link.a]] as const) linked.set(a, [...(linked.get(a) ?? []), b]);
		const taken = new Set<number>([start]);
		const loose = steps.filter((step: any) => {
			// The connections from the class itself are not drawn, so the first passive may stand alone.
			const fits = taken.size === 1 || (linked.get(step.nodeId) ?? []).some((other) => taken.has(other));
			taken.add(step.nodeId);
			return !fits;
		});
		check(loose.length <= 1, `each passive is next to one that was taken before (${loose.length} are not)`);
		check(guide.stretches >= 3, `the guide has ${guide.stretches} stages of skills`);
		// Out of time, the last passives come in the shortest order. That is the machine, not the version.
		if (!guide.complete) notes.push("making the guide took longer than 30 seconds, so its last passives were not measured: is this machine busy?");
		const sets = await call("sets.get");
		const first = sets.skills.sets[0];
		await call("sets.use", { kind: "skills", id: first.id });
		check((await call("skills.list")).groups.length > 0, "another skill set can be opened");
		await call("sets.copy", { kind: "skills", title: "Copy" });
		check((await call("sets.get")).skills.sets.length === sets.skills.sets.length + 1, "a set can be copied");
		await call("sets.remove", { kind: "skills" });
		await call("sets.use", { kind: "skills", id: sets.skills.active });
		check(Math.abs((await call("build.summary")).output.ArmyDPS - damage) < 0.01, "back in the first set the numbers are the same");
		await call("items.setNote", { slot: "Boots", note: "  A note\n" });
		check((await call("items.list")).slots.find((slot: any) => slot.slot === "Boots").note === "A note", "an item slot keeps its note");
		await sessions.remove(id);
	});

	// The order of the passives must not leave a caster without mana (engine/api/guide.lua).
	await attempt("guide of a caster", async () => {
		const xml = await readFile(join(config.repoRoot, "web", "presets", "raging-swarm-lich.xml"), "utf8");
		const { id } = await sessions.create({ kind: "xml", xml, name: "selfcheck caster" });
		const guide = await sessions.trial(id, (inner) => inner<any>("guide.make", { seconds: 30 }));
		const level = (name: string) => guide.steps.find((step: any) => step.name === name && step.kind === "ascendancy")?.level ?? 0;
		check(level("Soulless Form") > 0 && level("Soulless Form") < level("Necromantic Conduit"), "Soulless Form comes before Necromantic Conduit");
		const file = JSON.parse(guide.file);
		const wall = file.skills.find((entry: any) => entry.id.endsWith("SkillGemFlameWall"));
		check(wall.additional_text.includes("Keep it at level 1"), "a gem that is kept low on purpose is said to stay low");
		check(file.skills.find((entry: any) => entry.id.endsWith("SkillGemSkeletalArsonist")).additional_text.includes("Uncut Skill Gem") && file.skills.find((entry: any) => entry.id.endsWith("SkillGemRagingSpirits")).additional_text.includes("Uncut Spirit Gem"), "minions come from skill gems, buffs from spirit gems");
		// Ravenous Swarm takes its Spirit in every weapon set, and without a word about it nobody finds out why nothing switches on.
		const says = (gem: string) => file.skills.find((entry: any) => entry.id.endsWith(gem)).additional_text as string;
		check(says("SkillGemRavenousSwarm").includes("in every weapon set") && says("SkillGemRagingSpirits").includes("with your sceptre") && says("SkillGemRagingSpirits").includes("Ravenous Swarm") && !says("SkillGemFlameWall").includes("weapon set"), "the guide explains which skills take Spirit in every weapon set");
		await sessions.remove(id);
	});

	// Unique items: what their numbers leave out (engine/unique_effects.lua, engine/api/uniques.lua).
	await attempt("uniques", async () => {
		const open = async (path: string) => {
			const { id } = await sessions.create({ kind: "xml", xml: await readFile(join(config.repoRoot, "web", path), "utf8"), name: "selfcheck uniques" });
			const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(id, method, params)).result;
			const text = async (name: string) => (await call("items.searchUniques", { query: name, limit: 5 })).uniques.find((item: any) => item.name.startsWith(name))?.text as string | undefined;
			return { id, call, text, effects: async (name: string) => call("items.effects", { text: await text(name) }) };
		};
		const big = (changes: any[] | undefined, stat: string) => changes?.find((change) => change.stat === stat)?.diff ?? 0;
		const line = (reply: any, part: string) => reply.lines.find((entry: any) => entry.line.includes(part));
		const bow = await open("presets/storm-ranger-campaign.xml");
		const before = (await sessions.exportXml(bow.id)).xml;

		const ring = await bow.effects("Blackheart");
		const intimidate = line(ring, "Intimidate");
		check(intimidate?.state === "added" && intimidate.share > 0.5 && intimidate.share < 1, `Blackheart intimidates ${Math.round((intimidate?.share ?? 0) * 100)}% of the time with this speed`);
		const gain = big(ring.expected, "TotalDPS") - big(ring.original, "TotalDPS");
		check(Math.abs(gain - big(intimidate?.changes, "TotalDPS")) < Math.abs(gain) * 0.05 && gain > 0, "what is added to the item is what its line is worth");
		// The original's own number must not move: the plain comparison says the same as before.
		const plain = (await bow.call("items.preview", { text: await bow.text("Blackheart"), slot: ring.slot })).changes;
		check(Math.abs(big(plain, "TotalDPS") - big(ring.original, "TotalDPS")) < 1e-6, "the normal comparison of a unique stays the original's");

		const waiting = await bow.effects("Idle Hands");
		check(line(waiting, "while on Full Mana")?.state === "situation" && big(waiting.everything, "TotalDPS") > big(waiting.original, "TotalDPS"), "a line that waits for a situation is told apart and measured");
		const mirror = await bow.effects("Kalandra's Touch");
		check(line(mirror, "opposite Ring")?.state === "elsewhere", "what the original handles in a way of its own is not called missing");
		const stolen = line(await bow.effects("Headhunter"), "gain its Modifiers");
		const steps = stolen?.pool?.rows.map((row: any) => row.damage.average) ?? [];
		check(stolen?.state === "chance" && steps.length === 4 && steps.every((value: number, index: number) => value > (steps[index - 1] ?? 0)), `Headhunter: the more Rare monsters, the more damage (${steps.map((value: number) => Math.round(value)).join(", ")}%)`);
		check(stolen?.pool?.best[0]?.changes.length > 0, "and the modifiers that are worth most are named");
		const unknown = line(await bow.effects("Serpent's Egg"), "additional Charge");
		check(unknown?.state === "unread" && unknown.changes === undefined, "a line nobody can put into a number gets none");
		// Estimates (engine/unique_estimates.lua): apart from the rest, with what they assume and how far off they may be.
		const roots = await bow.effects("Kaom's Roots");
		const wake = line(roots, "Trigger Mountain's Wake");
		check(wake?.state === "estimate" && /deals [\d,]+ each time/.test(wake.why) && big(wake.changes, "ComboDPS") > 0, `a skill that an item uses by itself is estimated (${wake?.why})`);
		check(wake?.span?.low?.diff * 1.9 < wake?.changes[0].diff && wake?.span?.high?.diff > wake?.changes[0].diff * 1.9, "and the estimate says what half and double would make");
		check(roots.expected === undefined && big(roots.estimated, "ComboDPS") > big(roots.original, "ComboDPS"), "estimates have a sum of their own");
		// Lines the engine reads and then waits for something nobody has set.
		const ego = line(await bow.effects("Adonia's Ego"), "per Power Charge");
		check(ego?.state === "situation" && big(ego.changes, "TotalEHP") < 0 && ego.why.includes("3 Power Charges"), "a drawback per charge is measured with all charges");
		await sessions.trial(bow.id, async (inner) => {
			const { groups } = await inner<any>("skills.addGroup", { gems: [{ name: "Ice Shot" }] }).then(() => inner<any>("skills.list", {}));
			await inner("skills.setMain", { group: groups.filter((entry: any) => entry.gems[0]?.name === "Ice Shot").at(-1).index });
			const text = (await inner<any>("items.searchUniques", { query: "asphyxia", limit: 3 })).uniques[0].text;
			const wrath = line(await inner<any>("items.effects", { text }), "by Chill Magnitude");
			const chill = Number(/Chill by (\d+)%/.exec(wrath?.why ?? "")?.[1]);
			// The original only counts it with a Chill written into the Config by hand. Then both have to agree.
			await inner("items.add", { text, slot: "Weapon 2" });
			const plainly = (await inner<any>("build.summary", {})).output.TotalDPS;
			await inner("config.set", { var: "conditionEnemyChilled", value: true });
			await inner("config.set", { var: "conditionEnemyChilledEffect", value: 50 });
			const byHand = (await inner<any>("build.summary", {})).output;
			const [ours, theirs] = [wrath?.changes?.[0]?.percent / chill, (byHand.TotalDPS / plainly - 1) * 100 / byHand.CurrentChill];
			check(wrath?.state === "added" && Math.abs(ours / theirs - 1) < 0.02, `the Chill of one's own hits counts as in the original (${ours.toFixed(3)}% for each 1%, the original has ${theirs.toFixed(3)}%)`);
		});
		// This one replaces the bow, and the engine switches skills off that need one.
		await bow.effects("Brutus' Lead Sprinkler");
		const axe = await bow.effects("The Fall of the Axe");
		check(axe.during > 0 && big(line(axe, "Onslaught")?.changes, "TotalDPS") > 0, `a charm is measured while it is in effect (${axe.during} seconds)`);
		const belly = line(await bow.effects("Belly of the Beast"), "can Overflow Maximum Life");
		check(belly?.state === "estimate" && big(belly.changes, "TotalEHP") > 0, "Life above the maximum counts as protection");
		const rare = await bow.call("items.effects", { text: "Rarity: RARE\nCheck Loop\nRuby Ring" }).then(() => "measured", (error: Error) => error.message);
		check(rare !== "measured", "items that are not unique are left alone");

		const caster = await open("tests/fixtures/druid-oracle.xml");
		const runner = new ToolRunner(sessions, caster.id, "suggest", () => undefined);
		// As it was before patch 1.0: people still have these.
		const crown = await caster.call("items.effects", { text: "Rarity: UNIQUE\nKeeper of the Arc\nSpiritbone Crown\nAlternating every 5 seconds:\nTake 40% less Damage from Hits\nTake 40% less Damage over time" });
		check(line(crown, "less Damage from Hits")?.state === "added" && big(crown.expected, "TotalEHP") > big(crown.original, "TotalEHP"), "half of the time Keeper of the Arc protects against hits");
		// Every line we put into other words has to exist, and the engine has to know our words. If it learned
		// the original wording in the meantime, ours is not needed any more.
		const bare = await sessions.create({ kind: "new", classId: 1, level: 90, name: "selfcheck uniques" });
		for (const [name, part] of [["Rathpith Globe", "increased Spell Damage per"], ["Blackheart", "Intimidate"], ["Kaom's Heart", "Intimidate"], ["Wulfsbane", "Intimidate"], ["Twisted Empyrean", "Fire Damage with Mace"], ["The Dark Defiler", "per Undead Minion"], ["The Sunken Vessel", "is Unlucky"], ["The Burrower", "is Unlucky"], ["The Wicked Quill", "inflict Withered"], ["Blackflame", "Fire Hit Damage"], ["Effigy of Cruelty", "Critical Weakness"], ["Silverthorne", "Critical Weakness"], ["Amor Mandragora", "Druidic Prowess"], ["Duality", "Finality"], ["The Unleashed", "Unbound Potential"], ["The Black Insignia", "Gain Tailwind"], ["Dustbloom", "Gain 1 Fragile Regrowth"], ["Eyes of the Runefather", "Runefather's Boast"], ["Redemption", "Explosive Fervour"], ["Brutus' Lead Sprinkler", "Sunder"], ["Blessed Bonds", "Cold Exposure"], ["The Pandemonius", "Blind Chilled"], ["Defiance of Destiny", "Missing Life"], ["The Hammer of Faith", "Shrine buff"], ["The Flesh Poppet", "Copy a random"]] as const) {
			const text = await caster.text(name);
			const state = text && line((await sessions.call<any>(bare.id, "items.effects", { text })).result, part)?.state;
			if (state === "counted") notes.push(`the original now reads "${part}" (${name}): our translation in engine/unique_effects.lua can go`);
			else check(["added", "situation", "nothing", "chance", "explained"].includes(state as string), `${name}: its line "${part}" is put into words the engine knows (${state})`);
		}
		await sessions.remove(bare.id);
		// The same gain as the original gives once the option is switched on in the Config. On armour a modifier
		// without its condition would only count for the piece itself.
		const vest = line(await bow.effects("Foxshade"), "when on Full Life");
		const ringText = await bow.text("Blackheart");
		const vestText = await bow.text("Foxshade"); // not inside the trial: it has the session to itself
		await sessions.trial(bow.id, async (inner) => {
			await inner("config.set", { var: "conditionFullLife", value: true });
			const switched = line(await inner<any>("items.effects", { text: vestText }), "when on Full Life");
			check(vest?.state === "situation" && switched?.state === "counted" && Math.abs(big(vest.changes, "Evasion") - big(switched.changes, "Evasion")) < 1, `a situation is worth what the original says once it is switched on (${big(vest?.changes, "Evasion")} Evasion Rating)`);
		});
		await sessions.trial(bow.id, async (inner) => {
			await inner("config.set", { var: "conditionEnemyIntimidated", value: true });
			check(line(await inner<any>("items.effects", { text: ringText }), "Intimidate")?.state === "nothing", "an effect that is switched on already is not added a second time");
		});
		const looked = await bow.call("items.checkUniques");
		check(looked.count > 400 && looked.failed.length === 0, `all ${looked.count} uniques can be read${looked.failed.length ? `, but not ${looked.failed.slice(0, 3).join("; ")}` : ""}`);
		if (looked.open.length) notes.push(`${looked.open.length} lines of uniques have neither a number nor a word: ${looked.open.slice(0, 4).join("; ")}`);
		// Uniques the game has and the original does not, or not as they are now (engine/game_data.lua). None of this
		// may stop a new release of the original from going live.
		const ahead = await bow.call("items.gameData");
		if (ahead.known.length) notes.push(`Path of Building has caught up with ${ahead.known.length} of our unique items, run scripts/unique-data.py again: ${ahead.known.slice(0, 4).join("; ")}`);
		if (ahead.failed.length) notes.push(`the engine no longer reads ${ahead.failed.length} of our unique items: ${ahead.failed.slice(0, 4).join(", ")}`);
		const bonemeld = await bow.text("Bonemeld");
		check(bonemeld?.includes("Gold Amulet") && bonemeld.includes("per Undead Minion"), `uniques that Path of Building lacks can be found (${ahead.new.length} new, ${ahead.changed.length} changed)`);
		const regeneration = await bow.text("Igniferis");
		check(regeneration?.includes("for every 0.5 Life Recovery") && !regeneration.includes("for every 0.2 Life"), "a unique that a patch changed has its current text");
		const prism = await bow.text("Prism Guardian");
		check(prism?.includes("Intricate Crest Shield") && /\{(variant|version):2\}\+1 to Maximum Spirit per 25 Maximum Life/.test(prism), "a unique on another base keeps its older versions");
		const errant = await bow.effects("The Knight-errant");
		check(errant.lines.filter((entry: any) => entry.why?.includes("alternates")).length === 2 && big(line(errant, "100% increased Evasion")?.changes, "Evasion") > 500, "two lines that take turns count half of the time each, and for the whole character");
		// What an item makes possible: Spirit that is in use, and requirements that another attribute meets.
		const army = await open("presets/vaal-guard-infernalist.xml");
		const bones = await army.effects("Bonemeld");
		check(big(line(bones, "Chance to Block per Undead")?.changes, "TotalEHP") > 0 && line(bones, "Armour per Undead")?.state === "added" && line(bones, "Minions Revive")?.state === "explained", "Bonemeld counts the Undead minions of the build");
		check(bones.breaks?.some((entry: any) => entry.kind === "spirit"), "and says that the Spirit of the old amulet would be missing");
		// The order of the skill groups must survive trying an item on that replaces one with a skill of its own.
		const caught = await open("tests/fixtures/witch-infernalist.xml");
		const caughtBefore = steady((await sessions.exportXml(caught.id)).xml);
		const groupsOf = async () => JSON.stringify((await caught.call("skills.list")).groups.map((entry: any) => entry.gems.map((gem: any) => gem.name)));
		const order = await groupsOf();
		const vigil = await caught.effects("Dusk Vigil");
		check(line(vigil, "Trigger Ember Fusillade")?.changes?.[0]?.diff > 0 && (await groupsOf()) === order, "trying an item on puts the skills back in their order");
		check(steady((await sessions.exportXml(caught.id)).xml) === caughtBefore, "and leaves nothing else behind in the build");
		await sessions.remove(caught.id);
		const brute = await open("tests/fixtures/warrior-warbringer.xml");
		const bruteBefore = steady((await sessions.exportXml(brute.id)).xml);
		await brute.effects("Dusk Vigil");
		check(steady((await sessions.exportXml(brute.id)).xml) === bruteBefore, "not even what was set at the skill of the weapon that was put aside");
		await sessions.remove(brute.id);
		// Since patch 1.0.0c the fire spells of a Demon Magus bring Raging Spirits.
		await sessions.trial(army.id, async (inner) => {
			await inner("skills.addGroup", { gems: [{ name: "Raging Spirits", level: 10 }] });
			const spirits = async () => ((await inner<any>("army.get", {})).units.find((unit: any) => unit.name === "Raging Spirits")?.bodies ?? -1) as number;
			const without = await spirits();
			const magus = (await inner<any>("skills.list", {})).groups.find((entry: any) => entry.gems[0]?.name === "Demon Magus").index;
			await inner("skills.addGem", { group: magus, name: "Flame Wall" });
			const told = await inner<any>("army.get", {});
			check(without === 0 && (await spirits()) > 1 && told.assumptions.some((text: string) => text.includes("from your Demon Magus") && text.includes("is not known")), "a Demon Magus with a fire spell calls Raging Spirits, and the guess in it is said");
		});
		// A minion that Shocks helps all the others, unless the Config tab says the enemy is Shocked anyway.
		await sessions.trial(army.id, async (inner) => {
			const told = await inner<any>("army.get", {});
			const never = told.variants.find((entry: any) => entry.label === "The target is never Shocked")?.dps;
			check(never > 0 && told.dps > never * 1.05 && told.assumptions.some((text: string) => text.startsWith("Skeletal Storm Mage Shocks the target")), `a Storm Mage raises the damage of the whole army (${Math.round((told.dps / never - 1) * 100)}%), and that is said`);
			await inner("config.set", { var: "conditionEnemyShocked", value: true });
			const always = await inner<any>("army.get", {});
			check(!always.variants.some((entry: any) => entry.label === "The target is never Shocked") && always.dps > told.dps, "a Shock from the Config tab does not count twice");
		});
		const dawn = await army.text("Enfolding Dawn");
		const sylvan = await army.text("Sylvan's Effigy");
		check(line(await army.effects("Blackheart"), "Intimidate")?.state === "nothing", "minions do not trigger what asks for hits of the player");
		await sessions.trial(army.id, async (inner) => {
			const robe = (await inner<any>("items.list", {})).items.find((item: any) => item.equippedIn === "Body Armour");
			await inner("items.add", { text: dawn, slot: "Body Armour" });
			const guards = (await inner<any>("skills.list", {})).groups.find((group: any) => group.gems[0]?.summons === "spectre");
			await inner("skills.updateGem", { group: guards.index, gem: 1, count: 10 });
			const back = await inner<any>("items.preview", { itemId: robe.id, slot: "Body Armour" });
			check(back.breaks?.some((entry: any) => entry.kind === "spirit" && entry.missing > 0), `taking a unique off that gives Spirit is said to break the build (${back.breaks?.[0]?.text ?? "nothing said"})`);
			const worn = await inner<any>("items.effects", { itemId: (await inner<any>("items.list", {})).items.find((item: any) => item.equippedIn === "Body Armour").id, slot: "Body Armour" });
			check(worn.holds?.length > 0 && worn.without?.length > 0, "and a worn unique says what depends on it");
		});
		check((await bow.call("items.preview", { text: await bow.text("Blackheart"), slot: ring.slot })).breaks === undefined, "an item that breaks nothing does not say so");
		// A Sceptre tried in the main hand keeps the Focus next to it: the same one as worn changes nothing.
		const worn = (await army.call("items.list")).items.find((item: any) => item.equippedIn === "Weapon 1");
		const sameAgain = await army.call("items.preview", { text: worn.text, slot: "Weapon 1" });
		check(Math.abs(big(sameAgain.changes, "TotalEHP")) < 1, `trying on the Sceptre one wears keeps the Focus in the other hand (${big(sameAgain.changes, "TotalEHP")})`);
		// A mace for the main hand, with the Sceptre kept in the other one, as many minion builds do it.
		const mace = await army.call("items.preview", { text: await army.text("Trenchtimbre"), slot: "Weapon 1" });
		const armyOf = (changes: any[]) => big(changes, "ArmyBestDPS");
		check(mace.breaks?.some((entry: any) => entry.kind === "spirit") && armyOf(mace.changes) < 0 && armyOf(mace.otherHand?.changes) > 0 && !mace.otherHand.breaks, "a mace in place of the Sceptre costs the Spirit, with the Sceptre in the other hand it does not");
		const second = await army.call("items.preview", { text: await army.text("Sylvan's Effigy"), slot: "Weapon 2" });
		check(second.breaks?.some((entry: any) => entry.kind === "rule"), "a second Sceptre is said to be impossible");
		const refused = await sessions.trial(army.id, async (inner) => runActions(inner, [{ type: "add_item", item_text: sylvan!, slot: "Weapon 2" }], []).then(() => "", (error: Error) => error.message));
		check(refused.includes("two Sceptres"), "and the assistant cannot put it in");
		await sessions.remove(army.id);
		const told = await runner.run("measure_unique", { item_text: await caster.text("Blackheart") });
		check(!told.isError && told.content.includes("with_additions"), "the assistant can measure a unique");
		check(steady((await sessions.exportXml(bow.id)).xml) === steady(before), "measuring uniques leaves the build untouched");
		await sessions.remove(bow.id);
		await sessions.remove(caster.id);
	});

	// Search texts that highlight useful items (engine/api/highlight.lua, src/highlight).
	await attempt("search texts", async () => {
		for (const [file, stage, expected] of [["vaal-guard-infernalist.xml", 4, "Level of all Minion Skills"], ["storm-ranger-campaign.xml", 1, "Lightning Damage"]] as const) {
			const { id } = await sessions.create({ kind: "xml", xml: await readFile(join(config.repoRoot, "web", "presets", file), "utf8"), name: "selfcheck search" });
			const before = (await sessions.exportXml(id)).xml;
			// The first stage brings the lines to compare with, and must not change what the next one finds.
			const facts = await sessions.trial(id, async (inner) => {
				const first = await inner<HighlightFacts>("highlight.facts", { stage: 1, seconds: stage > 1 ? 1 : 40 });
				return stage > 1 ? { ...(await inner<HighlightFacts>("highlight.facts", { stage, seconds: 40 })), lines: first.lines } : first;
			});
			check(steady((await sessions.exportXml(id)).xml) === steady(before), `${file}: measuring modifiers leaves the build untouched`);
			check(facts.measured > 40 && facts.notes.length === 0, `${file}: ${facts.measured} modifiers are measured at one stage${facts.notes.length ? `: ${facts.notes.join(" ")}` : ""}`);
			const searches = (await makeHighlights(facts)).stages[0]!.searches;
			const of = (name: string) => searches.find((entry) => entry.id === name);
			check(searches.length === 3 && searches.every((entry) => entry.text.length <= SEARCH_LIMIT), `${file}: three search texts, none too long for the box (${searches.map((entry) => entry.text.length).join(", ")})`);
			check(of("power")?.finds.some((entry) => entry.text.includes(expected)) ?? false, `${file}: the modifier that matters most is looked for`);
			check(facts.stages[0]!.modifiers.some((entry) => /^\+#% to Cold Resistance$/.test(entry.text) && (entry.least ?? 0) >= 25), `${file}: at high levels low rolls are not worth a look`);
			const samples = new Map(facts.stages[0]!.modifiers.map((entry) => [entry.text, entry.sample]));
			const [strong, safe] = [of("power")!, of("defence")!].map((entry) => entry.finds.map((find) => samples.get(find.text)!));
			check(strong!.every((line) => lightsUp(of("power")!.text, [line])) && safe!.every((line) => lightsUp(of("defence")!.text, [line])), `${file}: everything it promises to find lights up`);
			const names = new Set([...of("power")!.finds, ...of("defence")!.finds].map((find) => find.text));
			const wrong = facts.lines.filter((line) => !names.has(line.replace(/\d+(\.\d+)?/g, "#")) && lightsUp(of("power")!.text, [line]));
			check(wrong.length === 0, `${file}: nothing else lights up${wrong.length ? `, but: ${wrong.slice(0, 3).join("; ")}` : ""}`);
			const [one, other] = [true, false].map((power) => samples.get(of("both")!.finds.find((find) => of("power")!.finds.some((entry) => entry.text === find.text) === power)!.text)!);
			check(lightsUp(of("both")!.text, [one!, other!]) && !lightsUp(of("both")!.text, [one!]) && !lightsUp(of("both")!.text, [other!]), `${file}: the third text wants something of both kinds`);
			await sessions.remove(id);
		}
	});

	// The item filter (engine/api/filter.lua, src/filter). Items are sent through the finished file the
	// way the game does it, and through the plain base filter for comparison.
	await attempt("item filter", async () => {
		const listed = await readFile(join(config.repoRoot, "web", "engine", "game_items.lua"), "utf8");
		const open = async (folder: string, file: string) => {
			const { id } = await sessions.create({ kind: "xml", xml: await readFile(join(config.repoRoot, "web", folder, file), "utf8"), name: "selfcheck filter" });
			return { id, facts: (await sessions.call<any>(id, "filter.facts", {})).result };
		};
		const lich = await open("presets", "raging-swarm-lich.xml");
		const before = (await sessions.exportXml(lich.id)).xml;
		await sessions.call(lich.id, "filter.facts", {});
		check((await sessions.exportXml(lich.id)).xml === before, "reading what a filter needs leaves the build untouched");
		check(lich.facts.stages.length === 4 && lich.facts.notes.length === 0, `the filter follows ${lich.facts.stages.length} stages of gear${lich.facts.notes.length ? `: ${lich.facts.notes.join(" ")}` : ""}`);

		const PINK = "255 120 190";
		const pink = (verdict: any) => verdict.shown && verdict.look.SetBorderColor?.join(" ") === PINK;
		const made = await makeFilter(lich.facts, { name: "Self: check?", strictness: 2, others: "small" });
		const filter = parseFilter(made.file);
		check(made.fileName === "Self- check-.filter", "the filter has a name Windows accepts");
		check(filter.problems.length === 0 && !/[^\S\n\t ]/.test(made.file), "the filter is written correctly");
		check(made.file.includes("Permission is hereby granted"), "the licence of the base filter is in the file");
		const tiara = { Class: "Helmets", BaseType: "Ancestral Tiara", BaseEnergyShield: 100, DropLevel: 80, ItemLevel: 81, AreaLevel: 80 };
		const sceptre = { Class: "Sceptres", BaseType: "Ochre Sceptre", DropLevel: 21, ItemLevel: 23, AreaLevel: 23 };
		const bow = { Class: "Bows", BaseType: "Crude Bow", DropLevel: 1, ItemLevel: 23, AreaLevel: 23 };
		check(pink(judge(filter, { ...tiara, Rarity: "Rare", UnidentifiedItemTier: 4 })) && judge(filter, { ...tiara, Rarity: "Rare", UnidentifiedItemTier: 4 }).look.PlayAlertSound, "a high-tier rare for the build rings the bell");
		check(judge(filter, { ...tiara, Rarity: "Normal" }).shown && judge(filter, { ...tiara, Rarity: "Rare" }).shown, "bases of the build are shown in maps");
		check(pink(judge(filter, { ...sceptre, Rarity: "Rare" })) && !pink(judge(filter, { ...sceptre, Rarity: "Rare", AreaLevel: 60, ItemLevel: 60 })), "a rare weapon is marked as long as it fits the area");
		check(!pink(judge(filter, { ...bow, Rarity: "Rare" })) && judge(filter, { ...bow, Rarity: "Rare" }).shown, "a rare weapon for other builds is there, but not marked");
		const hiding = parseFilter((await makeFilter(lich.facts, { name: "x", strictness: 2, others: "hide" })).file);
		check(!judge(hiding, { ...bow, Rarity: "Magic" }).shown && judge(hiding, { ...bow, Rarity: "Magic", Quality: 12 }).shown && judge(hiding, { ...bow, Rarity: "Rare" }).shown, "hiding gear for other builds leaves rares and items with quality");

		// Seen in the first act: plain weapons no witch would touch lay there at full size.
		for (const [Class, BaseType] of [["Talismans", "Changeling Talisman"], ["Two Hand Swords", "Corroded Longsword"]]) {
			check([1, 2, 4, 30].every((AreaLevel) => !judge(hiding, { Class: Class!, BaseType: BaseType!, Rarity: "Normal", AreaLevel, ItemLevel: AreaLevel }).shown), `${BaseType} is hidden from the first area on`);
		}
		check(judge(hiding, { Class: "Sceptres", BaseType: "Rattling Sceptre", Rarity: "Normal", AreaLevel: 2, ItemLevel: 2 }).shown, "the first sceptre is not");
		const iron = { Class: "Helmets", BaseType: "Soldier Greathelm", BaseArmour: 80, DropLevel: 12 };
		check(judge(hiding, { ...iron, Rarity: "Rare", AreaLevel: 14, ItemLevel: 14 }).look.SetFontSize?.[0] === "26", "rare armour for other builds is there, but small");
		check(!judge(hiding, { Class: "Rings", BaseType: "Emerald Ring", Rarity: "Normal", DropLevel: 26, AreaLevel: 40, ItemLevel: 40 }).shown && judge(hiding, { Class: "Rings", BaseType: "Emerald Ring", Rarity: "Magic", DropLevel: 26, AreaLevel: 40, ItemLevel: 40 }).shown, "plain jewellery the build does not use is hidden, magic jewellery is not");
		for (const strictness of [0, 2, 4, 6]) {
			const first = parseFilter((await makeFilter(lich.facts, { name: "x", strictness, others: "hide" })).file);
			const ring = judge(first, { Class: "Rings", BaseType: "Iron Ring", Rarity: "Normal", AreaLevel: 12, ItemLevel: 12 });
			check(ring.shown && !ring.look.PlayAlertSound, `${STRICTNESS[strictness]}: plain jewellery the build uses is shown, without a sound`);
		}
		// A character that reaches maps cannot wear the last bases yet, and the strict base filters hide the rest.
		const veryStrict = parseFilter((await makeFilter(lich.facts, { name: "x", strictness: 4, others: "hide" })).file);
		check(pink(judge(veryStrict, { Class: "Helmets", BaseType: "Skycrown Tiara", BaseEnergyShield: 80, DropLevel: 65, Rarity: "Rare", UnidentifiedItemTier: 1, AreaLevel: 66, ItemLevel: 66 })), "gear that can be worn in the first maps is marked, even in a strict filter");

		// Currency must never be hidden before maps, whatever the base filter does with it.
		for (const strictness of [2, 4, 6]) {
			const plain = parseFilter((await baseFilter(strictness)).text);
			const strict = parseFilter((await makeFilter(lich.facts, { name: "x", strictness, others: "hide" })).file);
			const missing = new Set<string>();
			for (const Class of ["Stackable Currency", "Augment", "Omen", "Skill Gems", "Support Gems"]) {
				const names = plain.blocks.filter((block) => block.conditions.some((condition) => condition.key === "Class" && condition.values.includes(Class))).flatMap((block) => block.conditions.filter((condition) => condition.key === "BaseType" && condition.operator === "==").flatMap((condition) => condition.values));
				for (const BaseType of new Set(names)) for (const AreaLevel of [1, 8, 27, 45, 64]) if (!judge(strict, { Class, BaseType, AreaLevel, ItemLevel: AreaLevel, StackSize: 1 }).shown) missing.add(BaseType);
			}
			for (const BaseType of ["Gold", "Uncut Skill Gem", "Uncut Spirit Gem", "Uncut Support Gem"]) for (const StackSize of [1, 99, 300, 5000]) for (const AreaLevel of [1, 27, 64]) if (!judge(strict, { Class: "", BaseType, AreaLevel, ItemLevel: AreaLevel, StackSize, GemLevel: 5 }).shown) missing.add(BaseType);
			for (const BaseType of ["Heavy Belt", "Sapphire Ring", "Ruby", "Silk Robe", "Crude Bow"]) for (const AreaLevel of [5, 30, 64]) if (!judge(strict, { Class: "", BaseType, Rarity: "Unique", AreaLevel, ItemLevel: AreaLevel }).shown) missing.add(`unique ${BaseType}`);
			if (!judge(strict, { Class: "Waystones", BaseType: "Waystone (Tier 1)", WaystoneTier: 1, AreaLevel: 64, ItemLevel: 64 }).shown) missing.add("the first waystones");
			check(missing.size === 0, `${STRICTNESS[strictness]}: hidden before maps: ${[...missing].slice(0, 5).join(", ")}`);
		}

		const onOwn = await makeFilter(lich.facts, { name: "x", strictness: 2, others: "hide", own: "Mine.filter" });
		const alone = parseFilter(onOwn.file);
		check(alone.imports[0] === "Mine.filter" && alone.blocks.every((block) => block.show) && !alone.problems.length, "on top of an own filter nothing is hidden");

		// Whatever the base filter shows or rings the bell for, ours does too.
		const bases: { BaseType: string; Class: string; DropLevel: number; BaseArmour: number; BaseEvasion: number; BaseEnergyShield: number }[] = [];
		for (const [type, Class] of [["Helmet", "Helmets"], ["Bow", "Bows"], ["Sceptre", "Sceptres"], ["Ring", "Rings"], ["Amulet", "Amulets"], ["Charm", "Charms"], ["Body Armour", "Body Armours"]]) {
			for (const base of (await sessions.call<any>(lich.id, "items.searchBases", { type, limit: 200 })).result.bases) {
				bases.push({ BaseType: base.name, Class: Class!, DropLevel: base.levelReq ?? 1, BaseArmour: base.armour ?? 0, BaseEvasion: base.evasion ?? 0, BaseEnergyShield: base.energyShield ?? 0 });
			}
		}
		const warrior = await open(join("tests", "fixtures"), "warrior-warbringer.xml");
		for (const { facts, what } of [{ facts: lich.facts, what: "lich" }, { facts: warrior.facts, what: "warrior" }]) {
			for (const strictness of [0, 2, 5]) {
				const plain = parseFilter((await baseFilter(strictness)).text);
				const ours = parseFilter((await makeFilter(facts, { name: "x", strictness, others: "small" })).file);
				const lost: string[] = [];
				for (const base of bases) {
					for (const AreaLevel of [8, 40, 68, 81]) {
						if (base.DropLevel > AreaLevel) continue;
						for (const Rarity of ["Normal", "Magic", "Rare", "Unique"] as const) {
							for (const UnidentifiedItemTier of AreaLevel > 64 && (Rarity === "Magic" || Rarity === "Rare") ? [1, 2, 3, 5] : [0]) {
								const item = { ...base, AreaLevel, ItemLevel: AreaLevel, Rarity, UnidentifiedItemTier };
								const [was, is] = [judge(plain, item), judge(ours, item)];
								if ((was.shown && !is.shown) || (was.look.PlayAlertSound && !is.look.PlayAlertSound)) lost.push(`${Rarity} ${base.BaseType} in area ${AreaLevel}`);
							}
						}
					}
				}
				check(lost.length === 0, `${what}, ${STRICTNESS[strictness]}: ${lost.length} items are worse off than with the base filter${lost.length ? `, such as ${lost.slice(0, 3).join(", ")}` : ""}`);
			}
		}
		const marked = await makeFilter(warrior.facts, { name: "x", strictness: 2, others: "small" });
		const warriors = parseFilter(marked.file);
		check(pink(judge(warriors, { Class: "Support Gems", BaseType: "Kaom's Madness", AreaLevel: 70 })), "a lineage support of the build is marked");
		check(pink(judge(warriors, { Class: "Tower Shields", BaseType: "Heraldric Tower Shield", Rarity: "Unique", AreaLevel: 40 })), "the base of a unique of the build is marked");
		check(pink(judge(warriors, { Class: "Augment", BaseType: "Greater Iron Rune", AreaLevel: 70 })), "a rune of the build is marked");
		const strictWarrior = parseFilter((await makeFilter(warrior.facts, { name: "x", strictness: 4, others: "hide" })).file);
		check(pink(judge(strictWarrior, { Class: "Charms", BaseType: "Thawing Charm", Rarity: "Magic", AreaLevel: 30, ItemLevel: 30 })), "a charm of the build is marked on the way, even in a strict filter");

		// A name the game does not know keeps the whole filter from loading.
		const start = warriors.blocks.length - parseFilter((await baseFilter(2)).text).blocks.length;
		const known = new Set(parseFilter((await baseFilter(0)).text).blocks.flatMap((block) => block.conditions.flatMap((condition) => condition.values)));
		const strange = warriors.blocks.slice(0, start).flatMap((block) => block.conditions.filter((condition) => condition.key === "BaseType").flatMap((condition) => condition.values)).filter((name) => !known.has(name) && !listed.includes(`"${name}"`));
		if (strange.length) notes.push(`the item filter names things that are in no list of the game's items: ${[...new Set(strange)].join(", ")}; run web/scripts/filter-data.py`);
		await sessions.remove(lich.id);
		await sessions.remove(warrior.id);
	});

	// Two skills used in turn (engine/api/combos.lua). Both pairs are recognised by the game data, so
	// an update that changes the data in a way the model does not expect shows up here.
	await attempt("skill combos", async () => {
		const info = await sessions.shared<any>("sys.info", {});
		const ranger = info.classes.find((entry: any) => entry.name === "Ranger") ?? info.classes[0];
		const created = await sessions.create({ kind: "new", classId: ranger.id, level: 60, name: "selfcheck combos" });
		const id = created.id;
		const call = async (method: string, params: unknown = {}) => (await sessions.call<any>(id, method, params)).result;
		const bows = await call("items.searchBases", { type: "Bow", maxLevel: 40, limit: 1 });
		await call("items.add", { text: `Rarity: NORMAL\n${bows.bases[0].name}` });
		for (const name of ["Lightning Arrow", "Lightning Rod", "Gas Arrow", "Detonating Arrow"]) await call("skills.addGroup", { gems: [{ name, level: 10 }] });
		const alone = (await call("skills.compare")).skills;
		const before = (await sessions.exportXml(id)).xml;
		const { combos } = await call("combos.get");
		for (const [trigger, planter] of [["Lightning Arrow", "Lightning Rod"], ["Detonating Arrow", "Gas Arrow"]] as const) {
			const combo = combos.find((entry: any) => entry.trigger === trigger && entry.planter === planter);
			// Losing a pair only hides our additional value, so it must not hold back an engine update.
			if (!combo) {
				notes.push(`${trigger} with ${planter} is no longer recognised: look at engine/api/combos.lua`);
				continue;
			}
			for (const [name, value] of [[trigger, combo.alone.trigger], [planter, combo.alone.planter]] as const) {
				const own = alone.find((entry: any) => entry.skill === name)?.totalDPS ?? 0;
				check(own > 0 && Math.abs(own - value) < 0.01, `${name} alone is rated exactly as by the calculator`);
			}
			check(Math.abs(combo.parts.reduce((sum: number, part: any) => sum + part.dps, 0) - combo.dps) < 0.01, `the parts of ${combo.title} add up`);
			check(combo.assumptions.length > 0 && combo.variants.length > 0, `${combo.title} names its assumptions`);
		}
		check((await sessions.exportXml(id)).xml === before, "calculating combos leaves the build untouched");
		const main = await call("skills.setMain", { group: (await call("skills.list")).groups.find((group: any) => group.gems[0]?.name === "Lightning Rod").index });
		if (combos.some((entry: any) => entry.planter === "Lightning Rod")) check((main.summary ?? main).output.ComboDPS > 0, "the combo is on the character sheet of its main skill");
		await sessions.remove(id);
	});
}

const started = Date.now();
try {
	await sessions.start();
	await checkVariant();
	await checkNewBuild();
	const files = (await readdir(fixtureDir).catch(() => [] as string[])).filter((file) => file.endsWith(".xml")).sort();
	check(files.length > 0, `fixtures found in ${fixtureDir}`);
	for (const file of files) {
		await attempt(file, async () => checkBuild(file.replace(/\.xml$/, ""), await readFile(join(fixtureDir, file), "utf8")));
	}
	// The builds that ship with the site have to open and to keep to the rules of the game. New game
	// data can make one of them invalid; that is ours to correct and must not hold back the update.
	const presetDir = join(config.repoRoot, "web", "presets");
	for (const file of (await readdir(presetDir).catch(() => [] as string[])).filter((entry) => entry.endsWith(".xml")).sort()) {
		await attempt(`ready-made build ${file}`, async () => {
			const created = await sessions.create({ kind: "xml", xml: await readFile(join(presetDir, file), "utf8"), name: file });
			check(num((created.summary as any).output.TotalEHP), `ready-made build ${file} opens`);
			const { violations } = (await sessions.call<any>(created.id, "build.violations", {})).result;
			for (const violation of violations) notes.push(`ready-made build ${file} is against the rules: ${violation}`);
			// That only looks at the skill set that is open. Supports that no gem gives any more hide in the other skill sets.
			const gone = new Set<string>();
			for (const set of (await sessions.call<any>(created.id, "sets.get", {})).result.skills.sets) {
				await sessions.call(created.id, "sets.use", { kind: "skills", id: set.id });
				for (const group of (await sessions.call<any>(created.id, "skills.list", {})).result.groups) {
					for (const gem of group.gems) if (gem.cannotBeCut) gone.add(`${gem.name} (skill set ${set.title})`);
				}
			}
			for (const gem of gone) notes.push(`ready-made build ${file} uses a support that no uncut gem gives: ${gem}`);
			await sessions.remove(created.id);
		});
	}
} catch (error) {
	failures.push(`self-check aborted: ${error instanceof Error ? error.message : String(error)}`);
} finally {
	sessions.shutdown();
}

const report = { ok: failures.length === 0, engine: sessions.engineVersion, checks, failures, notes, seconds: Math.round((Date.now() - started) / 100) / 10 };
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
