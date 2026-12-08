// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// The cover chooser of a list, wantlist or deck: one tile per picture, however many rows hold it.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));

import { renderCoverPickerScreen, type CoverCard } from "./entity-settings-screens";

// Obsidian's DOM helpers are not in jsdom.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	type Info = { cls?: string; text?: string; attr?: Record<string, string> };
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
	proto.addClass = function (this: HTMLElement, c: string) {
		this.classList.add(c);
	};
	proto.removeClass = function (this: HTMLElement, c: string) {
		this.classList.remove(c);
	};
}

let root: HTMLElement;
let saved: (string | undefined)[];

beforeEach(() => {
	installHelpers();
	document.body.innerHTML = "";
	root = document.body.appendChild(document.createElement("div"));
	saved = [];
});

const FILE = "https://cards.scryfall.io/art/front/a/b/ab";
const row = (key: string, name: string, art: string, artist = "Ann"): CoverCard => ({ key, name, artCropUrl: art, imageUrl: "", artist });

const choose = (cards: CoverCard[], currentKey?: string) =>
	renderCoverPickerScreen(root, { noun: "list", cards, currentKey, save: (key) => saved.push(key), onDone: () => {}, onCancel: () => {} });

// Every tile after "Automatic".
const tiles = () => Array.from(root.querySelectorAll<HTMLElement>(".mtg-cover-picker-tile")).slice(1);
const titles = () => tiles().map((t) => t.querySelector(".mtg-cover-picker-tile-title")!.textContent);
const selected = () => Array.from(root.querySelectorAll(".mtg-cover-picker-tile.is-selected")).map((t) => t.querySelector(".mtg-cover-picker-tile-title")!.textContent);
const save = () => Array.from(root.querySelectorAll("button")).find((b) => b.textContent === "Save")!.click();

describe("the cover chooser's tiles", () => {
	it("show each picture once, however many copies of it the list holds", () => {
		choose([
			row("en", "Forest", `${FILE}1.webp?1`),
			row("fr", "Forest", `${FILE}1.webp?1`),
			// Saved at another time: the same file under another version stamp.
			row("played", "Forest", `${FILE}1.webp?2`),
			// Another printing of the same card: another picture, kept.
			row("other", "Forest", `${FILE}2.webp?1`),
			row("island", "Island", `${FILE}3.webp`),
		]);
		expect(titles()).toEqual(["Forest", "Forest", "Island"]);
	});

	it("know an address saved in Scryfall's former format as the same picture", () => {
		choose([row("old", "Forest", "https://cards.scryfall.io/art_crop/front/a/b/ab1.jpg?1"), row("new", "Forest", `${FILE}1.webp?1`)]);
		expect(titles()).toEqual(["Forest"]);
	});

	it("keep cards with no picture apart by name", () => {
		choose([row("a", "Forest", ""), row("b", "Forest", ""), row("c", "Island", "")]);
		expect(titles()).toEqual(["Forest", "Island"]);
	});

	it("name the artist when only a later copy has it stored", () => {
		choose([row("en", "Forest", `${FILE}1.webp`, ""), row("fr", "Forest", `${FILE}1.webp`, "John Avon")]);
		expect(tiles()[0].querySelector(".mtg-cover-credit")!.textContent).toBe("John Avon");
	});

	it("mark the current cover when it is a later copy, and keep it on Save", () => {
		const cards = [row("en", "Forest", `${FILE}1.webp`), row("fr", "Forest", `${FILE}1.webp`), row("island", "Island", `${FILE}3.webp`)];
		choose(cards, "fr");
		expect(selected()).toEqual(["Forest"]);
		save();
		// Away and back to the same picture: still the copy that was chosen.
		tiles()[1].click();
		tiles()[0].click();
		save();
		expect(saved).toEqual(["fr", "fr"]);
		// The rows handed in are left as they were.
		expect(cards.map((c) => c.key)).toEqual(["en", "fr", "island"]);
	});

	it("save the first copy of a picture chosen anew", () => {
		choose([row("island", "Island", `${FILE}3.webp`), row("en", "Forest", `${FILE}1.webp`), row("fr", "Forest", `${FILE}1.webp`)], "island");
		tiles()[1].click();
		save();
		expect(saved).toEqual(["en"]);
	});

	it("show a deck's card held on two boards once, selected once", () => {
		choose([row("id1", "Sol Ring", `${FILE}4.webp`), row("id1", "Sol Ring", `${FILE}4.webp`)], "id1");
		expect(titles()).toEqual(["Sol Ring"]);
		expect(selected()).toEqual(["Sol Ring"]);
	});
});
