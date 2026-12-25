// @vitest-environment jsdom
// The deck and wantlist settings windows: what is typed or chosen and not saved yet (the name, a deck's format and bracket)
// survives a redraw of the window (the cover and icon screens, and back), and is what "Save and close" writes. The list window
// already did this for its name; these two did not, and a bracket chosen just before opening "Cover image" came back empty.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type MTGCollectionPlugin from "../plugin";
import type { MTGCollectionView } from "../view";

vi.mock("obsidian", () => ({
	setIcon: () => {},
	Platform: {},
	Notice: class {},
	Modal: class {
		containerEl = document.createElement("div");
		modalEl = document.createElement("div");
		contentEl = document.createElement("div");
		constructor() {
			this.containerEl.appendChild(this.modalEl);
			this.modalEl.appendChild(this.contentEl);
		}
		open(this: { containerEl: HTMLElement; onOpen: () => void }) {
			document.body.appendChild(this.containerEl);
			this.onOpen();
		}
		close(this: { containerEl: HTMLElement; onClose: () => void }) {
			this.containerEl.remove();
			this.onClose();
		}
	},
}));
vi.mock("../ui/modal-animation", () => ({
	applyModalOpenAnimation: () => {},
	addModalCloseButton: () => {},
	closeModalAnimated: (_modal: unknown, superClose: () => void) => superClose(),
}));

import { DeckSettingsModal } from "./deck-settings-modal";
import { WantlistSettingsModal } from "./wantlist-settings-modal";

// Obsidian's DOM helpers are not in jsdom: the ones these windows use.
interface Options {
	cls?: string;
	text?: string;
	value?: string;
	type?: string;
	placeholder?: string;
	attr?: Record<string, string>;
}
const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
const make = (parent: HTMLElement, tag: string, o: Options = {}) => {
	const el = document.createElement(tag);
	if (o.cls) el.className = o.cls;
	if (o.text) el.textContent = o.text;
	for (const name of ["type", "placeholder"] as const) if (o[name]) el.setAttribute(name, o[name]);
	if (o.value !== undefined) el.setAttribute("value", o.value);
	for (const [name, value] of Object.entries(o.attr ?? {})) el.setAttribute(name, value);
	parent.appendChild(el);
	return el;
};
proto.createEl = function (this: HTMLElement, tag: string, o?: Options) {
	return make(this, tag, o);
};
proto.createDiv = function (this: HTMLElement, o?: Options) {
	return make(this, "div", o);
};
proto.createSpan = function (this: HTMLElement, o?: Options) {
	return make(this, "span", o);
};
proto.empty = function (this: HTMLElement) {
	this.textContent = "";
};
proto.setText = function (this: HTMLElement, text: string) {
	this.textContent = text;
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
proto.hasClass = function (this: HTMLElement, c: string) {
	return this.classList.contains(c);
};
proto.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
	for (const [k, v] of Object.entries(props)) this.style.setProperty(k, v);
};

const plugin = () => {
	const deck = { id: "d1", name: "Golgari Elves", format: "commander", cards: [] as unknown[], dateCreated: 1 };
	const wantlist = { id: "w1", name: "To buy", cards: [] as unknown[], dateCreated: 1 };
	return {
		settings: { decks: [deck], wantlists: [wantlist], wantlist: [] as unknown[], priceCurrency: "usd", priceRefreshIntervalHours: 24, cardNameMode: "english" },
		renameDeck: vi.fn(),
		setDeckFormat: vi.fn(),
		setDeckDeclaredBracket: vi.fn(),
		renameWantlist: vi.fn(),
		getListAlert: () => undefined,
		listAlertFigures: () => ({ total: 0, unpriced: 0 }),
		setListAlert: vi.fn(),
		getManaSymbolSvg: () => Promise.resolve(null),
		getSetIconSvg: () => Promise.resolve(null),
	};
};

const view = { render: vi.fn() } as unknown as MTGCollectionView;
const asPlugin = (p: ReturnType<typeof plugin>) => p as unknown as MTGCollectionPlugin;

const byText = (root: HTMLElement, text: string) => Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.trim() === text)!;
const field = (root: HTMLElement, label: string) =>
	Array.from(root.querySelectorAll(".mtg-search-field")).find((f) => f.querySelector("label")?.textContent === label)!;
const type = (el: HTMLInputElement | HTMLSelectElement, value: string, event: "input" | "change") => {
	el.value = value;
	el.dispatchEvent(new window.Event(event, { bubbles: true }));
};

beforeEach(() => {
	document.body.innerHTML = "";
});

describe("the deck settings window", () => {
	const open = (declaredBracket?: number) => {
		const p = plugin();
		if (declaredBracket) (p.settings.decks[0] as { declaredBracket?: number }).declaredBracket = declaredBracket;
		const modal = new DeckSettingsModal({} as never, asPlugin(p), view, "d1");
		modal.open();
		const root = (modal as unknown as { contentEl: HTMLElement }).contentEl;
		return { p, modal, root };
	};
	const values = (root: HTMLElement) => ({
		name: root.querySelector<HTMLInputElement>(".mtg-name-input")!.value,
		format: field(root, "Format").querySelector("select")!.value,
		bracket: field(root, "Bracket").querySelector("select")!.value,
	});

	it("keeps a typed name, a chosen format and a chosen bracket through the Cover image screen and back", () => {
		const { root } = open();
		type(root.querySelector<HTMLInputElement>(".mtg-name-input")!, "Renamed, not saved", "input");
		type(field(root, "Bracket").querySelector("select")!, "3", "change");
		byText(root, "Cover image").click();
		expect(root.querySelector(".mtg-name-input")).toBeNull();
		byText(root, "Cancel").click();
		expect(values(root)).toEqual({ name: "Renamed, not saved", format: "commander", bracket: "3" });
	});

	it("keeps a changed format too, and the bracket field then follows it", () => {
		const { root } = open();
		type(field(root, "Format").querySelector("select")!, "modern", "change");
		expect(field(root, "Bracket").classList.contains("mtg-hidden")).toBe(true);
		byText(root, "Cover image").click();
		byText(root, "Cancel").click();
		expect(values(root).format).toBe("modern");
		expect(field(root, "Bracket").classList.contains("mtg-hidden")).toBe(true);
	});

	it("shows the saved values when nothing was typed", () => {
		const { root } = open();
		expect(values(root)).toEqual({ name: "Golgari Elves", format: "commander", bracket: "" });
	});

	it("saves what was typed before the detour, not the saved values", () => {
		const { p, root } = open();
		type(root.querySelector<HTMLInputElement>(".mtg-name-input")!, "  Renamed  ", "input");
		type(field(root, "Bracket").querySelector("select")!, "4", "change");
		byText(root, "Cover image").click();
		byText(root, "Cancel").click();
		byText(root, "Save and close").click();
		expect(p.renameDeck).toHaveBeenCalledWith("d1", "Renamed");
		expect(p.setDeckFormat).toHaveBeenCalledWith("d1", "commander");
		expect(p.setDeckDeclaredBracket).toHaveBeenCalledWith("d1", 4);
	});

	it("keeps Automatic when the person chose it over a saved bracket, before the detour", () => {
		const { root } = open(2);
		expect(values(root).bracket).toBe("2");
		type(field(root, "Bracket").querySelector("select")!, "", "change");
		byText(root, "Cover image").click();
		byText(root, "Cancel").click();
		expect(values(root).bracket).toBe("");
	});
});

describe("the wantlist settings window", () => {
	const open = () => {
		const p = plugin();
		const modal = new WantlistSettingsModal({} as never, asPlugin(p), view, "w1");
		modal.open();
		const root = (modal as unknown as { contentEl: HTMLElement }).contentEl;
		return { p, root };
	};

	it("keeps a typed name through the Cover image screen and back, and saves it", () => {
		const { p, root } = open();
		type(root.querySelector<HTMLInputElement>(".mtg-name-input")!, "  Cards to buy  ", "input");
		byText(root, "Cover image").click();
		expect(root.querySelector(".mtg-name-input")).toBeNull();
		byText(root, "Cancel").click();
		expect(root.querySelector<HTMLInputElement>(".mtg-name-input")!.value).toBe("  Cards to buy  ");
		byText(root, "Save and close").click();
		expect(p.renameWantlist).toHaveBeenCalledWith("w1", "Cards to buy");
	});

	it("shows the saved name when nothing was typed", () => {
		const { root } = open();
		expect(root.querySelector<HTMLInputElement>(".mtg-name-input")!.value).toBe("To buy");
	});
});
