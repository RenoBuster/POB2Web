import type { Break, StatChange } from "../types";
import { t } from "../i18n";

/** What would no longer work after a change. The numbers of the sheet do not tell. */
export function Breaks({ breaks }: { breaks?: Break[] }) {
	if (!breaks?.length) return null;
	return (
		<ul className="breaks">
			{breaks.map((entry) => (
				<li key={entry.text} className="bad">
					{entry.text}
				</li>
			))}
		</ul>
	);
}

/** A compact list of what a change would do to the character's numbers. */
export function Changes({ changes, empty, limit = 8 }: { changes: StatChange[] | undefined; empty?: string; limit?: number }) {
	if (!changes) return null;
	if (changes.length === 0) return <p className="changes none">{empty ?? t("No changes to the displayed stats.")}</p>;
	const shown = changes.slice(0, limit);
	return (
		<ul className="changes">
			{shown.map((change) => (
				<li key={change.stat} className={change.better ? "up" : "down"}>
					<b>{change.text}</b> {change.label}
					{change.percent !== undefined && <span> ({change.percent > 0 ? "+" : ""}{change.percent.toFixed(1)}%)</span>}
				</li>
			))}
			{changes.length > shown.length && <li className="more">{t("and {0} more", changes.length - shown.length)}</li>}
		</ul>
	);
}
