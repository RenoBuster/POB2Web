import { useState } from "react";
import { useApp } from "../store";
import { api, type Highlights } from "../api";
import { t } from "../i18n";
import { copyText } from "../format";

type Search = Highlights["stages"][number]["searches"][number];
type Find = Search["finds"][number];

const TITLES: Record<Search["id"], string> = { power: "Makes you stronger", defence: "Keeps you alive", both: "Both on one item" };

function worth(find: Find): string {
	if (find.gain === undefined) return t("always welcome");
	const gain = Math.round(find.gain);
	if (find.what === "minions") return t("minions survive {0}% more", gain);
	return find.what === "damage" ? t("+{0}% damage", gain) : t("+{0}% effective hit pool", gain);
}

/** Texts for the search box of the stash and of vendors, which light up items that help this build. */
export function HighlightExport() {
	const sessionId = useApp((state) => state.sessionId);
	const notify = useApp((state) => state.notify);
	const revision = useApp((state) => state.summary?.revision);
	const [made, setMade] = useState<{ revision?: number; highlights: Highlights } | undefined>();
	const [at, setAt] = useState(0);
	const [busy, setBusy] = useState(false);
	const [copied, setCopied] = useState<string | undefined>();

	const make = async () => {
		if (!sessionId) return;
		setBusy(true);
		await api
			.highlights(sessionId)
			.then((highlights) => {
				setMade({ revision, highlights });
				setAt(0);
			})
			.catch((error: Error) => notify(error.message, "error"));
		setBusy(false);
	};

	const copy = async (search: Search) => {
		await copyText(search.text);
		setCopied(search.id);
		setTimeout(() => setCopied(undefined), 1800);
	};

	const highlights = made?.highlights;
	const stage = highlights?.stages[at];
	const label = (entry: Highlights["stages"][number]) => (entry.whole ? t("Any level") : entry.to >= 100 ? t("From level {0}", entry.from) : t("Level {0} to {1}", entry.from, entry.to));

	return (
		<section className="guide highlights">
			<h2>{t("Highlight useful items in the game")}</h2>
			<p className="hint">{t("Every modifier your gear can have is measured in this build. The result is a short text for the search box of your stash and of vendors, and the game lights up the items that have one of the useful ones.")}</p>
			<div className="start-row">
				<button className={highlights ? "" : "primary"} disabled={busy || !sessionId} onClick={() => void make()}>
					{busy ? t("Measuring, up to a minute …") : highlights ? t("Measure again") : t("Make the search texts")}
				</button>
				{highlights && highlights.stages.length > 1 && (
					<select aria-label={t("Your level")} value={at} onChange={(event) => setAt(Number(event.target.value))}>
						{highlights.stages.map((entry, index) => (
							<option key={index} value={index}>
								{label(entry)}
							</option>
						))}
					</select>
				)}
			</div>
			{highlights && made?.revision !== revision && <p className="hint">{t("The build has changed since. Measure again to be up to date.")}</p>}
			{highlights?.notes.map((text) => (
				<p key={text} className="hint">
					{text}
				</p>
			))}
			{stage && (
				<>
					{stage.searches.length === 0 && <p>{t("No modifier stands out for this build at these levels.")}</p>}
					{stage.searches.map((search) => (
						<div key={search.id} className="search-text">
							<b>{t(TITLES[search.id])}</b>
							<code>{search.text}</code>
							<button className="primary" onClick={() => void copy(search)}>
								{copied === search.id ? t("Copied") : t("Copy")}
							</button>
						</div>
					))}
					<ol className="guide-how">
						<li>{t("Identify what you found. Unidentified items have nothing to search for.")}</li>
						<li>{t("Open your stash or talk to a vendor, click into the search box and paste the text with Ctrl+V.")}</li>
						<li>{t("Look at what lights up. One good modifier does not make an item better than yours: copy it with Ctrl+C in the game and paste it under Items to compare.")}</li>
					</ol>
					<p className="hint">{t("The texts are written for the game in English.")}</p>
					<details>
						<summary>{t("What lights up")}</summary>
						<table className="guide-steps">
							<tbody>
								{stage.searches
									.filter((search) => search.id !== "both")
									.map((search) => (
										<tr key={search.id}>
											<th>{t(TITLES[search.id])}</th>
											<td>
												{search.finds.map((find) => (
													<div key={find.text} className="drop-line">
														{find.text.replace(/#/g, "…")}
														<span className="sub">{find.from ? t("{0} or more, {1}", find.from, worth(find)) : worth(find)}</span>
													</div>
												))}
												{search.left.length > 0 && <div className="sub">{t("Also useful, but not in the text: {0}", search.left.map((text) => text.replace(/#/g, "…")).join(", "))}</div>}
											</td>
										</tr>
									))}
							</tbody>
						</table>
					</details>
				</>
			)}
		</section>
	);
}
