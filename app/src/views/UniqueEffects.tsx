import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { Breaks, Changes } from "./Changes";
import type { Break, StatChange, Uncounted } from "../types";

/** Something handed out by chance, drawn many times. Percentages. */
interface Pool {
	unit: string;
	each: number;
	size: number;
	known: number;
	rows: { count: number; damage: Spread; survival: Spread }[];
	best: { name: string; text: string; changes: StatChange[] }[];
}

interface Spread {
	average: number;
	low: number;
	high: number;
}

interface EffectLine {
	line: string;
	state: "chance" | "explained" | "counted" | "added" | "estimate" | "situation" | "counter" | "elsewhere" | "nothing" | "unread" | "waiting" | "not measured";
	changes?: StatChange[];
	/** What it would be worth on top if the situations in `config` applied. */
	more?: StatChange[];
	config?: string[];
	share?: number;
	why?: string;
	note?: string;
	pool?: Pool;
	/** Of an estimate: the first change with half of what is assumed, and with double. */
	span?: { low?: StatChange; high?: StatChange };
}

interface Effects {
	name: string;
	slot: string;
	replaces?: string;
	lines: EffectLine[];
	complete: boolean;
	original: StatChange[];
	expected?: StatChange[];
	/** The same with the estimates. */
	estimated?: StatChange[];
	everything?: StatChange[];
	breaks?: Break[];
	/** Only for what is worn: what would go with it, and what would stop working. */
	without?: StatChange[];
	holds?: Break[];
	/** Only for flasks and charms: how many seconds it lasts. */
	during?: number;
}

function describe(entry: EffectLine): string {
	switch (entry.state) {
		case "counted":
			return t("Counted");
		case "added":
			return entry.share !== undefined ? t("Added by us, {0}% of the time", Math.round(entry.share * 100)) : t("Added by us");
		case "estimate":
			return t("Estimate. It assumes");
		case "situation":
			return entry.config?.length ? t("Only in a situation. Config: {0}", entry.config.join(", ")) : t("Only in a situation");
		case "counter":
			return t("Counts once this is set in Config: {0}", entry.config?.join(", ") ?? "");
		case "elsewhere":
			return t("Counted by Path of Building in a way of its own");
		case "nothing":
			return t("Changes none of the numbers shown here");
		case "waiting":
			return t("Not in these numbers");
		case "unread":
			return t(entry.why ? "No number fits" : "Not calculated");
		case "chance":
			return t("Depends on luck, not in the numbers above");
		case "explained":
			return t("In words, not in the numbers above");
		default:
			return t("Not measured in time");
	}
}

/** What the normal numbers leave out comes first: that is why one looks here. */
const ORDER: EffectLine["state"][] = ["chance", "added", "estimate", "situation", "explained", "counter", "waiting", "unread", "not measured", "counted", "elsewhere", "nothing"];

const sentence = (text: string) => ` ${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, "")}.`;

const short = (change: StatChange) => `${change.text}${change.percent !== undefined ? ` (${change.percent > 0 ? "+" : ""}${change.percent.toFixed(1)}%)` : ""}`;

const percent = (value: number) => `${value > 0 ? "+" : ""}${Math.round(value)}%`;

function Luck({ pool }: { pool: Pool }) {
	const cell = (spread: Spread) => (
		<>
			<b>{percent(spread.average)}</b> <span className="sub">{t("{0} to {1}", percent(spread.low), percent(spread.high))}</span>
		</>
	);
	return (
		<div className="luck">
			<table>
				<thead>
					<tr>
						<th>{pool.unit.charAt(0).toUpperCase() + pool.unit.slice(1)}</th>
						<th>{t("Damage")}</th>
						<th>{t("Effective Hit Pool")}</th>
					</tr>
				</thead>
				<tbody>
					{pool.rows.map((row) => (
						<tr key={row.count}>
							<td>{pool.rows.length > 1 ? row.count : ""}</td>
							<td>{cell(row.damage)}</td>
							<td>{cell(row.survival)}</td>
						</tr>
					))}
				</tbody>
			</table>
			<p className="sub">
				{t("Average, and what eight of ten fights lie between. Drawn from a list of {0}, all equally likely; {1} of them have a number, the others count as nothing.", pool.size, pool.known)}
			</p>
			{pool.best.length > 0 && (
				<p className="sub">
					{t("Worth the most here:")} {pool.best.map((entry) => `${entry.text}${entry.changes[0]?.percent !== undefined ? ` (${entry.changes[0].label} ${percent(entry.changes[0].percent)})` : ""}`).join(" · ")}
				</p>
			)}
		</div>
	);
}

/** What each line of a unique does in this build, and what its numbers leave out. */
export function UniqueEffects({ itemId, text, slot, uncounted }: { itemId?: number; text?: string; slot?: string; uncounted?: Uncounted }) {
	const call = useApp((state) => state.call);
	const revision = useApp((state) => state.summary?.revision);
	const [effects, setEffects] = useState<Effects | undefined>();
	const [busy, setBusy] = useState(false);

	useEffect(() => setEffects(undefined), [itemId, text, slot, revision]);

	const measure = async () => {
		setBusy(true);
		await call<Effects>("items.effects", itemId ? { itemId, slot } : { text, slot })
			.then(setEffects)
			.catch(() => undefined);
		setBusy(false);
	};
	const left = (uncounted?.unread.length ?? 0) + (uncounted?.situations.length ?? 0);

	return (
		<section className="stack unique-effects">
			{left > 0 && !effects && (
				<p className="hint">
					{t(left === 1 ? "{0} line of this unique is not in these numbers:" : "{0} lines of this unique are not in these numbers:", left)} {[...(uncounted?.situations ?? []), ...(uncounted?.unread ?? [])].join(" · ")}
				</p>
			)}
			{!effects && (
				<div>
					<button disabled={busy} onClick={() => void measure()}>
						{busy ? t("Measuring every line …") : t("What is each line worth here?")}
					</button>
				</div>
			)}
			{effects && (
				<>
					{effects.during !== undefined && <p className="hint">{t("All of this only holds while it is in effect: {0} seconds each time.", Math.round(effects.during * 10) / 10)}</p>}
					<div className="effect-totals">
						<div>
							<div className="eyebrow">{effects.replaces === effects.name ? t("Equipped now") : effects.replaces ? t("Replacing {0}", effects.replaces) : t("In the empty slot")}</div>
							<p className="sub">{t("as Path of Building counts it")}</p>
							<Breaks breaks={effects.breaks} />
							<Changes changes={effects.original} limit={4} empty={t("Already equipped, so nothing changes.")} />
						</div>
						{effects.expected && (
							<div>
								<div className="eyebrow">{t("With what we add")}</div>
								<p className="sub">{t("a model, see the lines below")}</p>
								<Changes changes={effects.expected} limit={4} />
							</div>
						)}
						{effects.estimated && (
							<div>
								<div className="eyebrow">{t("With estimates too")}</div>
								<p className="sub">{t("roughly, in a sample fight")}</p>
								<Changes changes={effects.estimated} limit={4} />
							</div>
						)}
						{effects.everything && (
							<div>
								<div className="eyebrow">{t("In its best moments")}</div>
								<p className="sub">{t("when every situation applies")}</p>
								<Changes changes={effects.everything} limit={4} />
							</div>
						)}
					</div>
					{effects.without && (
						<div className="holds">
							<div className="eyebrow">{t("If you took it off")}</div>
							<Breaks breaks={effects.holds} />
							<Changes changes={effects.without} limit={5} />
						</div>
					)}
					<ul className="effect-lines">
						{[...effects.lines].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).map((entry, index) => (
							<li key={index} className={entry.state === "chance" ? "added" : entry.state.replace(" ", "-")}>
								<div>{entry.line}</div>
								<div className="sub">
									{entry.state === "estimate" ? `${describe(entry)}: ${(entry.why ?? "").replace(/\.$/, "")}.` : `${describe(entry)}.${entry.why ? sentence(entry.why) : ""}`}
									{entry.note ? sentence(entry.note) : ""}
								</div>
								{entry.pool && <Luck pool={entry.pool} />}
								{entry.changes && (entry.changes.length > 0 || entry.state === "added" || entry.state === "estimate" || entry.state === "situation") && <Changes changes={entry.changes} limit={3} empty={t("That changes none of the numbers shown here.")} />}
								{entry.span?.low && entry.span.high && <div className="sub">{t("{0} to {1} if it is half of that, or double.", short(entry.span.low), short(entry.span.high))}</div>}
								{entry.more && entry.more.length > 0 && (
									<>
										<div className="sub">{t("In all, if this applies too: {0}", entry.config?.join(", ") ?? "")}</div>
										<Changes changes={entry.more} limit={2} />
									</>
								)}
							</li>
						))}
					</ul>
					{!effects.complete && <p className="hint">{t("Time ran out before every line was measured.")}</p>}
				</>
			)}
		</section>
	);
}
