import { useEffect, useState } from "react";
import { useApp, type Tab } from "../store";
import { t } from "../i18n";
import { Sheet } from "./Sheet";
import { TreeView } from "./TreeView";
import { SkillsView } from "./SkillsView";
import { ItemsView } from "./ItemsView";
import { ConfigView } from "./ConfigView";
import { CalcsView } from "./CalcsView";
import { NotesView } from "./NotesView";
import { ShareDialog } from "./ShareDialog";
import { Advisor } from "../advisor/Advisor";

const TABS: { id: Tab; label: string }[] = [
	{ id: "tree", label: "Tree" },
	{ id: "skills", label: "Skills" },
	{ id: "items", label: "Items" },
	{ id: "config", label: "Config" },
	{ id: "calcs", label: "Calcs" },
	{ id: "notes", label: "Notes" },
];

export function Workspace() {
	const variant = useApp((state) => state.info?.variant);
	const summary = useApp((state) => state.summary)!;
	const info = useApp((state) => state.info);
	const tab = useApp((state) => state.tab);
	const setTab = useApp((state) => state.setTab);
	const call = useApp((state) => state.call);
	const step = useApp((state) => state.step);
	const canUndo = useApp((state) => state.canUndo);
	const canRedo = useApp((state) => state.canRedo);
	const closeBuild = useApp((state) => state.closeBuild);
	const advisorOpen = useApp((state) => state.advisorOpen);
	const toggleAdvisor = useApp((state) => state.toggleAdvisor);
	const pending = useApp((state) => state.pending);
	const [name, setName] = useState(summary.name);
	const [level, setLevel] = useState(String(summary.level));
	const [sharing, setSharing] = useState(false);

	useEffect(() => setName(summary.name), [summary.name]);
	useEffect(() => setLevel(String(summary.level)), [summary.level]);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			const target = event.target as HTMLElement;
			if (target.closest("input, textarea, select, [contenteditable]")) return;
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
				event.preventDefault();
				void step(event.shiftKey ? "redo" : "undo");
			} else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
				event.preventDefault();
				void step("redo");
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [step]);

	const classes = info?.classes ?? [];
	const currentClass = classes.find((entry) => entry.id === summary.classId);

	async function changeClass(classId: number) {
		const reply = await call<{ needsConfirm?: boolean }>("build.setClass", { classId }).catch(() => undefined);
		if (reply?.needsConfirm) {
			const target = classes.find((entry) => entry.id === classId)?.name ?? "";
			if (confirm(t("Changing class to {0} will reset your passive tree. Continue?", target))) {
				await call("build.setClass", { classId, force: true }).catch(() => undefined);
			}
		}
	}

	function commitLevel() {
		const value = Math.round(Number(level));
		if (!Number.isFinite(value) || value < 1 || value > 100) {
			setLevel(String(summary.level));
			return;
		}
		if (value !== summary.level) void call("build.setLevel", { level: value });
	}

	return (
		<div className={advisorOpen ? "work with-advisor" : "work"}>
			<header className="bar">
				<button className="quiet" onClick={closeBuild} title={t("Back to all builds")}>
					← {t("All builds")}
				</button>
				<input
					className="bar-name"
					value={name}
					onChange={(event) => setName(event.target.value)}
					onBlur={() => name !== summary.name && void call("build.setName", { name }).then(() => useApp.setState({ summary: { ...useApp.getState().summary!, name } }))}
					onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
					aria-label={t("Build name")}
					spellCheck={false}
				/>
				<div className="bar-identity">
					<select value={summary.classId} onChange={(event) => void changeClass(Number(event.target.value))} aria-label={t("Class")}>
						{classes.map((entry) => (
							<option key={entry.id} value={entry.id}>
								{entry.name}
							</option>
						))}
					</select>
					<select value={summary.ascendClassId} onChange={(event) => void call("build.setAscendancy", { ascendClassId: Number(event.target.value) })} aria-label={t("Ascendancy")}>
						<option value={0}>{t("No ascendancy")}</option>
						{currentClass?.ascendancies.map((ascendancy) => (
							<option key={ascendancy.id} value={ascendancy.id}>
								{ascendancy.name}
							</option>
						))}
					</select>
					<label className="bar-level" title={summary.levelAuto ? t("The level follows the number of allocated passives.") : undefined}>
						{t("Level")}
						<input value={level} onChange={(event) => setLevel(event.target.value)} onBlur={commitLevel} onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()} inputMode="numeric" />
					</label>
					<button className={summary.levelAuto ? "quiet on" : "quiet"} onClick={() => void call("build.setLevel", summary.levelAuto ? { level: summary.level } : { auto: true })} title={t("Derive the level from the allocated passives")}>
						{t("auto")}
					</button>
				</div>
				<div className="bar-actions">
					<span className={pending > 0 ? "pulse on" : "pulse"} aria-hidden />
					{variant && (
						<span className="variant-tag" title={`${variant.title}. ${variant.about}`}>
							{t("Preview data")}
						</span>
					)}
					<button className="quiet" disabled={!canUndo} onClick={() => void step("undo")} title="Ctrl+Z">
						{t("Undo")}
					</button>
					<button className="quiet" disabled={!canRedo} onClick={() => void step("redo")} title="Ctrl+Y">
						{t("Redo")}
					</button>
					<button className="quiet" onClick={() => setSharing(true)}>
						{t("Share")}
					</button>
					<button className={advisorOpen ? "quiet on" : "quiet"} onClick={() => toggleAdvisor()} aria-pressed={advisorOpen}>
						{t("AI Assistant")}
					</button>
				</div>
			</header>

			<Sheet />

			<div className="stage">
				<nav className="tabs" role="tablist">
					{TABS.map((entry) => (
						<button key={entry.id} role="tab" aria-selected={tab === entry.id} className={tab === entry.id ? "on" : ""} onClick={() => setTab(entry.id)}>
							{t(entry.label)}
						</button>
					))}
				</nav>
				<div className="stage-body">
					{/* The tree stays mounted so its view position survives a look at another tab. */}
					<div className={tab === "tree" ? "pane" : "pane hidden"}>
						<TreeView />
					</div>
					{tab === "skills" && <SkillsView />}
					{tab === "items" && <ItemsView />}
					{tab === "config" && <ConfigView />}
					{tab === "calcs" && <CalcsView />}
					{tab === "notes" && <NotesView />}
				</div>
			</div>

			{advisorOpen && <Advisor />}
			{sharing && <ShareDialog onClose={() => setSharing(false)} />}
		</div>
	);
}
