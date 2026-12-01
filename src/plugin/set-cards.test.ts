import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestUrl = vi.fn();
vi.mock("obsidian", () => ({ requestUrl: (p: unknown) => requestUrl(p) }));

import { resetScryfallStrictGateForTests } from "../api/scryfall";
import * as setCards from "./set-cards";
import { makePlugin } from "./__tests__/plugin-harness";

const DIR = ".obsidian/plugins/mtg-collection-tracker";
const CACHE = `${DIR}/set-outlines-cache.json`;
const NOW = Date.parse("2026-11-25T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const card = (number: string, over: Record<string, unknown> = {}) => ({
	id: `id-${number}`,
	name: `Card ${number}`,
	set: "dsk",
	set_name: "Duskmourn",
	collector_number: number,
	rarity: "common",
	type_line: "Creature",
	released_at: "2026-09-27",
	games: ["paper"],
	...over,
});
const page = (numbers: string[], hasMore = false, total = numbers.length, over: Record<string, unknown> = {}) => ({
	status: 200,
	headers: {},
	json: { data: numbers.map((n) => card(n, over)), has_more: hasMore, total_cards: total },
});

// Loosely typed on purpose: the fake only has what these functions use.
function plugin(files: Map<string, string> = new Map(), linked: string[] = ["dsk"]): Record<string, any> {
	const p = makePlugin([setCards]) as unknown as Record<string, any>;
	Object.assign(p, {
		manifest: { dir: DIR },
		app: {
			vault: {
				adapter: {
					exists: async (path: string) => files.has(path),
					read: async (path: string) => files.get(path)!,
					write: async (path: string, text: string) => void files.set(path, text),
				},
			},
		},
		settings: { lists: linked.map((code, i) => ({ id: `l${i}`, name: code, linkedSet: { code, name: code } })) },
		ensureSetSizes: vi.fn(),
		refreshOpenViews: vi.fn(),
		setOutlines: new Map(),
		setCardsCache: new Map(),
		setCardsInFlight: new Map(),
		setOutlinePending: new Set(),
		setOutlineRetryAt: new Map(),
		setOutlineQueue: Promise.resolve(),
		setCardLookupsStopped: false,
		files,
	});
	return p;
}

const urls = () => requestUrl.mock.calls.map((c) => (c[0] as { url: string }).url);

let clock = 100000;
beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	clock = 100000;
	// Each look at the clock is well past the last, so the spacing of the Scryfall requests never waits.
	vi.spyOn(performance, "now").mockImplementation(() => (clock += 1000));
	requestUrl.mockReset();
	resetScryfallStrictGateForTests();
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("getSetCards: the card list of a set", () => {
	it("asks Scryfall for every page, in collector order, and says how far it is", async () => {
		requestUrl.mockResolvedValueOnce(page(["1", "2"], true, 3)).mockResolvedValueOnce(page(["3"], false, 3));
		const p = plugin();
		const onPage = vi.fn();
		const cards = await p.getSetCards("dsk", onPage);
		expect(cards.map((c: any) => c.collector_number)).toEqual(["1", "2", "3"]);
		expect(urls()).toEqual([
			"https://api.scryfall.com/cards/search?q=e%3Adsk&order=set&dir=asc&unique=prints",
			"https://api.scryfall.com/cards/search?q=e%3Adsk&order=set&dir=asc&unique=prints&page=2",
		]);
		expect(onPage.mock.calls).toEqual([
			[2, 3],
			[3, 3],
		]);
	});

	it("keeps only the paper cards, cut down to what is used", async () => {
		const answer = page(["1"]);
		answer.json.data.push(card("A-1", { games: ["arena"] }), card("2", { legalities: { modern: "legal" } }));
		requestUrl.mockResolvedValueOnce(answer);
		const cards = await plugin().getSetCards("dsk");
		expect(cards.map((c: any) => c.collector_number)).toEqual(["1", "2"]);
		expect(JSON.stringify(cards)).not.toContain("legalities");
	});

	it("gives nothing when a page fails: part of a set would read as missing cards that were never listed", async () => {
		for (const failure of [Promise.reject(new Error("offline")), Promise.resolve({ status: 503, headers: {}, json: {} }), Promise.resolve({ status: 404, headers: {}, json: {} })]) {
			failure.catch(() => {});
			requestUrl.mockReset();
			resetScryfallStrictGateForTests();
			requestUrl.mockResolvedValueOnce(page(["1"], true, 2)).mockReturnValueOnce(failure);
			const p = plugin();
			expect(await p.getSetCards("dsk")).toBeNull();
			expect(p.setCardsCache.size).toBe(0);
			expect(p.setOutlines.size).toBe(0);
		}
	});

	it("is empty, and keeps no outline, for a code Scryfall has no card for", async () => {
		requestUrl.mockResolvedValue({ status: 404, headers: {}, json: {} });
		const p = plugin();
		expect(await p.getSetCards("dsk")).toEqual([]);
		expect(p.setOutlines.size).toBe(0);
		expect(p.files.size).toBe(0);
	});

	it("does not send a code that is not a set code", async () => {
		expect(await plugin().getSetCards("dsk or e:mkm")).toBeNull();
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it("keeps the cards for half a day, then reads them again", async () => {
		requestUrl.mockResolvedValue(page(["1"]));
		const p = plugin();
		await p.getSetCards("dsk");
		vi.setSystemTime(NOW + 11 * HOUR);
		await p.getSetCards("dsk");
		expect(requestUrl).toHaveBeenCalledTimes(1);
		vi.setSystemTime(NOW + 13 * HOUR);
		await p.getSetCards("dsk");
		expect(requestUrl).toHaveBeenCalledTimes(2);
		// A clock set back must not make an old list look new.
		vi.setSystemTime(NOW - HOUR);
		await p.getSetCards("dsk");
		expect(requestUrl).toHaveBeenCalledTimes(3);
	});

	it("shares one download between two callers, both told how far it is", async () => {
		let release!: (value: unknown) => void;
		requestUrl.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
		const p = plugin();
		const first = vi.fn();
		const second = vi.fn();
		const a = p.getSetCards("dsk", first);
		const b = p.getSetCards("dsk", second);
		await vi.waitFor(() => expect(requestUrl).toHaveBeenCalled());
		release(page(["1"]));
		expect(await a).toBe(await b);
		expect(requestUrl).toHaveBeenCalledTimes(1);
		expect(first).toHaveBeenCalledWith(1, 1);
		expect(second).toHaveBeenCalledWith(1, 1);
	});

	it("keeps the last four sets only", async () => {
		requestUrl.mockResolvedValue(page(["1"]));
		const p = plugin(new Map(), ["a1", "a2", "a3", "a4", "a5"]);
		for (const code of ["a1", "a2", "a3", "a4", "a5"]) await p.getSetCards(code);
		expect([...p.setCardsCache.keys()]).toEqual(["a2", "a3", "a4", "a5"]);
	});

	it("keeps fewer sets when they are large, and always the one just read", async () => {
		const many = (n: number) => page(Array.from({ length: n }, (_, i) => String(i + 1)));
		requestUrl.mockResolvedValueOnce(many(7000)).mockResolvedValueOnce(many(7000)).mockResolvedValueOnce(many(13000));
		const p = plugin(new Map(), ["a1", "a2", "a3"]);
		await p.getSetCards("a1");
		await p.getSetCards("a2");
		expect([...p.setCardsCache.keys()]).toEqual(["a2"]);
		await p.getSetCards("a3");
		expect([...p.setCardsCache.keys()]).toEqual(["a3"]);
	});
});

describe("the outline of a set", () => {
	it("is kept on the device, for the linked sets only, and read back at startup", async () => {
		requestUrl.mockResolvedValue(page(["1", "1\u2605", "2"]));
		const p = plugin();
		p.setOutlines.set("gone", { readAt: NOW, releaseDay: "2020-01-01", slots: ["1"] });
		await p.getSetCards("dsk");
		expect(JSON.parse(p.files.get(CACHE)!)).toEqual({ v: 1, sets: { dsk: { readAt: NOW, releaseDay: "2026-09-27", slots: "1 2" } } });
		const again = plugin(p.files);
		await again.loadPersistedSetOutlines();
		expect(again.getSetOutline("dsk")).toEqual(["1", "2"]);
	});

	it("redraws the views when it changes what a progress counts, and only then", async () => {
		requestUrl.mockResolvedValue(page(["1", "2"]));
		const p = plugin();
		await p.getSetCards("dsk");
		expect(p.refreshOpenViews).toHaveBeenCalledTimes(1);
		vi.setSystemTime(NOW + 13 * HOUR);
		await p.getSetCards("dsk");
		expect(p.refreshOpenViews).toHaveBeenCalledTimes(1);
		requestUrl.mockResolvedValue(page(["1", "2", "3"]));
		vi.setSystemTime(NOW + 26 * HOUR);
		await p.getSetCards("dsk");
		expect(p.refreshOpenViews).toHaveBeenCalledTimes(2);
	});

	it("is not used while the set is being previewed: its card list may be partial", async () => {
		requestUrl.mockResolvedValue(page(["1"], false, 1, { released_at: "2026-12-04" }));
		const p = plugin();
		expect(await p.getSetCards("dsk")).toHaveLength(1);
		expect(p.getSetOutline("dsk")).toBeUndefined();
		expect(p.refreshOpenViews).not.toHaveBeenCalled();
	});

	it("ignores a damaged file and damaged entries", async () => {
		for (const text of ["{", "null", JSON.stringify({ v: 2, sets: { dsk: { readAt: NOW, releaseDay: "2020-01-01", slots: "1" } } }), JSON.stringify({ v: 1 })]) {
			const p = plugin(new Map([[CACHE, text]]));
			await p.loadPersistedSetOutlines();
			expect(p.setOutlines.size).toBe(0);
		}
		const bad = { v: 1, sets: { a: null, b: { readAt: "x", releaseDay: "2020-01-01", slots: "1" }, c: { readAt: NOW, slots: "1" }, d: { readAt: NOW, releaseDay: "2020-01-01", slots: " " }, e: { readAt: NOW, releaseDay: "2020-01-01", slots: ["1"] }, ok: { readAt: NOW, releaseDay: "2020-01-01", slots: "1 2" } } };
		const p = plugin(new Map([[CACHE, JSON.stringify(bad)]]));
		await p.loadPersistedSetOutlines();
		expect([...p.setOutlines.keys()]).toEqual(["ok"]);
	});
});

describe("ensureSetProgress", () => {
	const dsk = { code: "dsk", name: "Duskmourn" };
	const all = { ...dsk, includeVariants: true };

	it("does nothing without a linked list, and asks for the sizes with one", () => {
		const p = plugin();
		p.ensureSetProgress([]);
		expect(p.ensureSetSizes).not.toHaveBeenCalled();
		p.ensureSetProgress([dsk]);
		expect(p.ensureSetSizes).toHaveBeenCalledTimes(1);
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it("reads the card list for a list that counts the variants, once", async () => {
		requestUrl.mockResolvedValue(page(["1", "2"]));
		const p = plugin();
		p.ensureSetProgress([all]);
		p.ensureSetProgress([all]);
		await p.setOutlineQueue;
		p.ensureSetProgress([all]);
		await p.setOutlineQueue;
		expect(requestUrl).toHaveBeenCalledTimes(1);
		expect(p.getSetOutline("dsk")).toEqual(["1", "2"]);
	});

	it("downloads one set after the other, not all at once", async () => {
		const releases: ((value: unknown) => void)[] = [];
		requestUrl.mockImplementation(() => new Promise((resolve) => releases.push(resolve)));
		const p = plugin(new Map(), ["a1", "a2"]);
		p.ensureSetProgress([
			{ code: "a1", name: "A", includeVariants: true },
			{ code: "a2", name: "B", includeVariants: true },
		]);
		await vi.waitFor(() => expect(releases).toHaveLength(1));
		// Longer than the spacing of two Scryfall requests: a second download started at once would be out by now.
		await new Promise((resolve) => setTimeout(resolve, 400));
		expect(releases).toHaveLength(1);
		releases[0](page(["1"]));
		await vi.waitFor(() => expect(releases).toHaveLength(2));
		releases[1](page(["1"]));
		await p.setOutlineQueue;
		expect(p.setOutlines.size).toBe(2);
	});

	it("reads an outline again after a month, and after a day while the set is not out", async () => {
		requestUrl.mockResolvedValue(page(["1"]));
		const run = async (p: Record<string, any>) => {
			p.ensureSetProgress([dsk]);
			await p.setOutlineQueue;
		};
		const settled = plugin();
		settled.setOutlines.set("dsk", { readAt: NOW - 29 * DAY, releaseDay: "2026-09-27", slots: ["1"] });
		await run(settled);
		expect(requestUrl).not.toHaveBeenCalled();
		settled.setOutlines.set("dsk", { readAt: NOW - 31 * DAY, releaseDay: "2026-09-27", slots: ["1"] });
		await run(settled);
		expect(requestUrl).toHaveBeenCalledTimes(1);

		requestUrl.mockClear();
		const preview = plugin();
		preview.setOutlines.set("dsk", { readAt: NOW - 23 * HOUR, releaseDay: "2026-12-04", slots: ["1"] });
		await run(preview);
		expect(requestUrl).not.toHaveBeenCalled();
		preview.setOutlines.set("dsk", { readAt: NOW - 25 * HOUR, releaseDay: "2026-12-04", slots: ["1"] });
		await run(preview);
		expect(requestUrl).toHaveBeenCalledTimes(1);
	});

	it("does not queue a set a second time while it waits, even offline", async () => {
		requestUrl.mockRejectedValue(new Error("offline"));
		const p = plugin();
		p.ensureSetProgress([all]);
		p.ensureSetProgress([all]);
		await p.setOutlineQueue;
		expect(requestUrl).toHaveBeenCalledTimes(1);
	});

	it("leaves a set alone for half an hour after a failure", async () => {
		requestUrl.mockRejectedValue(new Error("offline"));
		const p = plugin();
		let now = 5000;
		vi.spyOn(performance, "now").mockImplementation(() => now);
		const run = async () => {
			resetScryfallStrictGateForTests();
			p.ensureSetProgress([all]);
			await p.setOutlineQueue;
		};
		await run();
		now += 29 * 60 * 1000;
		await run();
		expect(requestUrl).toHaveBeenCalledTimes(1);
		now += 2 * 60 * 1000;
		await run();
		expect(requestUrl).toHaveBeenCalledTimes(2);
	});

	it("starts nothing more once the plugin is unloaded", async () => {
		requestUrl.mockResolvedValue(page(["1"]));
		const p = plugin();
		p.stopSetCardLookups();
		p.ensureSetProgress([all]);
		await p.setOutlineQueue;
		expect(requestUrl).not.toHaveBeenCalled();
	});
});
