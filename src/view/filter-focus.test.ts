// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	getKeywordSuggestions,
	renderChipFilter,
	renderNumericFilterBuilder,
	runPendingFocusRestore,
	scheduleFilterRender,
} from "./filter-chips";
import type { MTGCollectionView } from "../view";

// When a redraw gives a list's search field the focus. On a phone, focus brings the keyboard up: a redraw that gives it to a field the user
// had left (or whose keyboard they had put away) opens the keyboard over the list by itself. The real renderChipFilter, redrawn the way
// view.render() does it: built off the page, swapped in, then the pending restore.

// A computer by default; the touch tests switch it.
const platform = vi.hoisted(() => ({ isMobile: false }));
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: platform, requestUrl: () => {} }));

// Obsidian's element helpers are not in jsdom.
function installHelpers() {
	type Options = { cls?: string; text?: string; type?: string; placeholder?: string; attr?: Record<string, string> };
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	proto.createEl = function (this: HTMLElement, tag: string, o: Options = {}) {
		const el = document.createElement(tag);
		if (o.cls) el.className = o.cls;
		if (o.text) el.textContent = o.text;
		if (o.type) el.setAttribute("type", o.type);
		if (o.placeholder) el.setAttribute("placeholder", o.placeholder);
		for (const [name, value] of Object.entries(o.attr ?? {})) el.setAttribute(name, value);
		this.appendChild(el);
		return el;
	};
	proto.createDiv = function (this: HTMLElement & { createEl: (t: string, o?: Options) => HTMLElement }, o?: Options) {
		return this.createEl("div", o);
	};
	proto.createSpan = function (this: HTMLElement & { createEl: (t: string, o?: Options) => HTMLElement }, o?: Options) {
		return this.createEl("span", o);
	};
	proto.addClass = function (this: HTMLElement, c: string) {
		this.classList.add(c);
	};
	proto.setText = function (this: HTMLElement, text: string) {
		this.textContent = text;
	};
}

function build(start: { tokens?: string[]; draft?: string } = {}) {
	document.body.innerHTML = "";
	const contentEl = document.createElement("div");
	let body = document.createElement("div");
	contentEl.appendChild(body);
	const windowField = document.createElement("input"); // a window's field, outside the view
	document.body.append(contentEl, windowField);
	let tokens = start.tokens ?? [];
	let draft = start.draft ?? "";

	const view = {
		contentEl,
		app: {},
		requestedFilterFocusKey: null as string | null,
		keyboardPutAway: false,
		pendingFocusRestore: null as (() => void) | null,
		filterRenderDebounceTimer: null as number | null,
		suggestionHighlightIndex: -1,
		plugin: {
			settings: { suggestionCountThreshold: 0, priceCurrency: "usd" },
			getDistinctArtists: () => [],
			getManaSymbolSvg: () => Promise.resolve(""),
			getDistinctSets: () => [],
		},
		renderChipFilter,
		renderNumericFilterBuilder,
		getKeywordSuggestions,
		scheduleFilterRender,
		runPendingFocusRestore,
		render() {
			view.pendingFocusRestore = null;
			const next = document.createElement("div");
			view.renderChipFilter.call(
				view as unknown as MTGCollectionView,
				(next as unknown as { createDiv: () => HTMLElement }).createDiv(),
				tokens,
				draft,
				"Filter",
				"list-card-filter",
				(t: string[]) => (tokens = t),
				(d: string) => (draft = d)
			);
			body.replaceWith(next);
			body = next;
			view.runPendingFocusRestore.call(view as unknown as MTGCollectionView);
		},
	};
	view.render();

	const field = () => contentEl.querySelector<HTMLInputElement>(".mtg-filter-chip-input")!;
	const type = (text: string) => {
		field().value = text;
		field().dispatchEvent(new Event("input"));
		vi.runAllTimers();
	};
	// A finger or a mouse on a control, as a browser does it: `mousedown` takes the focus away unless it is cancelled, then the click arrives.
	const press = (selector: string) => {
		const control = contentEl.querySelector<HTMLElement>(selector)!;
		const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
		control.dispatchEvent(down);
		if (!down.defaultPrevented) (document.activeElement as HTMLElement | null)?.blur();
		control.click();
	};
	const tapChipCross = () => press(".mtg-filter-chip-remove");
	const leave = () => (document.activeElement as HTMLElement | null)?.blur();
	return { view, contentEl, windowField, field, type, press, tapChipCross, leave, focused: () => document.activeElement === field() };
}

beforeEach(() => {
	platform.isMobile = false;
	installHelpers();
	vi.useFakeTimers();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		}
	);
});

afterEach(() => {
	vi.useRealTimers();
});

describe("a list's search field and the focus across redraws", () => {
	it("keeps the focus while typing, and through a validated word", () => {
		const { field, type, focused } = build();
		field().focus();
		type("qq");
		expect(focused()).toBe(true);
		type("qq ");
		expect(field().value).toBe("");
		expect(focused()).toBe(true);
	});

	it("keeps the focus and the caret where they are through a redraw nobody asked for", () => {
		const { view, field, type, focused } = build();
		field().focus();
		type("qqqq");
		field().setSelectionRange(1, 1);
		view.render();
		expect(focused()).toBe(true);
		expect(field().selectionStart).toBe(1);
	});

	it("does not give the focus to a field that was left, on any later redraw", () => {
		const { view, field, type, leave, focused } = build();
		field().focus();
		type("qq");
		leave();
		view.render();
		expect(focused()).toBe(false);
	});

	it("does not give it back once the keyboard has been put away, the field still focused", () => {
		const { view, field, type, focused } = build();
		field().focus();
		type("qq");
		view.keyboardPutAway = true;
		view.render();
		expect(focused()).toBe(false);
	});

	// Removing the old field is not enough to say it is left: it is let go outright, once, as a tap elsewhere would.
	it("lets the old field go when a button of the bar redraws it with the keyboard put away", () => {
		platform.isMobile = true;
		const { view, field, press, focused } = build({ tokens: ["green", "zz"] });
		const old = field();
		old.focus();
		let blurs = 0;
		old.addEventListener("blur", () => blurs++);
		view.keyboardPutAway = true;
		press(".mtg-filter-clear-btn");
		expect(field()).not.toBe(old);
		expect(blurs).toBe(1);
		expect(focused()).toBe(false);
	});

	it("keeps the focus when a key that types nothing redraws the bar although the keyboard was said to be away", () => {
		const { view, field, focused } = build({ tokens: ["green", "zz"] });
		field().focus();
		view.keyboardPutAway = true;
		field().dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
		expect(focused()).toBe(true);
	});

	it("keeps it when something is typed although the keyboard was said to be away (a physical keyboard)", () => {
		const { view, field, type, focused } = build();
		view.keyboardPutAway = true;
		field().focus();
		type("qq");
		expect(focused()).toBe(true);
	});

	// On an iPad, a blur followed at once by a focus left a black band at the bottom of the screen: the field must not lose it at all.
	const BAR_BUTTONS = [".mtg-filter-chip-remove", ".mtg-filter-chip-negate-btn", ".mtg-filter-chip-exact-btn", ".mtg-filter-clear-btn"];

	// "Clear" once redrew on `mousedown`, so the end of the tap landed on the new field; the iPad showed its black band after it.
	it.each(BAR_BUTTONS)("does not redraw the bar before the press on %s is over", (selector) => {
		const { contentEl, field } = build({ tokens: ["green", "zz"] });
		const before = field();
		const control = contentEl.querySelector<HTMLElement>(selector)!;
		control.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
		control.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
		expect(field()).toBe(before);
		control.click();
		expect(field()).not.toBe(before);
	});

	it.each(BAR_BUTTONS)(
		"never takes the focus out of the field for a press on %s",
		(selector) => {
			const { field, press, focused } = build({ tokens: ["green", "zz"] });
			field().focus();
			let blurs = 0;
			field().addEventListener("blur", () => blurs++);
			press(selector);
			expect(blurs).toBe(0);
			expect(focused()).toBe(true);
		}
	);

	it("with a mouse, gives the field the focus after a click on a chip", () => {
		const { tapChipCross, focused, contentEl } = build({ tokens: ["qq", "zz"] });
		tapChipCross();
		expect(contentEl.querySelectorAll(".mtg-filter-chip")).toHaveLength(1);
		expect(focused()).toBe(true);
	});

	it.each(BAR_BUTTONS)(
		"on a touch screen, a tap on %s does not give the focus to a field that did not have it",
		(selector) => {
			platform.isMobile = true;
			const { press, focused } = build({ tokens: ["green", "zz"] });
			press(selector);
			expect(focused()).toBe(false);
		}
	);

	it("on a touch screen, leaves the focus in the field that has it through a tap on a chip", () => {
		platform.isMobile = true;
		const { field, tapChipCross, focused, contentEl } = build({ tokens: ["qq", "zz"] });
		field().focus();
		tapChipCross();
		expect(contentEl.querySelectorAll(".mtg-filter-chip")).toHaveLength(1);
		expect(focused()).toBe(true);
	});

	it("does not bring the keyboard back for a tap on a chip once it has been put away", () => {
		const { view, tapChipCross, focused } = build({ tokens: ["qq"] });
		view.keyboardPutAway = true;
		tapChipCross();
		expect(focused()).toBe(false);
	});

	it("honours a tap's request for that redraw only", () => {
		const { view, tapChipCross, leave, focused } = build({ tokens: ["qq", "zz"] });
		tapChipCross();
		leave();
		view.render();
		expect(focused()).toBe(false);
	});

	it("returns to the search field after a value validated in the numeric filter", () => {
		const { contentEl, focused } = build({ draft: "cmc" });
		const value = contentEl.querySelector<HTMLInputElement>(".mtg-numeric-builder-input")!;
		value.focus();
		value.value = "3";
		contentEl.querySelector(".mtg-numeric-builder-op-btn")!.dispatchEvent(new MouseEvent("mousedown", { cancelable: true }));
		expect(contentEl.querySelectorAll(".mtg-filter-chip")).toHaveLength(1);
		expect(focused()).toBe(true);
	});

	it("never takes the focus from a field elsewhere, a window's for instance", () => {
		const { view, field, type, windowField } = build();
		field().focus();
		type("qq");
		windowField.focus();
		view.render();
		expect(document.activeElement).toBe(windowField);
	});
});
