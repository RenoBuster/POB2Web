import type { ReactNode } from "react";

// Path of Building marks colours inside its texts: ^7 (a palette digit) or ^xRRGGBB.
const PALETTE: Record<string, string | undefined> = {
	"0": "#7d766b",
	"1": "#e0513a",
	"2": "#5fbf6a",
	"3": "#6f8fe8",
	"4": "#d9c35a",
	"5": "#b07ad9",
	"6": "#59c4c4",
	"7": undefined, // the normal text colour
	"8": "#9c9385",
	"9": "#6d665c",
};

const CODE = /\^(?:x([0-9A-Fa-f]{6})|(\d))/g;

export function stripCodes(text: string): string {
	return text.replace(CODE, "");
}

/** Render a text with Path of Building colour codes. */
export function Coded({ text, className }: { text: string | undefined; className?: string }) {
	if (!text) return null;
	const parts: ReactNode[] = [];
	let colour: string | undefined;
	let last = 0;
	let key = 0;
	const push = (chunk: string) => {
		if (!chunk) return;
		parts.push(
			colour ? (
				<span key={key++} style={{ color: colour }}>
					{chunk}
				</span>
			) : (
				chunk
			),
		);
	};
	for (const match of text.matchAll(CODE)) {
		push(text.slice(last, match.index));
		colour = match[1] ? `#${match[1]}` : PALETTE[match[2] ?? "7"];
		last = match.index + match[0].length;
	}
	push(text.slice(last));
	return <span className={className}>{parts}</span>;
}

export function formatNumber(value: number, digits = 0): string {
	return value.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

/** 189463 -> "189k", 1234567 -> "1.23M". For places where space is tight. */
export function compactNumber(value: number): string {
	const abs = Math.abs(value);
	if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
	if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
	if (abs >= 1e4) return `${Math.round(value / 1e3)}k`;
	if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}k`;
	return String(Math.round(value));
}

export function timeAgo(timestamp: number, lang: string): string {
	const seconds = Math.round((timestamp - Date.now()) / 1000);
	const formatter = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
	const steps: [number, Intl.RelativeTimeFormatUnit][] = [
		[60, "second"],
		[60, "minute"],
		[24, "hour"],
		[30, "day"],
		[12, "month"],
	];
	let value = seconds;
	for (const [size, unit] of steps) {
		if (Math.abs(value) < size) return formatter.format(Math.round(value), unit);
		value /= size;
	}
	return formatter.format(Math.round(value), "year");
}

/** Copy text to the clipboard. Also works on pages that are not served over https. */
export async function copyText(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// fall through to the older way
	}
	const area = document.createElement("textarea");
	area.value = text;
	area.style.position = "fixed";
	area.style.opacity = "0";
	document.body.appendChild(area);
	area.select();
	let done = false;
	try {
		done = document.execCommand("copy");
	} catch {
		done = false;
	}
	area.remove();
	return done;
}

/** Hands a text to the browser as a download. */
export function saveFile(name: string, text: string): void {
	// A type of its own, so that the browser does not add ".txt" or ".json" to the name.
	const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
}
