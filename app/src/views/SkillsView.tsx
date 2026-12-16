import { Fragment, useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { Coded } from "../format";
import { useDebounced, useDismiss, useEngine } from "../hooks";
import { Changes } from "./Changes";
import { MonsterPicker } from "./MonsterPicker";
import { NoteField } from "./NoteField";
import { SetBar } from "./SetBar";
import type { GemSearchHit, SkillsData, SkillGroup, StatChange } from "../types";

export function SkillsView() {
	const call = useApp((state) => state.call);
	const { data } = useEngine<SkillsData>("skills.list");
	const [selected, setSelected] = useState<number | undefined>();
	const [adding, setAdding] = useState(false);

	const groups = data?.groups ?? [];
	const current = groups.find((group) => group.index === selected) ?? groups.find((group) => group.index === data?.mainSocketGroup) ?? groups[0];

	return (
		<div className="pane split">
			<div className="split-list">
				<div className="list-head">
					<h2>{t("Skills")}</h2>
					<button onClick={() => setAdding(true)}>{t("Add skill")}</button>
				</div>
				<SetBar kind="skills" />
				{adding && (
					<GemPicker
						kind="active"
						placeholder={t("Search skill gems …")}
						onClose={() => setAdding(false)}
						onPick={async (gem) => {
							setAdding(false);
							const reply = await call<{ group: number }>("skills.addGroup", { gems: [{ gemId: gem.gemId }] }).catch(() => undefined);
							if (reply) setSelected(reply.group);
						}}
					/>
				)}
				{groups.length === 0 && <p className="hint">{t("No skills yet. Add the skill you deal most of your damage with.")}</p>}
				<ul className="rows">
					{groups.map((group) => (
						<li key={group.index}>
							<button className={current?.index === group.index ? "row on" : "row"} onClick={() => setSelected(group.index)}>
								<span className={group.enabled ? "row-title" : "row-title off"}>{group.displayLabel || t("Empty group")}</span>
								<span className="row-meta">
									{group.index === data?.mainSocketGroup && <em>{t("Main skill")}</em>}
									{group.fromItem && <em>{group.source?.startsWith("Tree") ? t("from passive") : t("from item")}</em>}
									{t("{0} supports", group.gems.filter((gem) => gem.kind === "support").length)}
								</span>
							</button>
						</li>
					))}
				</ul>
			</div>
			<div className="split-detail">{current ? <GroupDetail group={current} isMain={current.index === data?.mainSocketGroup} /> : null}</div>
		</div>
	);
}

function GroupDetail({ group, isMain }: { group: SkillGroup; isMain: boolean }) {
	const call = useApp((state) => state.call);
	const [picking, setPicking] = useState<"support" | "active" | undefined>();
	const [monsterFor, setMonsterFor] = useState<number | undefined>();
	const summoner = group.gems.find((gem) => gem.index === monsterFor && gem.summons);
	const locked = Boolean(group.fromItem);

	return (
		<>
			<div className="detail-head">
				<h2>{group.displayLabel || t("Empty group")}</h2>
				<div className="detail-actions">
					{!isMain && group.activeSkills.length > 0 && <button onClick={() => void call("skills.setMain", { group: group.index })}>{t("Set as main skill")}</button>}
					<label className="check">
						<input type="checkbox" checked={group.enabled} onChange={(event) => void call("skills.updateGroup", { group: group.index, enabled: event.target.checked })} />
						{t("enabled")}
					</label>
					<label className="check" title={t("Counts towards Full DPS when several skills are evaluated together.")}>
						<input type="checkbox" checked={group.includeInFullDPS} onChange={(event) => void call("skills.updateGroup", { group: group.index, includeInFullDPS: event.target.checked })} />
						{t("in Full DPS")}
					</label>
					{!locked && (
						<button className="quiet danger" onClick={() => void call("skills.removeGroup", { group: group.index })}>
							{t("Remove group")}
						</button>
					)}
				</div>
			</div>
			{locked && <p className="hint">{t("This skill is granted by an item or by the passive tree.")}</p>}

			<table className="grid gems">
				<thead>
					<tr>
						<th>{t("Gem")}</th>
						<th className="num">{t("Level")}</th>
						<th className="num">{t("Quality")}</th>
						{group.gems.some((gem) => gem.countable) && <th className="num">{t("Count")}</th>}
						<th>{t("enabled")}</th>
						<th />
					</tr>
				</thead>
				<tbody>
					{group.gems.map((gem) => (
						<Fragment key={gem.index}>
						<tr className={`${gem.enabled ? "" : "off"} ${locked ? "" : "with-note"}`}>
							<td>
								<GemName group={group.index} gem={gem.index} name={gem.name} colour={gem.color} support={gem.kind === "support"} />
								{gem.summons && (
									<div className="gem-monster">
										{gem.monster ? <span>{gem.monster.name}</span> : <span className="bad">{t("No monster chosen yet")}</span>}
										<button className="link" onClick={() => setMonsterFor(monsterFor === gem.index ? undefined : gem.index)}>
											{gem.monster ? t("Change monster") : t("Choose monster")}
										</button>
									</div>
								)}
								{gem.tags && <div className="sub">{gem.tags}</div>}
								{gem.error && <div className="sub bad">{gem.error}</div>}
								{gem.cannotBeCut && <div className="sub bad">{t("No uncut gem gives this support.")}</div>}
								{gem.everyWeaponSet && <div className="sub">{t("Takes its Spirit in every weapon set. If it does not switch on in the game, tick your other Spirit skills only for the set with your sceptre, or carry a sceptre in every set.")}</div>}
								{gem.notSupporting && <div className="sub bad">{t("Does not support any skill in this group.")}</div>}
							</td>
							<td className="num">
								<NumberField value={gem.level} min={1} max={40} onCommit={(level) => void call("skills.updateGem", { group: group.index, gem: gem.index, level })} label={t("Level")} />
							</td>
							<td className="num">
								<NumberField value={gem.quality} min={0} max={23} onCommit={(quality) => void call("skills.updateGem", { group: group.index, gem: gem.index, quality })} label={t("Quality")} />
							</td>
							{group.gems.some((other) => other.countable) && (
								<td className="num">
									{gem.countable && <NumberField value={gem.count} min={1} max={99} onCommit={(count) => void call("skills.updateGem", { group: group.index, gem: gem.index, count })} label={t("Count")} />}
								</td>
							)}
							<td>
								<input type="checkbox" checked={gem.enabled} onChange={(event) => void call("skills.updateGem", { group: group.index, gem: gem.index, enabled: event.target.checked })} aria-label={t("enabled")} />
							</td>
							<td className="num">
								{!locked && (
									<button className="link danger" onClick={() => void call("skills.removeGem", { group: group.index, gem: gem.index })}>
										{t("Remove")}
									</button>
								)}
							</td>
						</tr>
						{!locked && (
							<tr className="note-row">
								<td colSpan={6}>
									<NoteField note={gem.note} onSave={(note) => void call("skills.updateGem", { group: group.index, gem: gem.index, note }).catch(() => undefined)} />
								</td>
							</tr>
						)}
						</Fragment>
					))}
				</tbody>
			</table>

			{summoner && <MonsterPicker group={group.index} gem={summoner.index} kind={summoner.summons!} chosen={summoner.monster?.id} onClose={() => setMonsterFor(undefined)} />}

			{!locked && (
				<div className="detail-add">
					<button onClick={() => setPicking("support")}>{t("Add support gem")}</button>
					<button className="quiet" onClick={() => setPicking("active")}>
						{t("Another skill gem in this group")}
					</button>
				</div>
			)}
			{picking && (
				<GemPicker
					kind={picking}
					group={group.index}
					placeholder={picking === "support" ? t("Search support gems …") : t("Search skill gems …")}
					onClose={() => setPicking(undefined)}
					onPick={async (gem) => {
						setPicking(undefined);
						await call("skills.addGem", { group: group.index, gemId: gem.gemId }).catch(() => undefined);
					}}
				/>
			)}
		</>
	);
}

function NumberField({ value, min, max, onCommit, label }: { value: number; min: number; max: number; onCommit: (value: number) => void; label: string }) {
	const [text, setText] = useState(String(value));
	useEffect(() => setText(String(value)), [value]);
	const commit = () => {
		const parsed = Math.round(Number(text));
		if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
			setText(String(value));
		} else if (parsed !== value) {
			onCommit(parsed);
		}
	};
	return <input className="num-field" value={text} onChange={(event) => setText(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()} inputMode="numeric" aria-label={label} />;
}

/** A gem's name; hovering it shows the full description from the engine. */
function GemName({ group, gem, name, colour, support }: { group: number; gem: number; name: string; colour?: string; support: boolean }) {
	const call = useApp((state) => state.call);
	const [lines, setLines] = useState<{ text?: string; sep?: boolean }[] | undefined>();
	const [open, setOpen] = useState(false);
	return (
		<span
			className={support ? "gem support" : "gem"}
			onMouseEnter={() => {
				setOpen(true);
				if (!lines) void call<{ lines: { text?: string; sep?: boolean }[] }>("skills.gemTooltip", { group, gem }, { quiet: true }).then((reply) => setLines(reply.lines)).catch(() => undefined);
			}}
			onMouseLeave={() => setOpen(false)}
		>
			<Coded text={(colour ?? "") + name} />
			{open && lines && (
				<span className="tooltip inline">
					{lines.slice(0, 40).map((line, index) => (line.sep ? <hr key={index} /> : <span key={index} className={index === 0 ? "tip-title" : "tip-line"}><Coded text={line.text?.replace(/^\s+/, "")} /></span>))}
				</span>
			)}
		</span>
	);
}

/** Search field with results; shows what the highlighted gem would change before it is added. */
function GemPicker({ kind, group, placeholder, onPick, onClose }: { kind: "active" | "support"; group?: number; placeholder: string; onPick: (gem: GemSearchHit) => void; onClose: () => void }) {
	const call = useApp((state) => state.call);
	const [query, setQuery] = useState("");
	const settled = useDebounced(query, 140);
	const [hits, setHits] = useState<GemSearchHit[]>([]);
	const [total, setTotal] = useState(0);
	const [cursor, setCursor] = useState(0);
	const [preview, setPreview] = useState<{ gemId: string; changes: StatChange[] } | undefined>();
	const ref = useDismiss<HTMLDivElement>(onClose);

	useEffect(() => {
		let alive = true;
		call<{ gems: GemSearchHit[]; total: number }>("skills.searchGems", { query: settled, kind, group, limit: 40 }, { quiet: true })
			.then((reply) => {
				if (!alive) return;
				setHits(reply.gems);
				setTotal(reply.total);
				setCursor(0);
			})
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [settled, kind, group, call]);

	const active = hits[cursor];
	useEffect(() => {
		if (!active || group === undefined) return;
		let alive = true;
		const timer = setTimeout(() => {
			call<{ changes: StatChange[] }>("skills.previewGem", { group, gemId: active.gemId }, { quiet: true })
				.then((reply) => alive && setPreview({ gemId: active.gemId, changes: reply.changes }))
				.catch(() => undefined);
		}, 160);
		return () => {
			alive = false;
			clearTimeout(timer);
		};
	}, [active?.gemId, group, call]);

	return (
		<div className="picker" ref={ref}>
			<input
				autoFocus
				value={query}
				placeholder={placeholder}
				onChange={(event) => setQuery(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "ArrowDown") {
						event.preventDefault();
						setCursor((value) => Math.min(value + 1, hits.length - 1));
					} else if (event.key === "ArrowUp") {
						event.preventDefault();
						setCursor((value) => Math.max(value - 1, 0));
					} else if (event.key === "Enter" && active) {
						onPick(active);
					}
				}}
				spellCheck={false}
			/>
			<div className="picker-body">
				<ul className="picker-list">
					{hits.map((hit, index) => (
						<li key={hit.gemId}>
							<button className={index === cursor ? "row on" : "row"} onMouseEnter={() => setCursor(index)} onClick={() => onPick(hit)}>
								<span className="row-title">
									{hit.name}
									{hit.lineage && <em> {t("Lineage")}</em>}
									{hit.cannotBeCut && <em className="bad"> {t("no uncut gem gives it")}</em>}
								</span>
								<span className="row-meta">
									{hit.applies === false && <em className="bad">{t("does not apply here")}</em>}
									{hit.tags}
								</span>
							</button>
						</li>
					))}
					{hits.length === 0 && <li className="hint pad">{t("Nothing found.")}</li>}
					{total > hits.length && <li className="hint pad">{t("{0} more – narrow the search.", total - hits.length)}</li>}
				</ul>
				{group !== undefined && active && (
					<div className="picker-preview">
						<div className="eyebrow">{t("Would change")}</div>
						<h3>{active.name}</h3>
						{preview?.gemId === active.gemId ? <Changes changes={preview.changes} limit={12} /> : <p className="hint">{t("Calculating …")}</p>}
					</div>
				)}
			</div>
		</div>
	);
}
