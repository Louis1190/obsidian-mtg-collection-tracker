// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// A gallery tile drawn on a card's artwork names its artist (Scryfall's image rules, ui/cover-credit.ts).
// The view modules extend and import Obsidian classes: the stand-ins only have to exist.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));
vi.mock("../card-recognition-entry", () => ({}));

import { ALL_CARDS_ID, ALL_WANTED_ID } from "../core/data-model";
import type { Cover } from "../core/price";
import type { MTGCollectionView } from "../view";
import { renderListTile } from "./collection-render";
import { renderWantlistTile } from "./wantlist-render";

// Obsidian's DOM helpers are not in jsdom.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	type Info = { cls?: string; text?: string; attr?: Record<string, string> };
	const create = function (this: HTMLElement, tag: string, o?: Info) {
		const el = this.ownerDocument.createElement(tag);
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		this.appendChild(el);
		return el;
	};
	proto.createDiv = function (this: HTMLElement, o?: Info) {
		return create.call(this, "div", o);
	};
	proto.createSpan = function (this: HTMLElement, o?: Info) {
		return create.call(this, "span", o);
	};
	proto.empty = function (this: HTMLElement) {
		this.textContent = "";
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
	proto.setText = function (this: HTMLElement, text: string) {
		this.textContent = text;
	};
}

beforeEach(() => {
	installHelpers();
	document.body.innerHTML = "";
});

const view = {
	plugin: {
		settings: { priceCurrency: "eur" },
		peekPriceTrend: () => null,
	},
	listGallerySelectMode: false,
	wantlistGallerySelectMode: false,
	selectedListIds: new Set<string>(),
	selectedWantlistIds: new Set<string>(),
} as unknown as MTGCollectionView;

const art: Cover = { image: "https://img/a.jpg", artist: "John Avon" };
const group = (cover: Cover, id = "l1") => ({ id, name: "Binder", cards: [], totalQty: 3, totalValue: 12, cover });

function tileOf(draw: (grid: HTMLElement) => void) {
	const grid = document.body.appendChild(document.createElement("div"));
	draw(grid);
	return grid.querySelector<HTMLElement>(".mtg-set-tile")!;
}

describe.each([
	["a list", renderListTile, ALL_CARDS_ID],
	["a wantlist", renderWantlistTile, ALL_WANTED_ID],
] as const)("the gallery tile of %s", (_, render, virtualId) => {
	it("names the artist at the end of its last line, beside the value", () => {
		const tile = tileOf((grid) => render.call(view, grid, group(art) as never));
		expect(tile.classList.contains("mtg-has-cover-art")).toBe(true);
		const foot = tile.querySelector(".mtg-set-tile-foot")!;
		expect(Array.from(foot.children).map((c) => c.className.split(" ")[0])).toEqual(["mtg-set-tile-value", "mtg-cover-credit"]);
		expect(foot.lastElementChild!.textContent).toBe("John Avon");
	});

	it("says nothing without a picture, or for an artist that is not stored", () => {
		const bare = tileOf((grid) => render.call(view, grid, group({ image: "", artist: "Nobody" }) as never));
		expect(bare.querySelector(".mtg-cover-credit")).toBeNull();
		expect(bare.classList.contains("mtg-has-cover-art")).toBe(false);
		document.body.innerHTML = "";
		const unknown = tileOf((grid) => render.call(view, grid, group({ ...art, artist: "" }) as never));
		expect(unknown.querySelector(".mtg-cover-credit")).toBeNull();
		// Still counted for the copyright line under the gallery.
		expect(unknown.classList.contains("mtg-has-cover-art")).toBe(true);
	});

	it("says nothing on the two pinned tiles, which draw no picture", () => {
		for (const draw of [
			(grid: HTMLElement) => render.call(view, grid, group(art) as never, true),
			(grid: HTMLElement) => render.call(view, grid, group(art, virtualId) as never),
		]) {
			document.body.innerHTML = "";
			const tile = tileOf(draw);
			expect(tile.querySelector(".mtg-set-tile-bg")).toBeNull();
			expect(tile.querySelector(".mtg-cover-credit")).toBeNull();
			expect(tile.classList.contains("mtg-has-cover-art")).toBe(false);
		}
	});
});
