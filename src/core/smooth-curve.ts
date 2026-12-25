/* A rounded line through the points of a chart. Pure, no DOM.

   Monotone cubic interpolation (Steffen's method, what d3's curveMonotoneX does). The line passes through every point,
   and between two neighbours it never goes above the higher one or below the lower one: a smoothed price must not show
   a value that never existed, which a plain spline does at every jump (and it would dip under zero near a price of 0). */

export interface CurvePoint {
	x: number;
	y: number;
}

// The slope of the line at each point. Zero where the direction turns, so the top of a peak is the point itself; elsewhere
// held under twice the slope of each of the two neighbouring segments, which is what keeps the line between its points.
function tangents(points: readonly CurvePoint[]): number[] {
	const n = points.length;
	const width: number[] = [];
	const slope: number[] = [];
	for (let i = 0; i < n - 1; i++) {
		width.push(points[i + 1].x - points[i].x);
		slope.push(width[i] > 0 ? (points[i + 1].y - points[i].y) / width[i] : 0);
	}
	if (n === 2) return [slope[0], slope[0]];

	const m: number[] = new Array<number>(n).fill(0);
	for (let i = 1; i < n - 1; i++) {
		const before = slope[i - 1];
		const after = slope[i];
		if (before * after <= 0) continue;
		const mean = (before * width[i] + after * width[i - 1]) / (width[i - 1] + width[i]);
		m[i] = Math.sign(after) * Math.min(2 * Math.abs(before), 2 * Math.abs(after), Math.abs(mean));
	}
	m[0] = (3 * slope[0] - m[1]) / 2;
	m[n - 1] = (3 * slope[n - 2] - m[n - 2]) / 2;
	return m;
}

/**
 * The `d` of an SVG path through `points`, sorted by x. One point gives a bare move, none an empty string. Coordinates
 * are written with one decimal.
 */
export function smoothCurvePath(points: readonly CurvePoint[]): string {
	if (points.length === 0) return "";
	const at = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`;
	const commands = [`M${at(points[0].x, points[0].y)}`];
	if (points.length > 1) {
		const m = tangents(points);
		for (let i = 0; i < points.length - 1; i++) {
			const from = points[i];
			const to = points[i + 1];
			const third = (to.x - from.x) / 3;
			commands.push(`C${at(from.x + third, from.y + m[i] * third)} ${at(to.x - third, to.y - m[i + 1] * third)} ${at(to.x, to.y)}`);
		}
	}
	return commands.join(" ");
}
