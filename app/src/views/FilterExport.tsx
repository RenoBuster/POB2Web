import { useState } from "react";
import { useApp } from "../store";
import { api, type FilterLook, type FilterMark, type ItemFilter } from "../api";
import { t } from "../i18n";
import { copyText, saveFile } from "../format";

const FOLDER = "Documents\\My Games\\Path of Exile 2";

// The levels of NeverSink's filter, by the names people know them by.
const STRICTNESS = ["Soft", "Regular", "Semi-Strict", "Strict", "Very Strict", "Uber Strict", "Uber+ Strict"];
const OWN = "own";

const rgba = ([red, green, blue, alpha = 255]: number[]) => `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;

function remembered(key: string, fallback: string): string {
	return localStorage.getItem(`pob2.filter.${key}`) ?? fallback;
}

/** Turns the build into an item filter for Path of Exile 2. */
export function FilterExport() {
	const sessionId = useApp((state) => state.sessionId);
	const notify = useApp((state) => state.notify);
	const buildName = useApp((state) => state.summary?.name);
	const [name, setName] = useState<string | undefined>();
	const [base, setBase] = useState(() => remembered("base", "2"));
	const [own, setOwn] = useState(() => remembered("own", ""));
	const [others, setOthers] = useState(() => remembered("others", "hide"));
	const [filter, setFilter] = useState<ItemFilter | undefined>();
	const [busy, setBusy] = useState(false);
	const [copied, setCopied] = useState(false);

	// What was made belongs to the choices it was made with.
	const choose = (key: string, value: string, set: (value: string) => void) => {
		localStorage.setItem(`pob2.filter.${key}`, value);
		set(value);
		setFilter(undefined);
	};

	const make = async () => {
		if (!sessionId) return;
		setBusy(true);
		await api
			.filter(sessionId, { name: name?.trim() || buildName || undefined, strictness: base === OWN ? 2 : Number(base), others, own: base === OWN ? own : undefined })
			.then(setFilter)
			.catch((error: Error) => notify(error.message, "error"));
		setBusy(false);
	};

	const copy = async () => {
		if (!filter) return;
		await copyText(filter.file);
		setCopied(true);
		setTimeout(() => setCopied(false), 1800);
	};

	const sections = new Map<string, FilterMark[]>();
	for (const mark of filter?.marks ?? []) sections.set(mark.section, [...(sections.get(mark.section) ?? []), mark]);

	const label = (look: FilterLook, text: string) => {
		const style = filter!.looks[look];
		return (
			<span className="drop" style={{ borderColor: rgba(style.border), background: rgba(style.background), fontSize: 9 + style.size / 10 }}>
				{text}
			</span>
		);
	};

	return (
		<section className="guide item-filter">
			<h2>{t("Item filter for this build")}</h2>
			<p className="hint">{t("Marks what this build needs when it drops: its bases at every stage, high-tier rares of its kind, and its uniques, runes, jewels and lineage supports. Currency and everything else of value is left to the filter underneath.")}</p>
			<div className="guide-fields">
				<label>
					{t("Name")}
					<input value={name ?? buildName ?? ""} maxLength={80} onChange={(event) => { setName(event.target.value); setFilter(undefined); }} />
				</label>
				<label>
					{t("On top of")}
					<select value={base} onChange={(event) => choose("base", event.target.value, setBase)}>
						{STRICTNESS.map((text, index) => (
							<option key={text} value={index}>
								{t("NeverSink, {0}", text)}
							</option>
						))}
						<option value={OWN}>{t("My own filter")}</option>
					</select>
				</label>
				{base === OWN && (
					<label>
						{t("File name of your filter")}
						<input value={own} maxLength={120} placeholder="My filter.filter" onChange={(event) => choose("own", event.target.value, setOwn)} />
					</label>
				)}
				<label>
					{t("Gear for other builds, before maps")}
					<select value={others} onChange={(event) => choose("others", event.target.value, setOthers)}>
						<option value="hide">{t("Hide normal and magic")}</option>
						<option value="small">{t("Small")}</option>
						<option value="show">{t("As usual")}</option>
					</select>
				</label>
			</div>
			{base === OWN && <p className="hint">{t("Your filter has to lie in the same folder. One that you follow on the website is not a file there; download it first.")}</p>}
			<div className="start-row">
				<button className={filter ? "" : "primary"} disabled={busy || !sessionId || (base === OWN && !own.trim())} onClick={() => void make()}>
					{busy ? t("Making the filter …") : filter ? t("Make it again") : t("Make the filter")}
				</button>
				{filter && (
					<>
						<button className="primary" onClick={() => saveFile(filter.fileName, filter.file)}>
							{t("Download {0}", filter.fileName)}
						</button>
						<button onClick={() => void copy()}>{copied ? t("Copied") : t("Copy text")}</button>
					</>
				)}
			</div>
			{filter && (
				<>
					{filter.notes.map((text) => (
						<p key={text} className="hint">
							{text}
						</p>
					))}
					<ol className="guide-how">
						<li>
							{t("Put the file into this folder:")} <code>{FOLDER}</code>
						</li>
						<li>{t("In the game, open the options, find Item Filter and choose it. After a change, reload it there.")}</li>
						{filter.base.kind === "neversink" && <li>{t("On a console, create a filter on pathofexile.com under My Account, Item Filters, and paste the copied text. Then choose it in the game.")}</li>}
					</ol>
					<details>
						<summary>{t("What it looks out for")}</summary>
						<table className="guide-steps">
							<tbody>
								{[...sections].map(([section, marks]) => (
									<tr key={section}>
										<th>{section}</th>
										<td>
											{marks.map((mark, index) => (
												<div key={index} className="drop-line">
													{label(mark.look, mark.text)}
													{mark.detail && <span className="sub">{mark.detail}</span>}
												</div>
											))}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</details>
					{filter.base.kind === "neversink" && (
						<p className="hint">
							{t("Underneath: NeverSink's filter {0}, MIT licence.", filter.base.version)}{" "}
							<a href="https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2" target="_blank" rel="noreferrer">
								{t("Its project page")}
							</a>
						</p>
					)}
				</>
			)}
		</section>
	);
}
