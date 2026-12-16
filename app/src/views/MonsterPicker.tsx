import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { useDebounced, useDismiss } from "../hooks";

interface Monster {
	id: string;
	name: string;
	category?: string;
	/** Spirit one of them reserves before supports and reservation efficiency. */
	spirit?: number;
	spiritPercent?: number;
	recommended?: boolean;
	skills: string[];
	/** Abilities the calculation engine has no data for. */
	unknown: number;
	found: string[];
	// only after ranking
	dps?: number;
	attack?: string;
	cost?: number;
	perSpirit?: number;
	left?: string[];
}

const whole = (value: number | undefined) => (value === undefined ? "–" : Math.round(value).toLocaleString("en"));

/** Choose which monster a Spectre or Companion gem summons, by name or by what it does in this build. */
export function MonsterPicker({ group, gem, kind, chosen, onClose }: { group: number; gem: number; kind: "spectre" | "beast"; chosen?: string; onClose: () => void }) {
	const call = useApp((state) => state.call);
	const [query, setQuery] = useState("");
	const settled = useDebounced(query, 140);
	const [found, setFound] = useState<{ monsters: Monster[]; total: number }>({ monsters: [], total: 0 });
	const [ranked, setRanked] = useState<Monster[] | undefined>();
	const [order, setOrder] = useState<"name" | "dps" | "perSpirit">("name");
	const [ranking, setRanking] = useState(false);
	const [cursor, setCursor] = useState(0);
	const ref = useDismiss<HTMLDivElement>(onClose);

	useEffect(() => {
		let alive = true;
		call<{ monsters: Monster[]; total: number }>("minions.library", { kind, query: settled, limit: 60 }, { quiet: true })
			.then((reply) => alive && setFound(reply))
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [settled, kind, call]);

	const rank = async (by: "dps" | "perSpirit") => {
		setOrder(by);
		setCursor(0);
		if (ranked || ranking) return;
		setRanking(true);
		const reply = await call<{ monsters: Monster[] }>("minions.rank", { group, gem, by, limit: 1000 }, { quiet: true }).catch(() => undefined);
		setRanking(false);
		if (reply) setRanked(reply.monsters);
		else setOrder("name");
	};

	let monsters = found.monsters;
	let total = found.total;
	if (order !== "name" && ranked) {
		const wanted = settled.trim().toLowerCase();
		const hits = ranked.filter((monster) => `${monster.name} ${monster.category ?? ""} ${monster.skills.join(" ")}`.toLowerCase().includes(wanted)).sort((a, b) => (b[order] ?? 0) - (a[order] ?? 0));
		total = hits.length;
		monsters = hits.slice(0, 60);
	}
	const active = monsters[Math.min(cursor, monsters.length - 1)];
	const choose = async (monster: Monster) => {
		onClose();
		await call("minions.choose", { group, gem, monster: monster.id }).catch(() => undefined);
	};

	return (
		<div className="picker" ref={ref}>
			<input
				autoFocus
				value={query}
				placeholder={kind === "beast" ? t("Search beasts by name or ability …") : t("Search monsters by name or ability …")}
				onChange={(event) => {
					setQuery(event.target.value);
					setCursor(0);
				}}
				onKeyDown={(event) => {
					if (event.key === "ArrowDown") {
						event.preventDefault();
						setCursor((value) => Math.min(value + 1, monsters.length - 1));
					} else if (event.key === "ArrowUp") {
						event.preventDefault();
						setCursor((value) => Math.max(value - 1, 0));
					} else if (event.key === "Enter" && active) {
						void choose(active);
					}
				}}
				spellCheck={false}
			/>
			<div className="picker-order">
				<span>{t("Sort by")}</span>
				<button className={order === "name" ? "link on" : "link"} onClick={() => setOrder("name")}>{t("name")}</button>
				<button className={order === "dps" ? "link on" : "link"} onClick={() => void rank("dps")}>{t("damage in this build")}</button>
				{kind === "spectre" && <button className={order === "perSpirit" ? "link on" : "link"} onClick={() => void rank("perSpirit")}>{t("damage per Spirit")}</button>}
			</div>
			<div className="picker-body">
				<ul className="picker-list">
					{ranking && <li className="hint pad">{t("Calculating every monster with your supports, passives and gear …")}</li>}
					{!ranking &&
						monsters.map((monster, index) => (
							<li key={monster.id}>
								<button className={monster === active ? "row on" : "row"} onMouseEnter={() => setCursor(index)} onClick={() => void choose(monster)}>
									<span className="row-title">
										{monster.name}
										{monster.id === chosen && <em> {t("chosen")}</em>}
									</span>
									<span className="row-meta">
										{order !== "name" && <em>{order === "dps" ? t("{0} DPS", whole(monster.dps)) : t("{0} DPS per Spirit", whole(monster.perSpirit))}</em>}
										{monster.spirit !== undefined && t("{0} Spirit", monster.spirit)}
										{monster.spiritPercent !== undefined && t("{0}% of Spirit", monster.spiritPercent)}
										<span>{monster.category}</span>
									</span>
								</button>
							</li>
						))}
					{!ranking && monsters.length === 0 && <li className="hint pad">{t("Nothing found.")}</li>}
					{!ranking && total > monsters.length && <li className="hint pad">{t("{0} more – narrow the search.", total - monsters.length)}</li>}
				</ul>
				{!ranking && active && (
					<div className="picker-preview">
						<h3>{active.name}</h3>
						{order !== "name" && (
							<p>
								{t("One of them: {0} DPS", whole(active.dps))}
								{active.attack && <span className="sub"> {t("mostly {0}", active.attack)}</span>}
							</p>
						)}
						<div>
							<div className="eyebrow">{t("Abilities with data")}</div>
							<p>{active.skills.join(", ") || t("none")}</p>
							{active.unknown > 0 && <p className="sub">{t("{0} more without data. What they do is in none of the numbers.", active.unknown)}</p>}
							{active.left?.map((text) => <p key={text} className="sub">{t("Not counted: {0}", text)}</p>)}
						</div>
						{active.found.length > 0 && (
							<div>
								<div className="eyebrow">{t("Where it lives")}</div>
								<p>{active.found.join(", ")}</p>
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
}
