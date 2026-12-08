import { beforeEach, describe, expect, it, vi } from "vitest";

const notices = vi.hoisted(() => [] as { text: string; duration?: number }[]);
vi.mock("obsidian", () => ({
	requestUrl: vi.fn(),
	Notice: class {
		constructor(text: string, duration?: number) {
			notices.push({ text, duration });
		}
	},
}));

import { priceAlertId } from "../core/price-alerts";
import * as collectionMutations from "./collection-mutations";
import * as priceAlerts from "./price-alerts";
import { ANNOUNCED_STORAGE_KEY } from "./price-alerts";
import * as wantlistMutations from "./wantlist-mutations";
import { colCard, makePlugin, saves, scry, wantCard } from "./__tests__/plugin-harness";

const priced = (usd: string, eur = usd) => ({ priceUsd: usd, priceEur: eur, priceUsdFoil: "", priceEurFoil: "" });

function device(settings: Record<string, unknown> = {}, storage = new Map<string, unknown>()) {
	const plugin = makePlugin([priceAlerts, collectionMutations, wantlistMutations], {
		priceCurrency: "usd",
		collection: [],
		wantlist: [],
		...settings,
	});
	Object.assign(plugin, {
		app: {
			loadLocalStorage: (k: string) => storage.get(k) ?? null,
			saveLocalStorage: (k: string, v: unknown) => void (v === null ? storage.delete(k) : storage.set(k, v)),
		},
		cardDisplayName: (c: { name: string }) => `printed ${c.name}`,
	});
	return { plugin, storage };
}

const owned = (over: Record<string, unknown> = {}) => colCard({ id: "a", scryfallId: "s1", name: "Sol Ring", ...priced("10"), ...over });
const wanted = (over: Record<string, unknown> = {}) => wantCard({ id: "w", scryfallId: "s2", name: "Mox", ...priced("50"), ...over });

beforeEach(() => {
	notices.length = 0;
});

describe("setPriceAlert", () => {
	it("creates, changes and removes the one alert of a printing and finish, saving each time", () => {
		const { plugin } = device({ collection: [owned()] });
		const c = plugin.settings.collection[0];
		expect(plugin.setPriceAlert(c, "above", 20)).toBe(true);
		expect(plugin.settings.priceAlerts).toEqual([
			{ id: priceAlertId("above", "s1", "regular"), scryfallId: "s1", finish: "regular", direction: "above", target: 20, currency: "usd", dateModified: expect.any(Number) },
		]);
		expect(plugin.setPriceAlert(c, "above", 25)).toBe(true);
		expect(plugin.getPriceAlert(c, "above")?.target).toBe(25);
		expect(plugin.settings.priceAlerts).toHaveLength(1);
		expect(plugin.setPriceAlert(c, "above", null)).toBe(true);
		expect(plugin.settings.priceAlerts).toEqual([]);
		expect(saves(plugin)).toBe(3);
	});

	it("saves nothing when nothing changes", () => {
		const { plugin } = device({ collection: [owned()] });
		const c = plugin.settings.collection[0];
		expect(plugin.setPriceAlert(c, "above", null)).toBe(false);
		plugin.setPriceAlert(c, "above", 20);
		expect(plugin.setPriceAlert(c, "above", 20)).toBe(false);
		expect(saves(plugin)).toBe(1);
	});

	it("keeps the currency of the alert when only the amount changes, whatever is displayed since", () => {
		const { plugin } = device({ collection: [owned()] });
		const c = plugin.settings.collection[0];
		plugin.setPriceAlert(c, "above", 20);
		plugin.settings.priceCurrency = "eur";
		plugin.setPriceAlert(c, "above", 30);
		expect(plugin.getPriceAlert(c, "above")?.currency).toBe("usd");
		// A new alert is in what is displayed now.
		plugin.setPriceAlert(c, "above", null);
		plugin.setPriceAlert(c, "above", 30);
		expect(plugin.getPriceAlert(c, "above")?.currency).toBe("eur");
	});
});

describe("removePriceAlert", () => {
	it("removes the one alert by its id, with its card gone, and forgets what was told", () => {
		const { plugin, storage } = device({ collection: [owned()], wantlist: [wanted()] });
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 5);
		plugin.setPriceAlert(plugin.settings.wantlist[0], "below", 40);
		expect(storage.has(ANNOUNCED_STORAGE_KEY)).toBe(true);
		plugin.settings.collection.length = 0;
		expect(plugin.priceAlertsOverview().dormant.map((a) => a.scryfallId)).toEqual(["s1"]);
		plugin.removePriceAlert(priceAlertId("above", "s1", "regular"));
		expect(plugin.settings.priceAlerts!.map((a) => a.scryfallId)).toEqual(["s2"]);
		expect(storage.has(ANNOUNCED_STORAGE_KEY)).toBe(false);
		expect(saves(plugin)).toBe(3);
	});
});

// Through the REAL mutations: the windows and bulk bars call those, never the follow functions themselves.
describe("an alert follows its card to another finish or printing", () => {
	const foilToo = (over: Record<string, unknown> = {}) => owned({ priceUsdFoil: "20", priceEurFoil: "20", ...over });
	const alertIds = (plugin: ReturnType<typeof device>["plugin"]) => (plugin.settings.priceAlerts ?? []).map((a) => a.id).sort();
	const watch = (settings: Record<string, unknown>, target = 25) => {
		const d = device(settings);
		d.plugin.setPriceAlert(d.plugin.settings.collection[0], "above", target);
		return d;
	};

	it("takes the same target and currency to the new finish, and leaves nothing behind", () => {
		const { plugin } = watch({ collection: [foilToo()], priceCurrency: "eur" });
		plugin.settings.priceCurrency = "usd";
		plugin.setCollectionCardFinish("a", "foiled");
		expect(plugin.settings.priceAlerts).toEqual([
			{
				id: "above:s1:foiled",
				scryfallId: "s1",
				finish: "foiled",
				direction: "above",
				target: 25,
				currency: "eur",
				dateModified: expect.any(Number),
			},
		]);
		expect(plugin.getPriceAlert(plugin.settings.collection[0], "above")?.target).toBe(25);
		expect(plugin.priceAlertsOverview().dormant).toEqual([]);
	});

	it("is told later, when the new finish gets there", () => {
		const { plugin } = watch({ collection: [foilToo()] });
		plugin.setCollectionCardFinish("a", "foiled");
		plugin.announcePriceAlerts();
		expect(notices).toEqual([]);
		plugin.settings.collection[0].priceUsdFoil = "30";
		plugin.announcePriceAlerts();
		expect(notices).toHaveLength(1);
	});

	it("is not told when the new finish is already there: the person is making the change", () => {
		const { plugin, storage } = watch({ collection: [foilToo()] }, 15);
		plugin.setCollectionCardFinish("a", "foiled");
		expect(storage.get(ANNOUNCED_STORAGE_KEY)).toEqual({ "above:s1:foiled": "usd:15" });
		plugin.announcePriceAlerts();
		expect(notices).toEqual([]);
	});

	it("forgets what was told of the old finish", () => {
		const { plugin, storage } = watch({ collection: [foilToo()] });
		plugin.settings.collection[0].priceUsd = "40";
		plugin.announcePriceAlerts();
		expect(Object.keys(storage.get(ANNOUNCED_STORAGE_KEY) as object)).toEqual(["above:s1:regular"]);
		plugin.setCollectionCardFinish("a", "foiled");
		expect(storage.has(ANNOUNCED_STORAGE_KEY)).toBe(false);
	});

	it("stays when another copy still has the old finish", () => {
		const { plugin } = watch({ collection: [foilToo(), foilToo({ id: "b" })] });
		plugin.setCollectionCardFinish("a", "foiled");
		expect(alertIds(plugin)).toEqual(["above:s1:regular"]);
	});

	it("never overwrites the alert the new finish already has", () => {
		const { plugin } = watch({ collection: [foilToo(), foilToo({ id: "b", finish: "foiled" })] });
		plugin.setPriceAlert(plugin.settings.collection[1], "above", 99);
		plugin.setCollectionCardFinish("a", "foiled");
		expect(plugin.settings.priceAlerts!.map((a) => `${a.id}=${a.target}`).sort()).toEqual([
			"above:s1:foiled=99",
			"above:s1:regular=25",
		]);
	});

	it("stays behind a card made a proxy, and watches it again once it is not one", () => {
		const { plugin } = watch({ collection: [foilToo()] });
		plugin.setCollectionCardFinish("a", "proxy");
		expect(alertIds(plugin)).toEqual(["above:s1:regular"]);
		plugin.setCollectionCardFinish("a", "regular");
		expect(plugin.getPriceAlert(plugin.settings.collection[0], "above")?.target).toBe(25);
	});

	it("goes with a change of printing", () => {
		const { plugin } = watch({ collection: [foilToo()] });
		plugin.changeCollectionCardPrinting("a", scry("s9"));
		expect(alertIds(plugin)).toEqual(["above:s9:regular"]);
		expect(plugin.settings.priceAlerts![0].scryfallId).toBe("s9");
	});

	it("goes with a bulk finish change once every copy of the old finish has changed, not before", () => {
		const some = watch({ collection: [foilToo(), foilToo({ id: "b" }), foilToo({ id: "c" })] }).plugin;
		some.bulkSetCollectionCardFinish(["a", "b"], "foiled");
		expect(alertIds(some)).toEqual(["above:s1:regular"]);
		const all = watch({ collection: [foilToo(), foilToo({ id: "b" })] }).plugin;
		all.bulkSetCollectionCardFinish(["a", "b"], "foiled");
		expect(alertIds(all)).toEqual(["above:s1:foiled"]);
	});

	it("keeps the two sections apart: a change in one never moves the other's alert", () => {
		const { plugin } = watch({ collection: [foilToo()], wantlist: [wanted({ scryfallId: "s1" })] });
		plugin.setPriceAlert(plugin.settings.wantlist[0], "below", 5);
		plugin.setCollectionCardFinish("a", "foiled");
		expect(alertIds(plugin)).toEqual(["above:s1:foiled", "below:s1:regular"]);
		plugin.setWantlistCardFinish("w", "etched");
		expect(alertIds(plugin)).toEqual(["above:s1:foiled", "below:s1:etched"]);
	});

	it("goes with a wanted card too: finish, printing and bulk finish", () => {
		const { plugin } = device({ wantlist: [wanted()] });
		plugin.setPriceAlert(plugin.settings.wantlist[0], "below", 20);
		plugin.setWantlistCardFinish("w", "foiled");
		expect(alertIds(plugin)).toEqual(["below:s2:foiled"]);
		plugin.changeWantlistCardPrinting("w", scry("s9"));
		expect(alertIds(plugin)).toEqual(["below:s9:foiled"]);
		plugin.bulkSetWantlistCardFinish(["w"], "etched");
		expect(alertIds(plugin)).toEqual(["below:s9:etched"]);
		expect(plugin.settings.priceAlerts![0].target).toBe(20);
	});

	it("looks only at wanted rows to decide whether a wanted card's alert stays", () => {
		const two = device({ wantlist: [wanted(), wanted({ id: "x", listId: "other" })] }).plugin;
		two.setPriceAlert(two.settings.wantlist[0], "below", 20);
		two.setWantlistCardFinish("w", "foiled");
		expect(alertIds(two)).toEqual(["below:s2:regular"]);
		// A copy in the collection with the old finish holds nothing back.
		const alsoOwned = device({ collection: [owned({ scryfallId: "s2" })], wantlist: [wanted()] }).plugin;
		alsoOwned.setPriceAlert(alsoOwned.settings.wantlist[0], "below", 20);
		alsoOwned.setWantlistCardFinish("w", "foiled");
		expect(alertIds(alsoOwned)).toEqual(["below:s2:foiled"]);
	});

	it("creates nothing for a card nobody watches", () => {
		const { plugin, storage } = device({ collection: [foilToo()], wantlist: [wanted()] });
		plugin.setCollectionCardFinish("a", "foiled");
		plugin.setWantlistCardFinish("w", "foiled");
		plugin.moveWantlistCardToCollection("w", "inbox", "NM", "en");
		expect(plugin.settings.priceAlerts).toBeUndefined();
		expect(storage.size).toBe(0);
	});
});

describe("acquiring a wanted card ends its alert", () => {
	const watched = (wantlist: ReturnType<typeof wanted>[], target = 20) => {
		const d = device({ wantlist });
		d.plugin.setPriceAlert(d.plugin.settings.wantlist[0], "below", target);
		return d;
	};

	it("removes the alert and what was told of it, and keeps a collection alert on the same card", () => {
		const { plugin, storage } = watched([wanted()], 60);
		plugin.setPriceAlert(plugin.settings.wantlist[0], "above", 90);
		expect(storage.get(ANNOUNCED_STORAGE_KEY)).toEqual({ "below:s2:regular": "usd:60" });
		plugin.moveWantlistCardToCollection("w", "inbox", "NM", "en");
		expect(plugin.settings.priceAlerts!.map((a) => a.id)).toEqual(["above:s2:regular"]);
		expect(storage.has(ANNOUNCED_STORAGE_KEY)).toBe(false);
	});

	it("keeps it while another wanted row asks for that printing and finish, until that one is acquired too", () => {
		const { plugin } = watched([wanted(), wanted({ id: "x", listId: "other" })]);
		plugin.moveWantlistCardToCollection("w", "inbox", "NM", "en");
		expect(plugin.settings.priceAlerts).toHaveLength(1);
		plugin.moveWantlistCardToCollection("x", "inbox", "NM", "en");
		expect(plugin.settings.priceAlerts).toEqual([]);
	});

	it("does not count a row that asks for another finish", () => {
		const { plugin } = watched([wanted(), wanted({ id: "x", finish: "foiled" })]);
		plugin.moveWantlistCardToCollection("w", "inbox", "NM", "en");
		expect(plugin.settings.priceAlerts).toEqual([]);
	});

	it("works for several cards moved at once, with one save for them", () => {
		const { plugin } = watched([wanted(), wanted({ id: "x", listId: "other" })]);
		const before = saves(plugin);
		plugin.moveWantlistCardsToCollection(["w", "x"], "inbox", "", "en");
		expect(plugin.settings.priceAlerts).toEqual([]);
		expect(saves(plugin)).toBe(before + 1);
	});

	it("a wanted card only removed keeps its alert, as before", () => {
		const { plugin } = watched([wanted()]);
		plugin.bulkRemoveWantlistCards(["w"]);
		expect(plugin.settings.priceAlerts).toHaveLength(1);
	});
});

describe("announcePriceAlerts", () => {
	it("tells once, with a notice that stays, when a refresh brings the price to the target", () => {
		const { plugin } = device({ collection: [owned()], wantlist: [wanted()] });
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 20);
		plugin.announcePriceAlerts();
		expect(notices).toEqual([]);
		plugin.settings.collection[0].priceUsd = "21";
		plugin.announcePriceAlerts();
		plugin.announcePriceAlerts();
		expect(notices).toEqual([{ text: "Price alert: printed Sol Ring is at $21.00 (your target: $20.00 or more).", duration: 0 }]);
	});

	it("tells of a wanted card that dropped, by its English name, and of several in one notice", () => {
		const { plugin } = device({ collection: [owned()], wantlist: [wanted()] });
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 20);
		plugin.setPriceAlert(plugin.settings.wantlist[0], "below", 40);
		plugin.settings.wantlist[0].priceUsd = "39";
		plugin.announcePriceAlerts();
		expect(notices.map((n) => n.text)).toEqual(["Price alert: Mox is at $39.00 (your target: $40.00 or less)."]);
		notices.length = 0;
		plugin.settings.collection[0].priceUsd = "20";
		plugin.settings.wantlist[0].priceUsd = "100";
		plugin.announcePriceAlerts();
		expect(notices.map((n) => n.text)).toEqual(["Price alert: printed Sol Ring is at $20.00 (your target: $20.00 or more)."]);
	});

	it("says nothing of a target already passed when it was typed: the window just showed it", () => {
		const { plugin } = device({ collection: [owned()] });
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 5);
		plugin.announcePriceAlerts();
		expect(notices).toEqual([]);
		// But a new target above the price is told when it gets there.
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 15);
		plugin.settings.collection[0].priceUsd = "16";
		plugin.announcePriceAlerts();
		expect(notices).toHaveLength(1);
	});

	// One price refresh after the other, as announcePriceAlerts sees them; true when that one raised a notice.
	function refreshes(prices: string[], card: { priceUsd: string }, plugin: { announcePriceAlerts(): void }): boolean[] {
		return prices.map((price) => {
			const before = notices.length;
			card.priceUsd = price;
			plugin.announcePriceAlerts();
			return notices.length > before;
		});
	}

	it("tells a collection target again only after the price went 10 % back under it", () => {
		const { plugin, storage } = device({ collection: [owned()] });
		const c = plugin.settings.collection[0];
		plugin.setPriceAlert(c, "above", 20);
		expect(refreshes(["25", "19", "21", "18.01", "25"], c, plugin)).toEqual([true, false, false, false, false]);
		// 10 % back: said nowhere, only forgotten as told.
		expect(refreshes(["18"], c, plugin)).toEqual([false]);
		expect(storage.has(ANNOUNCED_STORAGE_KEY)).toBe(false);
		expect(refreshes(["19", "21", "22"], c, plugin)).toEqual([false, true, false]);
		// The target itself is untouched, and nothing was written to the shared data for it.
		expect(plugin.getPriceAlert(c, "above")?.target).toBe(20);
		expect(saves(plugin)).toBe(1);
	});

	it("tells a wanted card again only after the price went 10 % back over the target", () => {
		const { plugin } = device({ wantlist: [wanted()] });
		const w = plugin.settings.wantlist[0];
		plugin.setPriceAlert(w, "below", 40);
		expect(refreshes(["39", "43.99", "39", "44", "41", "40"], w, plugin)).toEqual([true, false, false, false, false, true]);
	});

	it("arms again a target that was already passed when typed", () => {
		const { plugin } = device({ collection: [owned()] });
		const c = plugin.settings.collection[0];
		plugin.setPriceAlert(c, "above", 5);
		expect(refreshes(["10", "4", "6"], c, plugin)).toEqual([false, false, true]);
	});

	it("keeps quiet when the price only vanished and came back", () => {
		const { plugin } = device({ collection: [owned()] });
		const c = plugin.settings.collection[0];
		plugin.setPriceAlert(c, "above", 20);
		expect(refreshes(["25", "", "25"], c, plugin)).toEqual([true, false, false]);
	});

	it("each device tells once: what one has said does not silence another", () => {
		const first = device({ collection: [owned({ ...priced("30") })] });
		first.plugin.settings.priceAlerts = [
			{ id: priceAlertId("above", "s1", "regular"), scryfallId: "s1", finish: "regular", direction: "above", target: 20, currency: "usd", dateModified: 1 },
		];
		first.plugin.announcePriceAlerts();
		const second = device(structuredClone({ collection: first.plugin.settings.collection, priceAlerts: first.plugin.settings.priceAlerts }));
		second.plugin.announcePriceAlerts();
		expect(notices).toHaveLength(2);
		// And the same device, restarted, stays quiet.
		const restarted = device(
			structuredClone({ collection: first.plugin.settings.collection, priceAlerts: first.plugin.settings.priceAlerts }),
			first.storage
		);
		restarted.plugin.announcePriceAlerts();
		expect(notices).toHaveLength(2);
		// The device writes nothing in the shared data to remember it.
		expect(saves(first.plugin)).toBe(0);
	});

	it("keeps nothing on the device once no alert is left", () => {
		const { plugin, storage } = device({ collection: [owned()] });
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 20);
		plugin.settings.collection[0].priceUsd = "21";
		plugin.announcePriceAlerts();
		expect(storage.has(ANNOUNCED_STORAGE_KEY)).toBe(true);
		plugin.setPriceAlert(plugin.settings.collection[0], "above", null);
		expect(storage.has(ANNOUNCED_STORAGE_KEY)).toBe(false);
	});

	it("survives a device storage that cannot be read or written, and a stored value that is not what it wrote", () => {
		const { plugin, storage } = device({ collection: [owned()] });
		plugin.setPriceAlert(plugin.settings.collection[0], "above", 20);
		plugin.settings.collection[0].priceUsd = "21";
		storage.set(ANNOUNCED_STORAGE_KEY, ["junk"]);
		plugin.announcePriceAlerts();
		expect(notices).toHaveLength(1);
		Object.assign(plugin.app, {
			loadLocalStorage: () => {
				throw new Error("closed");
			},
			saveLocalStorage: () => {
				throw new Error("full");
			},
		});
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		expect(() => plugin.announcePriceAlerts()).not.toThrow();
		warn.mockRestore();
	});

	it("says nothing, and writes nothing, for data without any alert", () => {
		const { plugin, storage } = device({ collection: [owned()] });
		plugin.announcePriceAlerts();
		expect(notices).toEqual([]);
		expect(storage.size).toBe(0);
		expect(plugin.settings.priceAlerts).toBeUndefined();
	});
});
