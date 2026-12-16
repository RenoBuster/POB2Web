import { useMemo, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { Coded, stripCodes } from "../format";
import { useEngine } from "../hooks";
import type { BreakdownData, CalcCell, CalcsData } from "../types";

/** Every number the engine computed, grouped as in the desktop app, with the path to each value. */
export function CalcsView() {
	const call = useApp((state) => state.call);
	const { data } = useEngine<CalcsData>("calcs.sections");
	const [filter, setFilter] = useState("");
	const [open, setOpen] = useState<{ cell: CalcCell; label: string; data?: BreakdownData } | undefined>();

	const sections = useMemo(() => {
		const query = filter.trim().toLowerCase();
		const list = (data?.sections ?? []).filter((section) => section.id !== "SkillSelect");
		if (!query) return list;
		return list
			.map((section) => ({
				...section,
				subSections: section.subSections
					.map((sub) => ({ ...sub, rows: sub.label.toLowerCase().includes(query) ? sub.rows : sub.rows.filter((row) => stripCodes(row.label ?? "").toLowerCase().includes(query)) }))
					.filter((sub) => sub.rows.length > 0),
			}))
			.filter((section) => section.subSections.length > 0);
	}, [data, filter]);

	async function show(cell: CalcCell, label: string) {
		setOpen({ cell, label });
		const reply = await call<BreakdownData>("calcs.breakdown", { ref: cell.ref }, { quiet: true }).catch(() => undefined);
		setOpen((current) => (current?.cell === cell ? { cell, label, data: reply ?? { parts: [] } } : current));
	}

	return (
		<div className={open ? "pane calcs with-drawer" : "pane calcs"}>
			<div className="calcs-main">
				<div className="list-head wide">
					<div>
						<h2>{t("Calcs")}</h2>
						<p className="hint">
							{data?.skillName ? t("All values for {0}. Click a number to see how it is made up.", data.skillName) : t("Click a number to see how it is made up.")}
						</p>
					</div>
					<div className="start-row">
						<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Search values, e.g. \"crit\"")} spellCheck={false} />
						{data?.hasMinion && (
							<label className="check">
								<input type="checkbox" checked={data.showMinion} onChange={(event) => void call("calcs.setMinion", { show: event.target.checked })} />
								{t("Show minion")}
							</label>
						)}
					</div>
				</div>
				<div className="calcs-grid">
					{sections.map((section) => (
						<section key={section.id} className="calc-section">
							{section.subSections.map((sub, subIndex) => (
								<div key={subIndex}>
									<h3>
										{sub.label}
										{sub.extra && (
											<span className="extra">
												<Coded text={sub.extra} />
											</span>
										)}
									</h3>
									<dl>
										{sub.rows.map((row, rowIndex) => (
											<div key={rowIndex}>
												<dt>
													<Coded text={row.label} />
												</dt>
												<dd>
													{row.cells.map((cell, cellIndex) =>
														cell.hasBreakdown ? (
															<button key={cellIndex} className={open?.cell.ref.join() === cell.ref.join() ? "cell on" : "cell"} onClick={() => void show(cell, stripCodes(row.label ?? sub.label))}>
																<Coded text={cell.text || "–"} />
															</button>
														) : (
															<span key={cellIndex} className="cell plain">
																<Coded text={cell.text} />
															</span>
														),
													)}
												</dd>
											</div>
										))}
									</dl>
								</div>
							))}
						</section>
					))}
				</div>
			</div>
			{open && (
				<aside className="drawer">
					<div className="detail-head">
						<h2>{open.label}</h2>
						<button className="quiet" onClick={() => setOpen(undefined)}>
							{t("Close")}
						</button>
					</div>
					{!open.data && <p className="hint">{t("Calculating …")}</p>}
					{open.data?.parts.length === 0 && <p className="hint">{t("There is no further breakdown for this value.")}</p>}
					{open.data?.parts.map((part, index) =>
						part.type === "text" ? (
							<pre key={index} className="steps">
								{part.lines.map((line, lineIndex) => (
									<div key={lineIndex}>
										<Coded text={line} />
									</div>
								))}
							</pre>
						) : (
							<div key={index} className="stack tight">
								{part.label && <div className="eyebrow group">{part.label}</div>}
								<table className="grid small">
									<thead>
										<tr>
											{part.columns.map((column) => (
												<th key={column.key} className={column.right ? "num" : ""}>
													{column.label}
												</th>
											))}
										</tr>
									</thead>
									<tbody>
										{part.rows.map((row, rowIndex) => (
											<tr key={rowIndex}>
												{row.map((value, cellIndex) => (
													<td key={cellIndex} className={part.columns[cellIndex]?.right ? "num" : ""}>
														<Coded text={value} />
													</td>
												))}
											</tr>
										))}
									</tbody>
								</table>
								{part.footer && <p className="legend">{part.footer}</p>}
							</div>
						),
					)}
				</aside>
			)}
		</div>
	);
}
