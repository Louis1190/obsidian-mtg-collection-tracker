// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissKeyboardOnDrag, KEYBOARD_DISMISS_SLOP_PX } from "./keyboard-dismiss";
import { setupResultsCarousel } from "../modals/shared-search-ui";

// jsdom has no Touch constructor: the events are plain Events carrying the `touches` the handlers read.

vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));

let bar: HTMLInputElement;
let area: HTMLElement;
let tile: HTMLElement;
let addBtn: HTMLButtonElement;
let outside: HTMLElement;

interface Pt {
	x: number;
	y: number;
}

function touch(target: Element, type: "touchstart" | "touchmove" | "touchend" | "touchcancel", ...points: Pt[]) {
	const evt = new Event(type, { bubbles: true });
	Object.defineProperty(evt, "touches", { value: points.map((p) => ({ clientX: p.x, clientY: p.y })) });
	target.dispatchEvent(evt);
}

// A finger put down at `from` and moved by (dx, dy).
function drag(target: Element, dx: number, dy: number, from: Pt = { x: 200, y: 200 }) {
	touch(target, "touchstart", from);
	touch(target, "touchmove", { x: from.x + dx, y: from.y + dy });
	touch(target, "touchend");
}

beforeEach(() => {
	document.body.className = "is-phone";
	document.body.innerHTML = `
		<input class="bar" type="text" />
		<div class="area"><div class="tile"><button>Add</button></div></div>
		<div class="outside"></div>`;
	bar = document.querySelector(".bar") as HTMLInputElement;
	area = document.querySelector(".area") as HTMLElement;
	tile = document.querySelector(".tile") as HTMLElement;
	addBtn = document.querySelector("button") as HTMLButtonElement;
	outside = document.querySelector(".outside") as HTMLElement;
	dismissKeyboardOnDrag(area);
	bar.focus();
});

afterEach(() => {
	document.body.className = "";
	document.body.innerHTML = "";
});

describe("dismissKeyboardOnDrag", () => {
	it.each([
		["to the left", -40, 0],
		["to the right", 40, 0],
		["up", 0, -40],
		["down", 0, 40],
	])("a finger dragging over the cards %s takes the focus away from the search field", (_name, dx, dy) => {
		expect(document.activeElement).toBe(bar);
		drag(tile, dx, dy);
		expect(document.activeElement).not.toBe(bar);
	});

	it("a drag that starts on a card's button counts too", () => {
		drag(addBtn, -40, 0);
		expect(document.activeElement).not.toBe(bar);
	});

	it("waits for the finger to lift: while it is still travelling, the field keeps the focus", () => {
		// Closing the keyboard mid-swipe cost part of the swipe (see the module).
		touch(tile, "touchstart", { x: 200, y: 200 });
		touch(tile, "touchmove", { x: 150, y: 200 });
		touch(tile, "touchmove", { x: 60, y: 200 });
		expect(document.activeElement).toBe(bar);
		touch(tile, "touchend");
		expect(document.activeElement).not.toBe(bar);
	});

	it("a drag the system takes over counts all the same", () => {
		touch(tile, "touchstart", { x: 200, y: 200 });
		touch(tile, "touchmove", { x: 150, y: 200 });
		touch(tile, "touchcancel");
		expect(document.activeElement).not.toBe(bar);
	});

	it("a finger that went far and came back has dragged", () => {
		touch(tile, "touchstart", { x: 200, y: 200 });
		touch(tile, "touchmove", { x: 120, y: 200 });
		touch(tile, "touchmove", { x: 200, y: 200 });
		touch(tile, "touchend");
		expect(document.activeElement).not.toBe(bar);
	});

	it("a tap, even a slightly shaky one, is left to the browser", () => {
		touch(tile, "touchstart", { x: 200, y: 200 });
		touch(tile, "touchend");
		drag(tile, KEYBOARD_DISMISS_SLOP_PX - 1, 0);
		drag(tile, 6, -6);
		expect(document.activeElement).toBe(bar);
	});

	it("the distance is the one travelled from where the finger came down, over several moves", () => {
		touch(tile, "touchstart", { x: 200, y: 200 });
		touch(tile, "touchmove", { x: 196, y: 200 });
		touch(tile, "touchmove", { x: 200 - KEYBOARD_DISMISS_SLOP_PX, y: 200 });
		touch(tile, "touchend");
		expect(document.activeElement).not.toBe(bar);
	});

	it("a drag is forgotten once it is over: the tap that follows it does nothing", () => {
		drag(tile, -40, 0);
		bar.focus();
		touch(tile, "touchstart", { x: 200, y: 200 });
		touch(tile, "touchend");
		expect(document.activeElement).toBe(bar);
		touch(tile, "touchend");
		expect(document.activeElement).toBe(bar);
	});

	it("the next gesture acts again", () => {
		drag(tile, -40, 0);
		bar.focus();
		drag(tile, -40, 0);
		expect(document.activeElement).not.toBe(bar);
	});

	it("a drag elsewhere in the window leaves the keyboard", () => {
		drag(outside, -40, 0);
		expect(document.activeElement).toBe(bar);
	});

	it("two fingers (a pinch) leave the keyboard", () => {
		touch(tile, "touchstart", { x: 200, y: 200 }, { x: 260, y: 200 });
		touch(tile, "touchmove", { x: 150, y: 200 }, { x: 310, y: 200 });
		touch(tile, "touchend");
		expect(document.activeElement).toBe(bar);
	});

	it("a second finger coming down turns a drag into a pinch", () => {
		touch(tile, "touchstart", { x: 200, y: 200 });
		touch(tile, "touchmove", { x: 150, y: 200 });
		touch(tile, "touchstart", { x: 150, y: 200 }, { x: 260, y: 200 });
		touch(tile, "touchend");
		expect(document.activeElement).toBe(bar);
	});

	it("nor does what is left of a pinch once one finger is lifted", () => {
		touch(tile, "touchstart", { x: 200, y: 200 }, { x: 260, y: 200 });
		touch(tile, "touchend", { x: 200, y: 200 });
		touch(tile, "touchmove", { x: 100, y: 200 });
		touch(tile, "touchend");
		expect(document.activeElement).toBe(bar);
	});

	it("a pinch after an earlier drag is not measured from where that drag began", () => {
		drag(tile, -40, 0);
		bar.focus();
		touch(tile, "touchstart", { x: 200, y: 200 }, { x: 260, y: 200 });
		touch(tile, "touchend", { x: 200, y: 200 });
		touch(tile, "touchmove", { x: 100, y: 200 });
		touch(tile, "touchend");
		expect(document.activeElement).toBe(bar);
	});

	it("a tablet and a computer are left as they are", () => {
		document.body.className = "is-mobile is-tablet";
		drag(tile, -40, 0);
		expect(document.activeElement).toBe(bar);
		document.body.className = "";
		drag(tile, -40, 0);
		expect(document.activeElement).toBe(bar);
	});

	it("takes the focus from a text field only: another focused element keeps it", () => {
		addBtn.focus();
		drag(tile, -40, 0);
		expect(document.activeElement).toBe(addBtn);
	});

	it("never holds the browser's own scroll back: every listener is passive", () => {
		const target = document.createElement("div");
		const add = vi.spyOn(target, "addEventListener");
		dismissKeyboardOnDrag(target);
		expect(add.mock.calls.length).toBeGreaterThan(0);
		for (const [, , options] of add.mock.calls) expect(options).toMatchObject({ passive: true });
	});
});

// The wiring: the carousel of "Add cards" and of "Change printing" is built by one function.
describe("setupResultsCarousel", () => {
	beforeEach(() => {
		const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
		proto.createDiv = function (this: HTMLElement, o: { cls?: string } = {}) {
			const el = document.createElement("div");
			if (o.cls) el.className = o.cls;
			this.appendChild(el);
			return el;
		};
		proto.toggleClass = function (this: HTMLElement, c: string, on: boolean) {
			this.classList.toggle(c, on);
		};
		vi.stubGlobal("ResizeObserver", class {
			observe() {}
			disconnect() {}
		});
	});

	afterEach(() => {
		const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
		delete proto.createDiv;
		delete proto.toggleClass;
		vi.unstubAllGlobals();
	});

	it("a drag over the proposed cards puts the keyboard away", () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		const results = setupResultsCarousel(host);
		const card = document.createElement("div");
		results.appendChild(card);
		bar.focus();
		drag(card, -40, 0);
		expect(document.activeElement).not.toBe(bar);
	});
});
