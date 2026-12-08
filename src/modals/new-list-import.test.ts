// @vitest-environment jsdom
// The "New list" window's "Import a CSV file…": what it hands on to the import of what was typed or chosen in the window.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type MTGCollectionPlugin from "../plugin";
import { NewListModal } from "./new-entity-modals";

vi.mock("obsidian", () => ({
	setIcon: () => {},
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
		close() {}
	},
}));

// Obsidian's DOM helpers are not in jsdom: the ones the window uses.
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
	for (const name of ["type", "value", "placeholder"] as const) if (o[name]) el.setAttribute(name, o[name]);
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
proto.addClass = function (this: HTMLElement, c: string) {
	this.classList.add(c);
};
proto.removeClass = function (this: HTMLElement, c: string) {
	this.classList.remove(c);
};
proto.toggleClass = function (this: HTMLElement, c: string, on: boolean) {
	this.classList.toggle(c, on);
};

const set = { code: "dsk", name: "Duskmourn", icon_svg_uri: "", set_type: "expansion", released_at: "2024-09-27", card_count: 1, digital: false };
const plugin = {
	setSizes: null,
	setSizesInFlight: null,
	ensureSetSizes: () => {},
	getAllScryfallSets: () => Promise.resolve([set]),
} as unknown as MTGCollectionPlugin;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function open() {
	const onImport = vi.fn();
	const modal = new NewListModal({} as never, plugin, () => {}, onImport);
	modal.open();
	const root = (modal as unknown as { contentEl: HTMLElement }).contentEl;
	const name = root.querySelector<HTMLInputElement>('input[placeholder="List name"]')!;
	const type = (value: string) => {
		name.value = value;
		name.dispatchEvent(new window.Event("input"));
	};
	const importButton = () => Array.from(root.querySelectorAll("button")).find((b) => b.textContent === "Import a CSV file…")!;
	return { root, onImport, type, importList: () => importButton().click() };
}

beforeEach(() => {
	document.body.innerHTML = "";
});

describe("Import a CSV file… in the New list window", () => {
	it("hands the typed name on, trimmed", () => {
		const w = open();
		w.type("  Burn  ");
		w.importList();
		expect(w.onImport).toHaveBeenCalledWith({ name: "Burn", linkedSet: undefined });
	});

	it("hands nothing on when no name is typed: the file then names the lists", () => {
		const w = open();
		w.type("   ");
		w.importList();
		expect(w.onImport).toHaveBeenCalledWith(undefined);
	});

	it("hands the chosen set on with the name it wrote", async () => {
		const w = open();
		const search = w.root.querySelector<HTMLInputElement>(".mtg-set-field-input")!;
		search.dispatchEvent(new window.Event("focus"));
		await flush();
		search.value = "dsk";
		search.dispatchEvent(new window.Event("input"));
		w.root.querySelector<HTMLButtonElement>(".mtg-set-field-result")!.click();
		w.importList();
		expect(w.onImport).toHaveBeenCalledWith({ name: "Duskmourn", linkedSet: expect.objectContaining({ code: "dsk", name: "Duskmourn" }) });
	});
});
