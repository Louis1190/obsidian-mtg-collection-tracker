// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

// Home's "Your movers": the block appears only with something to show, holds its place while the summary is read, and its
// tabs and rows do what they say. The view modules extend and import Obsidian classes: the stand-ins only have to exist.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));
vi.mock("../card-recognition-entry", () => ({}));

import type { CollectionCard } from "../core/card-model";
import type { PricePair } from "../core/price-trend";
import type { MTGCollectionView } from "../view";
import { renderHomeOwnMovers } from "./home-render";

// The Obsidian DOM helpers the block uses.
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
	proto.createSpan = function (this: HTMLElement, o?: { cls?: string; text?: string }) {
		return create.call(this, "span", o);
	};
	proto.addClass = function (this: HTMLElement, c: string) {
		this.classList.add(c);
	};
	proto.removeClass = function (this: HTMLElement, c: string) {
		this.classList.remove(c);
	};
	proto.toggleClass = function (this: HTMLElement, c: string, on: boolean) {
		this.classList.toggle(c, on);
	};
	proto.empty = function (this: HTMLElement) {
		this.replaceChildren();
	};
}

function card(id: string, scryfallId: string, count = 1, finish: CollectionCard["finish"] = "regular"): CollectionCard {
	return {
		id,
		scryfallId,
		name: `Card ${scryfallId}`,
		setCode: "mh3",
		collectorNumber: "1",
		rarity: "rare",
		finish,
		priceUsd: "10.00",
		priceUsdFoil: "20.00",
		priceEur: "9.00",
		priceEurFoil: "18.00",
		priceUsdEtched: "",
		priceEurEtched: "",
		count,
		dateAdded: 0,
	} as unknown as CollectionCard;
}

const DEC_10 = Date.UTC(2026, 11, 10) / 86_400_000;
function summary(pairs: Record<string, PricePair>) {
	return { currency: "usd", asOfDay: DEC_10, tag: "t", listTag: "l", pairOf: (id: string, finish: string) => pairs[`${id}|${finish}`] ?? null };
}

const MOVING = {
	"a|normal": { before: 1000, now: 1300 },
	"b|normal": { before: 1000, now: 1100 },
	"c|normal": { before: 2000, now: 1500 },
};

function makeView(collection: CollectionCard[], peek: unknown, load: () => Promise<unknown> = async () => null) {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const opened: string[] = [];
	const view = {
		homeOwnMoversTab: "rises" as "rises" | "falls",
		plugin: {
			settings: { collection, priceCurrency: "usd" },
			peekPriceSummary: vi.fn(() => peek),
			loadPriceSummary: vi.fn(load),
			cardDisplayImage: (c: CollectionCard) => `img-${c.id}`,
			cardDisplayName: (c: CollectionCard) => c.name,
		},
		renderThumbWithBadge: () => {},
		openCollectionCardDetailById: (id: string) => opened.push(id),
	};
	return { container, view, opened, render: () => renderHomeOwnMovers.call(view as unknown as MTGCollectionView, container) };
}

const block = (container: HTMLElement) => container.querySelector(".mtg-home-own-movers");
const rowNames = (container: HTMLElement, list: number) =>
	Array.from(container.querySelectorAll(".mtg-home-own-movers-list")[list].querySelectorAll(".mtg-home-trends-row-name")).map((e) => e.textContent);

afterEach(() => {
	document.body.replaceChildren();
});

describe("Home — Your movers", () => {
	it("draws the rises and the falls at once when the summary is at hand", () => {
		installHelpers();
		const { container, render } = makeView([card("1", "a"), card("2", "b", 3), card("3", "c")], summary(MOVING));
		render();
		expect(block(container)?.querySelector(".mtg-home-block-title")?.textContent).toBe("Your movers");
		// a: one copy up $3.00, b: three copies up $1.00 each. The same amount: the bigger percentage first.
		expect(rowNames(container, 0)).toEqual(["Card a", "Card b"]);
		expect(rowNames(container, 1)).toEqual(["Card c"]);
		const tabs = Array.from(container.querySelectorAll(".mtg-home-trends-period-btn"));
		expect(tabs.map((t) => [t.textContent, t.classList.contains("is-active")])).toEqual([
			["Rises", true],
			["Falls", false],
		]);
		expect(container.querySelectorAll(".mtg-home-own-movers-list.is-active")).toHaveLength(1);
		expect(container.querySelector(".mtg-home-value-note")?.textContent).toContain("TCGplayer prices, over the 7 days to Dec 10");
		expect(container.querySelector(".mtg-home-trends-row-meta")?.textContent).toBe("3 copies, +$1.00 each");
		// Three rows at most on a side: not tall enough to stand beside two blocks.
		expect(block(container)?.classList.contains("mtg-home-own-movers-tall")).toBe(false);
	});

	it("switches tab without redrawing, and remembers the tab on the view", () => {
		installHelpers();
		const { container, view, render } = makeView([card("1", "a"), card("3", "c")], summary(MOVING));
		render();
		const lists = Array.from(container.querySelectorAll(".mtg-home-own-movers-list"));
		(container.querySelectorAll(".mtg-home-trends-period-btn")[1] as HTMLElement).click();
		expect(lists.map((l) => l.classList.contains("is-active"))).toEqual([false, true]);
		expect(lists.every((l) => l.isConnected)).toBe(true);
		expect(view.homeOwnMoversTab).toBe("falls");
	});

	it("opens the row of the card that holds the most copies", () => {
		installHelpers();
		const { container, opened, render } = makeView([card("small", "a", 1), card("big", "a", 4), card("other", "a", 2)], summary(MOVING));
		render();
		(container.querySelector(".mtg-home-trends-row") as HTMLElement).click();
		expect(opened).toEqual(["big"]);
	});

	it("stands beside two blocks from four rows on a side", () => {
		installHelpers();
		const pairs: Record<string, PricePair> = {};
		const cards: CollectionCard[] = [];
		for (const id of ["p", "q", "r", "s"]) {
			pairs[`${id}|normal`] = { before: 1000, now: 1200 };
			cards.push(card(id, id));
		}
		const { container, render } = makeView(cards, summary(pairs));
		render();
		expect(block(container)?.classList.contains("mtg-home-own-movers-tall")).toBe(true);
	});

	it("draws no block, and asks for nothing, without a summary to use or without cards", () => {
		installHelpers();
		const none = makeView([card("1", "a")], null);
		none.render();
		expect(block(none.container)).toBeNull();
		expect(none.view.plugin.loadPriceSummary).not.toHaveBeenCalled();

		const empty = makeView([], summary(MOVING));
		empty.render();
		expect(block(empty.container)).toBeNull();
		expect(empty.view.plugin.peekPriceSummary).not.toHaveBeenCalled();
	});

	it("draws no block when nothing moved", () => {
		installHelpers();
		const { container, render } = makeView([card("1", "a")], summary({ "a|normal": { before: 1000, now: 1000 } }));
		render();
		expect(block(container)).toBeNull();
	});

	it("holds its place while the summary is read, then fills it", async () => {
		installHelpers();
		let give: (s: unknown) => void = () => {};
		const { container, render } = makeView([card("1", "a")], undefined, () => new Promise((resolve) => (give = resolve)));
		render();
		expect(block(container)?.querySelector(".mtg-price-history-loading")).not.toBeNull();
		give(summary(MOVING));
		await Promise.resolve();
		await Promise.resolve();
		expect(block(container)?.querySelector(".mtg-price-history-loading")).toBeNull();
		expect(rowNames(container, 0)).toEqual(["Card a"]);
	});

	it("goes when no summary comes, and does nothing once Home was rebuilt", async () => {
		installHelpers();
		const gone = makeView([card("1", "a")], undefined, async () => null);
		gone.render();
		expect(block(gone.container)).not.toBeNull();
		await Promise.resolve();
		await Promise.resolve();
		expect(block(gone.container)).toBeNull();

		let give: (s: unknown) => void = () => {};
		const left = makeView([card("1", "a")], undefined, () => new Promise((resolve) => (give = resolve)));
		left.render();
		const kept = block(left.container);
		left.container.remove();
		give(summary(MOVING));
		await Promise.resolve();
		await Promise.resolve();
		expect(kept?.querySelector(".mtg-price-history-loading")).not.toBeNull();
	});
});
