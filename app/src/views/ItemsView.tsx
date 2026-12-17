import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { useDebounced, useEngine } from "../hooks";
import { AttributeHint } from "./AttributeHint";
import { Breaks, Changes, KeepSceptre } from "./Changes";
import { NoteField } from "./NoteField";
import { SetBar } from "./SetBar";
import { TipBody } from "./TreeView";
import { UniqueEffects } from "./UniqueEffects";
import type { Break, ItemInfo, ItemsData, OtherHand, SlotInfo, StatChange, TipLine, Uncounted } from "../types";

const RARITY: Record<string, string> = { NORMAL: "#c8c8c8", MAGIC: "#8f8fff", RARE: "#f2e06b", UNIQUE: "#d07a3c", RELIC: "#60c060" };

function rarityColour(rarity?: string): string | undefined {
	return rarity ? RARITY[rarity] : undefined;
}

interface Preview {
	name: string;
	slot: string;
	replaces?: string;
	changes: StatChange[];
	breaks?: Break[];
	otherHand?: OtherHand;
	unique?: boolean;
	uncounted?: Uncounted;
}

const isUnique = (rarity?: string) => rarity === "UNIQUE" || rarity === "RELIC";

export function ItemsView() {
	const call = useApp((state) => state.call);
	const { data } = useEngine<ItemsData>("items.list");
	const [slotName, setSlotName] = useState<string | undefined>();
	const [mode, setMode] = useState<"slot" | "paste" | "unique">("slot");

	const slots = data?.slots ?? [];
	const slot = slots.find((entry) => entry.slot === slotName);
	const item = slot?.itemId ? data?.items.find((entry) => entry.id === slot.itemId) : undefined;
	const spare = data?.items.filter((entry) => !entry.equippedIn && !entry.inSets?.length) ?? [];

	const gear = slots.filter((entry) => !entry.nodeId && !/Flask|Charm/.test(entry.slot));
	const belt = slots.filter((entry) => /Flask|Charm/.test(entry.slot));
	const jewels = slots.filter((entry) => entry.nodeId);

	const pick = (entry: SlotInfo) => {
		setSlotName(entry.slot);
		setMode("slot");
	};

	return (
		<div className="pane split">
			<div className="split-list">
				<div className="list-head">
					<h2>{t("Items")}</h2>
					<button onClick={() => setMode("paste")}>{t("Add item")}</button>
				</div>
				<SetBar kind="items" />
				<AttributeHint quiet />
				<SlotList title={t("Equipped")} slots={gear} current={slotName} onPick={pick} />
				<SlotList title={t("Flasks and Charms")} slots={belt} current={slotName} onPick={pick} />
				<SlotList title={t("Jewels in the tree")} slots={jewels} current={slotName} onPick={pick} />
				{spare.length > 0 && (
					<>
						<div className="eyebrow group">{t("Not equipped")}</div>
						<ul className="rows">
							{spare.map((entry) => (
								<li key={entry.id} className="spare">
									<span style={{ color: rarityColour(entry.rarity) }}>{entry.name}</span>
									<button className="link danger" onClick={() => void call("items.remove", { itemId: entry.id })}>
										{t("Delete")}
									</button>
								</li>
							))}
						</ul>
					</>
				)}
			</div>

			<div className="split-detail">
				<div className="segmented modes">
					<button className={mode === "slot" ? "on" : ""} onClick={() => setMode("slot")}>
						{slot ? slot.label : t("Slot")}
					</button>
					<button className={mode === "paste" ? "on" : ""} onClick={() => setMode("paste")}>
						{t("Paste from game")}
					</button>
					<button className={mode === "unique" ? "on" : ""} onClick={() => setMode("unique")}>
						{t("Search uniques")}
					</button>
				</div>
				{mode === "slot" && <SlotDetail slot={slot} item={item} items={data?.items ?? []} />}
				{mode === "paste" && <PasteItem slot={slot} onDone={() => setMode("slot")} />}
				{mode === "unique" && <UniqueSearch slot={slot} onDone={() => setMode("slot")} />}
			</div>
		</div>
	);
}

function SlotList({ title, slots, current, onPick }: { title: string; slots: SlotInfo[]; current?: string; onPick: (slot: SlotInfo) => void }) {
	if (slots.length === 0) return null;
	return (
		<>
			<div className="eyebrow group">{title}</div>
			<ul className="rows">
				{slots.map((slot) => (
					<li key={slot.slot}>
						<button className={current === slot.slot ? "row on" : "row"} onClick={() => onPick(slot)}>
							<span className="row-meta">{slot.label}</span>
							<span className="row-title" style={{ color: rarityColour(slot.rarity) }}>
								{slot.itemName ?? <i className="empty">{t("empty")}</i>}
							</span>
						</button>
					</li>
				))}
			</ul>
		</>
	);
}

function ItemBody({ item }: { item: ItemInfo }) {
	const extra = [...(item.enchants ?? []), ...(item.runes ?? [])];
	return (
		<div className="item-card">
			<h3 style={{ color: rarityColour(item.rarity) }}>{item.title ?? item.name}</h3>
			<div className="sub">{item.base}</div>
			{item.implicits && item.implicits.length > 0 && (
				<ul className="mods implicit">
					{item.implicits.map((line, index) => (
						<li key={index}>{line}</li>
					))}
				</ul>
			)}
			{extra.length > 0 && (
				<ul className="mods rune">
					{extra.map((line, index) => (
						<li key={index}>{line}</li>
					))}
				</ul>
			)}
			<ul className="mods">
				{item.mods?.map((line, index) => (
					<li key={index}>{line}</li>
				))}
			</ul>
		</div>
	);
}

function SlotDetail({ slot, item, items }: { slot?: SlotInfo; item?: ItemInfo; items: ItemInfo[] }) {
	const call = useApp((state) => state.call);
	const [editing, setEditing] = useState(false);
	const [text, setText] = useState("");
	const [tip, setTip] = useState<TipLine[] | undefined>();

	useEffect(() => {
		setEditing(false);
		setTip(undefined);
		if (!item?.id || !slot) return;
		let alive = true;
		call<{ lines: TipLine[] }>("items.tooltip", { itemId: item.id, slot: slot.slot }, { quiet: true })
			.then((reply) => alive && setTip(reply.lines))
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [item?.id, item?.text, slot?.slot, call]);

	if (!slot) return <p className="hint pad">{t("Pick a slot on the left to see or change its item.")}</p>;

	return (
		<>
			{item ? (
				<>
					<div className="detail-head">
						<h2 style={{ color: rarityColour(item.rarity) }}>{item.name}</h2>
						<div className="detail-actions">
							{slot.canToggle && (
								<label className="check">
									<input type="checkbox" checked={Boolean(slot.active)} onChange={(event) => void call("items.setActive", { slot: slot.slot, active: event.target.checked })} />
									{t("active in calculations")}
								</label>
							)}
							<button
								className="quiet"
								onClick={() => {
									setText(item.text ?? "");
									setEditing(!editing);
								}}
							>
								{t("Edit text")}
							</button>
							<button className="quiet" onClick={() => void call("items.equip", { slot: slot.slot, itemId: 0 })}>
								{t("Unequip")}
							</button>
							<button className="quiet danger" onClick={() => void call("items.remove", { itemId: item.id })}>
								{t("Delete")}
							</button>
						</div>
					</div>
					{editing ? (
						<div className="stack">
							<textarea rows={14} value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
							<div className="start-row">
								<button
									className="primary"
									onClick={() =>
										void call("items.replace", { itemId: item.id, text })
											.then(() => setEditing(false))
											.catch(() => undefined)
									}
								>
									{t("Apply")}
								</button>
								<button className="quiet" onClick={() => setEditing(false)}>
									{t("Cancel")}
								</button>
							</div>
						</div>
					) : tip ? (
						<div className="item-tip">
							<TipBody lines={tip} />
						</div>
					) : (
						<ItemBody item={item} />
					)}
					{!editing && isUnique(item.rarity) && !/Flask|Charm/.test(slot.slot) && !slot.nodeId && <UniqueEffects itemId={item.id} slot={slot.slot} />}
				</>
			) : (
				<p className="hint pad">{t("This slot is empty.")}</p>
			)}
			{slot.canNote && <NoteField key={slot.slot} note={slot.note} onSave={(note) => void call("items.setNote", { slot: slot.slot, note }).catch(() => undefined)} />}
			<Alternatives slot={slot} items={items} currentId={item?.id} />
		</>
	);
}

/** Other items of the build that fit this slot, each with what swapping to it would change. */
function Alternatives({ slot, items, currentId }: { slot: SlotInfo; items: ItemInfo[]; currentId?: number }) {
	const call = useApp((state) => state.call);
	const revision = useApp((state) => state.summary?.revision);
	const [options, setOptions] = useState<{ item: ItemInfo; changes: StatChange[]; breaks?: Break[] }[]>([]);

	useEffect(() => {
		let alive = true;
		setOptions([]);
		void (async () => {
			const found: { item: ItemInfo; changes: StatChange[]; breaks?: Break[] }[] = [];
			for (const item of items) {
				if (item.id === currentId || item.equippedIn || (item.fits && !item.fits.includes(slot.slot))) continue;
				const reply = await call<Preview>("items.preview", { itemId: item.id, slot: slot.slot }, { quiet: true }).catch(() => undefined);
				if (!alive) return;
				if (reply) found.push({ item, changes: reply.changes, breaks: reply.breaks });
			}
			if (alive) setOptions(found);
		})();
		return () => {
			alive = false;
		};
	}, [slot.slot, currentId, revision, items.length, call]);

	if (options.length === 0) return null;
	return (
		<section className="stack">
			<div className="eyebrow group">{t("Other items in this build that fit here")}</div>
			{options.map(({ item, changes, breaks }) => (
				<div key={item.id} className="option">
					<div>
						<b style={{ color: rarityColour(item.rarity) }}>{item.name}</b>
						{item.inSets?.length ? <span className="sub"> {t("from {0}", item.inSets.join(", "))}</span> : null}
						<Breaks breaks={breaks} />
						<Changes changes={changes} limit={6} />
					</div>
					<button onClick={() => void call("items.equip", { slot: slot.slot, itemId: item.id })}>{t("Equip")}</button>
				</div>
			))}
		</section>
	);
}

function PasteItem({ slot, onDone }: { slot?: SlotInfo; onDone: () => void }) {
	const call = useApp((state) => state.call);
	const [text, setText] = useState("");
	const settled = useDebounced(text, 350);
	const [preview, setPreview] = useState<Preview | undefined>();
	const [problem, setProblem] = useState<string | undefined>();

	useEffect(() => {
		setPreview(undefined);
		setProblem(undefined);
		if (!settled.trim()) return;
		let alive = true;
		call<Preview>("items.preview", { text: settled, slot: slot?.slot }, { quiet: true })
			.then((reply) => alive && setPreview(reply))
			.catch((error: Error) => {
				// A slot that does not fit is not a fault of the item: try the slot it belongs in.
				call<Preview>("items.preview", { text: settled }, { quiet: true })
					.then((reply) => alive && setPreview(reply))
					.catch(() => alive && setProblem(error.message));
			});
		return () => {
			alive = false;
		};
	}, [settled, slot?.slot, call]);

	return (
		<div className="stack">
			<p className="hint">{t("Copy an item in the game with Ctrl+C and paste it here. You can also write or adjust the text by hand.")}</p>
			<textarea rows={12} value={text} onChange={(event) => setText(event.target.value)} placeholder={"Rarity: Rare\nDoom Song\nSiphoning Wand\n--------\n80% increased Spell Damage"} spellCheck={false} autoFocus />
			{problem && <p className="bad">{problem}</p>}
			{preview && (
				<div className="option">
					<div>
						<b>{preview.name}</b>
						<div className="sub">{preview.replaces ? t("replaces {0}", preview.replaces) : t("for {0}", preview.slot)}</div>
						<Breaks breaks={preview.breaks} />
						<Changes changes={preview.changes} limit={14} />
						<KeepSceptre other={preview.otherHand} />
						{preview.unique && <UniqueEffects text={settled} slot={preview.slot} uncounted={preview.uncounted} />}
					</div>
					<div className="stack tight">
						<button
							className="primary"
							onClick={() =>
								void call("items.add", { text, slot: preview.slot })
									.then(onDone)
									.catch(() => undefined)
							}
						>
							{t("Equip")}
						</button>
						<button
							className="quiet"
							onClick={() =>
								void call("items.add", { text, equip: false })
									.then(onDone)
									.catch(() => undefined)
							}
						>
							{t("Keep unequipped")}
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

function UniqueSearch({ slot, onDone }: { slot?: SlotInfo; onDone: () => void }) {
	const call = useApp((state) => state.call);
	const [query, setQuery] = useState("");
	const [onlySlot, setOnlySlot] = useState(Boolean(slot));
	const settled = useDebounced(query, 220);
	const [hits, setHits] = useState<ItemInfo[]>([]);
	const [total, setTotal] = useState(0);
	const [chosen, setChosen] = useState<ItemInfo | undefined>();
	const [preview, setPreview] = useState<Preview | undefined>();

	useEffect(() => {
		let alive = true;
		call<{ uniques: ItemInfo[]; total: number }>("items.searchUniques", { query: settled, slot: onlySlot ? slot?.slot : undefined, limit: 40 }, { quiet: true })
			.then((reply) => {
				if (!alive) return;
				setHits(reply.uniques);
				setTotal(reply.total);
			})
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [settled, onlySlot, slot?.slot, call]);

	useEffect(() => {
		setPreview(undefined);
		if (!chosen?.text) return;
		let alive = true;
		call<Preview>("items.preview", { text: chosen.text }, { quiet: true })
			.then((reply) => alive && setPreview(reply))
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [chosen?.name, call]);

	return (
		<div className="stack">
			<div className="start-row">
				<input className="grow" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Name, base or modifier, e.g. \"spell damage\"")} spellCheck={false} autoFocus />
				{slot && (
					<label className="check">
						<input type="checkbox" checked={onlySlot} onChange={(event) => setOnlySlot(event.target.checked)} />
						{t("only for {0}", slot.label)}
					</label>
				)}
			</div>
			<div className="picker-body">
				<ul className="picker-list tall">
					{hits.map((hit) => (
						<li key={hit.name}>
							<button className={chosen?.name === hit.name ? "row on" : "row"} onClick={() => setChosen(hit)}>
								<span className="row-title" style={{ color: RARITY.UNIQUE }}>
									{hit.title ?? hit.name}
								</span>
								<span className="row-meta">
									{hit.base}
									{hit.levelReq ? ` · ${t("Level")} ${hit.levelReq}` : ""}
								</span>
							</button>
						</li>
					))}
					{hits.length === 0 && <li className="hint pad">{t("Nothing found.")}</li>}
					{total > hits.length && <li className="hint pad">{t("{0} more – narrow the search.", total - hits.length)}</li>}
				</ul>
				{chosen && (
					<div className="picker-preview wide">
						<ItemBody item={chosen} />
						{chosen.ahead && (
							<p className="hint">
								{chosen.ahead === "new"
									? t("This release of Path of Building does not have this item yet. We added it from the game's data.")
									: t("This release of Path of Building still has an older version of this item. This is the current one.")}
							</p>
						)}
						{preview && (
							<>
								<div className="eyebrow group">{preview.replaces ? t("Replacing {0}", preview.replaces) : t("Would change")}</div>
								<Breaks breaks={preview.breaks} />
								<Changes changes={preview.changes} limit={14} />
								<KeepSceptre other={preview.otherHand} />
								{preview.unique && <UniqueEffects text={chosen.text} slot={preview.slot} uncounted={preview.uncounted} />}
							</>
						)}
						<p className="legend">{t("Modifiers with a range use the middle roll. You can change that afterwards with \"Edit text\".")}</p>
						<button
							className="primary"
							onClick={() =>
								void call("items.add", { text: chosen.text, slot: preview?.slot })
									.then(onDone)
									.catch(() => undefined)
							}
						>
							{t("Equip")}
						</button>
					</div>
				)}
			</div>
		</div>
	);
}
