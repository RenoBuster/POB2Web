import { useApp } from "../store";
import { t } from "../i18n";

/** Since Path of Building 0.27.0 quest rewards are passives in the middle of the tree. A build without
 *  them lacks up to 100 Spirit, so say what is missing for this level and take it in one click. */
export function QuestHint() {
	const quests = useApp((state) => state.summary?.quests);
	const level = useApp((state) => state.summary?.level ?? 1);
	const call = useApp((state) => state.call);
	const notify = useApp((state) => state.notify);
	const step = useApp((state) => state.step);
	if (!quests || (!quests.missing.length && !quests.open.length)) return null;

	const take = async () => {
		const done = await call<{ count: number }>("tree.quests.take").catch(() => undefined);
		if (done) notify(t(done.count === 1 ? "{0} quest reward taken." : "{0} quest rewards taken.", done.count), "info", { label: t("Undo"), run: () => void step("undo") });
	};

	return (
		<div className={`attribute-hint ${quests.missing.length ? "open" : ""}`}>
			{quests.missing.length > 0 && (
				<p>
					<b>{t(quests.missing.length === 1 ? "{0} quest reward up to level {1} is missing" : "{0} quest rewards up to level {1} are missing", quests.missing.length, level)}</b>
					<span className="sub" title={quests.missing.join(", ")}>
						{" "}
						{t("Spirit, life and resistances that cost no point.")}
					</span>{" "}
					<button onClick={() => void take()}>{t("Take them")}</button>
				</p>
			)}
			{quests.open.length > 0 && (
				<p className="sub">
					{t("Quest rewards to choose from, in the middle of the tree: {0}.", quests.open.join(", "))}
				</p>
			)}
		</div>
	);
}
