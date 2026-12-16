import { useEffect } from "react";
import { useApp } from "./store";
import { Start } from "./views/Start";
import { Workspace } from "./views/Workspace";
import { t } from "./i18n";

export function App() {
	const boot = useApp((state) => state.boot);
	const summary = useApp((state) => state.summary);
	const opening = useApp((state) => state.opening);
	const toasts = useApp((state) => state.toasts);
	const dismiss = useApp((state) => state.dismiss);

	useEffect(() => {
		void boot();
	}, [boot]);

	return (
		<>
			{summary ? <Workspace /> : <Start />}
			{opening && !summary && <div className="veil">{t("Loading build …")}</div>}
			<div className="toasts" role="status" aria-live="polite">
				{toasts.map((toast) => (
					<div key={toast.id} className={`toast ${toast.kind}`}>
						<span>{toast.text}</span>
						{toast.action && (
							<button
								className="link"
								onClick={() => {
									toast.action!.run();
									dismiss(toast.id);
								}}
							>
								{toast.action.label}
							</button>
						)}
						<button className="link close" onClick={() => dismiss(toast.id)} aria-label={t("Close")}>
							×
						</button>
					</div>
				))}
			</div>
		</>
	);
}
