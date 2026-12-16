import { useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { useEngine } from "../hooks";

interface SetInfo {
	id: number;
	title: string;
	/** The stretch of levels its name stands for, e.g. "Level 14-42". */
	from?: number;
	to?: number;
}
type Kind = "tree" | "skills" | "items";
type Sets = Record<Kind, { active: number; sets: SetInfo[] }>;

/**
 * Switch between the passive trees, skill sets or item sets of a build. Sets named after levels
 * become the stages of the in-game guide.
 */
export function SetBar({ kind, compact }: { kind: Kind; compact?: boolean }) {
	const call = useApp((state) => state.call);
	const { data } = useEngine<Sets>("sets.get");
	const [naming, setNaming] = useState<{ what: "copy" | "add" | "rename"; title: string } | undefined>();
	const mine = data?.[kind];
	if (!mine) return null;
	const active = mine.sets.find((set) => set.id === mine.active);
	const several = mine.sets.length > 1;
	if (compact && !several && !naming) return null;

	const save = async () => {
		if (!naming?.title.trim()) return;
		const { what, title } = naming;
		setNaming(undefined);
		await call(`sets.${what}`, { kind, title }).catch(() => undefined);
	};

	if (naming) {
		return (
			<form
				className="set-bar naming"
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				<input autoFocus value={naming.title} maxLength={100} placeholder={t("Level 1-30")} aria-label={t("Name")} onChange={(event) => setNaming({ ...naming, title: event.target.value })} onKeyDown={(event) => event.key === "Escape" && setNaming(undefined)} />
				<button type="submit" className="primary" disabled={!naming.title.trim()}>
					{naming.what === "rename" ? t("Rename") : t("Add")}
				</button>
				<button type="button" className="quiet" onClick={() => setNaming(undefined)}>
					{t("Cancel")}
				</button>
				<p className="sub">{t("Name it after levels, such as “Level 14-42”, and it becomes that stage of the in-game guide.")}</p>
			</form>
		);
	}
	return (
		<div className="set-bar">
			{several && (
				<select value={mine.active} aria-label={t("Set")} onChange={(event) => void call("sets.use", { kind, id: Number(event.target.value) })}>
					{mine.sets.map((set) => (
						<option key={set.id} value={set.id}>
							{set.title}
						</option>
					))}
				</select>
			)}
			{!compact && (
				<span className="set-actions">
					<button className="link" onClick={() => setNaming({ what: "copy", title: "" })}>
						{several ? t("Copy") : t("Add a stage")}
					</button>
					{several && (
						<>
							<button className="link" onClick={() => setNaming({ what: "add", title: "" })}>
								{t("New")}
							</button>
							<button className="link" onClick={() => setNaming({ what: "rename", title: active?.title ?? "" })}>
								{t("Rename")}
							</button>
							<button className="link danger" onClick={() => void call("sets.remove", { kind, id: mine.active }).catch(() => undefined)}>
								{t("Delete")}
							</button>
						</>
					)}
				</span>
			)}
		</div>
	);
}
