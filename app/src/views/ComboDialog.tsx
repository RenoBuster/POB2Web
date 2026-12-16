import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { useDismiss } from "../hooks";
import type { Combo } from "../types";

const whole = (value: number) => Math.round(value).toLocaleString("en-US");

/** Where the Combo DPS on the character sheet comes from, and what it rests on. */
export function ComboDialog({ onClose }: { onClose: () => void }) {
	const call = useApp((state) => state.call);
	const revision = useApp((state) => state.summary?.revision);
	const [combos, setCombos] = useState<Combo[] | undefined>();
	const ref = useDismiss<HTMLDivElement>(onClose);

	useEffect(() => {
		let alive = true;
		call<{ combos: Combo[] }>("combos.get", {}, { quiet: true })
			.then((data) => alive && setCombos(data.combos.filter((combo) => combo.isMain)))
			.catch(() => alive && setCombos([]));
		return () => {
			alive = false;
		};
	}, [call, revision]);

	return (
		<div className="veil">
			<div className="dialog combo" ref={ref} role="dialog" aria-label={t("Combo DPS")}>
				<div className="detail-head">
					<h2>{t("Combo DPS")}</h2>
					<button className="quiet" onClick={onClose}>
						{t("Close")}
					</button>
				</div>
				<p className="hint">
					{t("Hit DPS rates one skill used alone. This is a model of two skills used in turn: each is rated by the calculator, the interplay between them is simulated. It is not part of the original Path of Building.")}
				</p>
				{!combos && <p className="hint">{t("Calculating …")}</p>}
				{combos?.map((combo) => (
					<ComboCard key={`${combo.planter}-${combo.trigger}`} combo={combo} />
				))}
			</div>
		</div>
	);
}

function ComboCard({ combo }: { combo: Combo }) {
	return (
		<section className="combo-card">
			<header>
				<h3>{combo.title}</h3>
				<b className="combo-total">{whole(combo.dps)}</b>
			</header>
			<p>
				{t("Rotation: {0}, repeat. One round takes {1} s.", combo.rotation.text, combo.rotation.seconds)} {t("Mana: {0} per second.", combo.manaPerSecond)}
			</p>
			<table>
				<tbody>
					{combo.parts.map((part) => (
						<tr key={part.label}>
							<td>{part.label}</td>
							<td>{whole(part.dps)}</td>
							<td className="share">{Math.round((part.dps / combo.dps) * 100)}%</td>
						</tr>
					))}
				</tbody>
				<tbody className="alone">
					<tr>
						<td>{t("{0} used alone", combo.trigger)}</td>
						<td>{whole(combo.alone.trigger)}</td>
						<td />
					</tr>
					<tr>
						<td>{t("{0} used alone", combo.planter)}</td>
						<td>{whole(combo.alone.planter)}</td>
						<td />
					</tr>
				</tbody>
			</table>

			<h4>{t("What this assumes")}</h4>
			<ul>
				{combo.assumptions.map((text) => (
					<li key={text}>{text}</li>
				))}
			</ul>

			<h4>{t("If that turns out differently")}</h4>
			<table>
				<tbody>
					{combo.variants.map((variant) => (
						<tr key={variant.label}>
							<td>{variant.label}</td>
							<td>{whole(variant.dps)}</td>
							<td className="share" />
						</tr>
					))}
				</tbody>
			</table>

			<details>
				<summary>{t("Numbers used and what is left out")}</summary>
				<table>
					<tbody>
						{combo.facts.map((fact) => (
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
					{combo.notIncluded.map((text) => (
						<li key={text}>{text}</li>
					))}
				</ul>
			</details>
		</section>
	);
}
