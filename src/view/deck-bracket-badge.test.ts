// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// The bracket on a deck's tile and header: the one its owner chose is written as it is and asks nobody; any other value
// stored (another version, a damaged file) counts as "Automatic". The view modules extend and import Obsidian classes:
// the stand-ins only have to exist.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));
vi.mock("../card-recognition-entry", () => ({}));

import type { Deck } from "../core/data-model";
import type MTGCollectionPlugin from "../plugin";
import { renderDeckBracket } from "./deck-render";

// Obsidian's DOM helpers are not in jsdom: the ones the badge uses.
beforeEach(() => {
	const proto = Element.prototype as unknown as Record<string, unknown>;
	proto.setText = function (this: Element, text: string) {
		this.textContent = text;
	};
	proto.addClass = function (this: Element, c: string) {
		this.classList.add(c);
	};
	proto.removeClass = function (this: Element, c: string) {
		this.classList.remove(c);
	};
});

function fakePlugin(known: { floor: 2 | 3 | 4 | 5 | null; pending: boolean }) {
	const peekDeckBracket = vi.fn(() => known);
	const loadDeckBracket = vi.fn(async () => known.floor);
	return { plugin: { peekDeckBracket, loadDeckBracket } as unknown as MTGCollectionPlugin, peekDeckBracket, loadDeckBracket };
}

const deck = (over: Record<string, unknown> = {}) => ({ id: "d1", name: "D", format: "commander", cards: [], ...over }) as unknown as Deck;

describe("renderDeckBracket — the chosen bracket", () => {
	it("is written as it is, without a plus, and nothing is read for it", () => {
		const { plugin, peekDeckBracket, loadDeckBracket } = fakePlugin({ floor: 4, pending: true });
		const el = document.createElement("span");
		el.classList.add("is-loading");
		renderDeckBracket(plugin, el, deck({ declaredBracket: 3 }), "");
		expect(el.textContent).toBe("Bracket 3");
		expect(el.classList.contains("is-loading")).toBe(false);
		expect(peekDeckBracket).not.toHaveBeenCalled();
		expect(loadDeckBracket).not.toHaveBeenCalled();
	});

	it("keeps the header's separator, and shows bracket 1, which no list can reach", () => {
		const { plugin } = fakePlugin({ floor: 2, pending: false });
		const el = document.createElement("span");
		renderDeckBracket(plugin, el, deck({ declaredBracket: 1 }), " · ");
		expect(el.textContent).toBe("Bracket 1 · ");
	});

	it("is shown for an empty deck too: it is the owner's word, not a reading of the cards", () => {
		const { plugin } = fakePlugin({ floor: null, pending: false });
		const el = document.createElement("span");
		renderDeckBracket(plugin, el, deck({ declaredBracket: 5, cards: [] }), "");
		expect(el.textContent).toBe("Bracket 5");
	});
});

describe("renderDeckBracket — Automatic", () => {
	it("shows the floor of the cards with its plus", () => {
		const { plugin, peekDeckBracket } = fakePlugin({ floor: 3, pending: false });
		const el = document.createElement("span");
		renderDeckBracket(plugin, el, deck(), "");
		expect(peekDeckBracket).toHaveBeenCalledTimes(1);
		expect(el.textContent).toBe("Bracket 3+");
	});

	it.each([0, 6, 2.5, "3", null])("takes a stored %s for Automatic", (stored) => {
		const { plugin, peekDeckBracket } = fakePlugin({ floor: 4, pending: false });
		const el = document.createElement("span");
		renderDeckBracket(plugin, el, deck({ declaredBracket: stored }), "");
		expect(peekDeckBracket).toHaveBeenCalledTimes(1);
		expect(el.textContent).toBe("Bracket 4+");
	});
});
