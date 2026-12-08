// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	CARD_WINDOW_FULL_SCREEN_CLASS,
	TABLET_FULL_SCREEN_BELOW,
	applyCardWindowLayout,
	markCardWithTwoNames,
	usesFullScreenCardWindow,
	watchCardWindowLayout,
} from "./card-window-layout";

// Which layout a card detail window takes. What the two layouts look like is CSS, measured in the harness.

const setWindow = (bodyClasses: string, width: number, height = 1180) => {
	document.body.className = bodyClasses;
	Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
	Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
};
const resize = (bodyClasses: string, width: number, height?: number) => {
	setWindow(bodyClasses, width, height);
	window.dispatchEvent(new Event("resize"));
};

const IPAD = "is-mobile is-tablet is-ios";
const PHONE = "is-mobile is-phone is-ios";

afterEach(() => setWindow("", 1024, 768));

describe("usesFullScreenCardWindow", () => {
	it("is the phone's layout on a phone, whatever its width", () => {
		for (const width of [390, 844, 1400]) {
			setWindow(PHONE, width);
			expect(usesFullScreenCardWindow()).toBe(true);
		}
	});

	it("is never it on a computer, however narrow the window", () => {
		for (const width of [320, 820, 1800]) {
			setWindow("", width);
			expect(usesFullScreenCardWindow()).toBe(false);
		}
	});

	it("is it on every iPad in portrait and none in landscape", () => {
		for (const portrait of [744, 820, 834, 1024, 1032]) {
			setWindow(IPAD, portrait, 1376);
			expect(usesFullScreenCardWindow(), `${portrait} wide`).toBe(true);
		}
		for (const landscape of [1133, 1180, 1210, 1366, 1376]) {
			setWindow(IPAD, landscape, 744);
			expect(usesFullScreenCardWindow(), `${landscape} wide`).toBe(false);
		}
	});

	it("changes exactly at the threshold, and goes by the width alone", () => {
		setWindow(IPAD, TABLET_FULL_SCREEN_BELOW - 1);
		expect(usesFullScreenCardWindow()).toBe(true);
		setWindow(IPAD, TABLET_FULL_SCREEN_BELOW);
		expect(usesFullScreenCardWindow()).toBe(false);
		// An on-screen keyboard that shrinks the height under the width turns nothing.
		setWindow(IPAD, 1180, 400);
		expect(usesFullScreenCardWindow()).toBe(false);
		setWindow(IPAD, 820, 400);
		expect(usesFullScreenCardWindow()).toBe(true);
	});
});

describe("applyCardWindowLayout", () => {
	it("puts the class on the window's element and takes it off", () => {
		const modalEl = document.createElement("div");
		setWindow(IPAD, 820);
		applyCardWindowLayout(modalEl);
		expect(modalEl.classList.contains(CARD_WINDOW_FULL_SCREEN_CLASS)).toBe(true);
		setWindow(IPAD, 1180);
		applyCardWindowLayout(modalEl);
		expect(modalEl.classList.contains(CARD_WINDOW_FULL_SCREEN_CLASS)).toBe(false);
	});
});

describe("watchCardWindowLayout", () => {
	it("calls back only when the layout changes: a tablet turned, not any resize", () => {
		setWindow(IPAD, 820);
		const onChange = vi.fn();
		const stop = watchCardWindowLayout(document.createElement("div"), onChange);
		resize(IPAD, 820, 700); // the height alone (a keyboard, a toolbar)
		resize(IPAD, 900);
		expect(onChange).not.toHaveBeenCalled();
		resize(IPAD, 1180, 820);
		expect(onChange).toHaveBeenCalledTimes(1);
		resize(IPAD, 1200, 820);
		expect(onChange).toHaveBeenCalledTimes(1);
		resize(IPAD, 820);
		expect(onChange).toHaveBeenCalledTimes(2);
		stop();
	});

	it("never calls back on a computer or a phone resized", () => {
		for (const classes of ["", PHONE]) {
			setWindow(classes, 500);
			const onChange = vi.fn();
			const stop = watchCardWindowLayout(document.createElement("div"), onChange);
			resize(classes, 1600);
			resize(classes, 500);
			expect(onChange).not.toHaveBeenCalled();
			stop();
		}
	});

	it("stops for good when told to", () => {
		setWindow(IPAD, 820);
		const onChange = vi.fn();
		watchCardWindowLayout(document.createElement("div"), onChange)();
		resize(IPAD, 1180);
		expect(onChange).not.toHaveBeenCalled();
	});

	it("takes the focus out of a field of the window before drawing it again, so what was typed is saved", () => {
		setWindow(IPAD, 820);
		const modalEl = document.body.appendChild(document.createElement("div"));
		const inside = modalEl.appendChild(document.createElement("input"));
		const outside = document.body.appendChild(document.createElement("input"));
		const order: string[] = [];
		inside.addEventListener("blur", () => order.push("saved on blur"));
		outside.addEventListener("blur", () => order.push("a field elsewhere lost the focus"));
		const stop = watchCardWindowLayout(modalEl, () => order.push("drawn again"));
		inside.focus();
		resize(IPAD, 1180);
		expect(order).toEqual(["saved on blur", "drawn again"]);
		// A field that is not the window's keeps the focus.
		order.length = 0;
		outside.focus();
		resize(IPAD, 820);
		expect(order).toEqual(["drawn again"]);
		expect(document.activeElement).toBe(outside);
		stop();
		modalEl.remove();
		outside.remove();
	});
});

describe("markCardWithTwoNames", () => {
	it("marks the picture column of a card with two names, and of no other", () => {
		const column = document.createElement("div");
		markCardWithTwoNames(column, "Delver of Secrets // Insectile Aberration");
		expect(column.classList.contains("mtg-card-detail-image-column-two-names")).toBe(true);
		markCardWithTwoNames(column, "Lightning Bolt");
		expect(column.classList.contains("mtg-card-detail-image-column-two-names")).toBe(false);
	});
});
