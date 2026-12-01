// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// card-detail-fx.ts imports Obsidian's Platform/setIcon at load.
vi.mock("obsidian", () => ({ Platform: { isMobile: false }, setIcon: () => {} }));

import { BackgroundCrossfader } from "./card-detail-fx";

// The two recipes of the full-screen window's backdrop canvas (buildSmoothLayer): what is drawn, since jsdom draws nothing. What the result looks like was
// judged on pictures taken in WebKit (docs/history/tablet-full-screen-card-window.md).

interface Draw {
	// The size of the canvas drawn on, the opacity of the draw and drawImage's arguments after the source.
	on: string;
	alpha: number;
	args: number[];
}

let draws: Draw[];
let noContext: boolean;
const realGetContext = HTMLCanvasElement.prototype.getContext;
const globals = globalThis as { createEl?: unknown };

beforeEach(() => {
	draws = [];
	noContext = false;
	globals.createEl = (tag: string) => document.createElement(tag);
	(Element.prototype as unknown as { addClass: (c: string) => void }).addClass = function (this: Element, c: string) {
		this.classList.add(c);
	};
	HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
		if (noContext) return null;
		const size = () => `${this.width}x${this.height}`;
		const context = {
			globalAlpha: 1,
			imageSmoothingEnabled: false,
			imageSmoothingQuality: "low",
			drawImage(_source: unknown, ...args: number[]) {
				draws.push({ on: size(), alpha: context.globalAlpha, args });
			},
		};
		return context;
	} as unknown as typeof realGetContext;
});
afterEach(() => {
	HTMLCanvasElement.prototype.getContext = realGetContext;
	delete globals.createEl;
	document.body.className = "";
});

function build(bodyClasses: string): HTMLCanvasElement | null {
	document.body.className = bodyClasses;
	const backdrop = new BackgroundCrossfader();
	backdrop.el = document.createElement("div");
	const art = { naturalWidth: 626, naturalHeight: 457 } as HTMLImageElement;
	// jsdom has no layout: the builder then takes a container twice as tall as wide.
	const make = (backdrop as unknown as { buildSmoothLayer: (i: HTMLImageElement, c: HTMLElement) => HTMLCanvasElement | null }).buildSmoothLayer.bind(backdrop);
	return make(art, document.createElement("div"));
}

describe("the backdrop canvas of the full-screen card window", () => {
	it("on a phone: the picture at 16px, doubled three times, nothing blurred by hand", () => {
		const canvas = build("is-mobile is-phone");
		expect(draws.map((d) => d.on)).toEqual(["16x32", "32x64", "64x128", "128x256"]);
		expect(draws.every((d) => d.alpha === 1)).toBe(true);
		expect(canvas && [canvas.width, canvas.height]).toEqual([128, 256]);
		expect(canvas?.classList.contains("mtg-card-detail-bg-canvas")).toBe(true);
	});

	it("on a tablet: really blurred on the way down to 32px and back up to 128px", () => {
		const canvas = build("is-mobile is-tablet");
		expect(canvas && [canvas.width, canvas.height]).toEqual([128, 256]);
		// The resizes (a draw of a source rectangle into a destination one), the picture itself first.
		const resizes = draws.filter((d) => d.args.length === 8).map((d) => d.on);
		expect(resizes).toEqual(["128x256", "64x128", "32x64", "64x128", "128x256"]);
		// The blurs (a draw at an offset): for each radius r, two passes each way of 2r + 1 copies.
		const blurs = draws.filter((d) => d.args.length === 2);
		const copies = (radius: number) => 2 * 2 * (2 * radius + 1);
		expect(blurs.map((d) => d.on)).toEqual([...Array(copies(1)).fill("32x64"), ...Array(copies(2)).fill("64x128"), ...Array(copies(3)).fill("128x256")]);
	});

	it("on a tablet: each blur is the mean of the shifted copies, the unshifted one laid first and opaque", () => {
		build("is-mobile is-tablet");
		// `+ 0`: a negative shift times a zero axis is -0, which toEqual tells apart from 0.
		const offsets = (some: Draw[]) => some.map((d) => d.args.map((a) => a + 0));
		// The last pass is the widest: radius 3, down the canvas.
		const last = draws.filter((d) => d.args.length === 2).slice(-7);
		expect(offsets(last)).toEqual([[0, 0], [0, -1], [0, 1], [0, -2], [0, 2], [0, -3], [0, 3]]);
		// The n-th copy at 1/n: every copy then weighs the same.
		expect(last.map((d) => d.alpha)).toEqual([1, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 6, 1 / 7]);
		const across = draws.filter((d) => d.args.length === 2).slice(-14, -7);
		expect(offsets(across)).toEqual([[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [-3, 0], [3, 0]]);
	});

	it("gives up without a 2D context, on either device (the caller then makes the CSS layer)", () => {
		noContext = true;
		expect(build("is-mobile is-phone")).toBeNull();
		expect(build("is-mobile is-tablet")).toBeNull();
	});
});
