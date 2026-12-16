import type { ReactNode } from "react";

// A small renderer for the assistant's answers: paragraphs, headings, lists, bold, italics and
// inline code. Everything is rendered as text nodes, so nothing a model writes can become markup.

function inline(text: string, keyBase: string): ReactNode[] {
	const parts: ReactNode[] = [];
	const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
	let last = 0;
	let index = 0;
	for (const match of text.matchAll(pattern)) {
		if (match.index > last) parts.push(text.slice(last, match.index));
		const token = match[0];
		const key = `${keyBase}-${index++}`;
		if (token.startsWith("**")) parts.push(<strong key={key}>{token.slice(2, -2)}</strong>);
		else if (token.startsWith("`")) parts.push(<code key={key}>{token.slice(1, -1)}</code>);
		else parts.push(<em key={key}>{token.slice(1, -1)}</em>);
		last = match.index + token.length;
	}
	if (last < text.length) parts.push(text.slice(last));
	return parts;
}

export function Markdown({ text }: { text: string }) {
	const blocks: ReactNode[] = [];
	const lines = text.replace(/\r/g, "").split("\n");
	let paragraph: string[] = [];
	let list: { ordered: boolean; items: string[] } | undefined;
	let key = 0;

	const flushParagraph = () => {
		if (paragraph.length) blocks.push(<p key={key++}>{inline(paragraph.join(" "), `p${key}`)}</p>);
		paragraph = [];
	};
	const flushList = () => {
		if (!list) return;
		const items = list.items.map((item, index) => <li key={index}>{inline(item, `l${key}-${index}`)}</li>);
		blocks.push(list.ordered ? <ol key={key++}>{items}</ol> : <ul key={key++}>{items}</ul>);
		list = undefined;
	};

	for (const line of lines) {
		const heading = line.match(/^(#{1,4})\s+(.*)$/);
		const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
		const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
		if (heading) {
			flushParagraph();
			flushList();
			blocks.push(<h4 key={key++}>{inline(heading[2] ?? "", `h${key}`)}</h4>);
		} else if (bullet || numbered) {
			flushParagraph();
			const ordered = Boolean(numbered);
			if (list && list.ordered !== ordered) flushList();
			list ??= { ordered, items: [] };
			list.items.push((bullet?.[1] ?? numbered?.[1]) as string);
		} else if (!line.trim()) {
			flushParagraph();
			flushList();
		} else if (list && /^\s{2,}\S/.test(line)) {
			list.items[list.items.length - 1] += ` ${line.trim()}`;
		} else {
			flushList();
			paragraph.push(line.trim());
		}
	}
	flushParagraph();
	flushList();
	return <div className="md">{blocks}</div>;
}
