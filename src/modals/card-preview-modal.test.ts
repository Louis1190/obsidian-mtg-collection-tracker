// @vitest-environment jsdom
// The window of a market mover that is not owned: what it shows at once, what it fills once Scryfall answers, what "Add to
// wantlist" adds, and what it does without a network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardbaseMover } from "../api/cardbase";
import type { ScryfallCard } from "../api/scryfall";
import type MTGCollectionPlugin from "../plugin";
import type { MTGCollectionView } from "../view";

const seen = vi.hoisted(() => ({
	notices: [] as string[],
	// The last wantlist picker: the card's name shown in its title, and the choice the person makes in it.
	picker: null as null | { name: string; choose: (wantlistId: string) => void; ids: string[] },
}));

vi.mock("obsidian", () => ({
	setIcon: () => {},
	Platform: {},
	requestUrl: () => {},
	Notice: class {
		constructor(message: string) {
			seen.notices.push(message);
		}
	},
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
	closeModalAnimated: (_modal: unknown, superClose: () => void) => superClose(),
}));
vi.mock("./add-cards-modal", () => ({
	SelectListModal: class {
		constructor(_app: unknown, _plugin: unknown, summaries: { id: string }[], name: string, _kind: string, choose: (id: string) => void) {
			seen.picker = { name, choose, ids: summaries.map((s) => s.id) };
		}
		open() {}
	},
}));
vi.mock("../api/scryfall", async (importOriginal) => ({
	...(await importOriginal<typeof import("../api/scryfall")>()),
	fetchScryfallCollection: vi.fn(),
}));

import { fetchScryfallCollection } from "../api/scryfall";
import { CardPreviewModal } from "./card-preview-modal";

const fetchMock = vi.mocked(fetchScryfallCollection);
const ID = "11111111-1111-4111-8111-111111111111";

interface Options {
	cls?: string;
	text?: string;
	attr?: Record<string, string>;
}
const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
const make = (parent: HTMLElement, tag: string, o: Options = {}) => {
	const el = document.createElement(tag);
	if (o.cls) el.className = o.cls;
	if (o.text) el.textContent = o.text;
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
	for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
};

const snapshot = {
	set: "mh2",
	set_name: "Modern Horizons 2",
	collector_number: "138",
	rarity: "mythic",
	type_line: "Legendary Creature — Monkey Pirate",
	mana_cost: "{R}",
	image_uris: { normal: "https://cards.scryfall.io/normal/r.jpg", art_crop: "https://cards.scryfall.io/art_crop/r.jpg" },
};
const fullCard = {
	...snapshot,
	id: ID,
	name: "Ragavan, Nimble Pilferer",
	artist: "Simon Dominic",
	prices: { usd: "46.90", usd_foil: "60.00", eur: "40.00" },
} as unknown as ScryfallCard;

const mover = (over: Partial<CardbaseMover> = {}): CardbaseMover => ({
	scryfallId: ID,
	name: "Ragavan, Nimble Pilferer",
	vendor: "tcgplayer",
	finish: "normal",
	currency: "USD",
	priceFrom: 38.2,
	priceTo: 46.9,
	changePct: 22.8,
	...over,
});

function fakes(over: Record<string, unknown> = {}) {
	const settings = {
		priceCurrency: "usd",
		lists: [{ id: "l1", name: "Binder" }],
		collection: [] as Record<string, unknown>[],
		decks: [] as Record<string, unknown>[],
		wantlists: [
			{ id: "w1", name: "Modern" },
			{ id: "inbox", name: "Inbox", isInbox: true },
		],
		wantlist: [] as Record<string, unknown>[],
		...over,
	};
	const addCardToWantlist = vi.fn((card: ScryfallCard, listId: string, options: { finish: string }) => {
		settings.wantlist.push({ id: "new", name: card.name, listId, finish: options.finish, count: 1, priceUsd: "46.90" });
	});
	const view = {
		render: vi.fn(),
		openCollectionCardDetailById: vi.fn(),
		openDeckCardDetailById: vi.fn(),
		openWantlistCardDetailById: vi.fn(),
	};
	// Whatever the shared boxes ask of the plugin stays unanswered: their own loading state is theirs to test.
	const real: Record<string, unknown> = { settings, addCardToWantlist };
	const plugin = new Proxy(real, {
		get: (target, key: string) => (key in target ? target[key] : () => new Promise(() => {})),
	});
	return { settings, addCardToWantlist, view, plugin: plugin as unknown as MTGCollectionPlugin };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// `null` for a card Home holds nothing of.
function open(f = fakes(), m = mover(), snap: typeof snapshot | null = snapshot) {
	const modal = new CardPreviewModal({} as never, f.plugin, f.view as unknown as MTGCollectionView, m, snap ?? undefined);
	modal.open();
	const root = (modal as unknown as { contentEl: HTMLElement }).contentEl;
	const text = (selector: string) => root.querySelector(selector)?.textContent ?? "";
	const addButton = () => root.querySelector<HTMLButtonElement>(".mtg-card-detail-actions button")!;
	// The boxes of the panel, by their label, in the order shown.
	const boxes = () => Array.from(root.querySelectorAll(".mtg-card-detail-panel .mtg-card-detail-finish-label")).map((el) => el.textContent);
	return { modal, root, text, addButton, boxes, ...f };
}

beforeEach(() => {
	seen.notices.length = 0;
	seen.picker = null;
	fetchMock.mockReset();
	fetchMock.mockResolvedValue(new Map([[ID, fullCard]]));
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		}
	);
});
afterEach(() => {
	document.body.replaceChildren();
	document.body.className = "";
	vi.unstubAllGlobals();
});

describe("the preview of a market mover", () => {
	it("is drawn at once, with a place held for the store prices until Scryfall answers", async () => {
		let answer!: (cards: Map<string, ScryfallCard>) => void;
		fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		const w = open();

		expect(w.text(".mtg-card-detail-nav-name")).toBe("Ragavan, Nimble Pilferer");
		expect(w.text(".mtg-card-detail-set-box-code")).toBe("MH2 #138");
		expect(w.text(".mtg-card-preview-price-amounts")).toBe("$38.20 → $46.90");
		expect(w.addButton().textContent).toBe("Add to wantlist");
		expect(w.boxes()).toEqual(["Market trends", "Store prices", "Price history", "Legal formats", "Card text"]);
		expect(w.root.querySelector(".mtg-card-preview-store-wait")).not.toBeNull();
		expect(w.root.querySelector(".mtg-store-price-cols")).toBeNull();

		answer(new Map([[ID, fullCard]]));
		await flush();

		// The real box stands where the waiting one was.
		expect(w.root.querySelector(".mtg-card-preview-store-wait")).toBeNull();
		expect(w.boxes()).toEqual(["Market trends", "Store prices", "Price history", "Legal formats", "Card text"]);
		expect(w.text(".mtg-store-price-cols")).toContain("$46.90");
	});

	it("draws again when Home had nothing of the card", async () => {
		const w = open(fakes(), mover(), null);
		expect(w.root.querySelector("img.mtg-card-detail-image")).toBeNull();
		await flush();
		expect(w.root.querySelector("img.mtg-card-detail-image")?.getAttribute("src")).toContain("normal/r.jpg");
		expect(w.text(".mtg-card-detail-set-box-code")).toBe("MH2 #138");
		expect(w.text(".mtg-store-price-cols")).toContain("$46.90");
	});

	it("names the artist under the artwork on a phone once it is known", async () => {
		document.body.className = "is-phone";
		const w = open();
		expect(w.root.classList.contains("mtg-card-detail-art-mode")).toBe(true);
		expect(w.text(".mtg-card-detail-art-credit-artist")).toBe("");
		await flush();
		expect(w.text(".mtg-card-detail-art-credit-artist")).toBe("Illustrated by Simon Dominic");
		// On a phone the card's text comes first, as in the card windows.
		expect(w.boxes()[0]).toBe("Card text");
	});
});

describe("Add to wantlist", () => {
	it.each([
		["normal", "regular"],
		["foil", "foiled"],
		["etched", "etched"],
	] as const)("adds the %s price's card as %s to the wantlist chosen, the Inbox offered first", async (finish, added) => {
		const w = open(fakes(), mover({ finish }));
		await flush();
		w.addButton().click();
		await flush();
		expect(seen.picker?.ids).toEqual(["inbox", "w1"]);
		expect(w.addCardToWantlist).not.toHaveBeenCalled();

		seen.picker!.choose("w1");
		expect(w.addCardToWantlist).toHaveBeenCalledWith(fullCard, "w1", { finish: added });
		expect(seen.notices).toEqual(['Added "Ragavan, Nimble Pilferer" to Modern.']);
		expect(w.view.render).toHaveBeenCalled();
		// The new copy is shown at once, under the price move.
		expect(w.boxes().slice(0, 3)).toEqual(["Market trends", "Copies in lists", "Store prices"]);
		expect(w.text(".mtg-copies-in-lists-tile-list")).toBe("Modern");
	});

	it("says so when Scryfall cannot be reached, and asks it again at the next press", async () => {
		fetchMock.mockRejectedValue(new Error("offline"));
		const w = open();
		await flush();
		expect(w.root.querySelector(".mtg-card-preview-store-wait")).toBeNull();
		expect(w.boxes()).not.toContain("Store prices");
		// Drawn again (a tablet turned), it holds no place for prices that are not on their way.
		document.body.className = "is-phone";
		window.dispatchEvent(new window.Event("resize"));
		expect(w.root.classList.contains("mtg-card-detail-art-mode")).toBe(true);
		expect(w.boxes()).not.toContain("Store prices");

		w.addButton().click();
		await flush();
		expect(seen.picker).toBeNull();
		expect(seen.notices).toEqual(["Couldn't reach Scryfall. Check your connection and try again."]);
		expect(w.addButton().disabled).toBe(false);

		fetchMock.mockResolvedValue(new Map([[ID, fullCard]]));
		w.addButton().click();
		await flush();
		expect(seen.picker?.name).toBe("Ragavan, Nimble Pilferer");
	});

	it("opens nothing for a window closed while Scryfall was still answering", async () => {
		let answer!: (cards: Map<string, ScryfallCard>) => void;
		fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		const w = open();
		w.addButton().click();
		w.modal.close();
		answer(new Map([[ID, fullCard]]));
		await flush();
		expect(seen.picker).toBeNull();
		expect(w.root.childElementCount).toBe(0);
	});
});

describe("copies in lists", () => {
	const row = (over: Record<string, unknown>) => ({ name: "Ragavan, Nimble Pilferer", finish: "regular", count: 1, priceUsd: "40.00", ...over });

	it("shows no box for a card that is nowhere", async () => {
		const w = open();
		await flush();
		expect(w.boxes()).not.toContain("Copies in lists");
	});

	it("shows the other printings held, and a tile opens that card's window", async () => {
		const f = fakes({
			collection: [row({ id: "c1", listId: "l1", count: 2 }), { ...row({ id: "c2", listId: "l1" }), name: "Another card" }],
			wantlist: [row({ id: "w9", listId: "w1" })],
		});
		const w = open(f);
		const tiles = Array.from(w.root.querySelectorAll<HTMLElement>(".mtg-copies-in-lists-tile"));
		expect(tiles.map((t) => t.querySelector(".mtg-copies-in-lists-tile-list")?.textContent)).toEqual(["Binder", "Modern"]);
		expect(w.root.querySelector(".mtg-copies-in-lists-tile.is-active")).toBeNull();

		tiles[0].click();
		expect(f.view.openCollectionCardDetailById).toHaveBeenCalledWith("c1");
		expect(w.root.childElementCount).toBe(0);
	});
});
