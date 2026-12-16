import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { Coded, stripCodes } from "../format";
import type { SkillsData, StatRow } from "../types";
import { ArmyDialog } from "./ArmyDialog";
import { ComboDialog } from "./ComboDialog";

/** The character sheet: main skill, the numbers that matter and anything that needs attention. */
export function Sheet() {
	const summary = useApp((state) => state.summary);
	const call = useApp((state) => state.call);
	const [skills, setSkills] = useState<SkillsData | undefined>();
	const [open, setOpen] = useState<"combo" | "army" | undefined>();

	useEffect(() => {
		let alive = true;
		call<SkillsData>("skills.list", {}, { quiet: true })
			.then((data) => alive && setSkills(data))
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [summary?.revision, call]);

	if (!summary) return null;

	// The engine separates groups of stats with gaps; show each group as its own block.
	const blocks: StatRow[][] = [[]];
	for (const row of summary.stats) {
		if (row.gap) {
			if (blocks[blocks.length - 1]!.length) blocks.push([]);
		} else {
			blocks[blocks.length - 1]!.push(row);
		}
	}

	const mainGroup = skills?.groups.find((group) => group.index === skills.mainSocketGroup);
	const selectable = skills?.groups.filter((group) => group.enabled && group.activeSkills.length > 0) ?? [];

	return (
		<aside className="sheet">
			<section className="sheet-skill">
				<label className="eyebrow" htmlFor="main-skill">
					{t("Main skill")}
				</label>
				<select
					id="main-skill"
					value={skills?.mainSocketGroup ?? ""}
					onChange={(event) => void call("skills.setMain", { group: Number(event.target.value) })}
					disabled={selectable.length === 0}
				>
					{selectable.length === 0 && <option value="">{summary.mainSkillName ?? "–"}</option>}
					{selectable.map((group) => (
						<option key={group.index} value={group.index}>
							{group.displayLabel || group.activeSkills[0]?.name}
						</option>
					))}
				</select>
				{mainGroup && mainGroup.activeSkills.length > 1 && (
					<select value={mainGroup.mainActiveSkill} onChange={(event) => void call("skills.setMain", { group: mainGroup.index, activeSkill: Number(event.target.value) })} aria-label={t("Skill part")}>
						{mainGroup.activeSkills.map((skill) => (
							<option key={skill.index} value={skill.index}>
								{skill.name}
							</option>
						))}
					</select>
				)}
			</section>

			{summary.warnings.length > 0 && (
				<section className="sheet-warnings" aria-label={t("Warnings")}>
					{summary.warnings.map((warning, index) => (
						<p key={index}>{warning}</p>
					))}
				</section>
			)}

			<div className="sheet-stats">
				{blocks.map((block, blockIndex) => (
					<dl key={blockIndex}>
						{block.map((row, index) =>
							row.key ? (
								<div key={index}>
									<dt>
										<Coded text={row.label?.replace(/:\s*$/, "")} />
									</dt>
									<dd>
										<button className="link combo-value" title={t("{0}: how this is calculated", row.hint ?? "")} onClick={() => setOpen(row.key)}>
											<Coded text={row.value} />
										</button>
									</dd>
								</div>
							) : row.value === undefined ? (
								<div key={index} className="note">
									<Coded text={row.label} />
								</div>
							) : (
								<div key={index} className={row.small ? "small" : ""}>
									<dt>
										<Coded text={row.label?.replace(/:\s*$/, "")} />
									</dt>
									<dd title={stripCodes(row.value)}>
										<Coded text={row.value} />
									</dd>
								</div>
							),
						)}
					</dl>
				))}
			</div>
			{open === "combo" && <ComboDialog onClose={() => setOpen(undefined)} />}
			{open === "army" && <ArmyDialog onClose={() => setOpen(undefined)} />}
		</aside>
	);
}
