// The pictures of the passives for the page. Up to version 0.26.0 the tree came with one image for all of them.
// Since 0.27.0 they are layers of textures (DDS, packed with zstd), in several sizes. Only the layers that the
// passives use are taken out, in the size the page needs, and joined to one file. The page unpacks them
// (app/src/tree/textures.ts).
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { zstdDecompress } from "node:zlib";
import { config } from "./config.js";

const unpack = promisify(zstdDecompress);

export interface IconEntry {
	format: 1 | 7;
	w: number;
	h: number;
	offset: number;
	/** The part that holds the picture (left, top, width, height), if it does not fill the layer. */
	part?: [number, number, number, number];
}

/** The number of a layer, counted from 1, or the corners of the picture in it and then that number. */
type Layer = number | [left: number, top: number, right: number, bottom: number, layer: number];

export interface IconPack {
	icons: Record<string, IconEntry>;
	data: Buffer;
	hash: string;
}

/** Passives are drawn about this large at most, in pixels. */
const LARGEST = 88;
const HEADER = 148;

/** `textures`: for every file which layer holds which picture. */
export async function packIcons(version: string, textures: Record<string, Record<string, Layer>>, wanted: Set<string>): Promise<IconPack> {
	const icons: Record<string, IconEntry> = {};
	const parts: Buffer[] = [];
	let offset = 0;
	for (const [file, layers] of Object.entries(textures)) {
		const names = Object.keys(layers).filter((name) => wanted.has(name) && !icons[name]);
		if (!names.length || !/^[\w-]+\.dds\.zst$/.test(file)) continue;
		const texture = await unpack(await readFile(join(config.repoRoot, "src", "TreeData", version, file)));
		const number = (at: number) => texture.readUInt32LE(at);
		if (texture.toString("latin1", 0, 4) !== "DDS " || texture.toString("latin1", 84, 88) !== "DX10") continue;
		const kind = number(128);
		const format = kind === 71 || kind === 72 ? 1 : kind === 98 || kind === 99 ? 7 : undefined;
		if (!format) continue;
		// Every layer holds the picture in all its sizes, the largest first.
		const sizes: { w: number; h: number; start: number; length: number }[] = [];
		let layer = 0;
		for (let level = 0; level < Math.max(number(28), 1); level++) {
			const [w, h] = [Math.max(number(16) >> level, 1), Math.max(number(12) >> level, 1)];
			const length = Math.ceil(w / 4) * Math.ceil(h / 4) * (format === 7 ? 16 : 8);
			sizes.push({ w, h, start: layer, length });
			layer += length;
		}
		const size = sizes.find((entry) => entry.w <= LARGEST) ?? sizes[sizes.length - 1]!;
		for (const name of names) {
			const place = layers[name]!;
			const start = HEADER + ((Array.isArray(place) ? place[4] : place) - 1) * layer + size.start;
			if (!(start >= HEADER && start + size.length <= texture.length)) continue;
			icons[name] = { format, w: size.w, h: size.h, offset };
			if (Array.isArray(place)) {
				const scale = size.w / number(16);
				const [left, top] = [Math.round(place[0] * scale), Math.round(place[1] * scale)];
				icons[name].part = [left, top, Math.round((place[2] + 1) * scale) - left, Math.round((place[3] + 1) * scale) - top];
			}
			parts.push(Buffer.from(texture.subarray(start, start + size.length)));
			offset += size.length;
		}
	}
	const data = Buffer.concat(parts);
	return { icons, data, hash: createHash("sha256").update(data).digest("hex").slice(0, 12) };
}

/** The static tree as the page gets it: with the place of every picture instead of the raw list of layers. */
export async function withIcons(version: string, tree: any): Promise<{ tree: any; pack?: IconPack }> {
	const { textures, ...rest } = tree;
	if (!textures || Array.isArray(textures) || !Object.keys(textures).length) return { tree: rest };
	const wanted = new Set<string>();
	for (const node of tree.nodes) {
		if (node.type === "OnlyImage") continue;
		if (node.icon) wanted.add(node.icon);
		for (const option of node.options ?? []) if (option.icon) wanted.add(option.icon);
	}
	const pack = await packIcons(version, textures, wanted);
	return { tree: { ...rest, icons: pack.icons, iconFile: `/api/tree/${version}/icons?${pack.hash}` }, pack };
}
