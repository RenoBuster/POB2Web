// The pictures of the passives. Since version 0.27.0 the original ships them as textures for graphics cards
// (BC1 and BC7). The server packs the ones a tree needs (server/src/icons.ts), and they are unpacked here:
// compressed like that they are far smaller than as PNG, and no graphics card has to support the format.
// Both formats are described in the Khronos Data Format Specification (S3TC, BPTC). The decoders are
// compared with Pillow in tests/textures.

export interface IconEntry {
	format: 1 | 7;
	w: number;
	h: number;
	offset: number;
	/** Left, top, width and height of the picture, if it does not fill the square. */
	part?: [number, number, number, number];
}

export interface Sprite {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** One block of 4 by 4 pixels, written as RGBA to `out` (64 bytes). */
export function decodeBC1(data: Uint8Array, at: number, out: Uint8ClampedArray): void {
	const first = data[at]! | (data[at + 1]! << 8);
	const second = data[at + 2]! | (data[at + 3]! << 8);
	const colours = [first, second].map((value) => {
		const [r, g, b] = [value >> 11, (value >> 5) & 63, value & 31];
		return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2), 255];
	});
	const [a, b] = colours as [number[], number[]];
	const mix = (x: number, y: number, by: number) => [0, 1, 2].map((i) => Math.floor((a[i]! * x + b[i]! * y) / by)).concat(255);
	if (first > second) colours.push(mix(2, 1, 3), mix(1, 2, 3));
	else colours.push(mix(1, 1, 2), [0, 0, 0, 0]);
	for (let pixel = 0; pixel < 16; pixel++) out.set(colours[(data[at + 4 + (pixel >> 2)]! >> ((pixel & 3) * 2)) & 3]!, pixel * 4);
}

// Per mode: subsets, partition bits, rotation bits, index selection, colour bits, alpha bits, one p-bit per
// endpoint, one per subset, index bits, bits of the second index.
const MODES = [
	[3, 4, 0, 0, 4, 0, 1, 0, 3, 0],
	[2, 6, 0, 0, 6, 0, 0, 1, 3, 0],
	[3, 6, 0, 0, 5, 0, 0, 0, 2, 0],
	[2, 6, 0, 0, 7, 0, 1, 0, 2, 0],
	[1, 0, 2, 1, 5, 6, 0, 0, 2, 3],
	[1, 0, 2, 0, 7, 8, 0, 0, 2, 2],
	[1, 0, 0, 0, 7, 7, 1, 0, 4, 0],
	[2, 6, 0, 0, 5, 5, 1, 0, 2, 0],
] as const;

const WEIGHTS: Record<number, number[]> = {
	2: [0, 21, 43, 64],
	3: [0, 9, 18, 27, 37, 46, 55, 64],
	4: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64],
};

// Which subset a pixel belongs to: one bit per pixel for two subsets, two bits for three.
// prettier-ignore
const TWO = [
	0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00, 0xfff0, 0xf000,
	0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c, 0x17e8, 0x0ff0, 0x718e, 0x399c,
	0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660,
	0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22,
];
// prettier-ignore
const THREE = [
	0xaa685050, 0x6a5a5040, 0x5a5a4200, 0x5450a0a8, 0xa5a50000, 0xa0a05050, 0x5555a0a0, 0x5a5a5050, 0xaa550000, 0xaa555500, 0xaaaa5500, 0x90909090, 0x94949494, 0xa4a4a4a4, 0xa9a59450, 0x2a0a4250,
	0xa5945040, 0x0a425054, 0xa5a5a500, 0x55a0a0a0, 0xa8a85454, 0x6a6a4040, 0xa4a45000, 0x1a1a0500, 0x0050a4a4, 0xaaa59090, 0x14696914, 0x69691400, 0xa08585a0, 0xaa821414, 0x50a4a450, 0x6a5a0200,
	0xa9a58000, 0x5090a0a8, 0xa8a09050, 0x24242424, 0x00aa5500, 0x24924924, 0x24499224, 0x50a50a50, 0x500aa550, 0xaaaa4444, 0x66660000, 0xa5a0a5a0, 0x50a050a0, 0x69286928, 0x44aaaa44, 0x66666600,
	0xaa444444, 0x54a854a8, 0x95809580, 0x96969600, 0xa85454a8, 0x80959580, 0xaa141414, 0x96960000, 0xaaaa1414, 0xa05050a0, 0xa0a5a5a0, 0x96000000, 0x40804080, 0xa9a8a9a8, 0xaaaaaa44, 0x2a4a5254,
];
// The pixel of each further subset whose index is one bit shorter.
// prettier-ignore
const ANCHOR_TWO = [15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,2,8,2,2,8,8,15,2,8,2,2,8,8,2,2,15,15,6,8,2,8,15,15,2,8,2,2,2,15,15,6,6,2,6,8,15,15,2,2,15,15,15,15,15,2,2,15];
// prettier-ignore
const ANCHOR_THREE = [
	[3,3,15,15,8,3,15,15,8,8,6,6,6,5,3,3,3,3,8,15,3,3,6,10,5,8,8,6,8,5,15,15,8,15,3,5,6,10,8,15,15,3,15,5,15,15,15,15,3,15,5,5,5,8,5,10,5,10,8,13,15,12,3,3],
	[15,8,8,3,15,15,3,8,15,15,15,15,15,15,15,8,15,8,15,3,15,8,15,8,3,15,6,10,15,15,10,8,15,3,15,10,10,8,9,10,6,15,8,15,3,6,6,8,15,3,15,15,15,15,15,15,15,15,15,15,3,15,15,8],
] as const;

export function decodeBC7(data: Uint8Array, at: number, out: Uint8ClampedArray): void {
	let mode = 0;
	while (mode < 8 && !(data[at]! & (1 << mode))) mode++;
	if (mode === 8) return void out.fill(0);
	const [subsets, partitionBits, rotationBits, selectionBits, colourBits, alphaBits, endpointP, subsetP, indexBits, secondBits] = MODES[mode]!;
	let position = mode + 1;
	const read = (count: number) => {
		let value = 0;
		for (let bit = 0; bit < count; bit++, position++) value |= ((data[at + (position >> 3)]! >> (position & 7)) & 1) << bit;
		return value;
	};
	const partition = read(partitionBits);
	const rotation = read(rotationBits);
	const selection = read(selectionBits);
	const ends = subsets * 2;
	const points: number[][] = Array.from({ length: ends }, () => [0, 0, 0, 255]);
	for (let channel = 0; channel < 3; channel++) for (const point of points) point[channel] = read(colourBits);
	if (alphaBits) for (const point of points) point[3] = read(alphaBits);
	const shared = endpointP || subsetP;
	const low = endpointP ? points.map(() => read(1)) : subsetP ? Array.from({ length: subsets }, () => read(1)).flatMap((bit) => [bit, bit]) : [];
	points.forEach((point, index) => {
		for (let channel = 0; channel < (alphaBits ? 4 : 3); channel++) {
			let bits: number = channel === 3 ? alphaBits : colourBits;
			let value = point[channel]!;
			if (shared) {
				value = (value << 1) | low[index]!;
				bits++;
			}
			value <<= 8 - bits;
			point[channel] = value | (value >> bits);
		}
	});
	const subsetOf = (pixel: number) => (subsets === 1 ? 0 : subsets === 2 ? (TWO[partition]! >> pixel) & 1 : (THREE[partition]! >>> (pixel * 2)) & 3);
	const anchors = subsets === 1 ? [0] : subsets === 2 ? [0, ANCHOR_TWO[partition]!] : [0, ANCHOR_THREE[0][partition]!, ANCHOR_THREE[1][partition]!];
	const indices = (bits: number) => Array.from({ length: 16 }, (_, pixel) => read(anchors[subsetOf(pixel)] === pixel ? bits - 1 : bits));
	const first = indices(indexBits);
	const second = secondBits ? indices(secondBits) : first;
	const [colour, alpha] = selection ? [second, first] : [first, second];
	const [colourWeights, alphaWeights] = selection ? [WEIGHTS[secondBits]!, WEIGHTS[indexBits]!] : [WEIGHTS[indexBits]!, WEIGHTS[secondBits || indexBits]!];
	for (let pixel = 0; pixel < 16; pixel++) {
		const subset = subsetOf(pixel);
		const [from, to] = [points[subset * 2]!, points[subset * 2 + 1]!];
		const mix = (channel: number, weight: number) => (from[channel]! * (64 - weight) + to[channel]! * weight + 32) >> 6;
		const rgba = [0, 1, 2].map((channel) => mix(channel, colourWeights[colour[pixel]!]!)).concat(mix(3, alphaWeights[alpha[pixel]!]!));
		if (rotation) [rgba[rotation - 1], rgba[3]] = [rgba[3]!, rgba[rotation - 1]!];
		out.set(rgba, pixel * 4);
	}
}

/** One picture as RGBA. Its size need not be a multiple of four. */
export function decodeIcon(data: Uint8Array, icon: IconEntry): Uint8ClampedArray<ArrayBuffer> {
	const pixels = new Uint8ClampedArray(icon.w * icon.h * 4);
	const block = new Uint8ClampedArray(64);
	const [decode, size] = icon.format === 7 ? [decodeBC7, 16] : [decodeBC1, 8];
	let at = icon.offset;
	for (let top = 0; top < icon.h; top += 4) {
		for (let left = 0; left < icon.w; left += 4, at += size) {
			decode(data, at, block);
			for (let y = 0; y < Math.min(4, icon.h - top); y++) {
				pixels.set(block.subarray(y * 16, y * 16 + Math.min(4, icon.w - left) * 4), ((top + y) * icon.w + left) * 4);
			}
		}
	}
	return pixels;
}

/** All pictures on one canvas, and where each of them is. */
export function buildAtlas(data: Uint8Array, icons: Record<string, IconEntry>): { atlas: HTMLCanvasElement; sprites: Record<string, Sprite> } {
	const names = Object.keys(icons);
	const cell = Math.max(...names.map((name) => Math.max(icons[name]!.w, icons[name]!.h)), 1);
	const columns = Math.max(Math.ceil(Math.sqrt(names.length)), 1);
	const atlas = document.createElement("canvas");
	atlas.width = columns * cell;
	atlas.height = Math.ceil(names.length / columns) * cell;
	const context = atlas.getContext("2d")!;
	const sprites: Record<string, Sprite> = {};
	names.forEach((name, index) => {
		const icon = icons[name]!;
		const [x, y] = [(index % columns) * cell, Math.floor(index / columns) * cell];
		context.putImageData(new ImageData(decodeIcon(data, icon), icon.w, icon.h), x, y);
		const [left, top, w, h] = icon.part ?? [0, 0, icon.w, icon.h];
		sprites[name] = { x: x + left, y: y + top, w, h };
	});
	return { atlas, sprites };
}
