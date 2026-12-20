import { buildAtlas } from "./textures";
import type { TreeConnector, TreeNode, TreeStatic } from "../types";

/** Everything about the build that changes how the tree looks. */
export interface TreeScene {
	allocated: Map<number, { set?: number; attr?: string; option?: number }>;
	classId: number;
	/** Name of the chosen ascendancy as the tree data spells it, if one is chosen. */
	ascendKey?: string;
	hoverId?: number;
	/** Nodes that would be allocated by clicking the hovered node. */
	pathIds: Set<number>;
	/** Nodes that would be removed by clicking the hovered node. */
	removeIds: Set<number>;
	/** Search result; when set, everything else is dimmed. */
	matchIds?: Set<number>;
	/** Nodes pointed out by a recommendation. */
	markIds: Set<number>;
	/** The weapon set new passives are assigned to (0 = always active). */
	weaponSet: number;
}

const COLOURS = {
	background: "#12100e",
	line: "#332d26",
	lineAllocated: "#c9a35a",
	ring: "#5a5146",
	ringAllocated: "#d9b468",
	nodeFill: "#1d1a16",
	preview: "#f1e6c8",
	remove: "#d9573f",
	match: "#ffffff",
	mark: "#7fd1a0",
	set1: "#52b4b0",
	set2: "#a985e0",
	set3: "#e08a52",
	caption: "#7d7466",
	label: "#d8d0c0",
	classRing: "#8a7c66",
};

const GRID = 420;

function setColour(set: number | undefined): string | undefined {
	return set === 1 ? COLOURS.set1 : set === 2 ? COLOURS.set2 : set === 3 ? COLOURS.set3 : undefined;
}

/**
 * Draws the passive tree on a canvas. Node positions and connector geometry come from the
 * engine; frames and lines are drawn as plain vector shapes, the icons are the game's own.
 */
export class TreeRenderer {
	camera = { x: 0, y: 0, scale: 0.14 };
	private readonly ctx: CanvasRenderingContext2D;
	private nodes: TreeNode[] = [];
	private nodeById = new Map<number, TreeNode>();
	private connectors: TreeConnector[] = [];
	private captions: TreeNode[] = [];
	private grid = new Map<string, TreeNode[]>();
	private sprites: Record<string, { x: number; y: number; w: number; h: number }> = {};
	private atlas: HTMLImageElement | HTMLCanvasElement | undefined;
	private classAscendancies = new Set<string>();
	private scene: TreeScene = { allocated: new Map(), classId: 0, pathIds: new Set(), removeIds: new Set(), markIds: new Set(), weaponSet: 0 };
	private tree: TreeStatic | undefined;
	private frame = 0;
	private width = 0;
	private height = 0;
	private dpr = 1;

	constructor(private readonly canvas: HTMLCanvasElement) {
		this.ctx = canvas.getContext("2d", { alpha: false })!;
	}

	setTree(tree: TreeStatic): void {
		this.tree = tree;
		this.sprites = tree.sprites["skills.webp"] ?? {};
		this.atlas = undefined;
		if (tree.icons && tree.iconFile) void this.loadTextures(tree);
		else {
			const image = new Image();
			image.onload = () => {
				this.atlas = image;
				this.requestDraw();
			};
			image.src = `/treedata/${tree.version}/skills.webp`;
		}
		this.rebuild();
	}

	private async loadTextures(tree: TreeStatic): Promise<void> {
		const reply = await fetch(tree.iconFile!).catch(() => undefined);
		if (!reply?.ok) return;
		const { atlas, sprites } = buildAtlas(new Uint8Array(await reply.arrayBuffer()), tree.icons!);
		// Another tree may have been opened in the meantime.
		if (this.tree !== tree) return;
		this.atlas = atlas;
		this.sprites = sprites;
		this.requestDraw();
	}

	setScene(patch: Partial<TreeScene>): void {
		const classChanged = patch.classId !== undefined && patch.classId !== this.scene.classId;
		this.scene = { ...this.scene, ...patch };
		if (classChanged) this.rebuild();
		this.requestDraw();
	}

	/** Which nodes exist for the current class: the shared tree plus this class's ascendancies. */
	private rebuild(): void {
		const tree = this.tree;
		if (!tree) return;
		const current = tree.classes.find((entry) => entry.id === this.scene.classId);
		this.classAscendancies = new Set();
		for (const ascendancy of current?.ascendancies ?? []) {
			this.classAscendancies.add(ascendancy.name);
			if (ascendancy.key) this.classAscendancies.add(ascendancy.key);
		}
		this.nodes = [];
		this.captions = [];
		this.nodeById.clear();
		this.grid.clear();
		for (const node of tree.nodes) {
			if (node.asc && !this.classAscendancies.has(node.asc)) continue;
			if (node.type === "OnlyImage") {
				this.captions.push(node);
				continue;
			}
			this.nodes.push(node);
			this.nodeById.set(node.id, node);
			const key = `${Math.floor(node.x / GRID)}:${Math.floor(node.y / GRID)}`;
			const cell = this.grid.get(key);
			if (cell) cell.push(node);
			else this.grid.set(key, [node]);
		}
		this.connectors = tree.connectors.filter((link) => this.nodeById.has(link.a) && this.nodeById.has(link.b));
		this.requestDraw();
	}

	node(id: number): TreeNode | undefined {
		return this.nodeById.get(id);
	}

	resize(): void {
		const rect = this.canvas.getBoundingClientRect();
		this.dpr = Math.min(window.devicePixelRatio || 1, 2);
		this.width = rect.width;
		this.height = rect.height;
		this.canvas.width = Math.max(1, Math.round(rect.width * this.dpr));
		this.canvas.height = Math.max(1, Math.round(rect.height * this.dpr));
		this.requestDraw();
	}

	focus(x: number, y: number, scale?: number): void {
		this.camera.x = x;
		this.camera.y = y;
		if (scale) this.camera.scale = scale;
		this.requestDraw();
	}

	/** Show the whole allocated part of the tree, or the class start if nothing is allocated yet. */
	fitAllocated(): void {
		let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		for (const id of this.scene.allocated.keys()) {
			const node = this.nodeById.get(id);
			// Ascendancies sit far outside the main tree; framing them too would shrink everything.
			if (!node || node.asc) continue;
			minX = Math.min(minX, node.x);
			maxX = Math.max(maxX, node.x);
			minY = Math.min(minY, node.y);
			maxY = Math.max(maxY, node.y);
		}
		if (minX === Infinity) return;
		const spanX = Math.max(maxX - minX, 2600);
		const spanY = Math.max(maxY - minY, 2600);
		const scale = Math.min((this.width - 80) / spanX, (this.height - 160) / spanY, 0.2);
		this.focus((minX + maxX) / 2, (minY + maxY) / 2, Math.max(scale, 0.02));
	}

	zoomAt(screenX: number, screenY: number, factor: number): void {
		const before = this.toWorld(screenX, screenY);
		this.camera.scale = Math.min(1.1, Math.max(0.014, this.camera.scale * factor));
		const after = this.toWorld(screenX, screenY);
		this.camera.x += before.x - after.x;
		this.camera.y += before.y - after.y;
		this.requestDraw();
	}

	panBy(dx: number, dy: number): void {
		this.camera.x -= dx / this.camera.scale;
		this.camera.y -= dy / this.camera.scale;
		this.requestDraw();
	}

	toWorld(screenX: number, screenY: number): { x: number; y: number } {
		return {
			x: (screenX - this.width / 2) / this.camera.scale + this.camera.x,
			y: (screenY - this.height / 2) / this.camera.scale + this.camera.y,
		};
	}

	toScreen(worldX: number, worldY: number): { x: number; y: number } {
		return {
			x: (worldX - this.camera.x) * this.camera.scale + this.width / 2,
			y: (worldY - this.camera.y) * this.camera.scale + this.height / 2,
		};
	}

	/** The node under a screen position. Small nodes get a minimum target size. */
	nodeAt(screenX: number, screenY: number): TreeNode | undefined {
		const world = this.toWorld(screenX, screenY);
		const slack = 9 / this.camera.scale;
		const cellX = Math.floor(world.x / GRID);
		const cellY = Math.floor(world.y / GRID);
		let best: TreeNode | undefined;
		let bestDistance = Infinity;
		for (let gx = cellX - 1; gx <= cellX + 1; gx++) {
			for (let gy = cellY - 1; gy <= cellY + 1; gy++) {
				for (const node of this.grid.get(`${gx}:${gy}`) ?? []) {
					if (node.type === "ClassStart" || node.type === "AscendClassStart") continue;
					const reach = Math.max(this.radius(node), slack);
					const distance = Math.hypot(node.x - world.x, node.y - world.y);
					if (distance <= reach && distance < bestDistance) {
						best = node;
						bestDistance = distance;
					}
				}
			}
		}
		return best;
	}

	private radius(node: TreeNode): number {
		return (node.size ?? 54) / 2;
	}

	requestDraw(): void {
		if (this.frame) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = 0;
			this.draw();
		});
	}

	destroy(): void {
		cancelAnimationFrame(this.frame);
	}

	private dimmed(node: TreeNode): boolean {
		// Ascendancies of this class that were not chosen stay visible, but in the background.
		return Boolean(node.asc && this.scene.ascendKey && node.asc !== this.scene.ascendKey) || Boolean(node.asc && !this.scene.ascendKey);
	}

	private draw(): void {
		const { ctx, scene } = this;
		const scale = this.camera.scale;
		ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		ctx.fillStyle = COLOURS.background;
		ctx.fillRect(0, 0, this.width, this.height);
		if (!this.tree) return;

		const margin = 140;
		const topLeft = this.toWorld(-margin, -margin);
		const bottomRight = this.toWorld(this.width + margin, this.height + margin);
		const inView = (x: number, y: number, pad = 0) => x >= topLeft.x - pad && x <= bottomRight.x + pad && y >= topLeft.y - pad && y <= bottomRight.y + pad;

		ctx.save();
		ctx.translate(this.width / 2, this.height / 2);
		ctx.scale(scale, scale);
		ctx.translate(-this.camera.x, -this.camera.y);
		ctx.lineCap = "round";

		// --- connectors, least important first so the important ones end up on top
		const passes: { test: (link: TreeConnector) => boolean; colour: (link: TreeConnector) => string; width: number; alpha: number }[] = [
			{ test: (link) => !this.linkAllocated(link) && !this.linkPreview(link), colour: () => COLOURS.line, width: Math.max(5, 1 / scale), alpha: scene.matchIds ? 0.45 : 1 },
			{ test: (link) => this.linkAllocated(link), colour: (link) => this.linkSetColour(link) ?? COLOURS.lineAllocated, width: Math.max(9, 1.8 / scale), alpha: 1 },
			{ test: (link) => this.linkPreview(link), colour: (link) => (this.linkRemoved(link) ? COLOURS.remove : (setColour(scene.weaponSet) ?? COLOURS.preview)), width: Math.max(9, 2 / scale), alpha: 1 },
		];
		for (const pass of passes) {
			ctx.lineWidth = pass.width;
			ctx.globalAlpha = pass.alpha;
			const byColour = new Map<string, Path2D>();
			for (const link of this.connectors) {
				if (!pass.test(link)) continue;
				const a = this.nodeById.get(link.a)!;
				const b = this.nodeById.get(link.b)!;
				if (!inView(a.x, a.y, 1400) && !inView(b.x, b.y, 1400)) continue;
				const colour = pass.colour(link);
				let path = byColour.get(colour);
				if (!path) byColour.set(colour, (path = new Path2D()));
				const faded = this.dimmed(a) || this.dimmed(b);
				if (faded && pass === passes[0]) continue;
				if (link.arc) {
					path.moveTo(link.arc[0] + Math.cos(link.arc[3]) * link.arc[2], link.arc[1] + Math.sin(link.arc[3]) * link.arc[2]);
					path.arc(link.arc[0], link.arc[1], link.arc[2], link.arc[3], link.arc[4]);
				} else {
					path.moveTo(a.x, a.y);
					path.lineTo(b.x, b.y);
				}
			}
			for (const [colour, path] of byColour) {
				ctx.strokeStyle = colour;
				ctx.stroke(path);
			}
		}
		ctx.globalAlpha = 1;

		// --- nodes
		const showIcons = scale >= 0.085;
		const atlas = this.atlas;
		for (const node of this.nodes) {
			if (!inView(node.x, node.y, 200)) continue;
			const allocation = scene.allocated.get(node.id);
			const allocated = allocation !== undefined;
			if (node.type === "ClassStart") {
				this.drawClassStart(node, allocated);
				continue;
			}
			if (node.type === "AscendClassStart") continue;
			const radius = this.radius(node);
			const inPath = scene.pathIds.has(node.id);
			const removing = scene.removeIds.has(node.id);
			const matched = scene.matchIds?.has(node.id) ?? false;
			let alpha = 1;
			if (this.dimmed(node)) alpha = 0.28;
			else if (scene.matchIds && !matched && !allocated) alpha = 0.3;
			ctx.globalAlpha = alpha;

			const important = node.type !== "Normal" || node.quest;
			if (!showIcons && !important && !allocated && !inPath && !matched) {
				// Far away: plain dots keep the shape of the tree readable.
				ctx.fillStyle = COLOURS.ring;
				ctx.beginPath();
				ctx.arc(node.x, node.y, radius * 0.6, 0, Math.PI * 2);
				ctx.fill();
				continue;
			}

			ctx.fillStyle = COLOURS.nodeFill;
			ctx.beginPath();
			ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
			ctx.fill();

			const iconKey = this.iconFor(node, allocation);
			const sprite = iconKey ? this.sprites[iconKey] : undefined;
			if (atlas && sprite && radius * scale >= 4.5) {
				const inner = radius * (node.type === "Normal" ? 0.86 : 0.8);
				ctx.save();
				ctx.globalAlpha = alpha * (allocated || inPath ? 1 : 0.5);
				ctx.beginPath();
				ctx.arc(node.x, node.y, inner, 0, Math.PI * 2);
				ctx.clip();
				ctx.drawImage(atlas, sprite.x, sprite.y, sprite.w, sprite.h, node.x - inner, node.y - inner, inner * 2, inner * 2);
				ctx.restore();
			}

			let ring = allocated ? (setColour(allocation.set) ?? COLOURS.ringAllocated) : COLOURS.ring;
			if (removing) ring = COLOURS.remove;
			else if (inPath) ring = setColour(scene.weaponSet) ?? COLOURS.preview;
			const strong = allocated || inPath || removing;
			ctx.strokeStyle = ring;
			ctx.lineWidth = Math.max(strong ? 5 : 3.5, (strong ? 1.6 : 1) / scale);
			ctx.beginPath();
			if (node.type === "Keystone") {
				this.polygon(node.x, node.y, radius * 1.04, 8);
			} else if (node.socket) {
				this.polygon(node.x, node.y, radius * 1.05, 4);
			} else {
				ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
			}
			ctx.stroke();
			if (node.type === "Notable" || node.type === "Keystone") {
				ctx.lineWidth = Math.max(2, 0.8 / scale);
				ctx.beginPath();
				ctx.arc(node.x, node.y, radius * 1.22, 0, Math.PI * 2);
				ctx.stroke();
			}
			if (matched || scene.markIds.has(node.id) || scene.hoverId === node.id) {
				ctx.globalAlpha = 1;
				ctx.strokeStyle = scene.hoverId === node.id ? COLOURS.preview : matched ? COLOURS.match : COLOURS.mark;
				ctx.lineWidth = Math.max(4, 1.6 / scale);
				ctx.beginPath();
				ctx.arc(node.x, node.y, radius * 1.45 + 2 / scale, 0, Math.PI * 2);
				ctx.stroke();
			}
		}
		ctx.globalAlpha = 1;
		ctx.restore();

		// --- text, in screen space so it stays sharp and the same size
		ctx.textAlign = "center";
		if (scale >= 0.075 && scale < 0.5) {
			ctx.font = "600 11px 'Segoe UI', system-ui, sans-serif";
			ctx.fillStyle = COLOURS.caption;
			for (const caption of this.captions) {
				if (!inView(caption.x, caption.y)) continue;
				const point = this.toScreen(caption.x, caption.y);
				ctx.fillText(caption.name.replace(/ Mastery$/, "").toUpperCase(), point.x, point.y + 4);
			}
		}
		if (scale >= 0.34) {
			ctx.font = "12px 'Segoe UI', system-ui, sans-serif";
			for (const node of this.nodes) {
				if (node.type !== "Notable" && node.type !== "Keystone") continue;
				if (!inView(node.x, node.y) || this.dimmed(node)) continue;
				const point = this.toScreen(node.x, node.y + this.radius(node) * 1.3);
				ctx.fillStyle = scene.allocated.has(node.id) ? COLOURS.ringAllocated : COLOURS.label;
				ctx.fillText(node.name, point.x, point.y + 14);
			}
		}
	}

	private iconFor(node: TreeNode, allocation?: { attr?: string; option?: number }): string | undefined {
		if (node.attr && allocation?.attr && node.options) {
			return node.options.find((option) => option.name === allocation.attr)?.icon ?? node.icon;
		}
		if (allocation?.option && node.options) return node.options[allocation.option - 1]?.icon ?? node.icon;
		return node.icon;
	}

	private polygon(x: number, y: number, radius: number, sides: number): void {
		const { ctx } = this;
		const offset = sides === 4 ? 0 : Math.PI / sides;
		for (let index = 0; index <= sides; index++) {
			const angle = offset + (index / sides) * Math.PI * 2;
			const px = x + Math.cos(angle) * radius;
			const py = y + Math.sin(angle) * radius;
			if (index === 0) ctx.moveTo(px, py);
			else ctx.lineTo(px, py);
		}
	}

	private drawClassStart(node: TreeNode, allocated: boolean): void {
		const { ctx } = this;
		const scale = this.camera.scale;
		ctx.globalAlpha = allocated ? 1 : 0.5;
		ctx.strokeStyle = allocated ? COLOURS.ringAllocated : COLOURS.classRing;
		ctx.lineWidth = Math.max(6, 1.5 / scale);
		ctx.beginPath();
		ctx.arc(node.x, node.y, 70, 0, Math.PI * 2);
		ctx.stroke();
		ctx.fillStyle = allocated ? COLOURS.ringAllocated : COLOURS.classRing;
		ctx.beginPath();
		ctx.arc(node.x, node.y, 22, 0, Math.PI * 2);
		ctx.fill();
		ctx.globalAlpha = 1;
	}

	private linkAllocated(link: TreeConnector): boolean {
		return this.scene.allocated.has(link.a) && this.scene.allocated.has(link.b) && !this.linkRemoved(link);
	}

	private linkRemoved(link: TreeConnector): boolean {
		const { removeIds, allocated } = this.scene;
		if (removeIds.size === 0) return false;
		return (removeIds.has(link.a) && allocated.has(link.b)) || (removeIds.has(link.b) && allocated.has(link.a));
	}

	private linkPreview(link: TreeConnector): boolean {
		const { pathIds, allocated } = this.scene;
		if (this.linkRemoved(link)) return true;
		if (pathIds.size === 0) return false;
		const aIn = pathIds.has(link.a);
		const bIn = pathIds.has(link.b);
		return (aIn && bIn) || (aIn && allocated.has(link.b)) || (bIn && allocated.has(link.a));
	}

	private linkSetColour(link: TreeConnector): string | undefined {
		const a = this.scene.allocated.get(link.a)?.set;
		const b = this.scene.allocated.get(link.b)?.set;
		return setColour(a || b);
	}
}
