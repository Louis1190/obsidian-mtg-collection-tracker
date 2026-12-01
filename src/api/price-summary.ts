import type { PriceCurrency } from "../core/price";
import { gunzipBytes } from "./github";
import { parseSiteManifest } from "./price-history";
import { requestUrlOrNull } from "./safe-request";

/* -------------------------------------------------------------------------- */
/* The price summary: its pointer, and downloading the files it names          */
/* -------------------------------------------------------------------------- */
// `summary.json`, next to our price files, names the day's summary files (core/price-summary.ts says what they hold) and says three things the daily
// job's operator can change for every installed plugin without an update: where the files are (`where`: "" = in summary/ next to the pointer, else an
// https address, normally the releases of the data repository), how often a device fetches a new day (`everyDays`), and `off`, nothing at all. With
// site.json this is the second place where a downloaded file chooses where the plugin sends requests, so it is read as strictly: the address follows
// site.json's own rules, and a file name must be exactly one of the job's names, never a path.

export const SUMMARY_POINTER_FILE = "summary.json";
const POINTER_MAX_BYTES = 4096;
// A day's file was about 0.33 MB and the card list 0.83 MB in late 2026: the limits only exist so that another answer cannot make the plugin allocate
// gigabytes.
const FILE_MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024;
const FILE_MAX_BYTES = 16 * 1024 * 1024;
const MAX_EVERY_DAYS = 14;
// requestUrl has no time limit of its own (see api/github.ts): a connection that hangs would leave the one queue of the summary waiting until Obsidian
// restarts.
export const SUMMARY_POINTER_TIMEOUT_MS = 20 * 1000;
const FILE_TIMEOUT_MS = 60 * 1000;

/** The promise's value, or undefined when it has not come after `ms` (or has failed). */
export function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
	return new Promise((resolve) => {
		const timer = window.setTimeout(() => resolve(undefined), ms);
		const done = (value: T | undefined) => {
			window.clearTimeout(timer);
			resolve(value);
		};
		void promise.then(done, () => done(undefined));
	});
}

const HEADERS = {
	// Same identifier + contact as the other data sources (price-history.ts, scryfall.ts).
	"User-Agent": "ObsidianMTGCollectionTracker/1.0 (+https://github.com/Louis1190/obsidian-mtg-collection-tracker)",
};

export type SummaryPointer =
	| { off: true; everyDays: number }
	| { off: false; everyDays: number; where: string; cards: string; usd?: string; eur?: string };

export interface DayFileName {
	currency: PriceCurrency;
	/** "YYYY-MM-DD", the day the prices are of. */
	asOf: string;
	tag: string;
}

export function parseDayFileName(name: unknown): DayFileName | null {
	const m = typeof name === "string" ? /^(usd|eur)-(\d{4}-\d{2}-\d{2})-([0-9a-f]{8})\.bin\.gz$/.exec(name) : null;
	return m ? { currency: m[1] as PriceCurrency, asOf: m[2], tag: m[3] } : null;
}

export function parseCardListName(name: unknown): { tag: string } | null {
	const m = typeof name === "string" ? /^cards-([0-9a-f]{8})\.bin\.gz$/.exec(name) : null;
	return m ? { tag: m[1] } : null;
}

/** null = unusable: another format version, or anything in it that is not exactly what the job writes. */
export function parseSummaryPointer(json: unknown): SummaryPointer | null {
	if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
	const { v, off, everyDays, where, cards, usd, eur } = json as Record<string, unknown>;
	if (v !== 1 || typeof everyDays !== "number" || !Number.isInteger(everyDays) || everyDays < 1 || everyDays > MAX_EVERY_DAYS) return null;
	if (off === true) return { off: true, everyDays };
	if (off !== false || typeof where !== "string") return null;
	const address = parseSiteManifest({ v: 1, shards: where });
	if (!address || !parseCardListName(cards)) return null;
	const pointer: SummaryPointer = { off: false, everyDays, where: address.shards, cards: cards as string };
	if (parseDayFileName(usd)?.currency === "usd") pointer.usd = usd as string;
	if (parseDayFileName(eur)?.currency === "eur") pointer.eur = eur as string;
	return pointer;
}

export function summaryFileUrl(baseUrl: string, where: string, name: string): string {
	return `${where || `${baseUrl.replace(/\/+$/, "")}/summary`}/${name}`;
}

/** null = the host answered 404 (no summary published); undefined = any failure (offline, another status, junk). Never throws. */
export async function fetchSummaryPointer(baseUrl: string): Promise<SummaryPointer | null | undefined> {
	const res = await within(requestUrlOrNull({ url: `${baseUrl.replace(/\/+$/, "")}/${SUMMARY_POINTER_FILE}`, headers: HEADERS }), SUMMARY_POINTER_TIMEOUT_MS);
	if (!res) return undefined;
	if (res.status === 404) return null;
	try {
		if (res.status !== 200 || res.arrayBuffer.byteLength > POINTER_MAX_BYTES) return undefined;
		return parseSummaryPointer(JSON.parse(new TextDecoder().decode(new Uint8Array(res.arrayBuffer)))) ?? undefined;
	} catch {
		return undefined;
	}
}

/** The content of a summary file as it is kept (gzipped), unzipped. undefined for anything else, or too large. */
export async function unzipSummaryFile(gz: Uint8Array): Promise<Uint8Array | undefined> {
	try {
		if (gz.byteLength > FILE_MAX_DOWNLOAD_BYTES || gz[0] !== 0x1f || gz[1] !== 0x8b) return undefined;
		return await gunzipBytes(gz, FILE_MAX_BYTES);
	} catch {
		return undefined;
	}
}

/** One summary file: as downloaded (to be kept) and unzipped. undefined = any failure. Never throws. */
export async function fetchSummaryFile(url: string): Promise<{ gz: Uint8Array; bytes: Uint8Array } | undefined> {
	const res = await within(requestUrlOrNull({ url, headers: HEADERS }), FILE_TIMEOUT_MS);
	if (!res || res.status !== 200) return undefined;
	try {
		const gz = new Uint8Array(res.arrayBuffer);
		const bytes = await unzipSummaryFile(gz);
		return bytes ? { gz, bytes } : undefined;
	} catch {
		return undefined;
	}
}
