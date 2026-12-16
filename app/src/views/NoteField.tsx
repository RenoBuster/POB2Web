import { useEffect, useState } from "react";
import { t } from "../i18n";

/** A note at a gem, an item slot or a passive. The game shows it there, see the in-game guide. */
export function NoteField({ note, onSave, open, onClose }: { note?: string; onSave: (text: string) => void; open?: boolean; onClose?: () => void }) {
	const [editing, setEditing] = useState(Boolean(open));
	const [text, setText] = useState(note ?? "");
	useEffect(() => setText(note ?? ""), [note]);
	const close = () => {
		setEditing(false);
		setText(note ?? "");
		onClose?.();
	};

	if (!editing) {
		return (
			<div className="note">
				{note && <p>{note}</p>}
				<button className="link" onClick={() => setEditing(true)}>
					{note ? t("Edit note") : t("Add note")}
				</button>
			</div>
		);
	}
	return (
		<div className="note editing">
			<textarea
				autoFocus
				rows={4}
				maxLength={1500}
				value={text}
				placeholder={t("What to do here, and when. Shown in the game at this place.")}
				onChange={(event) => setText(event.target.value)}
				onKeyDown={(event) => event.key === "Escape" && close()}
			/>
			<div className="start-row">
				<button
					className="primary"
					onClick={() => {
						setEditing(false);
						if (text.trim() !== (note ?? "").trim()) onSave(text);
						onClose?.();
					}}
				>
					{t("Save note")}
				</button>
				<button className="quiet" onClick={close}>
					{t("Cancel")}
				</button>
			</div>
		</div>
	);
}
