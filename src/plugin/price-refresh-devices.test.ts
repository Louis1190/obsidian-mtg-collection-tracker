import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// "A second device keeps old prices" (found 2026-12-03). The merge takes the newest `lastPriceRefresh` but keeps each
// device's OWN prices, so a device that only read the other one's date believed it was up to date and never refreshed by
// itself. These tests run the real refresh and the real sync on two fake devices.
const mocks = vi.hoisted(() => ({
	notices: [] as string[],
	gh: null as unknown as FakeGithub,
}));

vi.mock("obsidian", () => ({
	Notice: class {
		constructor(message: string) {
			mocks.notices.push(message);
		}
	},
	Platform: { isIosApp: false, isAndroidApp: false },
	requestUrl: (p: Parameters<FakeGithub["request"]>[0]) => mocks.gh.request(p),
	arrayBufferToBase64: (b: ArrayBuffer) => Buffer.from(b).toString("base64"),
	normalizePath: (p: string) => p.replace(/[\\/]+/g, "/").replace(/^\/+|\/+$/g, ""),
}));
vi.mock("../view", () => ({ MTGCollectionView: class {} }));
vi.mock("../api/scryfall", () => ({ fetchScryfallCollection: vi.fn() }));

vi.stubGlobal("window", globalThis);

import { fetchScryfallCollection } from "../api/scryfall";
import * as priceRefresh from "./price-refresh";
import { watchListTotals } from "./price-alerts";
import * as valueHistory from "./value-history";
import { scry } from "./__tests__/plugin-harness";
import {
	Obj,
	DATA,
	FakeGithub,
	GH_CORE,
	boot,
	card,
	cloneDevice,
	deliver,
	disposeDevices,
	enableGithub,
	ghShardNames,
	GH_DIR,
	makeDevice,
	seededDevice,
	setNow,
} from "./__tests__/sync-test-harness";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T = 100 * DAY;

const fetchMock = vi.mocked(fetchScryfallCollection);
/** What Scryfall answers from now on, for the one printing of these tests. */
const marketPrice = (usd: string) =>
	fetchMock.mockImplementation(async () => new Map([["s1", scry("s1", { prices: { usd, eur: usd } })]]));
const price = (dev: Obj): string => dev.settings.collection[0].priceUsd;

// The real refresh functions on a fake device of the sync tests.
function withRefresh(dev: Obj): Obj {
	dev.app.workspace = { getLeavesOfType: () => [] };
	dev.announcePriceAlerts = vi.fn();
	dev.watchListTotals = watchListTotals.bind(dev as never);
	dev.saveSettings = async () => {
		dev.saveDeviceLocalSettings();
		dev.markGithubDirty();
		await dev.persistSettings();
	};
	for (const mod of [priceRefresh, valueHistory]) {
		for (const [name, fn] of Object.entries(mod)) {
			if (typeof fn === "function") dev[name] = (fn as (...a: unknown[]) => unknown).bind(dev);
		}
	}
	return dev;
}

// Obsidian closed and opened again on the same device: same files, same local storage.
async function restart(dev: Obj): Promise<Obj> {
	const next = makeDevice(dev.fs);
	for (const [k, v] of dev.store) next.store.set(k, v);
	await boot(next);
	return withRefresh(next);
}

// Two devices that both refreshed at T and agree on everything.
async function twoDevices(): Promise<[Obj, Obj]> {
	marketPrice("1.00");
	const computer = withRefresh(await seededDevice([card("a", { scryfallId: "s1", finish: "regular" })], T - HOUR));
	setNow(T);
	await computer.refreshAllPrices();
	const phone = withRefresh(await cloneDevice(computer));
	setNow(T + 1000);
	await phone.refreshAllPrices();
	deliver(computer.fs, phone.fs);
	fetchMock.mockClear();
	return [computer, phone];
}

let gh: FakeGithub;
beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(T);
	mocks.notices.length = 0;
	gh = new FakeGithub();
	mocks.gh = gh;
	fetchMock.mockReset();
});
afterEach(() => {
	disposeDevices();
	vi.useRealTimers();
});

describe("each device refreshes its own prices", () => {
	it("a running device that receives the other's file still refreshes when ITS prices are old", async () => {
		const [computer, phone] = await twoDevices();
		setNow(T + 2 * DAY);
		marketPrice("2.00");
		await computer.refreshAllPrices();
		expect(deliver(computer.fs, phone.fs)).toBe(true);
		await phone.checkForExternalChange();
		expect(price(phone)).toBe("1.00"); // a merge never carries prices over
		fetchMock.mockClear();

		await phone.maybeAutoRefreshPrices();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(price(phone)).toBe("2.00");
	});

	it("the same through GitHub, which sends the date with the day's value point but not the prices", async () => {
		const [computer, phone] = await twoDevices();
		enableGithub(computer, gh);
		enableGithub(phone, gh);
		const sync = async (dev: Obj) => {
			await dev.githubSync("manual");
			await dev.persistChain;
		};
		computer.resetGithubSync(); // the first synchronisation: it creates the files
		await computer.github.chain;
		await sync(phone);

		setNow(T + 2 * DAY);
		marketPrice("2.00");
		await computer.refreshAllPrices();
		await sync(computer);
		await sync(phone);
		expect(price(phone)).toBe("1.00");
		fetchMock.mockClear();

		await phone.maybeAutoRefreshPrices();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(price(phone)).toBe("2.00");
		// The device's own date is nobody else's business.
		expect(ghShardNames(gh).length).toBeGreaterThan(0);
		for (const name of ghShardNames(gh)) expect(gh.text(`${GH_DIR}/${name}`)).not.toContain("lastDevicePriceRefresh");
		expect(gh.text(GH_CORE)).toContain("lastPriceRefresh"); // still written, for devices on an older version
		expect(computer.fs.files.get(DATA)!.text).not.toContain("lastDevicePriceRefresh");
	});

	it("asks nothing again within the interval, also after a restart", async () => {
		const [, phone] = await twoDevices();
		setNow(T + 2 * DAY);
		await phone.maybeAutoRefreshPrices();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		setNow(T + 2 * DAY + 23 * HOUR);
		await phone.maybeAutoRefreshPrices();
		const reopened = await restart(phone);
		await reopened.maybeAutoRefreshPrices();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		setNow(T + 3 * DAY + HOUR);
		await reopened.maybeAutoRefreshPrices();
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("'Refresh prices now' is not refused because ANOTHER device has just refreshed", async () => {
		const [computer, phone] = await twoDevices();
		setNow(T + 2 * DAY);
		await computer.refreshAllPrices();
		deliver(computer.fs, phone.fs);
		await phone.checkForExternalChange();
		setNow(T + 2 * DAY + 60_000);
		expect((await phone.refreshAllPrices(undefined, { respectCooldown: true })).skipped).toBeUndefined();
		// …and still is right after its own.
		expect((await phone.refreshAllPrices(undefined, { respectCooldown: true })).skipped).toBe(true);
	});

	it("after the update, a device that never noted its own refresh does one, once", async () => {
		const [, phone] = await twoDevices();
		// What an older version left: local storage without the new key, a recent shared date in the file.
		const stored = phone.store as Map<string, Obj>;
		for (const bag of stored.values()) delete bag.lastDevicePriceRefresh;
		setNow(T + HOUR);
		const updated = await restart(phone);
		expect(updated.settings.lastPriceRefresh).toBeGreaterThan(T - HOUR);
		await updated.maybeAutoRefreshPrices();
		await updated.maybeAutoRefreshPrices();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("'Off' stays off", async () => {
		const [, phone] = await twoDevices();
		phone.settings.priceRefreshIntervalHours = 0;
		setNow(T + 30 * DAY);
		await phone.maybeAutoRefreshPrices();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("an automatic refresh that cannot reach Scryfall fails quietly, and is tried again", async () => {
		const [, phone] = await twoDevices();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		setNow(T + 2 * DAY);
		fetchMock.mockRejectedValue(new Error("net::ERR_INTERNET_DISCONNECTED"));
		await expect(phone.maybeAutoRefreshPrices()).resolves.toBeUndefined();
		expect(price(phone)).toBe("1.00");
		marketPrice("2.00");
		await phone.maybeAutoRefreshPrices();
		expect(price(phone)).toBe("2.00");
		warn.mockRestore();
	});
});
