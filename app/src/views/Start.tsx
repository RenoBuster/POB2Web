import { useEffect, useRef, useState } from "react";
import { useApp } from "../store";
import { LOCALE, t } from "../i18n";
import { timeAgo } from "../format";
import { library, type SavedBuild } from "../library";
import { api } from "../api";
import type { EngineInfo, Preset } from "../types";

const SOURCES = { text: "skill text", notes: "patch notes", same: "same effect, new name" } as const;

/** What a preview site runs on, and every change that was made to the data. */
function VariantNotice({ variant }: { variant: NonNullable<EngineInfo["variant"]> }) {
	return (
		<section className="variant-notice">
			<h2>{t("Preview: {0}", variant.title)}</h2>
			<p>{variant.about}</p>
			<p>{t("Not released by the Path of Building team. Use it to look ahead; for decisions use the released version.")}</p>
			<details>
				<summary>{t("{0} changes to the game data", variant.applied.length)}</summary>
				<table>
					<tbody>
						{variant.applied.map((change, index) => (
							<tr key={index}>
								<td>{change.about}</td>
								<td>{change.what}</td>
								<td>{t(SOURCES[change.source] ?? "")}</td>
							</tr>
						))}
					</tbody>
				</table>
			</details>
			{variant.skipped.length > 0 && <p className="hint">{t("{0} more were left out because the engine already has them.", variant.skipped.length)}</p>}
		</section>
	);
}

/** First screen: start a build, bring one in, or continue one. */
export function Start() {
	const info = useApp((state) => state.info);
	const startBuild = useApp((state) => state.startBuild);
	const openSaved = useApp((state) => state.openSaved);
	const opening = useApp((state) => state.opening);
	const update = useApp((state) => state.update);
	const [builds, setBuilds] = useState<SavedBuild[]>([]);
	const [classId, setClassId] = useState<number | undefined>();
	const [ascendId, setAscendId] = useState(0);
	const [input, setInput] = useState("");
	const fileRef = useRef<HTMLInputElement>(null);

	const [presets, setPresets] = useState<Preset[]>([]);
	const refresh = () => void library.list().then(setBuilds);
	useEffect(refresh, []);
	useEffect(() => {
		api.presets()
			.then((reply) => setPresets(reply.presets))
			.catch(() => undefined);
	}, []);

	const chosen = info?.classes.find((entry) => entry.id === classId);

	async function importText(text: string, name?: string) {
		if (!text.trim()) return;
		await startBuild({ input: text, name }).catch(() => undefined);
	}

	async function onFile(file: File | undefined) {
		if (!file) return;
		await importText(await file.text(), file.name.replace(/\.(xml|txt|build)$/i, ""));
	}

	return (
		<main className="start">
			<header className="start-head">
				<div>
					<h1>Path of Building 2</h1>
					<p>
						{info?.variant
							? t("Plan, check and improve builds for Path of Exile 2. This is a preview with changed game data, not the released Path of Building.")
							: t("Plan, check and improve builds for Path of Exile 2. All numbers come from the original Path of Building{0} calculation engine.", info ? ` ${info.pobVersion}` : "")}
					</p>
				</div>
			</header>

			{info?.variant && <VariantNotice variant={info.variant} />}

			<div className="start-grid">
				<section>
					<h2>{t("New build")}</h2>
					<p className="hint">{t("Pick a class. You can choose the ascendancy later.")}</p>
					<div className="class-grid">
						{info?.classes.map((entry) => (
							<button
								key={entry.id}
								className={classId === entry.id ? "class-card on" : "class-card"}
								onClick={() => {
									setClassId(entry.id);
									setAscendId(0);
								}}
							>
								<b>{entry.name}</b>
								<span>
									{entry.baseStr} / {entry.baseDex} / {entry.baseInt}
								</span>
							</button>
						))}
						{!info && <div className="hint">{t("Loading …")}</div>}
					</div>
					{chosen && (
						<div className="start-row">
							<select value={ascendId} onChange={(event) => setAscendId(Number(event.target.value))} aria-label={t("Ascendancy")}>
								<option value={0}>{t("Choose ascendancy later")}</option>
								{chosen.ascendancies.map((ascendancy) => (
									<option key={ascendancy.id} value={ascendancy.id}>
										{ascendancy.name}
									</option>
								))}
							</select>
							<button className="primary" disabled={opening} onClick={() => void startBuild({ classId: chosen.id, ascendClassId: ascendId || undefined, name: `${chosen.name}` }).catch(() => undefined)}>
								{t("Start build")}
							</button>
						</div>
					)}
					<p className="legend">{t("The three numbers are the starting Strength / Dexterity / Intelligence.")}</p>
				</section>

				<section>
					<h2>{t("Import build")}</h2>
					<p className="hint">{t("A link from pobb.in, poe.ninja, Maxroll or poe2db, a build code, or the contents of a build file.")}</p>
					<textarea value={input} onChange={(event) => setInput(event.target.value)} placeholder={t("Paste a link, a code or a build file")} rows={5} spellCheck={false} />
					<div className="start-row">
						<button className="primary" disabled={!input.trim() || opening} onClick={() => void importText(input)}>
							{t("Import")}
						</button>
						<button className="quiet" onClick={() => fileRef.current?.click()}>
							{t("Choose file …")}
						</button>
						<input ref={fileRef} type="file" accept=".xml,.txt,text/xml,text/plain" hidden onChange={(event) => void onFile(event.target.files?.[0])} />
					</div>
				</section>

				{presets.length > 0 && (
					<section className="start-library">
						<h2>{t("Ready-made builds")}</h2>
						<p className="hint">{t("Finished builds that come with this site. Opening one makes your own copy; the original stays as it is.")}</p>
						<ul className="build-list">
							{presets.map((preset) => (
								<li key={preset.id}>
									<button className="build-open preset" disabled={opening} onClick={() => void startBuild({ preset: preset.id }).catch(() => undefined)}>
										<b>{preset.name}</b>
										<span>{preset.summary}</span>
										<time>{[preset.ascendancy ?? preset.className, preset.level ? `${t("Level")} ${preset.level}` : "", preset.gear ? t("{0} gear", preset.gear) : ""].filter(Boolean).join(" · ")}</time>
									</button>
								</li>
							))}
						</ul>
					</section>
				)}

				<section className="start-library">
					<h2>{t("My builds")}</h2>
					{builds.length === 0 ? (
						<p className="hint">{t("No saved builds yet. Everything you work on is saved in this browser automatically.")}</p>
					) : (
						<ul className="build-list">
							{builds.map((build) => (
								<li key={build.key}>
									<button className="build-open" onClick={() => void openSaved(build.key)}>
										<b>{build.name || t("Unnamed")}</b>
										<span>
											{build.ascendClassName && build.ascendClassName !== "None" ? build.ascendClassName : build.className} · {t("Level")} {build.level}
											{build.mainSkill ? ` · ${build.mainSkill}` : ""}
										</span>
										<time>{timeAgo(build.updated, LOCALE)}</time>
									</button>
									<button
										className="link danger"
										onClick={() => {
											if (confirm(t("Delete \"{0}\" for good?", build.name || t("Unnamed")))) void library.remove(build.key).then(refresh);
										}}
										aria-label={t("Delete")}
									>
										{t("Delete")}
									</button>
								</li>
							))}
						</ul>
					)}
				</section>
			</div>
			<footer className="start-foot">
				<span>{info ? t("Path of Building {0} calculation engine", info.pobVersion) : ""}</span>
				{update && (
					<span className={update.state === "held" ? "bad" : ""} title={update.message}>
						{update.state === "held"
							? t("A newer version{0} is held back: {1}", update.candidateVersion ? ` (${update.candidateVersion})` : "", update.message)
							: update.state === "updating"
								? t("Updating to {0} …", update.candidateVersion ?? "")
								: t("Checked for updates {0}", timeAgo(Date.parse(update.checked), LOCALE))}
					</span>
				)}
			</footer>
		</main>
	);
}
