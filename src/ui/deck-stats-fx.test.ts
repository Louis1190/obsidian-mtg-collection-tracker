// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { renderColorPieChart, type PieChartOptions } from "./deck-stats-fx";
import type { ColorSlice } from "../core/deck-stats";

type ElOptions = { cls?: string; text?: string; attr?: Record<string, string> };

// Obsidian's DOM helpers are not in jsdom: the ones the chart uses.
beforeEach(() => {
	const proto = Element.prototype as unknown as Record<string, unknown>;
	const create = (parent: Element, tag: string, o?: ElOptions) => {
		const el = parent.ownerDocument.createElement(tag);
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		for (const [name, value] of Object.entries(o?.attr ?? {})) el.setAttribute(name, value);
		parent.appendChild(el);
		return el;
	};
	proto.createDiv = function (this: Element, o?: ElOptions) {
		return create(this, "div", o);
	};
	proto.createSpan = function (this: Element, o?: ElOptions) {
		return create(this, "span", o);
	};
	proto.empty = function (this: Element) {
		this.replaceChildren();
	};
	document.body.innerHTML = "";
});

const SLICES: ColorSlice[] = [
	{ label: "White", count: 3, color: "#ffffff" },
	{ label: "Blue", count: 1, color: "#0000ff" },
];

function draw(slices: ColorSlice[], options?: PieChartOptions) {
	const host = document.createElement("div");
	document.body.appendChild(host);
	renderColorPieChart(host, slices, false, options);
	return host;
}

const lines = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLElement>(".mtg-deck-stats-legend-row"));
const real = (host: HTMLElement) => lines(host).filter((l) => !l.classList.contains("is-filler"));
const fillers = (host: HTMLElement) => lines(host).filter((l) => l.classList.contains("is-filler"));
const cells = (line: HTMLElement) => Array.from(line.children).map((c) => c.textContent);

describe("renderColorPieChart — the legend without options (Deck stats)", () => {
	it("keeps the count and its share in one cell, with no extra line", () => {
		const host = draw(SLICES);
		expect(real(host).map(cells)).toEqual([
			["", "White", "3 (75%)"],
			["", "Blue", "1 (25%)"],
		]);
		expect(fillers(host)).toHaveLength(0);
		expect(host.querySelector(".mtg-deck-stats-legend-percent")).toBeNull();
	});

	it("shows only the message when there is nothing", () => {
		const host = draw([], { emptyText: "Nothing here." });
		expect(host.children).toHaveLength(1);
		expect(host.textContent).toBe("Nothing here.");
		expect(host.querySelector("svg")).toBeNull();
	});
});

describe("renderColorPieChart — Home's table legend", () => {
	it("puts the percentage in a cell of its own, after the amount", () => {
		const host = draw(SLICES, { percentColumn: true, formatAmount: (n) => `$${n}` });
		expect(real(host).map(cells)).toEqual([
			["", "White", "$3", "75%"],
			["", "Blue", "$1", "25%"],
		]);
		expect(real(host)[0].lastElementChild!.className).toBe("mtg-deck-stats-legend-percent");
	});

	it("fills a short legend up to the wanted number of lines, after the real ones, hidden from screen readers", () => {
		const host = draw(SLICES, { legendRows: 5 });
		expect(lines(host)).toHaveLength(5);
		expect(lines(host).map((l) => l.classList.contains("is-filler"))).toEqual([false, false, true, true, true]);
		for (const filler of fillers(host)) {
			expect(filler.getAttribute("aria-hidden")).toBe("true");
			// Something to give the line its height: a label that is not empty.
			expect(filler.querySelector(".mtg-deck-stats-legend-label")!.textContent).toBe(" ");
			expect(filler.querySelector(".mtg-deck-stats-legend-swatch")).not.toBeNull();
		}
	});

	it("adds no line to a legend that is already long enough", () => {
		expect(lines(draw(SLICES, { legendRows: 2 }))).toHaveLength(2);
		expect(lines(draw(SLICES, { legendRows: 1 }))).toHaveLength(2);
	});

	it("keeps the same structure and lines when there is nothing to show, with the message over them", () => {
		const host = draw([], { legendRows: 4, emptyText: "Nothing priced.", ariaLabel: "By value" });
		const row = host.querySelector(".mtg-deck-stats-pie-row")!;
		expect(Array.from(row.children).map((c) => c.classList.contains("mtg-deck-stats-pie-wrap"))).toEqual([true, false]);
		expect(fillers(host)).toHaveLength(4);
		expect(real(host)).toHaveLength(0);
		expect(host.querySelector(".mtg-deck-stats-legend > .mtg-deck-stats-empty")!.textContent).toBe("Nothing priced.");
		const svg = host.querySelector("svg")!;
		expect(svg.getAttribute("aria-label")).toBe("By value");
		expect(svg.querySelectorAll("path.mtg-deck-stats-pie-empty")).toHaveLength(1);
		expect(svg.querySelector("path")!.getAttribute("d")!.length).toBeGreaterThan(0);
		expect(svg.querySelector("text")).toBeNull();
	});
});
