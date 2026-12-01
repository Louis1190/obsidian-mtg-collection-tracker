// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type MTGCollectionPlugin from "../plugin";
import type { LinkedSet } from "../core/data-model";
import type { SetSize, SetSizes } from "../core/set-progress";
import { chosenSet, renderSetField } from "./set-link-field";

vi.mock("obsidian", () => ({ setIcon: () => {}, Notice: class {} }));

// Obsidian's DOM helpers are not in jsdom: the ones the field uses.
interface Options {
	cls?: string;
	text?: string;
	type?: string;
	attr?: Record<string, string>;
}
const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
const make = (parent: HTMLElement, tag: string, o: Options = {}) => {
	const el = document.createElement(tag);
	if (o.cls) el.className = o.cls;
	if (o.text) el.textContent = o.text;
	if (o.type) el.setAttribute("type", o.type);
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

const dsk = { code: "dsk", name: "Duskmourn" };
const znc = { code: "znc", name: "Zendikar Rising Commander" };
const sizes: SetSizes = {
	asOf: "2026-11-27",
	sets: new Map<string, SetSize>([
		["dsk", { base: 286, total: 417, type: "expansion" }],
		["znc", { base: 1, total: 142, type: "commander" }],
	]),
};
const sets = [dsk, znc].map((s) => ({ ...s, icon_svg_uri: "", set_type: "expansion", released_at: "2024-09-27", card_count: 1, digital: false }));

function fakePlugin(known: SetSizes | null) {
	const plugin = {
		setSizes: known,
		setSizesInFlight: null as Promise<void> | null,
		ensureSetSizes: vi.fn(),
		getAllScryfallSets: () => Promise.resolve(sets),
	};
	return plugin;
}
const asPlugin = (p: ReturnType<typeof fakePlugin>) => p as unknown as MTGCollectionPlugin;

function field(plugin: ReturnType<typeof fakePlugin>, selected?: LinkedSet) {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const onChange = vi.fn();
	const onVariantsChange = vi.fn();
	renderSetField(container, { plugin: asPlugin(plugin), selected, onChange, onVariantsChange });
	const box = () => container.querySelector<HTMLInputElement>(".mtg-set-field-variants input");
	return { container, onChange, onVariantsChange, box };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// Types a set's code in the search field and picks it.
async function pick(container: HTMLElement, code: string) {
	const input = container.querySelector<HTMLInputElement>(".mtg-set-field-input")!;
	input.dispatchEvent(new window.Event("focus"));
	await flush();
	input.value = code;
	input.dispatchEvent(new window.Event("input"));
	container.querySelector<HTMLButtonElement>(".mtg-set-field-result")!.click();
}

beforeEach(() => {
	document.body.innerHTML = "";
});

describe("the variants box of the Set field", () => {
	it("is drawn ticked when a set with variants is chosen, and the choice carries them", async () => {
		const { container, onChange, box } = field(fakePlugin(sizes));
		expect(box()).toBeNull();
		await pick(container, "dsk");
		expect(onChange).toHaveBeenLastCalledWith({ ...dsk, includeVariants: true });
		expect(box()!.checked).toBe(true);
		expect(container.querySelector(".mtg-set-field-variants-hint")!.textContent).toContain("Unticked: the base set only.");
	});

	it("tells each tick", async () => {
		const { container, onVariantsChange, box } = field(fakePlugin(sizes));
		await pick(container, "dsk");
		box()!.click();
		expect(onVariantsChange).toHaveBeenLastCalledWith(false);
		box()!.click();
		expect(onVariantsChange).toHaveBeenLastCalledWith(true);
	});

	it("is not drawn, and nothing is stored, for a set without a base", async () => {
		const { container, onChange, box } = field(fakePlugin(sizes));
		await pick(container, "znc");
		expect(onChange).toHaveBeenLastCalledWith(znc);
		expect(box()).toBeNull();
	});

	it("shows the stored choice of a list already linked, without changing it", () => {
		const base = field(fakePlugin(sizes), { ...dsk });
		expect(base.box()!.checked).toBe(false);
		const all = field(fakePlugin(sizes), { ...dsk, includeVariants: true });
		expect(all.box()!.checked).toBe(true);
		expect(base.onChange).not.toHaveBeenCalled();
		expect(base.onVariantsChange).not.toHaveBeenCalled();
	});

	it("goes away with the set", async () => {
		const { container, onChange, box } = field(fakePlugin(sizes));
		await pick(container, "dsk");
		container.querySelector<HTMLButtonElement>(".mtg-set-field-remove")!.click();
		expect(onChange).toHaveBeenLastCalledWith(undefined);
		expect(box()).toBeNull();
	});

	it("waits for the set sizes being read, then is drawn only if they allow it", async () => {
		for (const [set, drawn] of [[dsk, true], [znc, false]] as const) {
			const plugin = fakePlugin(null);
			let arrive = () => {};
			plugin.ensureSetSizes.mockImplementation(() => {
				plugin.setSizesInFlight = new Promise<void>((resolve) => {
					arrive = () => {
						plugin.setSizes = sizes;
						resolve();
					};
				});
			});
			const { box } = field(plugin, { ...set, includeVariants: true });
			expect(box()).toBeNull();
			arrive();
			await flush();
			expect(!!box()).toBe(drawn);
		}
	});

	it("is drawn when the sizes cannot be had, so the choice stays in the person's hands", () => {
		const { box } = field(fakePlugin(null), { ...dsk, includeVariants: true });
		expect(box()!.checked).toBe(true);
	});

	it("counts the variants of a set just chosen while nothing is known about it", () => {
		expect(chosenSet(asPlugin(fakePlugin(null)), dsk)).toEqual({ ...dsk, includeVariants: true });
		expect(chosenSet(asPlugin(fakePlugin(sizes)), znc)).toEqual(znc);
	});
});
