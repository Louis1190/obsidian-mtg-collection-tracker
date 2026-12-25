/* Parts of the two line charts (card detail's price history, ui/card-detail-fx.ts; the collection's value on Home,
   ui/value-history-chart.ts): the round markers, on both, and the fading colour under a curve, on the collection's
   value only. */

// Gradient ids must be unique in the whole document: several charts can be in it at once (a card window over Home).
let gradientCount = 0;

/**
 * The colour under a curve, as SVG markup for setSvgMarkup: full at `top` (the curve's highest point), gone at `bottom`.
 * `line` is the curve's own path, from `firstX` to `lastX`.
 */
export function chartFadeMarkup(line: string, firstX: number, lastX: number, top: number, bottom: number, color: string): string {
	const id = `mtg-chart-fade-${++gradientCount}`;
	return (
		`<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${top.toFixed(1)}" x2="0" y2="${bottom.toFixed(1)}">` +
		`<stop offset="0" stop-color="${color}" stop-opacity="1" />` +
		`<stop offset="1" stop-color="${color}" stop-opacity="0" />` +
		`</linearGradient></defs>` +
		`<path d="${line} L${lastX.toFixed(1)},${bottom} L${firstX.toFixed(1)},${bottom} Z" fill="url(#${id})" stroke="none" />`
	);
}

/**
 * A round marker on a curve. It is an HTML element over the chart and not an SVG circle: the drawing is stretched to its
 * box (preserveAspectRatio="none"), which turned every circle into an ellipse, cut in half on the edges.
 */
export function createChartDot(plot: HTMLElement, color: string, cls?: string): HTMLElement {
	const dot = plot.createDiv({ cls: "mtg-chart-dot" });
	if (cls) dot.addClass(cls);
	dot.setCssProps({ "--mtg-dot-color": color });
	return dot;
}

/** `xFrac` and `yFrac`: the position in the drawing, 0 to 1 from its left and its top. */
export function placeChartDot(dot: HTMLElement, xFrac: number, yFrac: number): void {
	dot.setCssProps({ "--mtg-dot-x": `${xFrac * 100}%`, "--mtg-dot-y": `${yFrac * 100}%` });
}
