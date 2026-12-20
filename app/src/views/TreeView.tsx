import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n";
import { Coded } from "../format";
import { TreeRenderer } from "../tree/renderer";
import { NoteField } from "./NoteField";
import { SetBar } from "./SetBar";
import { AttributeHint } from "./AttributeHint";
import { QuestHint } from "./QuestHint";
import type { TipLine, TreeNode } from "../types";

interface PathReply {
	allocated: boolean;
	path?: number[];
	removes?: number[];
	cost?: number;
	problem?: string;
}

interface TooltipReply {
	nodeId: number;
	lines: TipLine[];
}

interface Hover {
	node: TreeNode;
	x: number;
	y: number;
}

const ATTRIBUTES = [
	{ key: "str", label: "Strength", colour: "#e0513a" },
	{ key: "dex", label: "Dexterity", colour: "#5fbf6a" },
	{ key: "int", label: "Intelligence", colour: "#6f8fe8" },
];

export function TreeView() {
	const tree = useApp((state) => state.tree);
	const treeState = useApp((state) => state.treeState);
	const summary = useApp((state) => state.summary);
	const call = useApp((state) => state.call);
	const notify = useApp((state) => state.notify);
	const step = useApp((state) => state.step);

	const canvasRef = useRef<HTMLCanvasElement>(null);
	const hostRef = useRef<HTMLDivElement>(null);
	const rendererRef = useRef<TreeRenderer | undefined>(undefined);
	const fitted = useRef<string | undefined>(undefined);
	const [hover, setHover] = useState<Hover | undefined>();
	const [tip, setTip] = useState<TooltipReply | undefined>();
	const [pathInfo, setPathInfo] = useState<PathReply | undefined>();
	const [search, setSearch] = useState("");
	const [weaponSet, setWeaponSet] = useState(0);
	const [noting, setNoting] = useState<{ node: TreeNode; x: number; y: number; name: string; note?: string } | undefined>();
	const [chooser, setChooser] = useState<{ node: TreeNode; x: number; y: number; allocated: boolean } | undefined>();
	const hoverToken = useRef(0);

	// --- renderer lifecycle
	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const renderer = new TreeRenderer(canvas);
		rendererRef.current = renderer;
		renderer.resize();
		const observer = new ResizeObserver(() => renderer.resize());
		observer.observe(canvas);
		return () => {
			observer.disconnect();
			renderer.destroy();
			rendererRef.current = undefined;
		};
	}, []);

	useEffect(() => {
		if (tree) rendererRef.current?.setTree(tree);
	}, [tree]);

	const allocated = useMemo(() => {
		const map = new Map<number, { set?: number; attr?: string; option?: number }>();
		for (const entry of treeState?.allocated ?? []) map.set(entry.id, { set: entry.set, attr: entry.attr, option: entry.option });
		return map;
	}, [treeState]);

	useEffect(() => {
		const renderer = rendererRef.current;
		if (!renderer || !treeState || !tree) return;
		renderer.setScene({ allocated, classId: treeState.classId, ascendKey: treeState.ascendKey });
		// Frame the build once per opened build, not after every click.
		const buildKey = useApp.getState().buildKey;
		if (fitted.current !== buildKey) {
			fitted.current = buildKey;
			renderer.fitAllocated();
		}
	}, [allocated, treeState, tree]);

	// --- search
	const own = useMemo(() => new Map((treeState?.own ?? []).map((node) => [node.id, node])), [treeState]);
	const matchIds = useMemo(() => {
		const query = search.trim().toLowerCase();
		if (!tree || query.length < 2) return undefined;
		const ids = new Set<number>();
		for (const node of tree.nodes) {
			if (node.type === "OnlyImage") continue;
			const { name, stats } = own.get(node.id) ?? node;
			if (name?.toLowerCase().includes(query) || stats?.some((line) => line.toLowerCase().includes(query))) ids.add(node.id);
		}
		return ids;
	}, [search, tree, own]);

	useEffect(() => {
		rendererRef.current?.setScene({ matchIds });
	}, [matchIds]);

	useEffect(() => {
		rendererRef.current?.setScene({ weaponSet });
	}, [weaponSet]);

	// --- hover: path preview quickly, the full description a moment later
	useEffect(() => {
		const renderer = rendererRef.current;
		if (!renderer) return;
		const token = ++hoverToken.current;
		setTip(undefined);
		setPathInfo(undefined);
		if (!hover) {
			renderer.setScene({ hoverId: undefined, pathIds: new Set(), removeIds: new Set() });
			return;
		}
		renderer.setScene({ hoverId: hover.node.id, pathIds: new Set(), removeIds: new Set() });
		const nodeId = hover.node.id;
		const pathTimer = setTimeout(() => {
			call<PathReply>("tree.path", { nodeId, weaponSet }, { quiet: true })
				.then((reply) => {
					if (hoverToken.current !== token) return;
					setPathInfo(reply);
					renderer.setScene({ pathIds: new Set(reply.path ?? []), removeIds: new Set(reply.removes ?? []) });
				})
				.catch(() => undefined);
		}, 35);
		const tipTimer = setTimeout(() => {
			call<TooltipReply>("tree.tooltip", { nodeId }, { quiet: true })
				.then((reply) => {
					if (hoverToken.current === token) setTip(reply);
				})
				.catch(() => undefined);
		}, 140);
		return () => {
			clearTimeout(pathTimer);
			clearTimeout(tipTimer);
		};
	}, [hover?.node.id, weaponSet, summary?.revision, call]);

	// --- pointer handling
	useEffect(() => {
		const canvas = canvasRef.current;
		const renderer = rendererRef.current;
		if (!canvas || !renderer) return;
		const pointers = new Map<number, { x: number; y: number }>();
		let dragged = 0;
		let pinchDistance = 0;

		const local = (event: PointerEvent | WheelEvent) => {
			const rect = canvas.getBoundingClientRect();
			return { x: event.clientX - rect.left, y: event.clientY - rect.top };
		};
		const onDown = (event: PointerEvent) => {
			canvas.setPointerCapture(event.pointerId);
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			dragged = 0;
			setChooser(undefined);
			setNoting(undefined);
		};
		const onMove = (event: PointerEvent) => {
			const previous = pointers.get(event.pointerId);
			if (previous) {
				const dx = event.clientX - previous.x;
				const dy = event.clientY - previous.y;
				pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
				if (pointers.size === 2) {
					const [first, second] = [...pointers.values()];
					const distance = Math.hypot(first!.x - second!.x, first!.y - second!.y);
					if (pinchDistance) {
						const rect = canvas.getBoundingClientRect();
						renderer.zoomAt((first!.x + second!.x) / 2 - rect.left, (first!.y + second!.y) / 2 - rect.top, distance / pinchDistance);
					}
					pinchDistance = distance;
					dragged = 99;
				} else {
					dragged += Math.abs(dx) + Math.abs(dy);
					if (dragged > 5) {
						renderer.panBy(dx, dy);
						setHover(undefined);
					}
				}
				return;
			}
			const point = local(event);
			const node = renderer.nodeAt(point.x, point.y);
			setHover((current) => {
				if (!node) return undefined;
				if (current?.node.id === node.id) return current;
				return { node, x: point.x, y: point.y };
			});
			canvas.style.cursor = node ? "pointer" : "grab";
		};
		const onUp = (event: PointerEvent) => {
			const wasDrag = dragged > 5;
			pointers.delete(event.pointerId);
			if (pointers.size < 2) pinchDistance = 0;
			if (wasDrag || (event.button !== 0 && !(event.button === 2 && event.shiftKey))) return;
			const point = local(event);
			const node = renderer.nodeAt(point.x, point.y);
			// Shift makes a note, with either button; the desktop app uses Shift and the right one.
			if (node && event.shiftKey) void openNote(node, point.x, point.y);
			else if (node) void clickNode(node, point.x, point.y);
		};
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const point = local(event);
			renderer.zoomAt(point.x, point.y, Math.exp(-event.deltaY * 0.0014));
		};
		const onLeave = () => setHover(undefined);
		const onMenu = (event: MouseEvent) => event.preventDefault();

		canvas.addEventListener("pointerdown", onDown);
		canvas.addEventListener("pointermove", onMove);
		canvas.addEventListener("pointerup", onUp);
		canvas.addEventListener("pointercancel", onUp);
		canvas.addEventListener("pointerleave", onLeave);
		canvas.addEventListener("contextmenu", onMenu);
		canvas.addEventListener("wheel", onWheel, { passive: false });
		return () => {
			canvas.removeEventListener("pointerdown", onDown);
			canvas.removeEventListener("pointermove", onMove);
			canvas.removeEventListener("pointerup", onUp);
			canvas.removeEventListener("pointercancel", onUp);
			canvas.removeEventListener("pointerleave", onLeave);
			canvas.removeEventListener("contextmenu", onMenu);
			canvas.removeEventListener("wheel", onWheel);
		};
	});

	async function openNote(node: TreeNode, x: number, y: number) {
		if (!allocated.has(node.id)) {
			notify(t("Allocate the passive first, then it can have a note."), "info");
			return;
		}
		const reply = await call<{ name: string; note?: string }>("tree.tooltip", { nodeId: node.id, compare: false }, { quiet: true }).catch(() => undefined);
		setHover(undefined);
		setNoting({ node, x, y, name: reply?.name ?? node.name ?? "", note: reply?.note });
	}

	async function clickNode(node: TreeNode, x: number, y: number) {
		const isAllocated = allocated.has(node.id);
		if (node.options?.length) {
			// Attribute passives ask which attribute they should give, some quest rewards which reward.
			setChooser({ node, x, y, allocated: isAllocated });
			return;
		}
		if (isAllocated) await removeNode(node);
		else await allocate(node);
	}

	async function allocate(node: TreeNode, attribute?: string, option?: number) {
		setChooser(undefined);
		setHover(undefined);
		await call("tree.alloc", { nodeId: node.id, weaponSet, attribute, option }).catch(() => undefined);
	}

	async function removeNode(node: TreeNode) {
		setChooser(undefined);
		setHover(undefined);
		const reply = await call<{ pointsRefunded: number }>("tree.dealloc", { nodeId: node.id }).catch(() => undefined);
		if (reply && reply.pointsRefunded > 1) {
			notify(t("{0} passives removed.", reply.pointsRefunded), "info", { label: t("Undo"), run: () => void step("undo") });
		}
	}

	function jumpToMatch() {
		const renderer = rendererRef.current;
		if (!renderer || !matchIds?.size) return;
		const first = renderer.node([...matchIds][0]!);
		if (first) renderer.focus(first.x, first.y, Math.max(renderer.camera.scale, 0.2));
	}

	const points = summary?.points;
	const hostRect = hostRef.current?.getBoundingClientRect();
	const tipLeft = hover && hostRect ? (hover.x > hostRect.width - 440 ? hover.x - 400 : hover.x + 24) : 0;
	const tipTop = hover && hostRect ? Math.max(8, Math.min(hover.y - 20, hostRect.height - 320)) : 0;

	return (
		<div className="tree" ref={hostRef}>
			<canvas ref={canvasRef} className="tree-canvas" />

			<div className="tree-bar">
				<form
					className="tree-search"
					onSubmit={(event) => {
						event.preventDefault();
						jumpToMatch();
					}}
				>
					<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search passives: name or stat")} aria-label={t("Search passives")} spellCheck={false} />
					{matchIds && (
						<button type="submit" className="quiet" title={t("Jump to the first match")}>
							{t("{0} matches", matchIds.size)}
						</button>
					)}
				</form>
				<SetBar kind="tree" compact />
				<div className="segmented" role="radiogroup" aria-label={t("New passives apply to")}>
					{[0, 1, 2].map((set) => (
						<button key={set} role="radio" aria-checked={weaponSet === set} className={weaponSet === set ? `on set${set}` : ""} onClick={() => setWeaponSet(set)} title={set === 0 ? t("Passives that always apply") : t("Passives that only apply with Weapon Set {0}", set)}>
							{set === 0 ? t("Always active") : t("Weapon Set {0}", set)}
						</button>
					))}
				</div>
				<div className="tree-zoom">
					<button className="quiet" onClick={() => rendererRef.current?.fitAllocated()} title={t("Show the whole build")}>
						{t("Fit")}
					</button>
					<button className="quiet square" onClick={() => zoomBy(1 / 1.35)} aria-label={t("Zoom out")}>
						−
					</button>
					<button className="quiet square" onClick={() => zoomBy(1.35)} aria-label={t("Zoom in")}>
						+
					</button>
				</div>
			</div>

			<div className="tree-corner">
			<QuestHint />
			<AttributeHint />
			{points?.passives && (
				<div className="tree-points" title={points.hint}>
					<span className={points.passives.used > points.passives.max ? "over" : ""}>
						<b>{points.passives.used}</b> / {points.passives.max} {t("Passives")}
					</span>
					{points.weaponSets.map((pair, index) => (
						<span key={index} className={`set${index + 1} ${pair.used > pair.max ? "over" : ""}`}>
							<b>{pair.used}</b> / {pair.max} {t("Set {0}", index + 1)}
						</span>
					))}
					{points.ascendancy && (
						<span className={points.ascendancy.used > points.ascendancy.max ? "over" : ""}>
							<b>{points.ascendancy.used}</b> / {points.ascendancy.max} {t("Ascendancy")}
						</span>
					)}
				</div>
			)}
			{summary?.attributes && (
				<div className="tree-points" title={t("What you have / what gems and items need")}>
					{summary.attributes.rows.map((row) => (
						<span key={row.key} className={row.short > 0 ? "over" : ""}>
							<b>{row.have}</b> / {row.need} {row.name}
						</span>
					))}
				</div>
			)}
			</div>

			{hover && !chooser && (
				<div className="tooltip tree-tip" style={{ left: tipLeft, top: tipTop }}>
					{tip?.nodeId === hover.node.id ? (
						<TipBody lines={tip.lines} />
					) : (
						<>
							<div className="tip-title">{(own.get(hover.node.id) ?? hover.node).name}</div>
							{(own.get(hover.node.id) ?? hover.node).stats?.map((line, index) => (
								<div key={index} className="tip-stat">
									{line}
								</div>
							))}
						</>
					)}
					{pathInfo?.problem && <div className="tip-problem">{pathInfo.problem}</div>}
				</div>
			)}

			{chooser && (
				<div className="chooser" style={{ left: Math.min(chooser.x + 14, (hostRect?.width ?? 600) - (chooser.node.attr ? 220 : 330)), top: Math.max(8, chooser.y - 20) }}>
					<div className="chooser-title">{!chooser.node.attr ? chooser.node.name : chooser.allocated ? t("Change attribute") : t("Which attribute?")}</div>
					{chooser.node.attr &&
						ATTRIBUTES.map((attribute) => (
							<button key={attribute.key} onClick={() => void allocate(chooser.node, attribute.key)}>
								<i style={{ background: attribute.colour }} /> +5 {attribute.label}
							</button>
						))}
					{!chooser.node.attr &&
						chooser.node.options?.map((option, index) => (
							<button key={index} className="option" disabled={allocated.get(chooser.node.id)?.option === index + 1} onClick={() => void allocate(chooser.node, undefined, index + 1)}>
								{option.stats.map((line) => (
									<span key={line}>{line}</span>
								))}
							</button>
						))}
					{chooser.allocated && (
						<button className="danger" onClick={() => void removeNode(chooser.node)}>
							{t("Remove")}
						</button>
					)}
				</div>
			)}

			{noting && (
				<div className="chooser noting" style={{ left: Math.min(noting.x + 14, (hostRect?.width ?? 600) - 340), top: Math.max(8, Math.min(noting.y - 20, (hostRect?.height ?? 500) - 220)) }}>
					<div className="chooser-title">{noting.name}</div>
					<NoteField open note={noting.note} onSave={(note) => void call("tree.setNote", { nodeId: noting.node.id, note }).catch(() => undefined)} onClose={() => setNoting(undefined)} />
				</div>
			)}

			{!tree && <div className="tree-loading">{t("Loading tree …")}</div>}
		</div>
	);

	function zoomBy(factor: number) {
		const renderer = rendererRef.current;
		const rect = canvasRef.current?.getBoundingClientRect();
		if (renderer && rect) renderer.zoomAt(rect.width / 2, rect.height / 2, factor);
	}
}

/** Tooltip text as the engine wrote it: a title, separators and coloured lines. */
export function TipBody({ lines }: { lines: TipLine[] }) {
	return (
		<>
			{lines.map((line, index) =>
				line.sep ? (
					<hr key={index} />
				) : (
					<div key={index} className={index === 0 ? "tip-title" : (line.size ?? 14) >= 16 ? "tip-line strong" : "tip-line"}>
						<Coded text={line.text?.replace(/^\s+/, "")} />
					</div>
				),
			)}
		</>
	);
}
