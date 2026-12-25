import { describe, expect, it } from "vitest";
import { smoothCurvePath, type CurvePoint } from "./smooth-curve";

const pts = (...pairs: [number, number][]): CurvePoint[] => pairs.map(([x, y]) => ({ x, y }));

// The path back into its segments: start, two control points, end.
function segments(d: string): CurvePoint[][] {
	const nums = (s: string): CurvePoint => {
		const [x, y] = s.split(",").map(Number);
		return { x, y };
	};
	const [head, ...rest] = d.split(" C");
	let from = nums(head.slice(1));
	return rest.map((chunk) => {
		const [c1, c2, to] = chunk.split(" ").map(nums);
		const segment = [from, c1, c2, to];
		from = to;
		return segment;
	});
}

const bezier = (s: CurvePoint[], t: number): number => {
	const u = 1 - t;
	return u * u * u * s[0].y + 3 * u * u * t * s[1].y + 3 * u * t * t * s[2].y + t * t * t * s[3].y;
};

describe("smoothCurvePath", () => {
	it("draws nothing for no point, a bare move for one", () => {
		expect(smoothCurvePath([])).toBe("");
		expect(smoothCurvePath(pts([3, 4]))).toBe("M3.0,4.0");
	});

	it("passes through every point", () => {
		const points = pts([0, 70], [10, 20], [25, 20], [40, 65], [70, 5]);
		const ends = segments(smoothCurvePath(points)).map((s) => s[3]);
		expect(ends).toEqual(points.slice(1));
	});

	it("is a straight line between two points", () => {
		const [s] = segments(smoothCurvePath(pts([0, 30], [30, 0])));
		expect(bezier(s, 0.25)).toBeCloseTo(22.5, 5);
		expect(bezier(s, 0.5)).toBeCloseTo(15, 5);
	});

	it("keeps a flat stretch flat, the two ends of it included", () => {
		const all = segments(smoothCurvePath(pts([0, 60], [10, 60], [20, 60], [30, 10], [40, 10])));
		for (const s of [all[0], all[1], all[3]]) expect(s.map((p) => p.y)).toEqual([s[0].y, s[0].y, s[0].y, s[0].y]);
	});

	it("never goes past the two points of a segment, whatever the jumps and the spacing (a plain spline does)", () => {
		// A long flat, a jump, a spike one day wide, a fall to zero, uneven holes between the days.
		let seed = 7;
		const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
		const cases = [pts([0, 70], [30, 70], [31, 5], [32, 70], [90, 80], [91, 80])];
		for (let n = 0; n < 200; n++) {
			let x = 0;
			cases.push(
				Array.from({ length: 2 + Math.floor(rnd() * 12) }, () => {
					x += 0.5 + (rnd() < 0.2 ? rnd() * 80 : rnd() * 3);
					return { x, y: rnd() < 0.3 ? 80 : Math.round(rnd() * 80) };
				})
			);
		}
		for (const points of cases) {
			for (const s of segments(smoothCurvePath(points))) {
				const low = Math.min(s[0].y, s[3].y) - 1e-9;
				const high = Math.max(s[0].y, s[3].y) + 1e-9;
				for (let t = 0; t <= 1; t += 0.05) {
					expect(bezier(s, t)).toBeGreaterThanOrEqual(low);
					expect(bezier(s, t)).toBeLessThanOrEqual(high);
				}
			}
		}
	});

	it("survives two points on the same x", () => {
		expect(smoothCurvePath(pts([0, 1], [0, 5], [10, 5]))).not.toMatch(/NaN|Infinity/);
	});
});
