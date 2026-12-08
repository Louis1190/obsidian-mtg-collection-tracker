import { beforeEach, describe, expect, it, vi } from "vitest";

// Targets on the total of a list or wantlist, through the REAL price refresh and mutations: who is told, and when.
const notices = vi.hoisted(() => [] as string[]);
// What is handed to the notice's layout (ui/price-alert-cover.ts, which has its own tests).
const decorated = vi.hoisted(() => [] as { name: string; line: string; cover: { image: string; artist: string } }[]);
vi.mock("../ui/price-alert-cover", () => ({
	decorateListAlertNotice: (_notice: unknown, content: (typeof decorated)[number]) => void decorated.push(content),
}));
vi.mock("obsidian", () => ({
	requestUrl: vi.fn(),
	Notice: class {
		constructor(text: string) {
			notices.push(text);
		}
	},
}));
vi.mock("../view", () => ({ MTGCollectionView: class {} }));
vi.mock("../api/scryfall", () => ({ fetchScryfallCollection: vi.fn() }));

import { fetchScryfallCollection } from "../api/scryfall";
import { listAlertId, priceAlertId } from "../core/price-alerts";
import * as collectionMutations from "./collection-mutations";
import * as priceAlerts from "./price-alerts";
import { ANNOUNCED_STORAGE_KEY } from "./price-alerts";
import * as priceRefresh from "./price-refresh";
import * as valueHistory from "./value-history";
import * as wantlistMutations from "./wantlist-mutations";
import { colCard, makePlugin, saves, scry, wantCard } from "./__tests__/plugin-harness";

const priced = (usd: string) => ({ priceUsd: usd, priceEur: usd, priceUsdFoil: "", priceEurFoil: "" });
const owned = (id: string, listId: string, usd: string, over: Record<string, unknown> = {}) =>
	colCard({ id, scryfallId: id, name: id, listId, ...priced(usd), ...over });
const wanted = (id: string, listId: string, usd: string) => wantCard({ id, scryfallId: id, name: id, listId, ...priced(usd) });
const binder = { id: "l1", name: "Binder", dateCreated: 1 };

/** What Scryfall answers at the next refresh: a price per printing ("" for none). */
function market(prices: Record<string, string>) {
	vi.mocked(fetchScryfallCollection).mockResolvedValue(
		new Map(Object.entries(prices).map(([id, usd]) => [id, scry(id, { prices: { usd, eur: usd } })]))
	);
}

function device(settings: Record<string, unknown> = {}, storage = new Map<string, unknown>()) {
	const plugin = makePlugin([priceAlerts, priceRefresh, valueHistory, collectionMutations, wantlistMutations], {
		priceCurrency: "usd",
		lists: [binder],
		collection: [],
		wantlists: [],
		wantlist: [],
		decks: [],
		...settings,
	});
	Object.assign(plugin, {
		app: {
			loadLocalStorage: (k: string) => storage.get(k) ?? null,
			saveLocalStorage: (k: string, v: unknown) => void (v === null ? storage.delete(k) : storage.set(k, v)),
		},
		cardDisplayName: (c: { name: string }) => c.name,
	});
	return { plugin, storage };
}

async function refresh(plugin: ReturnType<typeof device>["plugin"], prices: Record<string, string>) {
	market(prices);
	await plugin.refreshAllPrices();
}

// 40 + 25 × 2 = 90.
const TWO_CARDS = () => [owned("a", "l1", "40"), owned("b", "l1", "25", { count: 2 })];

beforeEach(() => {
	notices.length = 0;
	decorated.length = 0;
	vi.mocked(fetchScryfallCollection).mockReset();
});

describe("setListAlert", () => {
	it("creates, changes and removes the one alert of a list, saving only when something changes", () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		expect(plugin.setListAlert("l1", "above", null)).toBe(false);
		expect(plugin.setListAlert("l1", "above", 100)).toBe(true);
		expect(plugin.setListAlert("l1", "above", 100)).toBe(false);
		expect(plugin.settings.priceAlerts).toEqual([
			{ id: listAlertId("above", "l1"), listId: "l1", direction: "above", target: 100, currency: "usd", dateModified: expect.any(Number) },
		]);
		plugin.settings.priceCurrency = "eur";
		plugin.setListAlert("l1", "above", 200);
		expect(plugin.getListAlert("l1", "above")).toMatchObject({ target: 200, currency: "usd" });
		expect(plugin.setListAlert("l1", "above", null)).toBe(true);
		expect(plugin.settings.priceAlerts).toEqual([]);
		expect(saves(plugin)).toBe(3);
	});

	it("keeps nothing for a list that no longer exists", () => {
		const { plugin } = device();
		expect(plugin.setListAlert("deleted", "above", 100)).toBe(false);
		// An id of the other section is not this one.
		expect(plugin.setListAlert("l1", "below", 100)).toBe(false);
		expect(plugin.settings.priceAlerts).toBeUndefined();
		expect(saves(plugin)).toBe(0);
	});

	it("gives the total and the copies without a price, proxies aside", () => {
		const { plugin } = device({
			collection: [...TWO_CARDS(), owned("c", "l1", "", { count: 3 }), owned("d", "l1", "", { finish: "proxy", count: 4 })],
		});
		expect(plugin.listAlertFigures("l1", "above", "usd")).toEqual({ total: 90, unpriced: 3 });
	});
});

describe("a list is told when PRICES take its total to the target", () => {
	it("once, then again only after it went 10 % back", async () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 100);
		await refresh(plugin, { a: "60", b: "25" }); // 110
		expect(notices).toEqual(["Price alert: list “Binder” is worth $110.00 (your target: $100.00 or more)."]);
		await refresh(plugin, { a: "60", b: "25" });
		await refresh(plugin, { a: "45", b: "25" }); // 95: not far enough back
		await refresh(plugin, { a: "60", b: "25" });
		expect(notices).toHaveLength(1);
		await refresh(plugin, { a: "30", b: "25" }); // 80
		await refresh(plugin, { a: "60", b: "25" });
		expect(notices).toHaveLength(2);
	});

	it("not when cards added to it take it there", async () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 100);
		plugin.settings.collection.push(owned("c", "l1", "500") as never);
		plugin.announcePriceAlerts(); // a restart
		await refresh(plugin, { a: "40", b: "25", c: "500" });
		await refresh(plugin, { a: "41", b: "25", c: "500" });
		expect(notices).toEqual([]);
		// It is still listed as reached.
		expect(plugin.listAlertsOverview().reached.map((e) => e.name)).toEqual(["Binder"]);
	});

	it("again after cards were taken out and prices bring it back", async () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 100);
		await refresh(plugin, { a: "60", b: "25" });
		plugin.settings.collection = plugin.settings.collection.filter((c) => c.id !== "b"); // 60
		await refresh(plugin, { a: "120" });
		expect(notices).toHaveLength(2);
	});

	it("not when a card without a price gets one", async () => {
		const { plugin } = device({ collection: [...TWO_CARDS(), owned("c", "l1", "")] });
		plugin.setListAlert("l1", "above", 100);
		await refresh(plugin, { a: "40", b: "25", c: "500" });
		expect(plugin.listAlertsOverview().reached).toHaveLength(1);
		expect(notices).toEqual([]);
	});

	it("never with a figure the list does not show: a price lost while others rise", async () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 100);
		await refresh(plugin, { a: "", b: "31" }); // prices alone: 90 -> 102, but the list now shows 62
		expect(notices).toEqual([]);
	});

	it("is not told of a target already reached when it is typed", async () => {
		const { plugin, storage } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 80);
		expect(storage.get(ANNOUNCED_STORAGE_KEY)).toEqual({ [listAlertId("above", "l1")]: "usd:80" });
		await refresh(plugin, { a: "29", b: "25" }); // 79: under, but not by 10 %
		await refresh(plugin, { a: "40", b: "25" });
		expect(notices).toEqual([]);
	});

	it("is told again once the target is changed", async () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 100);
		await refresh(plugin, { a: "60", b: "25" }); // 110
		plugin.setListAlert("l1", "above", 120);
		await refresh(plugin, { a: "80", b: "25" }); // 130
		expect(notices).toHaveLength(2);
	});

	it("a wantlist when prices bring its cost down", async () => {
		const { plugin } = device({
			wantlists: [{ id: "w1", name: "Wants", dateCreated: 1 }],
			wantlist: [wanted("m", "w1", "70")],
		});
		plugin.setListAlert("w1", "below", 50);
		await refresh(plugin, { m: "45" });
		expect(notices).toEqual(["Price alert: wantlist “Wants” costs $45.00 (your target: $50.00 or less)."]);
	});

	it("in one notice with the cards", async () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 100);
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 50);
		await refresh(plugin, { a: "60", b: "25" });
		expect(notices).toEqual(["Price alerts: 2 targets reached: list “Binder”, a. See Home."]);
	});

	it("keeps the list quiet when a card alert is looked at without a refresh", () => {
		const { plugin } = device({ collection: TWO_CARDS() });
		plugin.setListAlert("l1", "above", 100);
		plugin.settings.collection[0].priceUsd = "500"; // arrived by another way than a refresh of this device
		plugin.announcePriceAlerts();
		expect(notices).toEqual([]);
	});
});

describe("the notice of one list is laid out with its picture", () => {
	const art = (id: string) => ({ artCropUrl: `https://img/${id}-art.jpg`, artist: `Artist of ${id}` });
	const cover = (id: string) => ({ image: `https://img/${id}-art.jpg`, artist: `Artist of ${id}` });
	const cards = () => [owned("a", "l1", "40", art("a")), owned("b", "l1", "25", { count: 2, ...art("b") })];

	it("that of its priciest card, as its tile has", async () => {
		const { plugin } = device({ collection: cards() });
		plugin.setListAlert("l1", "above", 100);
		await refresh(plugin, { a: "60", b: "25" });
		expect(decorated).toEqual([{ name: "Binder", line: "Worth $110.00 · target $100.00 or more", cover: cover("a") }]);
		// The sentence is there first, for when the picture is not.
		expect(notices).toEqual(["Price alert: list “Binder” is worth $110.00 (your target: $100.00 or more)."]);
	});

	it("or that of the card chosen in its settings", async () => {
		const { plugin } = device({ lists: [{ ...binder, coverCardId: "b" }], collection: cards() });
		plugin.setListAlert("l1", "above", 100);
		await refresh(plugin, { a: "60", b: "25" });
		expect(decorated.map((d) => d.cover)).toEqual([cover("b")]);
	});

	it("a wantlist's too", async () => {
		const { plugin } = device({
			wantlists: [{ id: "w1", name: "Wants", dateCreated: 1 }],
			wantlist: [{ ...wanted("m", "w1", "70"), ...art("m") }],
		});
		plugin.setListAlert("w1", "below", 50);
		await refresh(plugin, { m: "45" });
		expect(decorated).toEqual([{ name: "Wants", line: "Costs $45.00 · target $50.00 or less", cover: cover("m") }]);
	});

	it("not a notice that names several targets, nor a card's", async () => {
		const { plugin } = device({ collection: cards() });
		plugin.setListAlert("l1", "above", 100);
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 50);
		await refresh(plugin, { a: "60", b: "25" });
		plugin.setListAlert("l1", "above", null);
		plugin.setPriceAlert(plugin.settings.collection[1], "above", 30);
		await refresh(plugin, { a: "60", b: "31" });
		expect(notices).toHaveLength(2);
		expect(decorated).toEqual([]);
	});
});

describe("deleting a list ends its alert", () => {
	const lists = () => [binder, { id: "l2", name: "Bulk", dateCreated: 1 }, { id: "l3", name: "Kept", dateCreated: 1 }];
	const wantlists = () => [
		{ id: "w1", name: "Wants", dateCreated: 1 },
		{ id: "w2", name: "More", dateCreated: 1 },
		{ id: "w3", name: "Kept", dateCreated: 1 },
	];
	function full() {
		const t = device({
			lists: lists(),
			wantlists: wantlists(),
			collection: [owned("a", "l1", "40"), owned("b", "l2", "25"), owned("c", "l3", "10")],
			wantlist: [wanted("m", "w1", "70"), wanted("n", "w2", "7"), wanted("o", "w3", "1")],
		});
		for (const id of ["l1", "l2", "l3"]) t.plugin.setListAlert(id, "above", 1000);
		for (const id of ["w1", "w2", "w3"]) t.plugin.setListAlert(id, "below", 1);
		t.plugin.setPriceAlert(t.plugin.settings.collection[0], "above", 90);
		return t;
	}
	const ids = (plugin: ReturnType<typeof device>["plugin"]) => (plugin.settings.priceAlerts ?? []).map((a) => a.id).sort();
	const card = priceAlertId("above", "a", "regular");
	const all = [
		card,
		...["l1", "l2", "l3"].map((id) => listAlertId("above", id)),
		...["w1", "w2", "w3"].map((id) => listAlertId("below", id)),
	].sort();
	const without = (...gone: string[]) => all.filter((id) => !gone.includes(id));

	it("one list, one wantlist", () => {
		const { plugin } = full();
		plugin.deleteList("l1");
		plugin.deleteWantlist("w2");
		expect(ids(plugin)).toEqual(without(listAlertId("above", "l1"), listAlertId("below", "w2")));
	});

	it("several at once", () => {
		const { plugin } = full();
		plugin.bulkDeleteLists(["l1", "l2"]);
		plugin.bulkDeleteWantlists(["w1", "w2"]);
		expect(ids(plugin)).toEqual(
			without(listAlertId("above", "l1"), listAlertId("above", "l2"), listAlertId("below", "w1"), listAlertId("below", "w2"))
		);
	});

	it("merged away", () => {
		const { plugin } = full();
		const list = plugin.mergeLists(["l1", "l2"], "Merged");
		const wants = plugin.mergeWantlists(["w1", "w2"], "Merged wants");
		expect(ids(plugin)).toEqual(
			without(listAlertId("above", "l1"), listAlertId("above", "l2"), listAlertId("below", "w1"), listAlertId("below", "w2"))
		);
		expect(plugin.getListAlert(list.id, "above")).toBeUndefined();
		expect(plugin.getListAlert(wants.id, "below")).toBeUndefined();
	});

	it("but emptying it keeps the alert", () => {
		const { plugin } = full();
		plugin.clearList("l1");
		plugin.clearWantlist("w1");
		expect(ids(plugin)).toEqual(all);
	});
});
