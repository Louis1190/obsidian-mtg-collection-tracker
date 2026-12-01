import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What the host does with a request: `respond` answers it (a test replaces it), `urls` is what was asked.
const net = vi.hoisted(() => ({ respond: null as null | ((url: string) => unknown), urls: [] as string[] }));
vi.mock("obsidian", () => ({
	Platform: { isMobileApp: false },
	arrayBufferToBase64: () => "",
	normalizePath: (p: string) => p,
	requestUrl: async (params: { url: string }) => {
		net.urls.push(params.url);
		await new Promise((resolve) => setTimeout(resolve, 1));
		return net.respond!(params.url);
	},
}));

import { parseSummaryPointer } from "../api/price-summary";
import type { PriceTrendCard } from "../core/price-trend";
import { getPriceHistoryBase, ownPriceHistoryEnabled } from "./price-history-cache";
import { loadPriceTrend, MAX_FETCHES_PER_FILE, MAX_REQUESTS_PER_DAY, newPriceTrendState, peekPriceTrend, stopPriceTrendLookups, SUMMARY_CACHE_FILES } from "./price-trend";
import type MTGCollectionPlugin from "../plugin";

// The files of the tool's golden set (day 20739, 2026-10-13), served as the daily job publishes them.
const golden = JSON.parse(readFileSync(new URL("../core/price-summary.golden.json", import.meta.url), "utf8")) as {
	list: string;
	days: { usd: string; eur: string };
	expected: ["usd" | "eur", string, "normal" | "foil" | "etched", [number, number] | null][];
};
const raw = (base64: string) => Buffer.from(base64, "base64");
const tagOf = (file: Buffer) => file.subarray(6, 10).toString("hex");
const LIST = raw(golden.list);
const LIST_NAME = `cards-${tagOf(LIST)}.bin.gz`;

/** A day file as if of another day, or of another content. As the job does, its tag follows its content (unless one is imposed). */
function dayFile(currency: "usd" | "eur", asOfDay = 20739, tag?: string): { name: string; bytes: Buffer } {
	const bytes = Buffer.from(raw(golden.days[currency]));
	bytes.writeUInt32LE(asOfDay, 12);
	(tag ? Buffer.from(tag, "hex") : createHash("sha256").update(bytes.subarray(10)).digest().subarray(0, 4)).copy(bytes, 6);
	const date = new Date(asOfDay * 86_400_000).toISOString().slice(0, 10);
	return { name: `${currency}-${date}-${tagOf(bytes)}.bin.gz`, bytes };
}

const buffer = (b: Uint8Array): ArrayBuffer => new Uint8Array(b).buffer;
const ok = (b: Uint8Array) => ({ status: 200, headers: {}, arrayBuffer: buffer(b) });
const status = (code: number) => ({ status: code, headers: {}, arrayBuffer: new ArrayBuffer(0) });

/** What the site and the release hold. A test changes it and the host answers from it. */
const host = {
	pointer: {} as Record<string, unknown>,
	files: new Map<string, Buffer>(),
	publish(day = 20739, over: Record<string, unknown> = {}, tag?: string) {
		const usd = dayFile("usd", day, tag);
		const eur = dayFile("eur", day, tag);
		this.files = new Map([[LIST_NAME, LIST], [usd.name, usd.bytes], [eur.name, eur.bytes]]);
		this.pointer = { v: 1, asOf: "x", where: "https://files.test/release", everyDays: 1, off: false, cards: LIST_NAME, usd: usd.name, eur: eur.name, ...over };
	},
};
const serve = (url: string) => {
	if (url === "https://hist.test/summary.json") return ok(new TextEncoder().encode(JSON.stringify(host.pointer)));
	const file = host.files.get(url.slice(url.lastIndexOf("/") + 1));
	return file ? ok(gzipSync(file)) : status(404);
};

// Every session opened by the test running.
const devices: MTGCollectionPlugin[] = [];

/** A device: its plugin folder and its local storage outlive the sessions (`restart`). */
function device() {
	const disk = new Map<string, ArrayBuffer>();
	const storage = new Map<string, unknown>();
	const failures = { write: false };
	const restart = () => {
		const plugin = ({
			priceHistoryBaseUrl: "https://hist.test",
			priceHistoryPointer: { base: "https://hist.test", until: Number.POSITIVE_INFINITY },
			priceHistoryPointerInFlight: null,
			priceTrendState: newPriceTrendState(),
			manifest: { dir: "plugins/mtg" },
			app: {
				loadLocalStorage: (k: string) => (storage.has(k) ? structuredClone(storage.get(k)) : null),
				saveLocalStorage: (k: string, v: unknown) => void storage.set(k, structuredClone(v)),
				vault: {
					adapter: {
						exists: async (p: string) => disk.has(p),
						readBinary: async (p: string) => disk.get(p)!.slice(0),
						writeBinary: async (p: string, data: ArrayBuffer) => {
							if (failures.write) throw new Error("disk full");
							disk.set(p, data.slice(0));
						},
					},
				},
			},
			ownPriceHistoryEnabled,
			getPriceHistoryBase,
			peekPriceTrend,
			loadPriceTrend,
			stopPriceTrendLookups,
		}) as unknown as MTGCollectionPlugin;
		devices.push(plugin);
		return plugin;
	};
	return { disk, storage, failures, restart };
}

// Cards of the golden set that have a normal price in both currencies, as a list holds them.
const priced = (wanted: "usd" | "eur") => new Set(golden.expected.filter(([currency, , finish, pair]) => currency === wanted && finish === "normal" && pair).map(([, id]) => id));
const inEuros = priced("eur");
const cards: PriceTrendCard[] = golden.expected
	.filter(([currency, id, finish, pair]) => currency === "usd" && finish === "normal" && pair && inEuros.has(id))
	.map(([, scryfallId]) => ({ scryfallId, finish: "regular", priceUsd: "1.00", priceUsdFoil: "", priceEur: "1.00", priceEurFoil: "", priceUsdEtched: "", priceEurEtched: "", count: 1 }));

// Only the clock is faked; the fake host's delay is real.
const NOW = new Date("2026-10-14T10:00:00Z");
const later = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const names = () => net.urls.map((u) => u.slice(u.lastIndexOf("/") + 1));
const files = () => names().filter((n) => n !== "summary.json");
/** Everything the plugin started in the background has run. */
const settled = async (plugin: MTGCollectionPlugin) => {
	for (let i = 0; i < 6; i++) {
		await new Promise((resolve) => setTimeout(resolve, 5));
		await plugin.priceTrendState.queue;
	}
};
/** A screen is drawn: the figure is asked for the way the view does it. */
const draw = async (plugin: MTGCollectionPlugin, currency: "usd" | "eur" = "usd") => {
	const known = plugin.peekPriceTrend(cards, currency);
	const trend = known !== undefined ? known : await plugin.loadPriceTrend(cards, currency);
	await settled(plugin);
	return trend;
};

// The real setTimeout, taken before any test fakes it. Unzipping is real work that takes real time, of which a faked clock knows nothing.
const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realPause = () => new Promise<void>((resolve) => void realSetTimeout(resolve, 2));

/**
 * With timers faked: lets the code run until `ready`, the point where only a time limit is left to wait for. The simulated clock moves one millisecond a
 * turn (the fake host answers after one), and every turn gives real work real time. Never the other way round: a clock that runs ahead "waits 200 s" while
 * a slow machine is still unzipping (what failed on the release's machine on 2026-11-29).
 */
async function runUntil(ready: () => boolean): Promise<void> {
	for (let turn = 0; turn < 5_000; turn++) {
		if (ready()) return;
		await vi.advanceTimersByTimeAsync(1);
		await realPause();
	}
	throw new Error("the code never got there");
}

/** Still waiting a second before `limit` of simulated time, and over, with nothing to show, a second after it. */
async function expectGivenUpAt(loading: Promise<unknown>, limit: number): Promise<void> {
	let over = false;
	void loading.then(() => (over = true));
	await vi.advanceTimersByTimeAsync(limit - 1_000);
	await realPause();
	expect(over).toBe(false);
	await vi.advanceTimersByTimeAsync(2_000);
	expect(await loading).toBeNull();
}

beforeEach(() => {
	host.publish();
	net.respond = serve;
	net.urls = [];
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});
afterEach(() => {
	for (const plugin of devices.splice(0)) plugin.priceTrendState.stopped = true;
	vi.useRealTimers();
});

describe("the price summary on a device", () => {
	it("reads the pointer, the day and the card list once, keeps them, and then answers at once", async () => {
		const d = device();
		const plugin = d.restart();
		expect(plugin.peekPriceTrend(cards, "usd")).toBeUndefined();
		const trend = await draw(plugin);
		expect(trend?.countedCopies).toBeGreaterThan(0);
		expect(names()).toEqual(["summary.json", host.pointer.usd, LIST_NAME]);
		expect(net.urls[1]).toBe(`https://files.test/release/${String(host.pointer.usd)}`);
		expect([...d.disk.keys()].sort()).toEqual([`plugins/mtg/${SUMMARY_CACHE_FILES.cards}`, `plugins/mtg/${SUMMARY_CACHE_FILES.usd}`]);
		expect(plugin.peekPriceTrend(cards, "usd")).toEqual(trend);
		for (let i = 0; i < 50; i++) await draw(plugin);
		expect(net.urls).toHaveLength(3);
	});

	it("is off with no service address: no request, no figure", async () => {
		const plugin = device().restart();
		(plugin as { priceHistoryBaseUrl: string }).priceHistoryBaseUrl = "";
		expect(plugin.peekPriceTrend(cards, "usd")).toBeNull();
		expect(await plugin.loadPriceTrend(cards, "usd")).toBeNull();
		expect(net.urls).toEqual([]);
	});

	it("asks once for many screens drawn at the same moment", async () => {
		const plugin = device().restart();
		const all = await Promise.all(Array.from({ length: 40 }, () => plugin.loadPriceTrend(cards, "usd")));
		expect(new Set(all.map((t) => JSON.stringify(t))).size).toBe(1);
		expect(net.urls).toHaveLength(3);
	});

	it("after a restart shows what it kept, without waiting for the network", async () => {
		const d = device();
		const before = await draw(d.restart());
		net.urls = [];
		net.respond = () => status(500);
		const plugin = d.restart();
		expect(await plugin.loadPriceTrend(cards, "usd")).toEqual(before);
		await settled(plugin);
		// The pointer was asked in the background, no file.
		expect(names()).toEqual(["summary.json"]);
	});

	it("after a restart on the same day downloads no file again", async () => {
		const d = device();
		await draw(d.restart());
		net.urls = [];
		for (let i = 0; i < 20; i++) await draw(d.restart());
		expect(files()).toEqual([]);
	});

	it("reads the pointer again after six hours and fetches a new day once, without the card list", async () => {
		const plugin = device().restart();
		await draw(plugin);
		host.publish(20740);
		net.urls = [];
		await draw(plugin);
		expect(net.urls).toEqual([]);
		later(6 * HOUR + 1);
		await draw(plugin);
		await draw(plugin);
		expect(names()).toEqual(["summary.json", host.pointer.usd]);
	});

	it("fetches the other currency only when it is shown, and the card list only once", async () => {
		const plugin = device().restart();
		await draw(plugin, "usd");
		net.urls = [];
		expect(await draw(plugin, "eur")).not.toBeNull();
		expect(names()).toEqual([host.pointer.eur]);
	});

	it("takes a correction of the same day at once, and never goes back to an older day", async () => {
		const plugin = device().restart();
		await draw(plugin);
		host.publish(20739, {}, "0a0b0c0d");
		later(6 * HOUR + 1);
		net.urls = [];
		await draw(plugin);
		expect(files()).toEqual([host.pointer.usd]);
		host.publish(20738, {}, "01020304");
		later(6 * HOUR + 1);
		net.urls = [];
		await draw(plugin);
		expect(files()).toEqual([]);
	});

	it("shows nothing once the data is three days old, and fetches what is newer", async () => {
		const d = device();
		await draw(d.restart());
		later(2 * DAY); // 2026-10-16: three days after the files' day
		net.respond = () => status(500);
		expect(await draw(d.restart())).toBeNull();
		net.respond = serve;
		host.publish(20741);
		expect(await draw(d.restart())).not.toBeNull();
	});

	it("shows nothing, and does not flicker, when nothing can be had", async () => {
		net.respond = () => status(503);
		const plugin = device().restart();
		expect(await draw(plugin)).toBeNull();
		// No place is held while nothing can come.
		expect(plugin.peekPriceTrend(cards, "usd")).toBeNull();
		expect(net.urls).toHaveLength(1);
		later(10 * 60 * 1000 + 1);
		net.respond = serve;
		expect(plugin.peekPriceTrend(cards, "usd")).toBeUndefined();
		expect(await draw(plugin)).not.toBeNull();
	});

	it("waits ten minutes after a file that fails", async () => {
		const plugin = device().restart();
		net.respond = (url) => (url.endsWith(".gz") ? status(500) : serve(url));
		await draw(plugin);
		for (let i = 0; i < 20; i++) await draw(plugin);
		expect(net.urls).toHaveLength(2);
	});

	it(`never asks for more than ${MAX_REQUESTS_PER_DAY} files a day, whatever fails, even across restarts`, async () => {
		const d = device();
		net.respond = (url) => (url.endsWith(".gz") ? status(500) : serve(url));
		let plugin = d.restart();
		for (let i = 0; i < 60; i++) {
			if (i % 3 === 0) plugin = d.restart();
			later(11 * 60 * 1000);
			await draw(plugin);
		}
		expect(files()).toHaveLength(MAX_REQUESTS_PER_DAY);
		// A new day, a new count.
		later(DAY);
		host.publish(20740);
		net.respond = serve;
		net.urls = [];
		await draw(d.restart());
		expect(files()).toEqual([host.pointer.usd, LIST_NAME]);
	});

	it("a file that cannot be read does not turn into a loop", async () => {
		const d = device();
		const bad = host.pointer.usd as string;
		host.files.set(bad, Buffer.from("not a summary file at all"));
		let plugin = d.restart();
		for (let i = 0; i < 40; i++) {
			if (i % 2 === 0) plugin = d.restart();
			later(11 * 60 * 1000);
			await draw(plugin);
		}
		// It is "got" as far as the network goes: the same file at most twice, then no more that day.
		expect(files()).toHaveLength(MAX_FETCHES_PER_FILE);
	});

	it(`a disk that cannot keep the files costs at most ${MAX_FETCHES_PER_FILE} downloads of each a day`, async () => {
		const d = device();
		d.failures.write = true;
		for (let i = 0; i < 10; i++) {
			const plugin = d.restart();
			const trend = await draw(plugin);
			// Held in memory for the session that fetched it.
			if (i < MAX_FETCHES_PER_FILE) expect(trend).not.toBeNull();
		}
		expect(files().filter((n) => n === host.pointer.usd)).toHaveLength(MAX_FETCHES_PER_FILE);
		expect(files().filter((n) => n === LIST_NAME)).toHaveLength(MAX_FETCHES_PER_FILE);
	});

	it("uses files the vault's sync brought from another device, without downloading them", async () => {
		const first = device();
		await draw(first.restart());
		const second = device();
		for (const [path, data] of first.disk) second.disk.set(path, data);
		net.urls = [];
		const plugin = second.restart();
		expect(await draw(plugin)).not.toBeNull();
		expect(files()).toEqual([]);
	});

	it("downloads again a card list that no longer goes with the day", async () => {
		const d = device();
		await draw(d.restart());
		d.disk.set(`plugins/mtg/${SUMMARY_CACHE_FILES.cards}`, buffer(gzipSync(Buffer.from("junk"))));
		net.urls = [];
		expect(await draw(d.restart())).not.toBeNull();
		expect(files()).toEqual([host.pointer.usd, LIST_NAME]);
	});

	it("spaces the downloads out when the pointer says so, and goes on showing meanwhile", async () => {
		host.publish(20739, { everyDays: 3 });
		const plugin = device().restart();
		await draw(plugin);
		net.urls = [];
		for (const day of [20740, 20741]) {
			later(DAY);
			host.publish(day, { everyDays: 3 });
			expect(await draw(plugin)).not.toBeNull();
		}
		expect(files()).toEqual([]);
		later(DAY);
		host.publish(20742, { everyDays: 3 });
		await draw(plugin);
		expect(files()).toEqual([host.pointer.usd]);
	});

	it("stops everything when the pointer says off, also after a restart, and starts again when told", async () => {
		const d = device();
		const plugin = d.restart();
		await draw(plugin);
		host.pointer = { v: 1, off: true, everyDays: 1 };
		later(6 * HOUR + 1);
		await draw(plugin);
		expect(plugin.peekPriceTrend(cards, "usd")).toBeNull();
		net.urls = [];
		const next = d.restart();
		expect(await draw(next)).toBeNull();
		expect(next.peekPriceTrend(cards, "usd")).toBeNull();
		expect(files()).toEqual([]);
		host.publish();
		later(6 * HOUR + 1);
		await draw(next);
		expect(await draw(next)).not.toBeNull();
		// What was kept is used again: nothing downloaded.
		expect(files()).toEqual([]);
	});

	it("takes files from beside the pointer when it gives no address", async () => {
		host.publish(20739, { where: "" });
		await draw(device().restart());
		expect(net.urls[1]).toBe(`https://hist.test/summary/${String(host.pointer.usd)}`);
	});

	it("shows what it kept, in either currency, while a request hangs", async () => {
		const d = device();
		const first = d.restart();
		const usd = await draw(first, "usd");
		const eur = await draw(first, "eur");
		net.respond = () => new Promise(() => {});
		const plugin = d.restart();
		const soon = <T,>(p: Promise<T>) => Promise.race([p, new Promise<string>((resolve) => setTimeout(() => resolve("still waiting"), 5_000))]);
		expect(await soon(plugin.loadPriceTrend(cards, "usd"))).toEqual(usd);
		// The pointer's request is now hanging: reading the other currency's kept file must not wait behind it.
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(await soon(plugin.loadPriceTrend(cards, "eur"))).toEqual(eur);
	});

	it("gives up on a request that never answers, and works again afterwards", async () => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(NOW);
		const plugin = device().restart();
		for (const [hung, limit] of [["summary.json", 20_000], [".gz", 60_000]] as const) {
			net.respond = (url) => (url.endsWith(hung) ? new Promise(() => {}) : serve(url));
			net.urls = [];
			const loading = plugin.loadPriceTrend(cards, "usd");
			await runUntil(() => net.urls.some((url) => url.endsWith(hung)));
			await expectGivenUpAt(loading, limit);
			later(10 * 60 * 1000 + 1);
		}
		// Nothing left to simulate but the date: timers run in real time again.
		const now = Date.now();
		vi.useRealTimers();
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(now);
		net.respond = serve;
		expect(await plugin.loadPriceTrend(cards, "usd")).not.toBeNull();
	});

	it("gives up on an address lookup that never answers", async () => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(NOW);
		const plugin = device().restart();
		let asked = false;
		(plugin as { getPriceHistoryBase: () => Promise<string> }).getPriceHistoryBase = () => {
			asked = true;
			return new Promise(() => {});
		};
		const loading = plugin.loadPriceTrend(cards, "usd");
		await runUntil(() => asked);
		await expectGivenUpAt(loading, 20_000);
		expect(net.urls).toEqual([]);
	});

	it("asks for nothing more once the plugin is unloading", async () => {
		const plugin = device().restart();
		const loading = plugin.loadPriceTrend(cards, "usd");
		plugin.stopPriceTrendLookups();
		expect(await loading).toBeNull();
		await settled(plugin);
		expect(files()).toEqual([]);
	});
});

describe("the summary pointer", () => {
	const good = { v: 1, asOf: "2026-10-13", where: "https://github.com/o/r/releases/download/summary", everyDays: 1, off: false, cards: "cards-0123abcd.bin.gz", usd: "usd-2026-10-13-0123abcd.bin.gz", eur: "eur-2026-10-13-0123abcd.bin.gz" };

	it("is read as the job writes it", () => {
		expect(parseSummaryPointer(good)).toEqual({ off: false, everyDays: 1, where: good.where, cards: good.cards, usd: good.usd, eur: good.eur });
		expect(parseSummaryPointer({ v: 1, off: true, everyDays: 3 })).toEqual({ off: true, everyDays: 3 });
		expect(parseSummaryPointer({ ...good, where: "" })).toMatchObject({ where: "" });
		expect(parseSummaryPointer({ ...good, eur: undefined })).not.toHaveProperty("eur");
	});

	it("sends requests only to a plain https address on a named host", () => {
		for (const where of ["http://a.example/x", "https://user:pw" + "@a.example", "https://a.example/x?y=1", "https://a.example/#z", "https://127.0.0.1/x", "https://localhost/x", "file:///etc", "javascript:alert(1)", 5, null]) {
			expect(parseSummaryPointer({ ...good, where })).toBeNull();
		}
	});

	it("accepts only the job's own file names, never a path", () => {
		for (const cards of ["../cards-0123abcd.bin.gz", "cards-0123abcd.bin.gz/../x", "cards-XYZ.bin.gz", "https://evil.example/cards-0123abcd.bin.gz", "", undefined]) {
			expect(parseSummaryPointer({ ...good, cards })).toBeNull();
		}
		for (const usd of ["../usd-2026-10-13-0123abcd.bin.gz", "eur-2026-10-13-0123abcd.bin.gz", "usd-today-0123abcd.bin.gz"]) {
			expect(parseSummaryPointer({ ...good, usd })).not.toHaveProperty("usd");
		}
	});

	it("refuses another format version and a nonsense rhythm", () => {
		for (const over of [{ v: 2 }, { everyDays: 0 }, { everyDays: 15 }, { everyDays: 1.5 }, { everyDays: "1" }, { off: "no" }]) {
			expect(parseSummaryPointer({ ...good, ...over })).toBeNull();
		}
		expect(parseSummaryPointer(null)).toBeNull();
		expect(parseSummaryPointer([good])).toBeNull();
	});
});
