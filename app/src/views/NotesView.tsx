import { useEffect, useRef, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { useEngine } from "../hooks";
import { stripCodes } from "../format";

export function NotesView() {
	const call = useApp((state) => state.call);
	const { data } = useEngine<{ text: string }>("build.notes.get");
	const [text, setText] = useState("");
	const saved = useRef("");

	useEffect(() => {
		if (data && data.text !== saved.current) {
			saved.current = data.text;
			setText(stripCodes(data.text));
		}
	}, [data]);

	const save = () => {
		if (text === saved.current) return;
		saved.current = text;
		void call("build.notes.set", { text });
	};

	return (
		<div className="pane scroll">
			<div className="list-head wide">
				<div>
					<h2>{t("Notes")}</h2>
					<p className="hint">{t("Thoughts on the build, goals, what is still missing. Saved and shared with the build.")}</p>
				</div>
			</div>
			<textarea className="notes" value={text} onChange={(event) => setText(event.target.value)} onBlur={save} spellCheck={false} />
		</div>
	);
}
