import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestUrl = vi.fn();
vi.mock("obsidian", () => ({ requestUrl: (p: unknown) => requestUrl(p) }));

import * as setSizes from "./set-sizes";
import { makePlugin } from "./__tests__/plugin-harness";

const DIR = ".obsidian/plugins/mtg-collection-tracker";
const CACHE = `${DIR}/set-sizes-cache.json`;
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

const sizesFile = (dsk = 286) => ({ v: 1, asOf: "2026-11-25", sets: { dsk: [dsk, 417, "expansion"] } });
const answer = (body: unknown, status = 200) => {
	const bytes = new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
	return { status, arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};

// Loosely typed on purpose: the fake only has what these functions use.
function plugin(files: Map<string, string> = new Map()): Record<string, any> {
	const p = makePlugin([setSizes]) as unknown as Record<string, any>;
	// The card list of a set (plugin/set-cards.ts) is not part of these tests: none has been read.
	p.getSetOutline = () => undefined;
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
		priceHistoryBaseUrl: "https://prices.example",
		getPriceHistoryBase: vi.fn(async () => "https://prices.example"),
		refreshOpenViews: vi.fn(),
		setSizes: null,
		setSizesFetchedAt: 0,
		setSizesInFlight: null,
		setSizesRetryAt: 0,
		files,
	});
	return p;
}
const settle = async (p: Record<string, any>) => p.setSizesInFlight ?? undefined;

let clock = 1000;
beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	clock = 1000;
	vi.spyOn(performance, "now").mockImplementation(() => clock);
	requestUrl.mockReset();
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("ensureSetSizes", () => {
	it("downloads sets.json next to the price files, keeps a copy and redraws", async () => {
		const p = plugin();
		requestUrl.mockResolvedValue(answer(sizesFile()));
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl.mock.calls[0][0].url).toBe("https://prices.example/sets.json");
		expect(p.setSizes.sets.get("dsk")).toEqual({ base: 286, total: 417, type: "expansion" });
		expect(JSON.parse(p.files.get(CACHE)!)).toEqual({ fetchedAt: NOW, file: sizesFile() });
		expect(p.refreshOpenViews).toHaveBeenCalledTimes(1);
	});

	it("asks nothing while the sizes are less than a day old, and asks again after a day", async () => {
		const p = plugin();
		requestUrl.mockResolvedValue(answer(sizesFile()));
		p.ensureSetSizes();
		await settle(p);
		vi.setSystemTime(NOW + 23 * HOUR);
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl).toHaveBeenCalledTimes(1);
		vi.setSystemTime(NOW + 25 * HOUR);
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl).toHaveBeenCalledTimes(2);
		// The same sizes again: nothing to redraw, or drawing would call this for ever.
		expect(p.refreshOpenViews).toHaveBeenCalledTimes(1);
	});

	it("redraws again when a new day changes a size", async () => {
		const p = plugin();
		requestUrl.mockResolvedValueOnce(answer(sizesFile(286))).mockResolvedValueOnce(answer(sizesFile(290)));
		p.ensureSetSizes();
		await settle(p);
		vi.setSystemTime(NOW + 25 * HOUR);
		p.ensureSetSizes();
		await settle(p);
		expect(p.setSizes.sets.get("dsk").base).toBe(290);
		expect(p.refreshOpenViews).toHaveBeenCalledTimes(2);
	});

	it("shares one request between calls made while it is under way", async () => {
		const p = plugin();
		requestUrl.mockResolvedValue(answer(sizesFile()));
		p.ensureSetSizes();
		p.ensureSetSizes();
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl).toHaveBeenCalledTimes(1);
	});

	it("after a failure keeps what it had and waits before asking again", async () => {
		for (const failure of [answer("nope", 500), answer("{not json"), answer({ v: 2 }), answer("x".repeat(600 * 1024))]) {
			requestUrl.mockReset();
			const p = plugin();
			requestUrl.mockResolvedValue(failure);
			p.ensureSetSizes();
			await settle(p);
			p.ensureSetSizes();
			await settle(p);
			expect(requestUrl).toHaveBeenCalledTimes(1);
			expect(p.setSizes).toBeNull();
			expect(p.refreshOpenViews).not.toHaveBeenCalled();
			expect(p.files.size).toBe(0);
			clock += 31 * 60 * 1000;
			requestUrl.mockResolvedValue(answer(sizesFile()));
			p.ensureSetSizes();
			await settle(p);
			expect(p.setSizes).not.toBeNull();
		}
	});

	it("refuses an answer far bigger than the file, even a well-formed one", async () => {
		const p = plugin();
		requestUrl.mockResolvedValue(answer(JSON.stringify(sizesFile()) + " ".repeat(600 * 1024)));
		p.ensureSetSizes();
		await settle(p);
		expect(p.setSizes).toBeNull();
	});

	it("treats a request that throws (offline) like any failure", async () => {
		const p = plugin();
		requestUrl.mockRejectedValue(new Error("net::ERR_INTERNET_DISCONNECTED"));
		p.ensureSetSizes();
		await settle(p);
		expect(p.setSizes).toBeNull();
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl).toHaveBeenCalledTimes(1);
	});

	it("asks again when the copy is dated in the future (the clock was set back)", async () => {
		const p = plugin(new Map([[CACHE, JSON.stringify({ fetchedAt: NOW + 5 * HOUR, file: sizesFile() })]]));
		await p.loadPersistedSetSizes();
		requestUrl.mockResolvedValue(answer(sizesFile()));
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl).toHaveBeenCalledTimes(1);
	});

	it("does nothing when our price files are switched off", async () => {
		const p = plugin();
		p.priceHistoryBaseUrl = "";
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl).not.toHaveBeenCalled();
	});
});

describe("loadPersistedSetSizes", () => {
	it("reads the copy without any request, and that copy is fresh enough to be used as is", async () => {
		const p = plugin(new Map([[CACHE, JSON.stringify({ fetchedAt: NOW - HOUR, file: sizesFile() })]]));
		await p.loadPersistedSetSizes();
		expect(p.setSizes.sets.get("dsk").base).toBe(286);
		p.ensureSetSizes();
		await settle(p);
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it("ignores a damaged or foreign copy", async () => {
		for (const text of ["{", "null", JSON.stringify({ file: sizesFile() }), JSON.stringify({ fetchedAt: NOW, file: { v: 9 } })]) {
			const p = plugin(new Map([[CACHE, text]]));
			await p.loadPersistedSetSizes();
			expect(p.setSizes).toBeNull();
			expect(p.setSizesFetchedAt).toBe(0);
		}
	});
});

describe("getSetProgress", () => {
	const cards = [{ setCode: "dsk", collectorNumber: "3", finish: "regular", count: 1 }] as never;
	const dsk = { code: "dsk", name: "Duskmourn" };

	it("is null while the sizes are unknown or do not have the set", async () => {
		const p = plugin();
		expect(p.getSetProgress(dsk, cards)).toBeNull();
		requestUrl.mockResolvedValue(answer(sizesFile()));
		p.ensureSetSizes();
		await settle(p);
		expect(p.getSetProgress({ code: "tdsk", name: "Tokens" }, cards)).toBeNull();
		expect(p.getSetProgress({ code: "DSK", name: "Duskmourn" }, cards)).toEqual({ owned: 1, size: 286, wholeSet: false });
	});

	it("counts from the card list of the set once it has been read, with or without its variants", async () => {
		const p = plugin();
		requestUrl.mockResolvedValue(answer(sizesFile()));
		p.ensureSetSizes();
		await settle(p);
		// With the variants, only the card list can tell the goal.
		expect(p.getSetProgress({ ...dsk, includeVariants: true }, cards)).toBeNull();
		p.getSetOutline = (code: string) => (code === "dsk" ? ["1", "2", "3", "287"] : undefined);
		expect(p.getSetProgress(dsk, cards)).toEqual({ owned: 1, size: 3, wholeSet: false });
		expect(p.getSetProgress({ ...dsk, includeVariants: true }, cards)).toEqual({ owned: 1, size: 4, wholeSet: true });
	});
});
