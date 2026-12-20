// Shapes of what the engine bridge returns. See web/engine/api/*.lua.

export interface StatRow {
	label?: string;
	value?: string;
	gap?: boolean;
	small?: boolean;
	center?: boolean;
	/** Set on rows that are our own addition, not the engine's. */
	key?: "combo" | "army";
	hint?: string;
}

/** All minions together. See web/engine/api/army.lua. */
export interface Army {
	army: boolean;
	dps: number;
	oneMinion: number;
	usesPerSecond: number;
	manaPerSecond: number;
	manaRegen: number;
	spirit: number;
	spiritFree?: number;
	units: { name: string; group?: number; count: number; /** How many there are at a time, for minions that come and go with one buff. */ bodies?: number; dpsEach: number; spiritEach: number; spirit: number; free: number }[];
	parts: { label: string; dps: number; perSecond?: number }[];
	facts: { label: string; value: number; source: string }[];
	assumptions: string[];
	notIncluded: string[];
	variants: { label: string; dps: number }[];
}

export interface ArmyPlan {
	spirit: number;
	spiritUsed: number;
	dpsNow: number;
	dps: number;
	units: { name: string; group?: number; now: number; best: number; bodies?: number }[];
}

/** Two skills used in turn. See web/engine/api/combos.lua. */
export interface Combo {
	id: string;
	title: string;
	planter: string;
	trigger: string;
	isMain: boolean;
	dps: number;
	alone: { trigger: number; planter: number };
	gainPercent?: number;
	rotation: { plants: number; triggers: number; seconds: number; text: string; averageActive: number; burstsPerSecond: number };
	parts: { label: string; dps: number }[];
	manaPerSecond: number;
	facts: { label: string; value: number; source: string }[];
	assumptions: string[];
	notIncluded: string[];
	variants: { label: string; dps: number }[];
}

export interface PointPair {
	used: number;
	max: number;
}

export interface Summary {
	name: string;
	level: number;
	levelAuto: boolean;
	classId: number;
	className: string;
	ascendClassId: number;
	ascendClassName: string;
	treeVersion: string;
	points: { passives?: PointPair; ascendancy?: PointPair; weaponSets: PointPair[]; hint?: string };
	/** Strength, Dexterity, Intelligence: needed, there, and which attribute passives to switch. */
	attributes?: {
		rows: { key: string; name: string; have: number; need: number; needFor?: string; gear: number; passives: number; free: number; short: number; missing?: number }[];
		switches: { from: string; to: string; count: number }[];
	};
	/** Quest rewards up to the character's level that the tree does not have: without a choice, and with one. */
	quests?: { taken: number; missing: string[]; open: string[] };
	mainSocketGroup: number;
	mainSkillName?: string;
	stats: StatRow[];
	warnings: string[];
	revision: number;
	output?: Record<string, number | boolean | string>;
	notices?: string[];
}

export interface ClassInfo {
	id: number;
	name: string;
	startNodeId: number;
	ascendancies: { id: number; name: string; key?: string; startNodeId?: number; background?: { x: number; y: number; width: number; height: number } }[];
}

export interface TreeNode {
	id: number;
	name: string;
	type: "Normal" | "Notable" | "Keystone" | "Socket" | "ClassStart" | "AscendClassStart" | "OnlyImage";
	x: number;
	y: number;
	icon?: string;
	stats?: string[];
	asc?: string;
	attr?: boolean;
	socket?: boolean;
	classStart?: string[];
	options?: { name: string; icon: string; stats: string[] }[];
	/** The reward of a quest: costs no point and hangs on nothing. */
	quest?: boolean;
	from?: string;
	level?: number;
	reminder?: string[];
	size?: number;
	unknown?: boolean;
}

export interface TreeConnector {
	a: number;
	b: number;
	asc?: string;
	/** centre x, centre y, radius, start angle, end angle */
	arc?: [number, number, number, number, number];
}

export interface TreeStatic {
	version: string;
	versionName: string;
	bounds: { minX: number; minY: number; maxX: number; maxY: number };
	nodes: TreeNode[];
	connectors: TreeConnector[];
	classes: ClassInfo[];
	sprites: Record<string, Record<string, { x: number; y: number; w: number; h: number }>>;
	/** Pictures as textures, see tree/textures.ts. Trees of older versions of the original have `sprites` instead. */
	icons?: Record<string, { format: 1 | 7; w: number; h: number; offset: number; part?: [number, number, number, number] }>;
	iconFile?: string;
}

export interface TreeState {
	treeVersion: string;
	classId: number;
	ascendClassId: number;
	ascendKey?: string;
	/** Passives that are a different one for this class than the general tree says. */
	own?: { id: number; name: string; stats: string[] }[];
	allocated: { id: number; set?: number; attr?: string; option?: number }[];
	jewels: { nodeId: number; itemId: number; name?: string }[];
	allocMode: number;
	attributeIndex: number;
}

export interface TipLine {
	text?: string;
	size?: number;
	sep?: boolean;
}

export interface Gem {
	index: number;
	name: string;
	gemId?: string;
	kind: "active" | "support" | "unknown";
	level: number;
	quality: number;
	enabled: boolean;
	count: number;
	/** Summons persistent minions, so `count` means something. */
	countable?: boolean;
	color?: string;
	tags?: string;
	error?: string;
	maxLevel?: number;
	reqLevel?: number;
	lineage?: boolean;
	notSupporting?: boolean;
	/** Takes its Spirit in every weapon set, also in one without a sceptre. */
	everyWeaponSet?: boolean;
	cannotBeCut?: boolean;
	/** The gem summons a monster that has to be chosen. */
	summons?: "spectre" | "beast";
	/** Shown in the game at this gem. */
	note?: string;
	monster?: { id: string; name: string };
}

export interface SkillGroup {
	index: number;
	label?: string;
	displayLabel: string;
	enabled: boolean;
	includeInFullDPS: boolean;
	source?: string;
	slot?: string;
	fromItem?: boolean;
	sets: boolean[];
	weaponSetLabel?: string;
	mainActiveSkill: number;
	gems: Gem[];
	activeSkills: { index: number; name: string; id: string }[];
}

export interface SkillsData {
	mainSocketGroup: number;
	groups: SkillGroup[];
}

export interface GemSearchHit {
	gemId: string;
	name: string;
	kind: "active" | "support";
	tags?: string;
	gemType?: string;
	tier?: number;
	lineage?: boolean;
	/** No uncut gem gives it, so a new character cannot have it. */
	cannotBeCut?: boolean;
	applies?: boolean;
}

export interface ItemInfo {
	id?: number;
	name: string;
	title?: string;
	base?: string;
	type?: string;
	rarity: string;
	quality?: number;
	levelReq?: number;
	text?: string;
	implicits?: string[];
	enchants?: string[];
	runes?: string[];
	mods?: string[];
	equippedIn?: string;
	/** Names of other item sets that wear it. */
	inSets?: string[];
	/** Slots it can go into. */
	fits?: string[];
	/** A unique the game is ahead with: Path of Building lacks it, or has it as it was. See engine/game_data.lua. */
	ahead?: "new" | "changed";
}

export interface SlotInfo {
	slot: string;
	label: string;
	itemId?: number;
	itemName?: string;
	rarity?: string;
	weaponSet?: number;
	nodeId?: number;
	parent?: string;
	active?: boolean;
	canToggle?: boolean;
	/** Shown in the game at this slot. */
	note?: string;
	canNote?: boolean;
}

export interface ItemsData {
	slots: SlotInfo[];
	items: ItemInfo[];
	useSecondWeaponSet: boolean;
}

/** Lines of a unique that its numbers leave out: unknown to the engine, or waiting for a situation. */
export interface Uncounted {
	unread: string[];
	situations: string[];
}

/** Something that worked before a change and would not work after it. */
export interface Break {
	kind: "spirit" | "attribute" | "rule";
	missing: number;
	text: string;
}

/** A new main hand weapon with the Sceptre moved into the other hand. */
export interface OtherHand {
	keeps: string;
	instead?: string;
	changes: StatChange[];
	breaks?: Break[];
}

export interface StatChange {
	stat: string;
	label: string;
	before: number;
	after: number;
	diff: number;
	text: string;
	better: boolean;
	percent?: number;
}

export interface ConfigOption {
	var: string;
	type: "check" | "count" | "integer" | "countAllowZero" | "float" | "list" | "text";
	label: string;
	value?: boolean | number | string;
	placeholder?: number;
	default?: boolean | number | string;
	shown: boolean;
	tooltip?: string;
	options?: { value: string | number | boolean; label: string }[];
}

export interface ConfigSchema {
	sections: { name: string; col?: number; options: ConfigOption[] }[];
	customMods: string;
}

export interface CalcCell {
	text: string;
	ref: [number, number, number, number];
	hasBreakdown?: boolean;
}

export interface CalcsData {
	sections: { id: string; group: number; colour: string; subSections: { label: string; extra?: string; rows: { label?: string; color?: string; cells: CalcCell[] }[] }[] }[];
	showMinion: boolean;
	hasMinion: boolean;
	skillName?: string;
}

export interface BreakdownData {
	label?: string;
	parts: ({ type: "text"; lines: string[] } | { type: "table"; label?: string; footer?: string; columns: { key: string; label: string; right?: boolean }[]; rows: string[][] })[];
}

export interface EngineInfo {
	pobVersion: string;
	latestTreeVersion: string;
	classes: (ClassInfo & { baseStr: number; baseDex: number; baseInt: number })[];
	/** Set on preview sites that run with corrected game data; the live site has none. */
	variant?: { name: string; title: string; about: string; applied: VariantChange[]; skipped: VariantChange[] };
}

export interface VariantChange {
	about: string;
	what: string;
	source: "text" | "notes" | "same";
	reason?: string;
}

/** What the automatic update task on the host last did. */
export interface UpdateStatus {
	state: "current" | "updating" | "held" | "unreachable";
	message: string;
	track: string;
	checked: string;
	runningVersion?: string;
	candidateVersion?: string;
	lastChange?: string;
}

/** A finished build that ships with the app and can be opened as a starting point. */
export interface Preset {
	id: string;
	name: string;
	summary?: string;
	className?: string;
	ascendancy?: string;
	level?: number;
	mainSkill?: string;
	gear?: string;
}
