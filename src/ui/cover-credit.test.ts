// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// An artwork standing for a list, a deck or a card to choose is shown with its artist's name, and the copyright is
// written once under the pictures (Scryfall's image rules).
// setIcon records which icon was asked for, on the element that was to receive it.
vi.mock("obsidian", () => ({ setIcon: (el: HTMLElement, name: string) => el.setAttribute("data-icon", name), Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));

import type { Cover } from "../core/price";
import { renderCoverPickerScreen, renderMergeTargetScreen } from "../modals/entity-settings-screens";
import { addCoverCopyrightIfShown, addCoverCredit, COVER_ART_CLASS, renderPickerMeta } from "./cover-credit";

// Obsidian's DOM helpers are not in jsdom.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	type Info = { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
	const create = function (this: HTMLElement, tag: string, o?: Info) {
		const el = this.ownerDocument.createElement(tag);
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		for (const [name, value] of Object.entries(o?.attr ?? {})) el.setAttribute(name, value);
		this.appendChild(el);
		return el;
	};
	proto.createEl = create;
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
}

const COPYRIGHT = "Card art ™ & © Wizards of the Coast";
let root: HTMLElement;

beforeEach(() => {
	installHelpers();
	document.body.innerHTML = "";
	root = document.body.appendChild(document.createElement("div"));
});

const texts = (selector: string) => Array.from(root.querySelectorAll(selector)).map((el) => el.textContent);
const copyright = () => texts(".mtg-cover-copyright");

describe("the credit helpers", () => {
	it("name the artist, and say nothing for a card whose artist is not stored", () => {
		addCoverCredit(root, "  John Avon ");
		addCoverCredit(root, "");
		addCoverCredit(root, undefined);
		expect(texts(".mtg-cover-credit")).toEqual(["John Avon"]);
	});

	it("put a brush in front of the name, in place of a word", () => {
		addCoverCredit(root, "John Avon");
		const credit = root.querySelector(".mtg-cover-credit")!;
		expect(Array.from(credit.children).map((c) => [c.className, c.getAttribute("data-icon"), c.textContent])).toEqual([
			["mtg-cover-credit-icon", "brush", ""],
			["", null, "John Avon"],
		]);
	});

	it("write the copyright only under something that shows an artwork", () => {
		const pictures = root.createDiv();
		pictures.createDiv();
		addCoverCopyrightIfShown(root, pictures);
		expect(copyright()).toEqual([]);
		pictures.createDiv({ cls: COVER_ART_CLASS });
		addCoverCopyrightIfShown(root, pictures);
		expect(copyright()).toEqual([COPYRIGHT]);
	});

	it("put the artist at the end of a picker tile's line, only for a tile with a picture", () => {
		renderPickerMeta(root, "3 cards", { image: "a.jpg", artist: "Ann" });
		renderPickerMeta(root, "0 cards", { image: "", artist: "Nobody" });
		renderPickerMeta(root, "1 cards", undefined);
		expect(texts(".mtg-copy-card-gallery-foot")).toEqual(["3 cardsAnn", "0 cards", "1 cards"]);
	});
});

describe("the merge screen", () => {
	const merge = (candidates: { id: string; name: string; cover?: Cover; totalQty: number }[]) =>
		renderMergeTargetScreen(root, { noun: "list", currentName: "Here", candidates, onChoose: () => {}, onCancel: () => {} });
	const withArt = { id: "a", name: "Art", totalQty: 3, cover: { image: "a.jpg", artist: "Ann" } };
	const without = { id: "b", name: "Bare", totalQty: 0, cover: { image: "", artist: "" } };

	it("names the artist on the tile with a picture, and the copyright once under them", () => {
		merge([withArt, without, { ...withArt, id: "c", name: "Art too" }]);
		expect(texts(".mtg-cover-credit")).toEqual(["Ann", "Ann"]);
		expect(copyright()).toEqual([COPYRIGHT]);
		// Under the tiles, inside the area that scrolls with them.
		expect(root.querySelector(".mtg-copy-card-gallery")!.lastElementChild!.className).toBe("mtg-cover-copyright");
	});

	it("has no line with no picture, and keeps one line through a search", () => {
		merge([without]);
		expect(copyright()).toEqual([]);
		root.innerHTML = "";
		merge([withArt, without]);
		const search = root.querySelector("input")!;
		search.value = "ar";
		search.dispatchEvent(new Event("input"));
		expect(copyright()).toEqual([COPYRIGHT]);
		search.value = "bare";
		search.dispatchEvent(new Event("input"));
		expect(copyright()).toEqual([]);
	});
});

describe("the cover chooser", () => {
	const card = (key: string, artist: string | undefined, art = `${key}.jpg`) => ({ key, name: key, artCropUrl: art, imageUrl: "", artist });
	const choose = (cards: ReturnType<typeof card>[]) =>
		renderCoverPickerScreen(root, { noun: "list", cards, currentKey: undefined, save: () => {}, onDone: () => {}, onCancel: () => {} });

	it("names each artwork's artist under its card, and the copyright once at the end of the grid", () => {
		choose([card("one", "Ann"), card("two", undefined), card("three", "Cy", "")]);
		const tiles = Array.from(root.querySelectorAll(".mtg-cover-picker-tile")).map((t) => t.textContent);
		// "Automatic", a credited artwork, one whose artist is unknown, a card with no picture at all.
		expect(tiles).toEqual(["Automatic", "oneAnn", "two", "three"]);
		expect(copyright()).toEqual([COPYRIGHT]);
		expect(root.querySelector(".mtg-cover-picker-grid")!.lastElementChild!.className).toBe("mtg-cover-copyright");
	});

	it("keeps the copyright for pictures whose artists are all unknown", () => {
		choose([card("two", undefined)]);
		expect(copyright()).toEqual([COPYRIGHT]);
	});
});
