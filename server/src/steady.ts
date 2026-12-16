/** A saved build with its notes at passives in a fixed order; the original writes them in a random one.
 *  Compare two builds with this, never as they are. */
export function steady(xml: string): string {
	const note = /<Note nodeId=[\s\S]*?<\/Note>/g;
	const sorted = [...(xml.match(note) ?? [])].sort();
	return xml.replace(note, () => sorted.shift()!);
}
