import { ColorSlice, ManaCurveBucket, TypeSlice } from "../core/deck-stats";
import { donutSlice, pathData, type DonutShape } from "../core/donut";
import { setSvgMarkup } from "./svg-markup";
import { formatCount } from "../core/number-format";

/* -------------------------------------------------------------------------- */
/* My Decks "Stats" view (2026-09-02) — 3 hand-drawn charts, no charting */
/* library (same stance already established for the "Price history" chart, */
/* see card-detail-fx.ts/CLAUDE.md: nothing in this plugin depends on an */
/* external library for a need of this size). Colored via CSS classes */
/* (styles.css), never SVG text with a direct fill — same convention as the */
/* rest of this plugin for a <text> embedded in SVG. Unlike the "Price */
/* history" chart, no preserveAspectRatio="none" here (nothing to stretch */
/* independently in X/Y like a time series): the default viewBox (xMidYMid */
/* meet) is enough, so classic SVG text stays correctly proportioned at any */
/* size — no need for the "labels in HTML on top" fallback that that chart */
/* had to use for this same reason. */
/* -------------------------------------------------------------------------- */

const CURVE_WIDTH = 400;
const CURVE_HEIGHT = 190;
const CURVE_BAR_GAP = 8;
const CURVE_BOTTOM_RESERVE = 22; // height reserved at the bottom for the CMC labels
// Height reserved at the TOP for the count label of the tallest bar — a real
// bug found by checking in the browser, not just by re-reading the code:
// without this reserve, a bar reaching 100% of plotHeight places its <text>
// at `y - 5`, hence ABOVE y=0 (outside the viewBox) — a root <svg> silently
// clips everything that exceeds its viewBox by default (no
// overflow:visible), so this label simply vanished for the tallest bin,
// precisely the one where the number is most important to read.
const CURVE_TOP_RESERVE = 16;

export function renderManaCurveChart(container: HTMLElement, buckets: ManaCurveBucket[]) {
	container.createDiv({ cls: "mtg-deck-stats-title", text: "Mana curve" });
	const total = buckets.reduce((s, b) => s + b.count, 0);
	if (total === 0) {
		container.createDiv({ cls: "mtg-deck-stats-empty", text: "No non-land spells in this deck yet." });
		return;
	}
	const maxCount = Math.max(1, ...buckets.map((b) => b.count));
	const n = buckets.length;
	const barWidth = (CURVE_WIDTH - CURVE_BAR_GAP * (n - 1)) / n;
	const baseline = CURVE_HEIGHT - CURVE_BOTTOM_RESERVE;
	const plotHeight = baseline - CURVE_TOP_RESERVE;
	const bars = buckets
		.map((b, i) => {
			const x = i * (barWidth + CURVE_BAR_GAP);
			// A floor height of 2px for a non-empty bin: a bar at 1px or less becomes
			// visually indistinguishable from an empty bar, whereas the count above
			// (see countLabel) does show that there really is at least one card.
			const h = b.count > 0 ? Math.max((b.count / maxCount) * plotHeight, 2) : 0;
			const y = baseline - h;
			const countLabel =
				b.count > 0
					? `<text x="${x + barWidth / 2}" y="${y - 5}" text-anchor="middle" class="mtg-deck-stats-bar-count">${formatCount(b.count)}</text>`
					: "";
			return `<rect x="${x}" y="${y}" width="${barWidth}" height="${h}" rx="3" class="mtg-deck-stats-bar" />${countLabel}<text x="${x + barWidth / 2}" y="${CURVE_HEIGHT - 6}" text-anchor="middle" class="mtg-deck-stats-bar-label">${b.label}</text>`;
		})
		.join("");
	const wrap = container.createDiv({ cls: "mtg-deck-stats-svg-wrap" });
	setSvgMarkup(wrap, `<svg viewBox="0 0 ${CURVE_WIDTH} ${CURVE_HEIGHT}" class="mtg-deck-stats-svg" role="img" aria-label="Mana curve">${bars}</svg>`);
}

const PIE_SIZE = 120;
const PIE_CENTER = PIE_SIZE / 2;
// Text that goes into a markup string (the hole, the aria label): a currency symbol or a label must not be
// able to open a tag. setSvgMarkup would drop the tag anyway; this keeps the text what it was written as.
function escapeText(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const PIE_SHAPE: DonutShape ={ cx: PIE_CENTER, cy: PIE_CENTER, outer: 58, inner: 40, gap: 2.2, corner: 3.4 };

// showTitle=false (2026-09-23, Home's "Breakdown" block, home-render.ts):
// that block already carries its own icon+title via makeHomeBlock, so this
// function's own internal title would just double it up — the Deck Stats modal call site (unchanged, no 3rd argument)
// keeps its title exactly as before via the default.
// What a caller may change without a second drawing function (2026-11-23: the "Owned cards" chart of the Deck
// Stats window and the tabs of Home's breakdown block use this one). Every field is optional and the defaults are
// what the colour and rarity charts always showed.
export interface PieChartOptions {
	/** The chart's title, when `showTitle` is true. */
	title?: string;
	ariaLabel?: string;
	/** Text in the hole. Default: the total number of cards. */
	centre?: { value: string; unit: string };
	/** How an amount is written in the legend and in the default centre. Default: a whole number. */
	formatAmount?: (amount: number) => string;
	emptyText?: string;
	/** The percentage in a column of its own, instead of "13 (34%)". */
	percentColumn?: boolean;
	/** The number of lines the legend keeps whatever it holds, so that charts shown in turn in the same place all
	 * have the same height. The empty chart keeps it too. */
	legendRows?: number;
}

// Invisible lines, built like real ones (same classes, hence the same height at any font size): what a legend
// shorter than `rows` is filled up with.
function padLegend(legend: HTMLElement, rows: number, used: number) {
	for (let i = used; i < rows; i++) {
		const filler = legend.createDiv({ cls: "mtg-deck-stats-legend-row is-filler", attr: { "aria-hidden": "true" } });
		filler.createDiv({ cls: "mtg-deck-stats-legend-swatch" });
		filler.createSpan({ cls: "mtg-deck-stats-legend-label", text: "\u00a0" });
	}
}

function pieSvg(paths: string, ariaLabel: string): string {
	return `<svg viewBox="0 0 ${PIE_SIZE} ${PIE_SIZE}" class="mtg-deck-stats-svg mtg-deck-stats-pie" role="img" aria-label="${escapeText(ariaLabel)}">${paths}</svg>`;
}

function createPieRow(container: HTMLElement) {
	const row = container.createDiv({ cls: "mtg-deck-stats-pie-row" });
	const wrap = row.createDiv({ cls: "mtg-deck-stats-svg-wrap mtg-deck-stats-pie-wrap" });
	const legend = row.createDiv({ cls: "mtg-deck-stats-legend" });
	return { wrap, legend };
}

export function renderColorPieChart(container: HTMLElement, slices: ColorSlice[], showTitle = true, options: PieChartOptions = {}) {
	if (showTitle) container.createDiv({ cls: "mtg-deck-stats-title", text: options.title ?? "Color breakdown" });
	const total = slices.reduce((s, sl) => s + sl.count, 0);
	const ariaLabel = options.ariaLabel ?? "Color breakdown";
	const legendRows = options.legendRows ?? 0;
	if (total === 0) {
		const emptyText = options.emptyText ?? "No cards to break down yet.";
		if (legendRows === 0) {
			container.createDiv({ cls: "mtg-deck-stats-empty", text: emptyText });
			return;
		}
		// A height to keep: an empty ring and an empty legend, the message laid over it (CSS), so that a message
		// that wraps cannot make the chart any taller.
		const { wrap, legend } = createPieRow(container);
		const ring = pathData(donutSlice(PIE_SHAPE, 0, 1));
		setSvgMarkup(wrap, pieSvg(`<path d="${ring}" class="mtg-deck-stats-pie-empty" />`, ariaLabel));
		padLegend(legend, legendRows, 0);
		legend.createDiv({ cls: "mtg-deck-stats-empty", text: emptyText });
		return;
	}
	const formatAmount = options.formatAmount ?? formatCount;
	let counted = 0;
	const paths = slices
		.filter((s) => s.count > 0)
		.map((s) => {
			const from = counted / total;
			counted += s.count;
			const d = pathData(donutSlice(PIE_SHAPE, from, counted / total));
			// Real color (GROUP_LABEL_HEX, core/card-sorting.ts) directly as the fill
			// — not a theme-dependent value like the rest of this file (var(--...)):
			// these 5 colors of mana/Multicolor/Land/Colorless are facts about the
			// deck itself, not an interface tint that must adapt to the light/dark
			// theme.
			return `<path d="${d}" fill="${s.color}" />`;
		})
		.join("");
	// The hole says what the whole is: the number of cards, in the same unit as the legend's counts.
	const hole = options.centre ?? { value: formatAmount(total), unit: total === 1 ? "card" : "cards" };
	const centre =
		`<text x="${PIE_CENTER}" y="${PIE_CENTER + 1}" text-anchor="middle" class="mtg-deck-stats-pie-total">${escapeText(hole.value)}</text>` +
		`<text x="${PIE_CENTER}" y="${PIE_CENTER + 12}" text-anchor="middle" class="mtg-deck-stats-pie-unit">${escapeText(hole.unit)}</text>`;
	const { wrap, legend } = createPieRow(container);
	setSvgMarkup(wrap, pieSvg(`${paths}${centre}`, ariaLabel));

	slices.forEach((s) => {
		const row = legend.createDiv({ cls: "mtg-deck-stats-legend-row" });
		const swatch = row.createDiv({ cls: "mtg-deck-stats-legend-swatch" });
		swatch.style.background = s.color;
		row.createSpan({ cls: "mtg-deck-stats-legend-label", text: s.label });
		const pct = Math.round((s.count / total) * 100);
		const amount = formatAmount(s.count);
		row.createSpan({ cls: "mtg-deck-stats-legend-count", text: options.percentColumn ? amount : `${amount} (${pct}%)` });
		if (options.percentColumn) row.createSpan({ cls: "mtg-deck-stats-legend-percent", text: `${pct}%` });
	});
	padLegend(legend, legendRows, slices.length);
}

// Horizontal bars in HTML/CSS rather than SVG (unlike the two charts above)
// — a horizontal bar of variable width is done as simply (and more
// readably, no coordinate calculation) with a plain `width: X%` in CSS as
// with an SVG <rect>, for a real benefit here: the type labels (e.g.
// "Planeswalker") are of very unequal length, normal HTML text handles them
// natively without reserving a fixed width as an SVG <text> would.
export function renderTypeBarChart(container: HTMLElement, slices: TypeSlice[]) {
	container.createDiv({ cls: "mtg-deck-stats-title", text: "Card types" });
	if (slices.length === 0) {
		container.createDiv({ cls: "mtg-deck-stats-empty", text: "No cards to break down yet." });
		return;
	}
	const maxCount = Math.max(...slices.map((s) => s.count));
	const list = container.createDiv({ cls: "mtg-deck-stats-typebar-list" });
	slices.forEach((s) => {
		const row = list.createDiv({ cls: "mtg-deck-stats-typebar-row" });
		row.createDiv({ cls: "mtg-deck-stats-typebar-label", text: s.label });
		const track = row.createDiv({ cls: "mtg-deck-stats-typebar-track" });
		const fill = track.createDiv({ cls: "mtg-deck-stats-typebar-fill" });
		fill.style.width = `${Math.max((s.count / maxCount) * 100, 2)}%`;
		row.createDiv({ cls: "mtg-deck-stats-typebar-count", text: formatCount(s.count) });
	});
}
