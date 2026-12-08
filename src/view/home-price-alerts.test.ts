// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Home's "Price alerts" block: every alert, reached or not, and the way to remove one whose card is gone.
// The view modules extend and import Obsidian classes: the stand-ins only have to exist.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));
vi.mock("../card-recognition-entry", () => ({}));

import { listAlertId, priceAlertId, type CardIdentity, type ListPriceAlert, type PriceAlert, type PriceAlertDirection } from "../core/price-alerts";
import { colCard, makePlugin, saves, wantCard } from "../plugin/__tests__/plugin-harness";
import * as priceAlerts from "../plugin/price-alerts";
import type { MTGCollectionView } from "../view";
import { renderHomePriceAlerts } from "./home-render";

// Obsidian's DOM helpers are not in jsdom.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	type Info = { cls?: string; text?: string; attr?: Record<string, string> };
	const create = function (this: HTMLElement, tag: string, o?: Info) {
		const el = this.ownerDocument.createElement(tag);
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		for (const [name, value] of Object.entries(o?.attr ?? {})) el.setAttribute(name, value);
		this.appendChild(el);
		return el;
	};
	proto.createEl = create;
	proto.createDiv = function (this: HTMLElement, o?: Info) {
		return create.call(this, "div", o);
	};
	proto.createSpan = function (this: HTMLElement, o?: Info) {
		return create.call(this, "span", o);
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
	proto.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
		for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
	};
	proto.setText = function (this: HTMLElement, text: string) {
		this.textContent = text;
	};
}

beforeEach(() => {
	installHelpers();
	document.body.innerHTML = "";
});

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
});

const priced = (eur: string) => ({ priceEur: eur, priceUsd: eur, priceEurFoil: "", priceUsdFoil: "" });
const owned = (id: string, name: string, eur: string) => colCard({ id, scryfallId: id, name, setCode: "lea", collectorNumber: "7", ...priced(eur) });
const wanted = (id: string, name: string, eur: string) => wantCard({ id, scryfallId: id, name, setCode: "ice", collectorNumber: "3", ...priced(eur) });
function alert(direction: PriceAlertDirection, scryfallId: string, target: number): PriceAlert {
	return { id: priceAlertId(direction, scryfallId, "regular"), scryfallId, finish: "regular", direction, target, currency: "eur", dateModified: 1 };
}

function home(settings: Record<string, unknown>, identities: Record<string, CardIdentity> = {}) {
	const plugin = makePlugin([priceAlerts], { priceCurrency: "eur", lists: [], collection: [], wantlists: [], wantlist: [], decks: [], ...settings });
	const cache = new Map<string, CardIdentity>();
	const getCardIdentities = vi.fn(async (ids: string[]) => {
		for (const id of ids) if (identities[id]) cache.set(id, identities[id]);
		return cache;
	});
	Object.assign(plugin, {
		app: { loadLocalStorage: () => null, saveLocalStorage: () => {} },
		cardDisplayName: (c: { name: string }) => c.name,
		cardDisplayImage: () => "owned.jpg",
		cardIdentityCache: cache,
		getCardIdentities,
	});
	const view = {
		plugin,
		homePriceAlertsExpanded: false,
		renderThumbWithBadge: (row: HTMLElement) => void row.createDiv({ cls: "mtg-thumb-wrap" }),
		// jsdom lays nothing out: every box is empty, so nothing is ever "above" or out of view.
		getActiveScrollEl: () => document.body,
		openCollectionCardDetailById: vi.fn(),
		openWantlistCardDetailById: vi.fn(),
		openList: vi.fn(),
		openWantlist: vi.fn(),
	};
	const container = document.body.appendChild(document.createElement("div"));
	renderHomePriceAlerts.call(view as unknown as MTGCollectionView, container);

	const all = (selector: string) => Array.from(container.querySelectorAll<HTMLElement>(selector));
	const texts = (selector: string) => all(selector).map((el) => el.textContent);
	const names = () => texts(".mtg-home-trends-row-name");
	const more = () => container.querySelector<HTMLElement>(".mtg-home-trends-more-btn");
	const row = (name: string) => all(".mtg-home-trends-row").find((r) => r.querySelector(".mtg-home-trends-row-name")!.textContent === name)!;
	const cross = (name: string) => row(name).querySelector<HTMLElement>(".mtg-home-alerts-remove")!;
	const answer = (text: string) => all(".mtg-home-alerts-confirm-btn").find((b) => b.textContent === text)!;
	const isOpen = () => container.querySelector(".mtg-home-block-body")!.classList.contains("is-open");
	const extra = () => container.querySelector<HTMLElement>(".mtg-home-alerts-extra")!;
	return { plugin, view, container, all, texts, names, more, row, cross, answer, isOpen, extra, getCardIdentities };
}

// Sol Ring reached, Mana Vault waiting, a wanted Mox waiting, and an alert on a card sold since but wanted again.
const FULL = () => ({
	collection: [owned("sol", "Sol Ring", "30"), owned("vault", "Mana Vault", "40")],
	wantlist: [wanted("mox", "Mox", "90"), wanted("sold", "Black Lotus", "500")],
	priceAlerts: [alert("above", "sol", 20), alert("above", "vault", 50), alert("below", "mox", 60), alert("above", "sold", 900)],
});

describe("renderHomePriceAlerts", () => {
	it("draws no block without an alert", () => {
		expect(home({ collection: [owned("sol", "Sol Ring", "30")] }).container.innerHTML).toBe("");
		expect(home({ priceAlerts: [{ id: "unreadable" }] }).all(".mtg-home-block")).toHaveLength(0);
	});

	it("with nothing reached, says so and offers the list, without rows", async () => {
		const t = home({ collection: [owned("vault", "Mana Vault", "40")], priceAlerts: [alert("above", "vault", 50)] });
		expect(t.texts(".mtg-home-alerts-empty")).toEqual(["No card is at its target."]);
		expect(t.names()).toEqual([]);
		expect(t.more()!.textContent).toBe("Show the alert");
		t.more()!.click();
		expect(t.names()).toEqual(["Mana Vault"]);
		expect(t.texts(".mtg-home-alerts-group")).toEqual(["Waiting (1)"]);
		expect(t.texts(".mtg-home-alerts-empty")).toEqual(["No card is at its target."]);
		expect(t.more()!.textContent).toBe("Show less");
		t.more()!.click();
		expect(t.more()!.textContent).toBe("Show the alert");
		await vi.waitFor(() => expect(t.names()).toEqual([]));
	});

	it("closed, shows the reached cards only, without the class that brings out heading and crosses", () => {
		const t = home(FULL());
		expect(t.names()).toEqual(["Sol Ring"]);
		expect(t.isOpen()).toBe(false);
		expect(t.extra().childElementCount).toBe(0);
		expect(t.more()!.textContent).toBe("Show all 4 alerts");
		expect(t.getCardIdentities).not.toHaveBeenCalled();
	});

	it("has no button when the reached cards are all there is", () => {
		const t = home({ collection: [owned("sol", "Sol Ring", "30")], priceAlerts: [alert("above", "sol", 20)] });
		expect(t.more()).toBeNull();
		expect(t.view.homePriceAlertsExpanded).toBe(false);
	});

	it("open, groups every alert, and names a card gone from its section by another row that holds it", () => {
		const t = home(FULL());
		t.more()!.click();
		expect(t.texts(".mtg-home-alerts-group")).toEqual(["Reached (1)", "Waiting (2)", "No longer held (1)"]);
		// The nearest to its target first: the vault is at 80 % of it, the mox at 67 %.
		expect(t.names()).toEqual(["Sol Ring", "Mana Vault", "Mox", "Black Lotus"]);
		expect(t.row("Mana Vault").textContent).toContain("Target: €50.00 or more");
		expect(t.row("Mana Vault").textContent).toContain("€40.00");
		expect(t.row("Black Lotus").querySelector(".mtg-home-trends-tag")!.textContent).toBe("Not in your collection");
		expect(t.row("Black Lotus").querySelector(".mtg-home-trends-row-price")).toBeNull();
		expect(t.row("Black Lotus").classList.contains("is-static")).toBe(true);
		expect(t.all(".mtg-home-alerts-remove")).toHaveLength(4);
		expect(t.getCardIdentities).not.toHaveBeenCalled();
	});

	it("opens the card of a held row, and nothing for a card that is gone", () => {
		const t = home(FULL());
		t.more()!.click();
		t.row("Mana Vault").click();
		t.row("Mox").click();
		t.row("Black Lotus").click();
		expect(t.view.openCollectionCardDetailById.mock.calls).toEqual([["vault"]]);
		expect(t.view.openWantlistCardDetailById.mock.calls).toEqual([["mox"]]);
	});

	it("removes an alert after asking, and never opens the card on the way", () => {
		const t = home(FULL());
		t.more()!.click();
		t.cross("Mana Vault").click();
		expect(t.texts(".mtg-home-alerts-confirm-btn")).toEqual(["Cancel", "Remove alert"]);
		t.answer("Cancel").click();
		expect(t.all(".mtg-home-alerts-confirm-btn")).toHaveLength(0);
		expect(t.plugin.settings.priceAlerts).toHaveLength(4);
		expect(saves(t.plugin)).toBe(0);

		t.cross("Mana Vault").click();
		t.answer("Remove alert").click();
		expect(t.plugin.settings.priceAlerts!.map((a) => a.scryfallId)).toEqual(["sol", "mox", "sold"]);
		expect(saves(t.plugin)).toBe(1);
		expect(t.names()).toEqual(["Sol Ring", "Mox", "Black Lotus"]);
		expect(t.texts(".mtg-home-alerts-group")).toEqual(["Reached (1)", "Waiting (1)", "No longer held (1)"]);
		expect(t.view.openCollectionCardDetailById).not.toHaveBeenCalled();
	});

	it("while asking, keeps the cross's place and opens no card", () => {
		const t = home(FULL());
		t.more()!.click();
		t.cross("Mana Vault").click();
		expect(t.cross("Mana Vault").classList.contains("is-asking")).toBe(true);
		t.row("Mana Vault").click();
		expect(t.view.openCollectionCardDetailById).not.toHaveBeenCalled();
		// The other rows still open theirs, and the row does again once the question is gone.
		t.row("Mox").click();
		t.answer("Cancel").click();
		t.row("Mana Vault").click();
		expect(t.view.openWantlistCardDetailById.mock.calls).toEqual([["mox"]]);
		expect(t.view.openCollectionCardDetailById.mock.calls).toEqual([["vault"]]);
		expect(t.cross("Mana Vault").classList.contains("is-asking")).toBe(false);
	});

	it("keeps the cards already shown, and slides the rest in and out below them", () => {
		vi.useFakeTimers();
		const t = home(FULL());
		const first = t.row("Sol Ring");
		t.more()!.click();
		expect(t.row("Sol Ring")).toBe(first);
		expect(t.isOpen()).toBe(true);
		expect(t.extra().classList.contains("is-moving")).toBe(true);
		vi.advanceTimersByTime(300);
		expect(t.extra().classList.contains("is-moving")).toBe(false);
		expect(t.extra().getAttribute("style") ?? "").toBe("");

		t.more()!.click();
		expect(t.row("Sol Ring")).toBe(first);
		expect(t.isOpen()).toBe(false);
		// Still there while it slides away, gone once it has.
		expect(t.names()).toEqual(["Sol Ring", "Mana Vault", "Mox", "Black Lotus"]);
		vi.advanceTimersByTime(299);
		expect(t.names()).toHaveLength(4);
		vi.advanceTimersByTime(1);
		expect(t.names()).toEqual(["Sol Ring"]);
		expect(t.extra().classList.contains("is-moving")).toBe(false);
		vi.useRealTimers();
	});

	it("a press during the movement turns it around without losing or doubling a row", () => {
		vi.useFakeTimers();
		const t = home(FULL());
		t.more()!.click();
		vi.advanceTimersByTime(300);
		t.more()!.click();
		vi.advanceTimersByTime(100);
		t.more()!.click();
		vi.advanceTimersByTime(1000);
		expect(t.names()).toEqual(["Sol Ring", "Mana Vault", "Mox", "Black Lotus"]);
		expect(t.isOpen()).toBe(true);
		expect(t.more()!.textContent).toBe("Show less");
		vi.useRealTimers();
	});

	it("closing drops a question left on a row", () => {
		vi.useFakeTimers();
		const t = home(FULL());
		t.more()!.click();
		t.cross("Sol Ring").click();
		expect(t.all(".mtg-home-alerts-confirm-btn")).toHaveLength(2);
		t.more()!.click();
		expect(t.all(".mtg-home-alerts-confirm-btn")).toHaveLength(0);
		vi.advanceTimersByTime(300);
		expect(t.names()).toEqual(["Sol Ring"]);
		expect(t.plugin.settings.priceAlerts).toHaveLength(4);
		vi.useRealTimers();
	});

	it("reveals the reached cards past the sixth with the rest", () => {
		const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
		const t = home({ collection: ids.map((id) => owned(id, id.toUpperCase(), "30")), priceAlerts: ids.map((id) => alert("above", id, 20)) });
		expect(t.names()).toEqual(["A", "B", "C", "D", "E", "F"]);
		expect(t.texts(".mtg-home-alerts-group")).toEqual(["Reached (8)"]);
		expect(t.more()!.textContent).toBe("Show all 8 alerts");
		t.more()!.click();
		expect(t.names()).toEqual(["A", "B", "C", "D", "E", "F", "G", "H"]);
		expect(t.extra().querySelectorAll(".mtg-home-trends-row")).toHaveLength(2);
	});

	it("takes the block away with its last alert", () => {
		const t = home({ priceAlerts: [alert("above", "gone", 20)] });
		t.more()!.click();
		t.cross("Unknown card").click();
		t.answer("Remove alert").click();
		expect(t.plugin.settings.priceAlerts).toEqual([]);
		expect(t.all(".mtg-home-block")).toHaveLength(0);
	});

	it("asks once for the name of a card no row holds, when the list is opened, then shows it", async () => {
		const lotus = { name: "Black Lotus", setCode: "lea", collectorNumber: "232", rarity: "rare", imageUrl: "lotus.jpg" };
		const t = home({ priceAlerts: [alert("below", "gone", 20)] }, { gone: lotus });
		expect(t.getCardIdentities).not.toHaveBeenCalled();
		t.more()!.click();
		expect(t.names()).toEqual(["Unknown card"]);
		await vi.waitFor(() => expect(t.names()).toEqual(["Black Lotus"]));
		expect(t.row("Black Lotus").textContent).toContain("LEA #232");
		expect(t.row("Black Lotus").querySelector(".mtg-home-trends-tag")!.textContent).toBe("Not in your wantlists");
		expect(t.getCardIdentities.mock.calls).toEqual([[["gone"]]]);
	});

	it("does not ask again for a name that did not come, whatever is redrawn", async () => {
		const t = home({ priceAlerts: [alert("above", "gone", 20)] });
		t.more()!.click();
		await Promise.resolve();
		t.cross("Unknown card").click();
		t.answer("Cancel").click();
		expect(t.names()).toEqual(["Unknown card"]);
		expect(t.getCardIdentities).toHaveBeenCalledTimes(1);
	});
});

// A target on a list's or a wantlist's total, listed with the cards and before them.
describe("renderHomePriceAlerts with lists", () => {
	const onList = (direction: PriceAlertDirection, listId: string, target: number): ListPriceAlert => ({
		id: listAlertId(direction, listId),
		listId,
		direction,
		target,
		currency: "eur",
		dateModified: 1,
	});
	const inList = (card: ReturnType<typeof colCard>, listId: string) => ({ ...card, listId });
	const SETTINGS = () => ({
		lists: [{ id: "l1", name: "Binder", dateCreated: 1 }],
		wantlists: [{ id: "w1", name: "Wants", dateCreated: 1 }],
		collection: [inList(owned("sol", "Sol Ring", "30"), "l1"), inList(owned("vault", "Mana Vault", "40"), "l1")],
		wantlist: [{ ...wanted("mox", "Mox", "90"), listId: "w1" }],
		priceAlerts: [
			alert("above", "sol", 20),
			onList("above", "l1", 60),
			onList("below", "w1", 80),
			onList("above", "gone", 5),
		],
	});
	const lineOf = (row: HTMLElement) =>
		[".mtg-home-trends-row-set", ".mtg-home-trends-row-price", ".mtg-home-trends-row-meta", ".mtg-home-trends-tag"].map(
			(s) => row.querySelector(s)?.textContent ?? null
		);

	it("shows a reached total with its figures and opens the list", () => {
		const t = home(SETTINGS());
		expect(t.names()).toEqual(["Binder", "Sol Ring"]);
		expect(lineOf(t.row("Binder"))).toEqual(["2 cards", "€70.00", "Target: €60.00 or more", "List total"]);
		t.row("Binder").click();
		expect(t.view.openList).toHaveBeenCalledWith("l1");
	});

	it("lists what is waiting and what is gone, and opens a wantlist", () => {
		const t = home(SETTINGS());
		t.more()!.click();
		expect(t.names()).toEqual(["Binder", "Sol Ring", "Wants", "Deleted list"]);
		expect(t.texts(".mtg-home-alerts-group")).toEqual(["Reached (2)", "Waiting (1)", "No longer held (1)"]);
		expect(lineOf(t.row("Wants"))).toEqual(["1 card", "€90.00", "Target: €80.00 or less", "Wantlist total"]);
		expect(lineOf(t.row("Deleted list"))).toEqual(["", null, "Target: €5.00 or more", "Deleted"]);
		t.row("Wants").click();
		expect(t.view.openWantlist).toHaveBeenCalledWith("w1");
		t.row("Deleted list").click();
		expect(t.view.openList).not.toHaveBeenCalled();
	});

	it("removes a list's target from its row", () => {
		const t = home(SETTINGS());
		t.more()!.click();
		t.cross("Deleted list").click();
		t.answer("Remove alert").click();
		expect(t.names()).toEqual(["Binder", "Sol Ring", "Wants"]);
		expect(t.plugin.settings.priceAlerts!.map((a) => a.id)).not.toContain(listAlertId("above", "gone"));
		expect(saves(t.plugin)).toBe(1);
	});

	it("draws the block for a list's target alone, and says nothing is there", () => {
		const t = home({ ...SETTINGS(), priceAlerts: [onList("above", "l1", 1000)] });
		expect(t.texts(".mtg-home-alerts-empty")).toEqual(["Nothing is at its target."]);
		expect(t.more()!.textContent).toBe("Show the alert");
	});

	const art = (card: ReturnType<typeof colCard>, id: string) => ({ ...card, artCropUrl: `https://img/${id}-art.jpg` });
	const pictureOf = (row: HTMLElement) => [
		row.classList.contains("mtg-home-alerts-cover"),
		row.style.getPropertyValue("--mtg-alert-cover"),
		row.querySelector(".mtg-thumb-wrap") !== null,
	];
	const WITH_ART = () => {
		const s = SETTINGS();
		return { ...s, collection: [art(s.collection[0], "sol"), art(s.collection[1], "vault")], wantlist: [{ ...s.wantlist[0], artCropUrl: "https://img/mox-art.jpg" }] };
	};

	it("puts a list on its picture, and keeps a box with an icon where there is none", () => {
		const t = home({ ...WITH_ART(), priceAlerts: [...SETTINGS().priceAlerts, onList("above", "empty", 5)], lists: [...SETTINGS().lists, { id: "empty", name: "Empty", dateCreated: 1 }] });
		t.more()!.click();
		// The priciest card's art, as on the list's tile.
		expect(pictureOf(t.row("Binder"))).toEqual([true, 'url("https://img/vault-art.jpg")', false]);
		expect(pictureOf(t.row("Wants"))).toEqual([true, 'url("https://img/mox-art.jpg")', false]);
		expect(pictureOf(t.row("Empty"))).toEqual([false, "", true]);
		expect(pictureOf(t.row("Deleted list"))).toEqual([false, "", true]);
		// A card's row keeps its card.
		expect(pictureOf(t.row("Sol Ring"))).toEqual([false, "", true]);
	});

	// Scryfall: an artwork shown alone comes with its artist and the copyright (ui/cover-credit.ts).
	const credited = () => {
		const s = WITH_ART();
		return {
			...s,
			collection: [{ ...s.collection[0], artist: "Ann" }, { ...s.collection[1], artist: "Bob" }],
			wantlist: [{ ...s.wantlist[0], artist: "Cy" }],
		};
	};
	const artLine = (t: ReturnType<typeof home>) => t.container.querySelector(".mtg-cover-copyright");
	const lineShown = (t: ReturnType<typeof home>) => !artLine(t)!.classList.contains("mtg-hidden");

	it("names the artist of the picture a list's row is shown on, and writes the copyright once", () => {
		const t = home(credited());
		expect(t.row("Binder").querySelector(".mtg-cover-credit")!.textContent).toBe("Bob");
		// A card's row shows the whole card: nothing to add.
		expect(t.row("Sol Ring").querySelector(".mtg-cover-credit")).toBeNull();
		t.more()!.click();
		expect(t.texts(".mtg-cover-credit")).toEqual(["Bob", "Cy"]);
		expect(t.texts(".mtg-cover-copyright")).toEqual(["Card art ™ & © Wizards of the Coast"]);
		expect(t.container.querySelector(".mtg-home-block-body")!.lastElementChild).toBe(artLine(t));
		expect(lineShown(t)).toBe(true);
	});

	it("shows the copyright only while a picture is in sight", async () => {
		// Nothing reached: the only picture is in the list once opened.
		const t = home({ ...credited(), priceAlerts: [onList("below", "w1", 80)] });
		expect(lineShown(t)).toBe(false);
		t.more()!.click();
		expect(lineShown(t)).toBe(true);
		t.more()!.click();
		expect(lineShown(t)).toBe(false);
		await vi.waitFor(() => expect(t.names()).toEqual([]));
		// With a picture among the reached ones, closing keeps the line.
		document.body.innerHTML = "";
		const reached = home(credited());
		expect(lineShown(reached)).toBe(true);
		reached.more()!.click();
		reached.more()!.click();
		expect(lineShown(reached)).toBe(true);
	});

	it("says nothing about art where no picture is", () => {
		const s = SETTINGS();
		const blank = <T,>(c: T) => ({ ...c, artCropUrl: "", imageUrl: "", artist: "Nobody" });
		const t = home({ ...s, collection: s.collection.map(blank), wantlist: s.wantlist.map(blank) });
		t.more()!.click();
		expect(t.texts(".mtg-cover-credit")).toEqual([]);
		expect(lineShown(t)).toBe(false);
	});

	it("takes the card chosen as the list's cover", () => {
		const s = WITH_ART();
		const t = home({ ...s, lists: [{ ...s.lists[0], coverCardId: "sol" }] });
		expect(pictureOf(t.row("Binder"))).toEqual([true, 'url("https://img/sol-art.jpg")', false]);
	});
});
