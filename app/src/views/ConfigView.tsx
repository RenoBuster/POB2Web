import { useEffect, useMemo, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { Coded, stripCodes } from "../format";
import { useEngine } from "../hooks";
import type { ConfigOption, ConfigSchema } from "../types";

/**
 * The assumptions behind every number: what the enemy is, which buffs are up, what counts as
 * "recently". The engine only offers options that matter for the current build.
 */
export function ConfigView() {
	const call = useApp((state) => state.call);
	const [all, setAll] = useState(false);
	const [filter, setFilter] = useState("");
	const { data } = useEngine<ConfigSchema>("config.schema", { all });
	const [custom, setCustom] = useState("");

	useEffect(() => {
		if (data) setCustom(data.customMods);
	}, [data?.customMods]);

	const sections = useMemo(() => {
		const query = filter.trim().toLowerCase();
		return (data?.sections ?? [])
			.map((section) => ({ ...section, options: section.options.filter((option) => option.var !== "customMods" && (!query || option.label.toLowerCase().includes(query))) }))
			.filter((section) => section.options.length > 0);
	}, [data, filter]);

	const set = (name: string, value: unknown) => void call("config.set", { var: name, value }).catch(() => undefined);

	return (
		<div className="pane scroll">
			<div className="list-head wide">
				<div>
					<h2>{t("Config")}</h2>
					<p className="hint">{t("Every number is calculated under these assumptions: the enemy, active effects, the combat situation. Only options that matter for this build are shown.")}</p>
				</div>
				<div className="start-row">
					<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Search options")} spellCheck={false} />
					<label className="check">
						<input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} />
						{t("show all")}
					</label>
				</div>
			</div>
			<div className="config-grid">
				{sections.map((section) => (
					<section key={section.name} className="config-section">
						<h3>{section.name}</h3>
						{section.options.map((option) => (
							<OptionRow key={option.var} option={option} onChange={(value) => set(option.var, value)} />
						))}
					</section>
				))}
				<section className="config-section">
					<h3>{t("Custom Modifiers")}</h3>
					<p className="hint">{t("One modifier per line, written as in the game, e.g. \"20% increased Spell Damage\".")}</p>
					<textarea rows={6} value={custom} onChange={(event) => setCustom(event.target.value)} onBlur={() => custom !== data?.customMods && set("customMods", custom)} spellCheck={false} />
				</section>
			</div>
		</div>
	);
}

function OptionRow({ option, onChange }: { option: ConfigOption; onChange: (value: unknown) => void }) {
	const initial = option.value === undefined || option.value === null ? "" : String(option.value);
	const [text, setText] = useState(initial);
	useEffect(() => setText(initial), [initial]);
	const hint = option.tooltip ? stripCodes(option.tooltip) : undefined;
	const id = `cfg-${option.var}`;

	let control;
	if (option.type === "check") {
		control = <input id={id} type="checkbox" checked={Boolean(option.value)} onChange={(event) => onChange(event.target.checked)} />;
	} else if (option.type === "list") {
		control = (
			<select id={id} value={String(option.value ?? "")} onChange={(event) => onChange(option.options?.find((entry) => String(entry.value) === event.target.value)?.value)}>
				{option.options?.map((entry) => (
					<option key={String(entry.value)} value={String(entry.value)}>
						{entry.label}
					</option>
				))}
			</select>
		);
	} else if (option.type === "text") {
		control = <textarea id={id} rows={3} value={text} onChange={(event) => setText(event.target.value)} onBlur={() => text !== initial && onChange(text)} />;
	} else {
		control = (
			<input
				id={id}
				className="num-field wide"
				value={text}
				placeholder={option.placeholder !== undefined ? String(option.placeholder) : ""}
				onChange={(event) => setText(event.target.value)}
				onBlur={() => text !== initial && onChange(text === "" ? null : text)}
				onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
				inputMode="decimal"
			/>
		);
	}
	return (
		<div className={option.shown ? "config-row" : "config-row dim"} title={hint}>
			<label htmlFor={id}>
				<Coded text={option.label} />
				{hint && <span className="mark">?</span>}
			</label>
			{control}
		</div>
	);
}
