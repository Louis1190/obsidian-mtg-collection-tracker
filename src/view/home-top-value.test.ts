// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

// Home's "Top value": ranked by the price of one copy, the figure its tiles show.
// The view modules extend and import Obsidian classes: the stand-ins only have to exist.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));
vi.mock("../card-recognition-entry", () => ({}));

import type { CollectionCard } from "../core/card-model";
import type { MTGCollectionView } from "../view";
import { renderHomeSection } from "./home-render";

// The few Obsidian DOM helpers the section's own frame uses.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	const create = function (this: HTMLElement, tag: string, o?: { cls?: string; text?: string }) {
		const el = this.ownerDocument.createElement(tag);
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		this.appendChild(el);
		return el;
	};
	proto.createEl = create;
	proto.createDiv = function (this: HTMLElement, o?: { cls?: string; text?: string }) {
		return create.call(this, "div", o);
	};
	proto.addClass = function (this: HTMLElement, c: string) {
		this.classList.add(c);
	};
}

function card(name: string, priceUsd: string, count: number): CollectionCard {
	return { id: name, name, finish: "regular", priceUsd, priceUsdFoil: "", priceEur: "", priceEurFoil: "", priceUsdEtched: "", priceEurEtched: "", count, dateAdded: 0 } as unknown as CollectionCard;
}

describe("Home — Top value", () => {
	it("ranks by the price of one copy, whatever the number of copies", () => {
		installHelpers();
		const carousels: { title: string; cards: CollectionCard[] }[] = [];
		const collection = [card("Stack of lands", "7.35", 20), card("Single", "10.00", 1), card("Unpriced", "", 4), card("Pair", "8.00", 2)];
		const view = {
			bodyEl: document.createElement("div"),
			plugin: { settings: { collection, wantlist: [], priceCurrency: "usd" } },
			renderHomePriceAlerts: () => {},
			renderHomeOverview: () => {},
			renderHomeValueHistory: () => {},
			renderHomeOwnMovers: () => {},
			renderHomeBreakdown: () => {},
			renderHomeDecksToFinish: () => {},
			renderHomeMarketTrends: () => {},
			renderHomeRecentCarousel: (_container: HTMLElement, options: { title: string; cards: CollectionCard[] }) => carousels.push(options),
		};

		renderHomeSection.call(view as unknown as MTGCollectionView);

		const top = carousels.find((c) => c.title === "Top value");
		expect(top?.cards.map((c) => c.name)).toEqual(["Single", "Pair", "Stack of lands", "Unpriced"]);
	});
});
