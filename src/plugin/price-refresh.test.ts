import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => ({}));
vi.mock("../view", () => ({ MTGCollectionView: class {} }));
vi.mock("../api/scryfall", () => ({ fetchScryfallCollection: vi.fn() }));

import { fetchScryfallCollection } from "../api/scryfall";
import * as priceAlerts from "./price-alerts";
import * as priceRefresh from "./price-refresh";
import * as valueHistory from "./value-history";
import { colCard, makePlugin, saves, scry } from "./__tests__/plugin-harness";

const prices = (usd: string, eur: string) => scry("s1", { prices: { usd, eur } });

// The price alerts have their own tests (price-alerts.test.ts); here they only have to be called.
const harness = (settings: Record<string, unknown>) =>
	Object.assign(makePlugin([priceRefresh, valueHistory, priceAlerts], settings), { announcePriceAlerts: vi.fn() });

describe("refreshAllPrices and the value history", () => {
	beforeEach(() => {
		vi.mocked(fetchScryfallCollection).mockReset();
	});

	it("records the day's point from the prices it has just applied, and saves once", async () => {
		vi.mocked(fetchScryfallCollection).mockResolvedValue(new Map([["s1", prices("2.00", "1.50")]]));
		const plugin = makePlugin([priceRefresh, valueHistory, priceAlerts], {
			collection: [colCard({ id: "a", scryfallId: "s1", priceUsd: "0.10", priceEur: "0.09", count: 4 })],
		});
		const seen: string[] = [];
		plugin.announcePriceAlerts = vi.fn(() => void seen.push(plugin.settings.collection[0].priceUsd));
		await plugin.refreshAllPrices();
		// The price alerts are looked at once, with the new prices.
		expect(seen).toEqual(["2.00"]);
		const history = plugin.settings.valueHistory!;
		expect(history).toHaveLength(1);
		// 4 copies at the NEW prices, not the old ones.
		expect(history[0]).toMatchObject({ usd: 8, eur: 6, cards: 4 });
		expect(saves(plugin)).toBe(1);
	});

	it("a refresh that finds nothing new the same day leaves the history as it was", async () => {
		vi.mocked(fetchScryfallCollection).mockResolvedValue(new Map([["s1", prices("2.00", "1.50")]]));
		const plugin = harness({ collection: [colCard({ id: "a", scryfallId: "s1", count: 1 })] });
		await plugin.refreshAllPrices();
		const first = JSON.stringify(plugin.settings.valueHistory);
		await plugin.refreshAllPrices();
		expect(JSON.stringify(plugin.settings.valueHistory)).toBe(first);
	});

	it("an empty collection fetches nothing and records nothing", async () => {
		const plugin = harness({ collection: [] });
		await plugin.refreshAllPrices();
		expect(fetchScryfallCollection).not.toHaveBeenCalled();
		expect(plugin.settings.valueHistory).toBeUndefined();
	});
});

// Scryfall answering an error (an outage, "too many requests") gives an empty result. Until 2026-12-08 it was taken for a
// finished refresh: no new try before the next interval (24 hours by default).
describe("a refresh that got no price at all", () => {
	beforeEach(() => {
		vi.mocked(fetchScryfallCollection).mockReset();
	});

	const nothing = () => {
		vi.mocked(fetchScryfallCollection).mockResolvedValue(new Map());
		return harness({ collection: [colCard({ id: "a", scryfallId: "s1", priceUsd: "0.10" })], lastDevicePriceRefresh: 0 });
	};

	it("does not count as done: it says so, and nothing is changed or saved", async () => {
		const plugin = nothing();
		await expect(plugin.refreshAllPrices()).rejects.toThrow("Scryfall sent no prices");
		expect(plugin.settings.lastDevicePriceRefresh).toBe(0);
		expect(plugin.settings.collection[0].priceUsd).toBe("0.10");
		expect(saves(plugin)).toBe(0);
		expect(plugin.announcePriceAlerts).not.toHaveBeenCalled();
	});

	it("is only a warning for the automatic one, which tries again at its next check", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const plugin = nothing();
		plugin.settings.priceRefreshIntervalHours = 24;
		await expect(plugin.maybeAutoRefreshPrices()).resolves.toBeUndefined();
		await plugin.maybeAutoRefreshPrices();
		expect(fetchScryfallCollection).toHaveBeenCalledTimes(2);
		warn.mockRestore();
	});
});
