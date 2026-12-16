import { useState } from "react";
import { useApp } from "../store";
import { api, type Guide, type GuideStep } from "../api";
import { t } from "../i18n";
import { saveFile } from "../format";

const FOLDER = "Documents\\My Games\\Path of Exile 2\\BuildPlanner";

function describe(step: GuideStep): string {
	switch (step.kind) {
		case "skill":
			return t("Skill: {0}", step.name) + (step.count ? ` (${step.count}×)` : "") + (step.to ? t(", until level {0}", step.to) : "");
		case "support":
			return t("Support: {0} in {1}", step.name, step.skill ?? "");
		case "count":
			return t("{0}: now {1} of them", step.name, step.count ?? 1);
		case "item":
			return step.count ? t("New notes at {0} item slots", step.count) : t("Item: {0}", step.name);
		case "ascendancy":
			return t("Ascendancy: {0}", step.name);
		default:
			return t("Step {0}: {1}", step.step ?? "", step.name);
	}
}

/** Turns the build into a file for the build planner inside Path of Exile 2. */
export function GuideExport() {
	const sessionId = useApp((state) => state.sessionId);
	const notify = useApp((state) => state.notify);
	const buildName = useApp((state) => state.summary?.name);
	const [author, setAuthor] = useState(() => localStorage.getItem("pob2.author") ?? "");
	const [name, setName] = useState<string | undefined>();
	const [guide, setGuide] = useState<Guide | undefined>();
	const [busy, setBusy] = useState(false);

	const make = async () => {
		if (!sessionId) return;
		setBusy(true);
		localStorage.setItem("pob2.author", author);
		await api
			.guide(sessionId, { name: name?.trim() || buildName || undefined, author: author.trim() || undefined })
			.then(setGuide)
			.catch((error: Error) => notify(error.message, "error"));
		setBusy(false);
	};

	// What matters at each level; the small passives in between are only in the file.
	const levels = new Map<number, GuideStep[]>();
	for (const step of guide?.steps ?? []) {
		if (step.kind === "passive" && !step.notable) continue;
		if (step.kind === "ascendancy" && !step.notable) continue;
		const here = levels.get(step.level) ?? [];
		// One line for all the gear of a stage.
		const gear = step.kind === "item" ? here.find((other) => other.kind === "item") : undefined;
		if (gear) gear.count = (gear.count ?? 1) + 1;
		else here.push({ ...step });
		levels.set(step.level, here);
	}

	return (
		<section className="guide">
			<h2>{t("Follow it in the game")}</h2>
			<p className="hint">{t("Path of Exile 2 can show a build step by step: passives on the tree in their order, gems when you cut one, and notes at every item slot, each from the level on at which you need it.")}</p>
			<div className="guide-fields">
				<label>
					{t("Name")}
					<input value={name ?? buildName ?? ""} maxLength={80} onChange={(event) => setName(event.target.value)} />
				</label>
				<label>
					{t("Author (optional)")}
					<input value={author} maxLength={60} onChange={(event) => setAuthor(event.target.value)} />
				</label>
			</div>
			<div className="start-row">
				<button className={guide ? "" : "primary"} disabled={busy || !sessionId} onClick={() => void make()}>
					{busy ? t("Working out the order of the passives …") : guide ? t("Make it again") : t("Make the guide")}
				</button>
				{guide && (
					<button className="primary" onClick={() => saveFile(guide.fileName, guide.file)}>
						{t("Download {0}", guide.fileName)}
					</button>
				)}
			</div>
			{guide && (
				<>
					<p>{t("{0} passives, {1} skills and {2} notes at item slots, each with the levels it is for.", guide.counts.passives, guide.counts.skills, guide.counts.items)}</p>
					{guide.stretches < 2 && <p className="hint">{t("This build has one set of skills for all levels. For a levelling guide, add a stage in Skills and name it after its levels, such as “Level 1-30”.")}</p>}
					{guide.notes.map((text) => (
						<p key={text} className="hint">
							{text}
						</p>
					))}
					<ol className="guide-how">
						<li>
							{t("Put the file into this folder:")} <code>{FOLDER}</code>
						</li>
						<li>{t("In the game, open the passive tree and pick the build at the top left.")}</li>
						<li>{t("If you cannot get at that folder, for example on a console, upload the file on pathofexile2.com under My Account, Builds. The game then loads it for your account.")}</li>
					</ol>
					<p className="hint">{t("Items with Strength, Dexterity or Intelligence change what the small attribute passives should give. In the game, each of them says how much you need at that point and what to choose if your items already cover it.")}</p>
					<details>
						<summary>{t("The steps at a glance")}</summary>
						<table className="guide-steps">
							<tbody>
								{[...levels].sort((a, b) => a[0] - b[0]).map(([level, steps]) => (
									<tr key={level}>
										<th>{t("Level {0}", level)}</th>
										<td>
											{steps.map((step, index) => (
												<div key={index}>
													{describe(step)}
													{step.gain && <span className="sub"> {step.gain}</span>}
												</div>
											))}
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
