// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GRID_VIEW_MIN_WIDTH, NO_GRID_VIEW_CLASS, watchGridViewRoom } from "./grid-view-fit";
import type { MTGCollectionView } from "../view";

// When the Grid view is offered. What the class then does to the layout is CSS, measured in the harness; here, when it is put on and taken off.

let report: (width: number) => void;
let observed: Element[];
let disconnected: number;
const RealResizeObserver = globalThis.ResizeObserver;

beforeEach(() => {
	observed = [];
	disconnected = 0;
	globalThis.ResizeObserver = class {
		constructor(callback: ResizeObserverCallback) {
			report = (width) => callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
		}
		observe(el: Element) {
			observed.push(el);
		}
		unobserve() {}
		disconnect() {
			disconnected++;
		}
	};
});
afterEach(() => {
	globalThis.ResizeObserver = RealResizeObserver;
});

function watch() {
	const containerEl = document.createElement("div");
	const mainEl = document.createElement("div");
	const register = vi.fn<(cb: () => void) => void>();
	watchGridViewRoom.call({ containerEl, mainEl, register } as unknown as MTGCollectionView);
	return { containerEl, mainEl, register, noGrid: () => containerEl.classList.contains(NO_GRID_VIEW_CLASS) };
}

describe("watchGridViewRoom", () => {
	it("watches the main area, and offers the grid until a width says otherwise", () => {
		const view = watch();
		expect(observed).toEqual([view.mainEl]);
		expect(view.noGrid()).toBe(false);
	});

	it("takes the grid away under the minimum width and gives it back from it on", () => {
		const view = watch();
		report(GRID_VIEW_MIN_WIDTH - 1);
		expect(view.noGrid()).toBe(true);
		report(GRID_VIEW_MIN_WIDTH);
		expect(view.noGrid()).toBe(false);
		report(604); // an iPad Air in portrait, side menu open
		expect(view.noGrid()).toBe(true);
		report(964); // the same turned to landscape
		expect(view.noGrid()).toBe(false);
	});

	it("keeps what it knew while the view is not laid out", () => {
		const view = watch();
		report(600);
		report(0);
		expect(view.noGrid()).toBe(true);
		report(1000);
		report(0);
		expect(view.noGrid()).toBe(false);
	});

	it("stops watching when the view lets go", () => {
		const view = watch();
		expect(view.register).toHaveBeenCalledTimes(1);
		view.register.mock.calls[0][0]();
		expect(disconnected).toBe(1);
	});
});
