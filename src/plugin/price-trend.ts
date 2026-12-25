import { normalizePath } from "obsidian";
import {
	fetchSummaryFile,
	fetchSummaryPointer,
	parseCardListName,
	parseDayFileName,
	SUMMARY_POINTER_TIMEOUT_MS,
	summaryFileUrl,
	unzipSummaryFile,
	within,
	type SummaryPointer,
} from "../api/price-summary";
import { getMoversAgeDays } from "../core/market-movers";
import type { PriceCurrency } from "../core/price";
import { dateOfDay, dayOfDate } from "../core/price-history";
import { buildPriceSummary, decodeCardList, decodeSummaryDay, type CardList, type PriceSummary } from "../core/price-summary";
import { computePriceTrend, type PriceTrend, type PriceTrendCard } from "../core/price-trend";
import type MTGCollectionPlugin from "../plugin";

/* ---------------------------------------------------------------------------- */
/* The price summary on this device: the 7-day change of every list and deck     */
/* (MTGCollectionPlugin). The rules of the figure are core/price-trend.ts.       */
/* ---------------------------------------------------------------------------- */
// One file of prices a day per currency (about 0.33 MB) and a card list that rarely changes (about 0.83 MB), both kept in the plugin's folder, so the
// figures are there at once, also offline, until the data is too old. Nothing is asked for before a screen that shows a figure is drawn. Nothing here
// ever shows a message: without data there is no figure.
//
// WHAT KEEPS A DEVICE FROM DOWNLOADING TOO MUCH, whatever goes wrong (these downloads are shared by every user of the plugin):
//  - a day already held is never asked for again: the file's name says its content, and the pointer is compared with what is held;
//  - after a failure, nothing is asked for RETRY_MS;
//  - on top of both, a count kept on the device allows MAX_REQUESTS_PER_DAY file requests a day, and the same file MAX_FETCHES_PER_FILE times (the second
//    only so that a kept file that was lost can come back): a fault of the disk, of this code or of the published files cannot become a loop.
// And from the other side, summary.json can space the downloads out (`everyDays`) or stop everything (`off`) without an update of the plugin.

export const SUMMARY_CACHE_FILES = { cards: "price-summary-cards.bin", usd: "price-summary-usd.bin", eur: "price-summary-eur.bin" } as const;

// The pointer is read again after this long (the files change once a day).
const POINTER_TTL_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
export const MAX_REQUESTS_PER_DAY = 8;
export const MAX_FETCHES_PER_FILE = 2;
// This device's own: what the pointer last said, and today's count of requests. Never in data.json.
const STORAGE_KEY = "mtg-price-summary";

interface DeviceRecord {
	off: boolean;
	everyDays: number;
	/** The day (UTC) the counts below are of. */
	day: string;
	requests: number;
	got: Record<string, number>;
}

export interface PriceTrendState {
	// Memory, while the figures are in use: the card list (about 0.9 MB) and one table of prices per currency shown (about 2.7 MB each).
	summaries: Map<PriceCurrency, PriceSummary>;
	cardList: CardList | null;
	pointer: SummaryPointer | null;
	checkedAt: number;
	retryAt: number;
	diskRead: Set<PriceCurrency>;
	/** Reads of the kept files under way. They never wait behind the network. */
	reading: Map<PriceCurrency, Promise<void>>;
	/** Everything that downloads goes through one queue, so two screens never fetch the same file. */
	queue: Promise<void>;
	checking: Map<PriceCurrency, Promise<void>>;
	record: DeviceRecord | null;
	stopped: boolean;
}

export function newPriceTrendState(): PriceTrendState {
	return {
		summaries: new Map(),
		cardList: null,
		pointer: null,
		checkedAt: 0,
		retryAt: 0,
		diskRead: new Set(),
		reading: new Map(),
		queue: Promise.resolve(),
		checking: new Map(),
		record: null,
		stopped: false,
	};
}

// At unload: nothing further is asked for.
export function stopPriceTrendLookups(this: MTGCollectionPlugin): void {
	this.priceTrendState.stopped = true;
}

type LocalStorage = { loadLocalStorage?: (key: string) => unknown; saveLocalStorage?: (key: string, value: unknown) => void };

function deviceRecord(plugin: MTGCollectionPlugin): DeviceRecord {
	const state = plugin.priceTrendState;
	if (state.record) return state.record;
	let kept: Partial<DeviceRecord> = {};
	try {
		const app = plugin.app as unknown as LocalStorage;
		const stored: unknown = typeof app.loadLocalStorage === "function" ? app.loadLocalStorage(STORAGE_KEY) : null;
		if (typeof stored === "object" && stored !== null) kept = stored;
	} catch {
		/* as on a new device */
	}
	const everyDays = typeof kept.everyDays === "number" && Number.isInteger(kept.everyDays) && kept.everyDays >= 1 && kept.everyDays <= 14 ? kept.everyDays : 1;
	state.record = {
		off: kept.off === true,
		everyDays,
		day: typeof kept.day === "string" ? kept.day : "",
		requests: typeof kept.requests === "number" ? kept.requests : 0,
		got: typeof kept.got === "object" && kept.got !== null ? { ...kept.got } : {},
	};
	return state.record;
}

function saveRecord(plugin: MTGCollectionPlugin): void {
	try {
		const app = plugin.app as unknown as LocalStorage;
		if (typeof app.saveLocalStorage === "function") app.saveLocalStorage(STORAGE_KEY, plugin.priceTrendState.record);
	} catch {
		/* the counts then hold for this session only */
	}
}

/** Whether the figures of this summary are recent enough to be shown. A device told to fetch every N days may be that much further behind. */
function usable(plugin: MTGCollectionPlugin, summary: PriceSummary | undefined): summary is PriceSummary {
	const record = deviceRecord(plugin);
	if (!summary || record.off) return false;
	const age = getMoversAgeDays(dateOfDay(summary.asOfDay), Date.now());
	return age !== undefined && age < Math.max(3, record.everyDays + 2);
}

/** The day file the pointer names for this currency, when it is one this device should fetch. */
function wanted(plugin: MTGCollectionPlugin, currency: PriceCurrency): string | null {
	const pointer = plugin.priceTrendState.pointer;
	if (!pointer || pointer.off) return null;
	const name = pointer[currency];
	const named = parseDayFileName(name);
	if (!name || !named) return null;
	const held = plugin.priceTrendState.summaries.get(currency);
	if (!held) return name;
	if (held.tag === named.tag) return null;
	if (!usable(plugin, held)) return name;
	const newer = dayOfDate(named.asOf) - held.asOfDay;
	// The same day under another content is a correction, fetched at once; an older day than the one held is not (a copy of the pointer lagging behind);
	// a newer one waits for as long as the pointer asks.
	return newer === 0 || newer >= pointer.everyDays ? name : null;
}

function allowed(plugin: MTGCollectionPlugin, name: string): boolean {
	const record = deviceRecord(plugin);
	const today = dateOfDay(Math.floor(Date.now() / 86_400_000));
	if (record.day !== today) {
		record.day = today;
		record.requests = 0;
		record.got = {};
	}
	return record.requests < MAX_REQUESTS_PER_DAY && (record.got[name] ?? 0) < MAX_FETCHES_PER_FILE;
}

const pointerDue = (state: PriceTrendState): boolean => state.checkedAt === 0 || Date.now() - state.checkedAt >= POINTER_TTL_MS;

/** Whether asking the network could bring something now. */
function due(plugin: MTGCollectionPlugin, currency: PriceCurrency): boolean {
	const state = plugin.priceTrendState;
	if (state.stopped || Date.now() < state.retryAt) return false;
	if (pointerDue(state)) return true;
	const name = wanted(plugin, currency);
	return name !== null && allowed(plugin, name);
}

async function fetchCounted(plugin: MTGCollectionPlugin, url: string, name: string) {
	if (!allowed(plugin, name)) return undefined;
	const record = deviceRecord(plugin);
	// Counted BEFORE the request: one that takes the app down half way counts too.
	record.requests++;
	saveRecord(plugin);
	const file = await fetchSummaryFile(url);
	if (file) {
		record.got[name] = (record.got[name] ?? 0) + 1;
		saveRecord(plugin);
	}
	return file;
}

function filePath(plugin: MTGCollectionPlugin, name: string): string | null {
	return plugin.manifest.dir ? normalizePath(`${plugin.manifest.dir}/${name}`) : null;
}

async function readKept(plugin: MTGCollectionPlugin, name: string): Promise<Uint8Array | undefined> {
	const path = filePath(plugin, name);
	if (!path) return undefined;
	try {
		if (!(await plugin.app.vault.adapter.exists(path))) return undefined;
		return await unzipSummaryFile(new Uint8Array(await plugin.app.vault.adapter.readBinary(path)));
	} catch {
		return undefined;
	}
}

async function keep(plugin: MTGCollectionPlugin, name: string, gz: Uint8Array): Promise<void> {
	const path = filePath(plugin, name);
	if (!path) return;
	try {
		await plugin.app.vault.adapter.writeBinary(path, new Uint8Array(gz).buffer);
	} catch {
		// Held in memory for this session; the count above decides whether it may be fetched again.
	}
}

/** The card list with this tag, from memory or from the kept file. */
async function heldCardList(plugin: MTGCollectionPlugin, tag: string): Promise<CardList | undefined> {
	const state = plugin.priceTrendState;
	if (state.cardList?.tag === tag) return state.cardList;
	const bytes = await readKept(plugin, SUMMARY_CACHE_FILES.cards);
	const list = bytes ? decodeCardList(bytes) : undefined;
	if (!list || list.tag !== tag) return undefined;
	state.cardList = list;
	return list;
}

async function readFromDisk(plugin: MTGCollectionPlugin, currency: PriceCurrency): Promise<void> {
	const state = plugin.priceTrendState;
	const bytes = await readKept(plugin, SUMMARY_CACHE_FILES[currency]);
	const day = bytes ? decodeSummaryDay(bytes) : undefined;
	if (day && day.currency === currency) {
		const list = await heldCardList(plugin, day.listTag);
		const summary = list ? buildPriceSummary(list, day) : undefined;
		if (summary && !state.summaries.has(currency) && !deviceRecord(plugin).off) state.summaries.set(currency, summary);
	}
	// Marked once done: until then, a screen asking again holds the figure's place instead of concluding there is none.
	state.diskRead.add(currency);
}

// What was kept from before (or brought by the vault's own sync from another device), once per session and currency. Shared while under way.
function readOnce(plugin: MTGCollectionPlugin, currency: PriceCurrency): Promise<void> {
	const state = plugin.priceTrendState;
	if (state.diskRead.has(currency) || deviceRecord(plugin).off) return Promise.resolve();
	const running = state.reading.get(currency);
	if (running) return running;
	const run = readFromDisk(plugin, currency)
		.catch(() => {
			state.diskRead.add(currency);
		})
		.finally(() => state.reading.delete(currency));
	state.reading.set(currency, run);
	return run;
}

// Reads the pointer when it is due, then fetches what it names for this currency if this device should.
async function check(plugin: MTGCollectionPlugin, currency: PriceCurrency): Promise<void> {
	const state = plugin.priceTrendState;
	if (!due(plugin, currency)) return;
	const fail = () => {
		state.retryAt = Date.now() + RETRY_MS;
	};
	// What is on the disk is looked at before anything is downloaded.
	await readOnce(plugin, currency);
	// The address lookup is a request too (price-history-cache.ts), with no limit of its own.
	const base = await within(plugin.getPriceHistoryBase(), SUMMARY_POINTER_TIMEOUT_MS);
	if (base === undefined) return fail();
	if (pointerDue(state)) {
		const pointer = await fetchSummaryPointer(base);
		// 404 too: the day's job may have published no summary. What is held goes on being shown while it is recent.
		if (!pointer) return fail();
		state.pointer = pointer;
		state.checkedAt = Date.now();
		const record = deviceRecord(plugin);
		record.off = pointer.off;
		record.everyDays = pointer.everyDays;
		saveRecord(plugin);
		if (pointer.off) {
			state.summaries.clear();
			state.cardList = null;
			state.diskRead.clear();
			return;
		}
		// Turned back on: what is kept on the disk is read before anything is downloaded.
		await readOnce(plugin, currency);
	}
	const pointer = state.pointer;
	const name = wanted(plugin, currency);
	if (!pointer || pointer.off || !name || state.stopped) return;
	const file = await fetchCounted(plugin, summaryFileUrl(base, pointer.where, name), name);
	const day = file ? decodeSummaryDay(file.bytes) : undefined;
	if (!file || !day || day.currency !== currency || day.tag !== parseDayFileName(name)?.tag) return fail();
	let list = await heldCardList(plugin, day.listTag);
	if (!list) {
		if (parseCardListName(pointer.cards)?.tag !== day.listTag || state.stopped) return fail();
		const listFile = await fetchCounted(plugin, summaryFileUrl(base, pointer.where, pointer.cards), pointer.cards);
		list = listFile ? decodeCardList(listFile.bytes) : undefined;
		if (!listFile || !list || list.tag !== day.listTag) return fail();
		state.cardList = list;
		await keep(plugin, SUMMARY_CACHE_FILES.cards, listFile.gz);
	}
	const summary = buildPriceSummary(list, day);
	if (!summary) return fail();
	state.summaries.set(currency, summary);
	await keep(plugin, SUMMARY_CACHE_FILES[currency], file.gz);
}

function inQueue(state: PriceTrendState, job: () => Promise<void>): Promise<void> {
	const run = state.queue.then(job);
	state.queue = run.catch(() => {});
	return run;
}

/** One check per currency at a time, shared by everything that asks while it runs. */
function checkIfDue(plugin: MTGCollectionPlugin, currency: PriceCurrency): Promise<void> {
	const state = plugin.priceTrendState;
	const running = state.checking.get(currency);
	if (running) return running;
	if (!due(plugin, currency)) return Promise.resolve();
	const run = inQueue(state, () => check(plugin, currency))
		.catch(() => {
			// Never a rejection: the next try waits as after any failure.
			state.retryAt = Date.now() + RETRY_MS;
		})
		.finally(() => state.checking.delete(currency));
	state.checking.set(currency, run);
	return run;
}

function trendFrom(summary: PriceSummary, cards: readonly PriceTrendCard[], currency: PriceCurrency): PriceTrend | null {
	return computePriceTrend(cards, currency, (request) => summary.pairOf(request.scryfallId, request.finish));
}

/**
 * The summary of this currency, when it can be given at once (null: there is none to use for now). undefined = it has to be loaded first.
 * Everything that shows a figure of the summary (the trend of a list, Home's "Your movers") goes through this and loadPriceSummary.
 */
export function peekPriceSummary(this: MTGCollectionPlugin, currency: PriceCurrency): PriceSummary | null | undefined {
	if (!this.ownPriceHistoryEnabled()) return null;
	const state = this.priceTrendState;
	const summary = state.summaries.get(currency);
	if (usable(this, summary)) {
		// What is held is shown at once; a newer day, if one is due, is for the next time the screen is drawn.
		void checkIfDue(this, currency);
		return summary;
	}
	if (deviceRecord(this).off) {
		void checkIfDue(this, currency);
		return null;
	}
	// Nothing to show yet. If nothing more can come for now, say so: a place held for a figure that never comes would flicker at every redraw.
	if (state.diskRead.has(currency) && !state.checking.has(currency) && !due(this, currency)) return null;
	return undefined;
}

/** Reads, and downloads if needed, then gives the summary. null = none to use. Never rejects. */
export async function loadPriceSummary(this: MTGCollectionPlugin, currency: PriceCurrency): Promise<PriceSummary | null> {
	if (!this.ownPriceHistoryEnabled()) return null;
	const state = this.priceTrendState;
	await readOnce(this, currency);
	if (usable(this, state.summaries.get(currency))) void checkIfDue(this, currency);
	else await checkIfDue(this, currency);
	const summary = state.summaries.get(currency);
	return usable(this, summary) ? summary : null;
}

/** The trend, when it can be said at once (null: there is none to show for now). undefined = it has to be loaded first. */
export function peekPriceTrend(this: MTGCollectionPlugin, cards: readonly PriceTrendCard[], currency: PriceCurrency): PriceTrend | null | undefined {
	const summary = peekPriceSummary.call(this, currency);
	return summary ? trendFrom(summary, cards, currency) : summary;
}

/** Reads, and downloads if needed, then gives the trend. null = nothing to show. Never rejects. */
export async function loadPriceTrend(this: MTGCollectionPlugin, cards: readonly PriceTrendCard[], currency: PriceCurrency): Promise<PriceTrend | null> {
	const summary = await loadPriceSummary.call(this, currency);
	return summary ? trendFrom(summary, cards, currency) : null;
}
