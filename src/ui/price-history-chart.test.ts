// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

// card-detail-fx.ts imports Obsidian's Platform/setIcon at load.
vi.mock("obsidian", () => ({ Platform: { isMobile: false }, setIcon: () => {} }));

import { renderPriceHistoryChart } from "./card-detail-fx";

// Obsidian's DOM helpers are not in jsdom: the ones the chart uses.
beforeEach(() => {
	const proto = Element.prototype as unknown as Record<string, unknown>;
	const make = (tag: string) =>
		function (this: Element, o?: { cls?: string; text?: string }) {
			const el = this.ownerDocument.createElement(tag);
			if (o?.cls) el.className = o.cls;
			if (o?.text) el.textContent = o.text;
			this.appendChild(el);
			return el;
		};
	proto.createDiv = make("div");
	proto.createSpan = make("span");
	proto.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
		for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
	};
	proto.empty = function (this: Element) {
		this.replaceChildren();
	};
	proto.addClass = function (this: Element, c: string) {
		this.classList.add(c);
	};
	proto.removeClass = function (this: Element, c: string) {
		this.classList.remove(c);
	};
});

const days = (prices: number[]) => prices.map((price, i) => ({ date: `2026-11-0${i + 1}`, price }));

describe("renderPriceHistoryChart — the curves", () => {
	it("draws each one as a line only, with no colour or gradient under it", () => {
		const host = document.createElement("div");
		renderPriceHistoryChart(
			host,
			{
				series: [
					{ vendor: "cardkingdom", currency: "usd", points: days([5, 6, 4]) },
					{ vendor: "tcgplayer", currency: "usd", points: days([3, 3, 2]) },
				],
			} as unknown as Parameters<typeof renderPriceHistoryChart>[1],
			"usd",
			undefined
		);
		const svg = host.querySelector("svg")!;
		const curves = Array.from(svg.querySelectorAll("path"));
		expect(curves.map((c) => c.getAttribute("fill"))).toEqual(["none", "none"]);
		expect(svg.querySelectorAll("defs, mask, rect, polygon")).toHaveLength(0);
	});
});
