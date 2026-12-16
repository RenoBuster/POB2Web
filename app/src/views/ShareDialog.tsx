import { useEffect, useState } from "react";
import { useApp } from "../store";
import { api } from "../api";
import { t } from "../i18n";
import { useDismiss } from "../hooks";
import { copyText } from "../format";
import { GuideExport } from "./GuideExport";
import { FilterExport } from "./FilterExport";
import { HighlightExport } from "./HighlightExport";

/** Hand the build to someone else or to the desktop app. */
export function ShareDialog({ onClose }: { onClose: () => void }) {
	const sessionId = useApp((state) => state.sessionId);
	const notify = useApp((state) => state.notify);
	const [build, setBuild] = useState<{ xml: string; code: string; name: string } | undefined>();
	const [copied, setCopied] = useState(false);
	const ref = useDismiss<HTMLDivElement>(onClose);

	useEffect(() => {
		if (!sessionId) return;
		api.exportBuild(sessionId)
			.then(setBuild)
			.catch((error: Error) => notify(error.message, "error"));
	}, [sessionId, notify]);

	const copy = async () => {
		if (!build) return;
		await copyText(build.code);
		setCopied(true);
		setTimeout(() => setCopied(false), 1800);
	};

	const download = () => {
		if (!build) return;
		const url = URL.createObjectURL(new Blob([build.xml], { type: "text/xml" }));
		const link = document.createElement("a");
		link.href = url;
		link.download = `${(build.name || "build").replace(/[^\w .-]+/g, "_")}.xml`;
		link.click();
		URL.revokeObjectURL(url);
	};

	return (
		<div className="veil">
			<div className="dialog share" ref={ref} role="dialog" aria-label={t("Share")}>
				<div className="detail-head">
					<h2>{t("Share build")}</h2>
					<button className="quiet" onClick={onClose}>
						{t("Close")}
					</button>
				</div>
				<p className="hint">{t("The code contains the whole build. It can be imported here, in Path of Building on the desktop (Import/Export Build → Import from code) and on pobb.in.")}</p>
				<textarea rows={6} readOnly value={build?.code ?? t("Loading …")} onFocus={(event) => event.target.select()} />
				<div className="start-row">
					<button className="primary" disabled={!build} onClick={() => void copy()}>
						{copied ? t("Copied") : t("Copy code")}
					</button>
					<button disabled={!build} onClick={download}>
						{t("Download as file")}
					</button>
				</div>
				<GuideExport />
				<FilterExport />
				<HighlightExport />
			</div>
		</div>
	);
}
