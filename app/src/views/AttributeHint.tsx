import { useApp } from "../store";
import { t } from "../i18n";

/** Says when the small attribute passives no longer fit the gear, and switches them. Shown where the
 *  cause is (the items) and where the answer is (the tree). */
export function AttributeHint({ quiet }: { quiet?: boolean }) {
	const attributes = useApp((state) => state.summary?.attributes);
	const call = useApp((state) => state.call);
	const notify = useApp((state) => state.notify);
	const step = useApp((state) => state.step);
	if (!attributes) return null;

	const short = attributes.rows.filter((row) => row.short > 0);
	const missing = attributes.rows.filter((row) => row.missing);
	// Worth a word only where items are the reason; otherwise the choice was made on purpose.
	const covered = quiet || short.length ? [] : attributes.rows.filter((row) => row.free > 0 && row.gear > 0);

	const balance = async () => {
		const done = await call("tree.balance").then(
			() => true,
			() => false,
		);
		if (done) notify(t("The attribute passives are switched. In the game, do the same where passives are refunded."), "info", { label: t("Undo"), run: () => void step("undo") });
	};

	if (!short.length && !covered.length) return null;
	return (
		<div className={`attribute-hint ${short.length ? "open" : ""}`}>
			{short.map((row) => (
				<p key={row.key}>
					<b>{t("{0} more {1} needed", row.short, row.name)}</b>
					{row.needFor && <span className="sub"> {t("for {0}", row.needFor)}</span>}
				</p>
			))}
			{attributes.switches.length > 0 && (
				<p>
					{attributes.switches.map((entry) => t(entry.count === 1 ? "{0} {1} passive is not needed for anything and can give {2} instead." : "{0} {1} passives are not needed for anything and can give {2} instead.", entry.count, entry.from, entry.to)).join(" ")}{" "}
					<button onClick={() => void balance()}>{t("Switch")}</button>
				</p>
			)}
			{missing.map((row) => (
				<p key={row.key} className="sub">
					{attributes.switches.length > 0 ? t("{0} {1} are then still missing. Look for them on an item, or take another attribute passive.", row.missing ?? 0, row.name) : t("No other attribute passive is free. Look for {0} on an item, or take another attribute passive.", row.name)}
				</p>
			))}
			{covered.map((row) => (
				<p key={row.key} className="sub">
					{t("Your items give {0} {1}.", row.gear, row.name)} {t(row.free === 1 ? "{0} {1} passive is not needed to meet requirements and can give something else." : "{0} {1} passives are not needed to meet requirements and can give something else.", row.free, row.name)}
				</p>
			))}
		</div>
	);
}
