// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEYBOARD_OPEN_CLASS, setupMobileBars } from "./mobile-bars";
import type { MTGCollectionView } from "../view";

// When the phone's navigation pill is hidden because "the keyboard is open" (KEYBOARD_OPEN_CLASS). A class that stays after the keyboard
// is gone leaves the user with no way to navigate, so most cases here end on "the pill is back".

const platform = vi.hoisted(() => ({ isPhone: true, isTablet: false }));
vi.mock("obsidian", () => ({ Platform: platform }));

type Listener = [EventTarget, string, EventListener];
let listeners: Listener[] = [];

function build() {
	document.body.innerHTML = "";
	const contentEl = document.createElement("div");
	// Obsidian's class helper is not in jsdom.
	(contentEl as unknown as { toggleClass: (c: string, on: boolean) => void }).toggleClass = (c, on) => void contentEl.classList.toggle(c, on);
	const button = document.createElement("button");
	const field = document.createElement("input");
	contentEl.append(button, field);
	// A window ("Add cards") sits on <body>, outside the view.
	const modal = document.createElement("div");
	const modalField = document.createElement("input");
	modal.appendChild(modalField);
	document.body.append(contentEl, modal);
	const view = {
		contentEl,
		keyboardPutAway: false,
		plugin: { settings: { hideObsidianMobileBars: true } },
		app: { workspace: { on: () => ({}), onLayoutReady: () => {}, getMostRecentLeaf: () => null } },
		registerEvent: () => {},
		register: () => {},
		registerDomEvent: (target: EventTarget, type: string, cb: EventListener) => {
			target.addEventListener(type, cb);
			listeners.push([target, type, cb]);
		},
		syncMobileBars: () => {},
	} as unknown as MTGCollectionView;
	setupMobileBars.call(view);
	return { view, contentEl, button, field, modal, modalField, hidden: () => contentEl.classList.contains(KEYBOARD_OPEN_CLASS) };
}

// What the browser does: the focus events, then the tick the focusout handler waits for.
const settle = () => vi.runAllTimers();
const keyboard = (what: "keyboardWillShow" | "keyboardWillHide") => window.dispatchEvent(new Event(what));

beforeEach(() => {
	platform.isPhone = true;
	platform.isTablet = false;
	vi.useFakeTimers();
});

afterEach(() => {
	for (const [target, type, cb] of listeners) target.removeEventListener(type, cb);
	listeners = [];
	vi.useRealTimers();
});

describe("setupMobileBars: the keyboard and the navigation pill", () => {
	it("hides the pill while a field of the view has focus, and brings it back on leaving it", () => {
		const { field, hidden } = build();
		field.focus();
		settle();
		expect(hidden()).toBe(true);
		field.blur();
		settle();
		expect(hidden()).toBe(false);
	});

	it("hides the pill under a window while its field has focus, and brings it back when that field lets go", () => {
		const { button, modalField, hidden } = build();
		button.focus();
		modalField.focus();
		settle();
		expect(hidden()).toBe(true);
		modalField.blur(); // the window closes and hands the focus back to nothing; no keyboard event either
		settle();
		expect(hidden()).toBe(false);
	});

	it("keeps the pill after scanning from a window whose opening button was redrawn meanwhile", () => {
		const { button, modal, modalField, hidden } = build();
		button.focus();
		modalField.focus();
		settle();
		keyboard("keyboardWillShow");
		button.remove(); // the screen redrawn under the window: nothing left to hand the focus back to
		keyboard("keyboardWillHide");
		modalField.blur(); // the tap on the window's cross
		modal.remove();
		settle();
		expect(hidden()).toBe(false);
	});

	it("brings the pill back when a window leaves with its focused field and only the keyboard says so", () => {
		const { modal, modalField, hidden } = build();
		modalField.focus();
		settle();
		modal.remove(); // no focus event here (jsdom, like WebKit, sends none for a removed element)
		keyboard("keyboardWillHide");
		expect(hidden()).toBe(false);
	});

	it("keeps the pill for an input that brings up no keyboard", () => {
		const { contentEl, hidden } = build();
		for (const type of ["checkbox", "radio", "file", "button", "range"]) {
			const input = document.createElement("input");
			input.type = type;
			contentEl.appendChild(input);
			input.focus();
			settle();
			expect(hidden(), type).toBe(false);
		}
	});

	it("hides the pill for a number field and a text area", () => {
		const { contentEl, hidden } = build();
		const number = document.createElement("input");
		number.type = "number";
		const area = document.createElement("textarea");
		contentEl.append(number, area);
		for (const el of [number, area]) {
			el.focus();
			settle();
			expect(hidden(), el.tagName).toBe(true);
			el.blur();
			settle();
		}
	});

	it("brings the pill back when the keyboard is put away although the field keeps the focus, and hides it again when it returns", () => {
		const { field, hidden } = build();
		field.focus();
		keyboard("keyboardWillShow");
		settle();
		expect(hidden()).toBe(true);
		keyboard("keyboardWillHide");
		expect(document.activeElement).toBe(field);
		expect(hidden()).toBe(false);
		keyboard("keyboardWillShow"); // the same field tapped again: no focus event, only this one
		expect(hidden()).toBe(true);
	});

	it("does not hide the pill when focus reaches a field while the keyboard stays away", () => {
		const { button, field, hidden } = build();
		keyboard("keyboardWillHide");
		button.focus();
		field.focus();
		settle();
		expect(hidden()).toBe(false);
	});

	it("tells the view whether the keyboard has been put away, which its search fields read on a redraw", () => {
		const { view } = build();
		keyboard("keyboardWillHide");
		expect(view.keyboardPutAway).toBe(true);
		keyboard("keyboardWillShow");
		expect(view.keyboardPutAway).toBe(false);
	});

	it("does nothing off a phone", () => {
		platform.isPhone = false;
		const { field, hidden } = build();
		field.focus();
		settle();
		expect(hidden()).toBe(false);
		expect(listeners).toHaveLength(0);
	});
});

describe("setupMobileBars on a tablet: what the view is told about the keyboard", () => {
	const tablet = () => {
		platform.isPhone = false;
		platform.isTablet = true;
		return build();
	};

	it("says the keyboard has been put away once a keyboard that had come goes, the field still focused", () => {
		const { view, field } = tablet();
		field.focus();
		keyboard("keyboardWillShow");
		expect(view.keyboardPutAway).toBe(false);
		keyboard("keyboardWillHide");
		expect(document.activeElement).toBe(field);
		expect(view.keyboardPutAway).toBe(true);
		keyboard("keyboardWillShow");
		expect(view.keyboardPutAway).toBe(false);
	});

	// With a hardware keyboard an iPad can answer a field that takes the focus with "will hide" alone.
	it("does not count a keyboard that never came", () => {
		const { view, field } = tablet();
		field.focus();
		keyboard("keyboardWillHide");
		expect(view.keyboardPutAway).toBe(false);
		keyboard("keyboardWillHide");
		expect(view.keyboardPutAway).toBe(false);
	});

	it("starts afresh when a field takes the focus", () => {
		const { view, field, modalField } = tablet();
		field.focus();
		keyboard("keyboardWillShow");
		keyboard("keyboardWillHide");
		modalField.focus();
		expect(view.keyboardPutAway).toBe(false);
	});

	it("leaves the pill and Obsidian's bars alone", () => {
		const { field, hidden } = tablet();
		field.focus();
		keyboard("keyboardWillShow");
		settle();
		expect(hidden()).toBe(false);
		expect(listeners.map(([, type]) => type).sort()).toEqual(["focusin", "keyboardWillHide", "keyboardWillShow"]);
	});
});
