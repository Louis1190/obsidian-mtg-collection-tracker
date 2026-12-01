
export interface DonutShape {
	cx: number;
	cy: number;
	/** Radius of the outer circle. */
	outer: number;
	/** Radius of the hole. */
	inner: number;
	/** Width of the gap between two slices. */
	gap: number;
	/** Radius of the rounded corners. */
	corner: number;
}

export type PathCommand =
	| { cmd: "M" | "L"; x: number; y: number }
	| { cmd: "A"; r: number; large: 0 | 1; sweep: 0 | 1; x: number; y: number }
	| { cmd: "Z" };

const TAU = Math.PI * 2;
// Below this, a slice is a full ring (the arcs of a closed circle degenerate, and a gap between a
// slice and itself would make no sense).
const FULL_TURN = TAU - 1e-6;
// A thin slice keeps its shape visible: the gap may take at most this share of its inner arc on
// each side, and a corner at most this share. 0.25 + 0.2 stays under 0.5, so the inner arc never
// disappears (checked by the fuzz test).
const MAX_GAP_SHARE = 0.25;
const MAX_CORNER_SHARE = 0.2;
// A corner may use at most this share of the ring's thickness, so the two corners of one side
// never overlap.
const MAX_CORNER_OF_THICKNESS = 0.45;

export function donutSlice(shape: DonutShape, from: number, to: number): PathCommand[] {
	const span = (to - from) * TAU;
	if (!(span > 0)) return [];
	if (span >= FULL_TURN) return donutRing(shape);

	const { cx, cy, outer: R, inner: r } = shape;
	const innerArc = r * span;
	const h = Math.min(shape.gap / 2, innerArc * MAX_GAP_SHARE);
	const c = Math.max(0, Math.min(shape.corner, innerArc * MAX_CORNER_SHARE, (R - r) * MAX_CORNER_OF_THICKNESS));

	const phi0 = from * TAU;
	const phi1 = to * TAU;

	// A point at distance t along the radial line of angle phi, then d into the slice from it
	// (side +1 = the slice lies at larger angles, -1 = at smaller ones).
	const onSide = (phi: number, side: 1 | -1, t: number, d: number) => ({
		x: cx + t * Math.sin(phi) + side * d * Math.cos(phi),
		y: cy - t * Math.cos(phi) + side * d * Math.sin(phi),
	});
	const onCircle = (phi: number, radius: number) => ({
		x: cx + radius * Math.sin(phi),
		y: cy - radius * Math.cos(phi),
	});

	// Where each rounding circle's centre is, along the side (t) and as an angle from it (alpha).
	const tOuter = Math.sqrt((R - c) ** 2 - (h + c) ** 2);
	const tInner = Math.sqrt((r + c) ** 2 - (h + c) ** 2);
	const alphaOuter = Math.atan2(h + c, tOuter);
	const alphaInner = Math.atan2(h + c, tInner);

	const outerLarge: 0 | 1 = span - 2 * alphaOuter > Math.PI ? 1 : 0;
	const innerLarge: 0 | 1 = span - 2 * alphaInner > Math.PI ? 1 : 0;

	// With no corner the arc has radius 0, which is just a line: say so instead of an arc command.
	const corner = (p: { x: number; y: number }): PathCommand =>
		c > 1e-9 ? { cmd: "A", r: c, large: 0, sweep: 1, x: p.x, y: p.y } : { cmd: "L", x: p.x, y: p.y };

	const startInner = onSide(phi0, 1, tInner, h);
	const startOuter = onSide(phi0, 1, tOuter, h);
	const endOuter = onSide(phi1, -1, tOuter, h);
	const endInner = onSide(phi1, -1, tInner, h);
	const outerFrom = onCircle(phi0 + alphaOuter, R);
	const outerTo = onCircle(phi1 - alphaOuter, R);
	const innerFrom = onCircle(phi0 + alphaInner, r);
	const innerTo = onCircle(phi1 - alphaInner, r);

	// Clockwise: up the start side, along the outer arc, down the end side, back along the inner arc
	// (counter-clockwise), the four corners between them.
	return [
		{ cmd: "M", x: startInner.x, y: startInner.y },
		{ cmd: "L", x: startOuter.x, y: startOuter.y },
		corner(outerFrom),
		{ cmd: "A", r: R, large: outerLarge, sweep: 1, x: outerTo.x, y: outerTo.y },
		corner(endOuter),
		{ cmd: "L", x: endInner.x, y: endInner.y },
		corner(innerTo),
		{ cmd: "A", r, large: innerLarge, sweep: 0, x: innerFrom.x, y: innerFrom.y },
		corner(startInner),
		{ cmd: "Z" },
	];
}

// One slice that is the whole chart: a plain ring, no gap, no corner. The two circles run in
// opposite directions so the hole stays empty under SVG's default fill rule.
export function donutRing(shape: DonutShape): PathCommand[] {
	const { cx, cy, outer: R, inner: r } = shape;
	return [
		{ cmd: "M", x: cx, y: cy - R },
		{ cmd: "A", r: R, large: 0, sweep: 1, x: cx, y: cy + R },
		{ cmd: "A", r: R, large: 0, sweep: 1, x: cx, y: cy - R },
		{ cmd: "M", x: cx, y: cy - r },
		{ cmd: "A", r, large: 0, sweep: 0, x: cx, y: cy + r },
		{ cmd: "A", r, large: 0, sweep: 0, x: cx, y: cy - r },
		{ cmd: "Z" },
	];
}

const n = (v: number) => v.toFixed(2);

export function pathData(commands: PathCommand[]): string {
	return commands
		.map((c) => {
			if (c.cmd === "Z") return "Z";
			if (c.cmd === "A") return `A ${n(c.r)} ${n(c.r)} 0 ${c.large} ${c.sweep} ${n(c.x)} ${n(c.y)}`;
			return `${c.cmd} ${n(c.x)} ${n(c.y)}`;
		})
		.join(" ");
}
