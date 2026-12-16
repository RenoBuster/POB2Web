import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { useDismiss } from "../hooks";
import type { Army, ArmyPlan } from "../types";

const whole = (value: number) => Math.round(value).toLocaleString("en-US");

/** Where the Army DPS on the character sheet comes from, and which army the Spirit would allow. */
export function ArmyDialog({ onClose }: { onClose: () => void }) {
	const call = useApp((state) => state.call);
	const revision = useApp((state) => state.summary?.revision);
	const [army, setArmy] = useState<Army | undefined>();
	const [plan, setPlan] = useState<ArmyPlan | undefined>();
	const [busy, setBusy] = useState(false);
	const ref = useDismiss<HTMLDivElement>(onClose);

	useEffect(() => {
		let alive = true;
		setPlan(undefined);
		call<Army>("army.get", {}, { quiet: true })
			.then((data) => alive && setArmy(data))
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [call, revision]);

	const findBest = async () => {
		setBusy(true);
		await call<ArmyPlan>("army.plan", {}, { quiet: true })
			.then(setPlan)
			.catch(() => undefined);
		setBusy(false);
	};

	const changes = plan?.units.filter((unit) => unit.now !== unit.best) ?? [];

	const usePlan = async () => {
		if (!plan) return;
		setBusy(true);
		// A gem stands for at least one minion; a kind the plan leaves out is switched off instead.
		for (const unit of changes) {
			if (!unit.group) continue;
			await call("skills.updateGem", { group: unit.group, gem: 1, count: Math.max(unit.best, 1), enabled: unit.best > 0 }).catch(() => undefined);
		}
		setBusy(false);
	};

	return (
		<div className="veil">
			<div className="dialog combo" ref={ref} role="dialog" aria-label={t("Army DPS")}>
				<div className="detail-head">
					<h2>{t("Army DPS")}</h2>
					<button className="quiet" onClick={onClose}>
						{t("Close")}
					</button>
				</div>
				<p className="hint">
					{t("The other numbers show one minion using one ability. This is a model of all of them together while you give commands: every ability is rated by the calculator, the interplay is simulated. It is not part of the original Path of Building.")}
				</p>
				{!army && <p className="hint">{t("Calculating …")}</p>}
				{army?.army && (
					<section className="combo-card">
						<header>
							<h3>{army.units.filter((unit) => unit.count > 0).map((unit) => `${Math.round(unit.bodies ?? unit.count)}× ${unit.name}`).join(", ")}</h3>
							<b className="combo-total">{whole(army.dps)}</b>
						</header>
						<p>
							{t("{0} Spirit in use, {1} left.", army.spirit, whole(army.spiritFree ?? 0))}{" "}
							{army.usesPerSecond > 0 ? t("{0} command uses per second.", army.usesPerSecond) : t("No commands needed.")}{" "}
							{army.manaPerSecond > 0 && t("They cost {0} mana per second; you regenerate {1}.", whole(army.manaPerSecond), whole(army.manaRegen))}
						</p>
						<table>
							<tbody>
								{army.parts.map((part) => (
									<tr key={part.label}>
										<td>{part.label}</td>
										<td>{whole(part.dps)}</td>
										<td className="share">{part.perSecond ? t("{0} per second", part.perSecond) : ""}</td>
									</tr>
								))}
							</tbody>
							<tbody className="alone">
								<tr>
									<td>{t("The strongest single minion, without commands")}</td>
									<td>{whole(army.oneMinion)}</td>
									<td />
								</tr>
							</tbody>
						</table>

						<h4>{t("Best army for this Spirit")}</h4>
						{!plan && (
							<button disabled={busy} onClick={() => void findBest()}>
								{busy ? t("Calculating …") : t("Try every combination of these minions")}
							</button>
						)}
						{plan && changes.length === 0 && <p>{t("These numbers are already the best for {0} Spirit.", plan.spirit)}</p>}
						{plan && changes.length > 0 && (
							<>
								<p>
									{plan.units.filter((unit) => unit.best > 0).map((unit) => `${Math.round(unit.bodies ?? unit.best)}× ${unit.name}`).join(", ")}: <b>{whole(plan.dps)}</b>{" "}
									{t("with {0} of {1} Spirit", plan.spiritUsed, plan.spirit)}
								</p>
								<button className="primary" disabled={busy} onClick={() => void usePlan()}>
									{t("Use these numbers")}
								</button>
							</>
						)}

						<h4>{t("What this assumes")}</h4>
						<ul>
							{army.assumptions.map((text) => (
								<li key={text}>{text}</li>
							))}
						</ul>

						{army.variants.length > 0 && (
							<>
								<h4>{t("If that turns out differently")}</h4>
								<table>
									<tbody>
										{army.variants.map((variant) => (
											<tr key={variant.label}>
												<td>{variant.label}</td>
												<td>{whole(variant.dps)}</td>
												<td className="share" />
											</tr>
										))}
									</tbody>
								</table>
							</>
						)}

						<details>
							<summary>{t("Numbers used and what is left out")}</summary>
							<table>
								<tbody>
									{army.facts.map((fact) => (
										<tr key={fact.label}>
											<td>{fact.label}</td>
											<td>{fact.value.toLocaleString("en-US")}</td>
											<td className="share">{fact.source}</td>
										</tr>
									))}
								</tbody>
							</table>
							<h4>{t("Not included")}</h4>
							<ul>
								{army.notIncluded.map((text) => (
									<li key={text}>{text}</li>
								))}
							</ul>
						</details>
					</section>
				)}
			</div>
		</div>
	);
}
