import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { Changes } from "./Changes";
import type { StatChange, Uncounted } from "../types";

interface EffectLine {
	line: string;
	state: "counted" | "added" | "situation" | "counter" | "elsewhere" | "nothing" | "unread" | "not measured";
	changes?: StatChange[];
	/** What it would be worth on top if the situations in `config` applied. */
	more?: StatChange[];
	config?: string[];
	share?: number;
	why?: string;
	note?: string;
}

interface Effects {
	name: string;
	slot: string;
	replaces?: string;
	lines: EffectLine[];
	complete: boolean;
	original: StatChange[];
	expected?: StatChange[];
	everything?: StatChange[];
}

function describe(entry: EffectLine): string {
	switch (entry.state) {
		case "counted":
			return t("Counted");
		case "added":
			return entry.share !== undefined ? t("Added by us, {0}% of the time", Math.round(entry.share * 100)) : t("Added by us");
		case "situation":
			return entry.config?.length ? t("Only in a situation. Config: {0}", entry.config.join(", ")) : t("Only in a situation");
		case "counter":
			return t("Counts once this is set in Config: {0}", entry.config?.join(", ") ?? "");
		case "elsewhere":
			return t("Counted by Path of Building in a way of its own");
		case "nothing":
			return t("Changes none of the numbers shown here");
		case "unread":
			return t("Not calculated");
		default:
			return t("Not measured in time");
	}
}

/** What the normal numbers leave out comes first: that is why one looks here. */
const ORDER: EffectLine["state"][] = ["added", "situation", "counter", "unread", "not measured", "counted", "elsewhere", "nothing"];

const sentence = (text: string) => ` ${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, "")}.`;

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
					<div className="effect-totals">
						<div>
							<div className="eyebrow">{effects.replaces === effects.name ? t("Equipped now") : effects.replaces ? t("Replacing {0}", effects.replaces) : t("In the empty slot")}</div>
							<p className="sub">{t("as Path of Building counts it")}</p>
							<Changes changes={effects.original} limit={4} empty={t("Already equipped, so nothing changes.")} />
						</div>
						{effects.expected && (
							<div>
								<div className="eyebrow">{t("With what we add")}</div>
								<p className="sub">{t("a model, see the lines below")}</p>
								<Changes changes={effects.expected} limit={4} />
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
					<ul className="effect-lines">
						{[...effects.lines].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).map((entry, index) => (
							<li key={index} className={entry.state.replace(" ", "-")}>
								<div>{entry.line}</div>
								<div className="sub">
									{describe(entry)}.{entry.why ? sentence(entry.why) : ""}
									{entry.note ? sentence(entry.note) : ""}
								</div>
								{entry.changes && entry.changes.length > 0 && <Changes changes={entry.changes} limit={3} />}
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
