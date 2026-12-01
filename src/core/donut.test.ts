import { describe, expect, it } from "vitest";
import { donutRing, donutSlice, pathData, type DonutShape, type PathCommand } from "./donut";

const SHAPE: DonutShape = { cx: 60, cy: 60, outer: 58, inner: 38, gap: 2.2, corner: 3.4 };
const TAU = Math.PI * 2;
const H = SHAPE.gap / 2;

interface Pt {
	x: number;
	y: number;
}
interface Step {
	c: PathCommand;
	from: Pt | null;
	to: Pt | null;
}

// Every command with the point it starts from and the one it ends at.
function walk(commands: PathCommand[]): Step[] {
	let current: Pt | null = null;
	let start: Pt | null = null;
	return commands.map((c) => {
		if (c.cmd === "Z") {
			const step = { c, from: current, to: start };
			current = start;
			return step;
		}
		const from = current;
		current = { x: c.x, y: c.y };
		if (c.cmd === "M") start = current;
		return { c, from, to: current };
	});
}

// Centre of an SVG arc from its end points and flags (equal radii). On a y-down screen a clockwise
// arc (sweep 1) that is not the large one has its centre to the right of the direction of travel.
function arcCentre(from: Pt, a: Extract<PathCommand, { cmd: "A" }>): Pt {
	const dx = a.x - from.x;
	const dy = a.y - from.y;
	const chord = Math.hypot(dx, dy);
	const height = Math.sqrt(Math.max(0, a.r * a.r - (chord / 2) ** 2));
	const side = (a.sweep === 1) === (a.large === 0) ? 1 : -1;
	return {
		x: (from.x + a.x) / 2 + (side * height * -dy) / chord,
		y: (from.y + a.y) / 2 + (side * height * dx) / chord,
	};
}

const fromMiddle = (p: Pt) => Math.hypot(p.x - SHAPE.cx, p.y - SHAPE.cy);
// Signed distance of a point from the radial line of `turn`, positive on the clockwise side.
const offRay = (p: Pt, turn: number) =>
	(p.x - SHAPE.cx) * Math.cos(turn * TAU) + (p.y - SHAPE.cy) * Math.sin(turn * TAU);
// Angle of a point, in turns clockwise from 12 o'clock, measured from `origin` (0 to 1 exclusive).
const turnOf = (p: Pt, origin: number) => {
	const a = Math.atan2(p.x - SHAPE.cx, -(p.y - SHAPE.cy)) / TAU - origin;
	return ((a % 1) + 1) % 1;
};
const endpoints = (commands: PathCommand[]): Pt[] =>
	commands.filter((c): c is Exclude<PathCommand, { cmd: "Z" }> => c.cmd !== "Z").map((c) => ({ x: c.x, y: c.y }));

describe("donutSlice, a regular slice", () => {
	const steps = walk(donutSlice(SHAPE, 0.1, 0.4));

	it("goes side, corner, outer arc, corner, side, corner, inner arc, corner", () => {
		expect(steps.map((s) => s.c.cmd).join("")).toBe("MLAAALAAAZ");
	});

	it("draws the outer and the inner arc on their circles, clockwise then back", () => {
		const outer = steps[3];
		const inner = steps[7];
		if (outer.c.cmd !== "A" || inner.c.cmd !== "A" || !outer.from || !inner.from) throw new Error("not arcs");
		expect(outer.c.sweep).toBe(1);
		expect(inner.c.sweep).toBe(0);
		for (const [step, radius] of [[outer, SHAPE.outer], [inner, SHAPE.inner]] as const) {
			const arc = step.c as Extract<PathCommand, { cmd: "A" }>;
			expect(arc.r).toBe(radius);
			expect(fromMiddle(step.from!)).toBeCloseTo(radius, 6);
			expect(fromMiddle(step.to!)).toBeCloseTo(radius, 6);
			const centre = arcCentre(step.from!, arc);
			expect(centre.x).toBeCloseTo(SHAPE.cx, 6);
			expect(centre.y).toBeCloseTo(SHAPE.cy, 6);
		}
	});

	it("keeps both sides straight, parallel to the radial line and half a gap into the slice", () => {
		const startSide = steps[1];
		const endSide = steps[5];
		expect(offRay(startSide.from!, 0.1)).toBeCloseTo(H, 6);
		expect(offRay(startSide.to!, 0.1)).toBeCloseTo(H, 6);
		expect(offRay(endSide.from!, 0.4)).toBeCloseTo(-H, 6);
		expect(offRay(endSide.to!, 0.4)).toBeCloseTo(-H, 6);
	});

	it("rounds each corner with a circle tangent to the side and to the arc it meets", () => {
		const corners = [2, 4, 6, 8].map((i) => {
			const step = steps[i];
			const arc = step.c as Extract<PathCommand, { cmd: "A" }>;
			expect(arc.cmd).toBe("A");
			expect(arc.sweep).toBe(1);
			expect(arc.r).toBeCloseTo(SHAPE.corner, 9);
			return arcCentre(step.from!, arc);
		});
		// inside the outer circle, outside the inner one
		expect(fromMiddle(corners[0])).toBeCloseTo(SHAPE.outer - SHAPE.corner, 6);
		expect(fromMiddle(corners[1])).toBeCloseTo(SHAPE.outer - SHAPE.corner, 6);
		expect(fromMiddle(corners[2])).toBeCloseTo(SHAPE.inner + SHAPE.corner, 6);
		expect(fromMiddle(corners[3])).toBeCloseTo(SHAPE.inner + SHAPE.corner, 6);
		// one corner radius further from the side than the side itself is from the radial line
		expect(offRay(corners[0], 0.1)).toBeCloseTo(H + SHAPE.corner, 6);
		expect(offRay(corners[3], 0.1)).toBeCloseTo(H + SHAPE.corner, 6);
		expect(offRay(corners[1], 0.4)).toBeCloseTo(-(H + SHAPE.corner), 6);
		expect(offRay(corners[2], 0.4)).toBeCloseTo(-(H + SHAPE.corner), 6);
	});

	it("never leaves the ring", () => {
		for (const p of endpoints(donutSlice(SHAPE, 0.1, 0.4))) {
			expect(fromMiddle(p)).toBeLessThanOrEqual(SHAPE.outer + 1e-9);
			expect(fromMiddle(p)).toBeGreaterThanOrEqual(SHAPE.inner - 1e-9);
		}
	});
});

describe("donutSlice, two neighbours", () => {
	it("are one gap apart along the whole shared side", () => {
		const before = walk(donutSlice(SHAPE, 0.1, 0.4));
		const after = walk(donutSlice(SHAPE, 0.4, 0.7));
		const endOfBefore = before[5];
		const startOfAfter = after[1];
		// the side of one is on the near side of the shared radial line, the other's on the far side
		const a = [endOfBefore.from!, endOfBefore.to!].map((p) => offRay(p, 0.4));
		const b = [startOfAfter.from!, startOfAfter.to!].map((p) => offRay(p, 0.4));
		for (const x of a) for (const y of b) expect(y - x).toBeCloseTo(SHAPE.gap, 6);
	});

	it("still touch nothing across the 12 o'clock line", () => {
		const last = donutSlice(SHAPE, 0.9, 1);
		const first = donutSlice(SHAPE, 0, 0.1);
		const endOfLast = walk(last)[5];
		const startOfFirst = walk(first)[1];
		const a = [endOfLast.from!, endOfLast.to!].map((p) => offRay(p, 0));
		const b = [startOfFirst.from!, startOfFirst.to!].map((p) => offRay(p, 0));
		for (const x of a) for (const y of b) expect(y - x).toBeCloseTo(SHAPE.gap, 6);
	});
});

describe("donutSlice, the large-arc flag", () => {
	it("is set for a slice wider than half a turn and only then", () => {
		const big = walk(donutSlice(SHAPE, 0, 0.7));
		const small = walk(donutSlice(SHAPE, 0, 0.3));
		for (const i of [3, 7]) {
			expect((big[i].c as Extract<PathCommand, { cmd: "A" }>).large).toBe(1);
			expect((small[i].c as Extract<PathCommand, { cmd: "A" }>).large).toBe(0);
		}
	});
});

describe("donutSlice, a slice that is the whole chart or nothing", () => {
	it("is a plain ring for a full turn, whatever the way it is asked", () => {
		expect(donutSlice(SHAPE, 0, 1)).toEqual(donutRing(SHAPE));
		expect(donutSlice(SHAPE, 0.25, 1.25)).toEqual(donutRing(SHAPE));
	});

	it("runs the two circles of the ring in opposite directions, so the hole stays empty", () => {
		const arcs = donutRing(SHAPE).filter((c): c is Extract<PathCommand, { cmd: "A" }> => c.cmd === "A");
		expect(arcs.filter((a) => a.r === SHAPE.outer).map((a) => a.sweep)).toEqual([1, 1]);
		expect(arcs.filter((a) => a.r === SHAPE.inner).map((a) => a.sweep)).toEqual([0, 0]);
	});

	it("draws nothing for an empty or reversed slice", () => {
		expect(donutSlice(SHAPE, 0.3, 0.3)).toEqual([]);
		expect(donutSlice(SHAPE, 0.5, 0.2)).toEqual([]);
		expect(donutSlice(SHAPE, 0.2, Number.NaN)).toEqual([]);
	});
});

describe("donutSlice, a corner too big for the ring", () => {
	it("is held to under half the ring's thickness, so the two corners of a side never cross", () => {
		const shape = { ...SHAPE, corner: 15 };
		const thickness = shape.outer - shape.inner;
		const steps = walk(donutSlice(shape, 0.1, 0.4));
		for (const i of [2, 4, 6, 8]) {
			expect((steps[i].c as Extract<PathCommand, { cmd: "A" }>).r).toBeLessThan(thickness / 2);
		}
		// the start side still runs outwards, from the inner corner to the outer one
		expect(fromMiddle(steps[1].to!)).toBeGreaterThan(fromMiddle(steps[1].from!));
		expect(fromMiddle(steps[5].to!)).toBeLessThan(fromMiddle(steps[5].from!));
	});
});

describe("donutSlice, without a corner", () => {
	it("has no rounding arc, only the two circles", () => {
		const arcs = donutSlice({ ...SHAPE, corner: 0 }, 0.1, 0.4).filter((c) => c.cmd === "A");
		expect(arcs).toHaveLength(2);
		expect(arcs.map((a) => (a as Extract<PathCommand, { cmd: "A" }>).r).sort()).toEqual([SHAPE.inner, SHAPE.outer]);
	});
});

describe("donutSlice, thin slices", () => {
	it("shrinks the gap and the corners so a 1 % slice keeps its shape", () => {
		const commands = donutSlice(SHAPE, 0.2, 0.21);
		const [innerFrom, innerTo] = [walk(commands)[7].to!, walk(commands)[7].from!];
		// the inner arc still runs the right way and has some length
		expect(turnOf(innerTo, 0.2) - turnOf(innerFrom, 0.2)).toBeGreaterThan(0);
		for (const p of endpoints(commands)) {
			expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
		}
	});

	it("gives a thin slice a smaller gap than a regular one", () => {
		const thin = walk(donutSlice(SHAPE, 0.2, 0.205))[1];
		expect(Math.abs(offRay(thin.from!, 0.2))).toBeLessThan(H);
	});
});

describe("donutSlice, any distribution", () => {
	// A small deterministic generator, so a failure can be replayed.
	function rng(seed: number) {
		let s = seed;
		return () => {
			s = (s * 1664525 + 1013904223) % 4294967296;
			return s / 4294967296;
		};
	}

	it("keeps every slice finite, inside the ring, inside its own angles and with a growing arc", () => {
		for (let seed = 1; seed <= 300; seed++) {
			const next = rng(seed);
			const count = 1 + Math.floor(next() * 12);
			// some weights tiny, some huge
			const weights = Array.from({ length: count }, () => (next() < 0.25 ? next() * 0.01 : next()) + 1e-3);
			const total = weights.reduce((a, b) => a + b, 0);
			let from = 0;
			for (const w of weights) {
				const to = from + w / total;
				const commands = donutSlice(SHAPE, from, to);
				const span = to - from;
				if (span < 1 - 1e-6) {
					expect(commands.length).toBe(10);
					for (const p of endpoints(commands)) {
						expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
						expect(fromMiddle(p)).toBeLessThanOrEqual(SHAPE.outer + 1e-6);
						expect(fromMiddle(p)).toBeGreaterThanOrEqual(SHAPE.inner - 1e-6);
						// never past the slice's own two radial lines (it would eat its neighbour)
						const rel = turnOf(p, from);
						expect(rel <= span + 1e-9 || rel >= 1 - 1e-9).toBe(true);
					}
					// the arcs run forward: the end point is further round than the start point
					const steps = walk(commands);
					expect(turnOf(steps[3].to!, from)).toBeGreaterThan(turnOf(steps[3].from!, from));
					expect(turnOf(steps[7].from!, from)).toBeGreaterThan(turnOf(steps[7].to!, from));
				}
				from = to;
			}
		}
	});
});

describe("pathData", () => {
	it("writes a closed path with two decimals and no NaN", () => {
		const d = pathData(donutSlice(SHAPE, 0.1, 0.4));
		expect(d.startsWith("M ")).toBe(true);
		expect(d.endsWith(" Z")).toBe(true);
		expect(d).not.toMatch(/NaN|Infinity|undefined/);
		expect(d).toMatch(/A 58\.00 58\.00 0 [01] 1 /);
		expect(d).toMatch(/A 38\.00 38\.00 0 [01] 0 /);
		for (const num of d.match(/-?\d+\.\d+/g) ?? []) expect(num).toMatch(/^-?\d+\.\d{2}$/);
	});
});
