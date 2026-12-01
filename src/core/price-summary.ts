import type { CardbaseFinish } from "../api/cardbase";
import type { PriceCurrency } from "./price";
import { PRICE_TREND_DAYS, type PricePair } from "./price-trend";

/* -------------------------------------------------------------------------- */
/* The price summary: reading the two kinds of file the daily job publishes     */
/* -------------------------------------------------------------------------- */
// The card list (the first 8 bytes of each Scryfall id, ascending, kept from day to day) and, per currency, one file a day with each card's price now and
// PRICE_TREND_DAYS before, in the order of that list, without the identifiers. The layout is described at the top of tools/price-history/lib/summary.mjs,
// whose TypeScript twin this is; price-summary.golden.json, written by that tool, keeps the two in step. Both files arrive gzipped (api/price-summary.ts
// unzips them). Pure and free of Obsidian. Anything that is not exactly one of these files gives undefined.

const MAGIC = [0x4d, 0x50, 0x54, 0x53]; // "MPTS"
const FORMAT = 1;
const KIND_CARDS = 1;
const KIND_DAY = 2;
const HEADER_BYTES = 10;
const ID_BYTES = 8;
const CURRENCY_OF_CODE: Record<number, PriceCurrency> = { 1: "usd", 2: "eur" };
const FINISHES: CardbaseFinish[] = ["normal", "foil", "etched"];
// About 112 000 cards in late 2026: far above it, a file is not one of ours, and nothing that large is allocated for it.
const MAX_CARDS = 1_000_000;
const MAX_CENTS = 2_000_000_000;

export interface CardList {
	/** The 4 bytes that name this content, as 8 hex characters (also in the file's name). */
	tag: string;
	count: number;
	/** count x 8 bytes, ascending. */
	keys: Uint8Array;
}

export interface SummaryDay {
	tag: string;
	currency: PriceCurrency;
	/** Days since 1970-01-01. */
	asOfDay: number;
	/** The card list these rows follow. */
	listTag: string;
	listCount: number;
	/** The cards that appeared after the list was made, whose rows come after its own: n x 8 bytes. */
	extraKeys: Uint8Array;
	/** For each row, for each finish: price now, price before (cents); -1, -1 where there is none. */
	prices: Int32Array;
}

/** A card list and a day that go together, ready to be asked. */
export interface PriceSummary {
	currency: PriceCurrency;
	asOfDay: number;
	tag: string;
	listTag: string;
	pairOf(scryfallId: string, finish: CardbaseFinish): PricePair | null;
}

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const u32 = (bytes: Uint8Array, at: number): number => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + bytes[at + 3] * 0x1000000;

function bodyOf(bytes: Uint8Array, kind: number): { tag: string; body: Uint8Array } | undefined {
	if (bytes.length < HEADER_BYTES || MAGIC.some((b, i) => bytes[i] !== b) || bytes[4] !== FORMAT || bytes[5] !== kind) return undefined;
	return { tag: hex(bytes.subarray(6, 10)), body: bytes.subarray(HEADER_BYTES) };
}

export function decodeCardList(bytes: Uint8Array): CardList | undefined {
	const file = bodyOf(bytes, KIND_CARDS);
	if (!file || file.body.length < 4) return undefined;
	const count = u32(file.body, 0);
	if (count > MAX_CARDS || file.body.length !== 4 + count * ID_BYTES) return undefined;
	// A copy: the card list outlives the day file it was read with.
	return { tag: file.tag, count, keys: file.body.slice(4) };
}

export function decodeSummaryDay(bytes: Uint8Array): SummaryDay | undefined {
	const file = bodyOf(bytes, KIND_DAY);
	if (!file || file.body.length < 18) return undefined;
	const body = file.body;
	const currency = CURRENCY_OF_CODE[body[0]];
	// A file that compares over another number of days would be shown under the wrong period.
	if (!currency || body[1] !== PRICE_TREND_DAYS) return undefined;
	const asOfDay = u32(body, 2);
	const listTag = hex(body.subarray(6, 10));
	const listCount = u32(body, 10);
	const extraCount = u32(body, 14);
	const rows = listCount + extraCount;
	let at = 18 + extraCount * ID_BYTES;
	// Every row takes at least a byte: checked before anything of that size is allocated.
	if (rows > MAX_CARDS || at + rows > body.length) return undefined;
	const extraKeys = body.slice(18, at);
	const prices = new Int32Array(rows * FINISHES.length * 2).fill(-1);
	let broken = false;
	const varint = (): number => {
		let value = 0;
		let scale = 1;
		for (let i = 0; i < 5 && at < body.length; i++) {
			const byte = body[at++];
			value += (byte & 127) * scale;
			if (byte < 128) return value;
			scale *= 128;
		}
		broken = true;
		return 0;
	};
	for (let row = 0; row < rows; row++) {
		if (at >= body.length) return undefined;
		const mask = body[at++];
		if (mask > 7) return undefined;
		for (let finish = 0; finish < FINISHES.length; finish++) {
			if (!(mask & (1 << finish))) continue;
			const now = varint();
			const z = varint();
			const before = now + (z % 2 ? -(z + 1) / 2 : z / 2);
			if (broken || now > MAX_CENTS || before < 0 || before > MAX_CENTS) return undefined;
			prices[(row * FINISHES.length + finish) * 2] = now;
			prices[(row * FINISHES.length + finish) * 2 + 1] = before;
		}
	}
	if (at !== body.length) return undefined;
	return { tag: file.tag, currency, asOfDay, listTag, listCount, extraKeys, prices };
}

/** The first 8 bytes of a Scryfall id, or null for something that is not a UUID. */
function keyOf(scryfallId: string): Uint8Array | null {
	const text = scryfallId.replace(/-/g, "");
	if (!/^[0-9a-fA-F]{32}$/.test(text)) return null;
	const key = new Uint8Array(ID_BYTES);
	for (let i = 0; i < ID_BYTES; i++) key[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
	return key;
}

function rowInList(list: CardList, key: Uint8Array): number {
	let low = 0;
	let high = list.count - 1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		let difference = 0;
		for (let i = 0; i < ID_BYTES && difference === 0; i++) difference = list.keys[middle * ID_BYTES + i] - key[i];
		if (difference === 0) return middle;
		if (difference < 0) low = middle + 1;
		else high = middle - 1;
	}
	return -1;
}

/** The day's prices over its card list. undefined when the two do not go together. */
export function buildPriceSummary(list: CardList, day: SummaryDay): PriceSummary | undefined {
	if (day.listTag !== list.tag || day.listCount !== list.count) return undefined;
	const extraRows = new Map<string, number>();
	for (let i = 0; i * ID_BYTES < day.extraKeys.length; i++) extraRows.set(hex(day.extraKeys.subarray(i * ID_BYTES, (i + 1) * ID_BYTES)), list.count + i);
	return {
		currency: day.currency,
		asOfDay: day.asOfDay,
		tag: day.tag,
		listTag: list.tag,
		pairOf(scryfallId, finish) {
			const key = keyOf(scryfallId);
			if (!key) return null;
			let row = rowInList(list, key);
			if (row < 0) row = extraRows.get(hex(key)) ?? -1;
			if (row < 0) return null;
			const at = (row * FINISHES.length + FINISHES.indexOf(finish)) * 2;
			const now = day.prices[at];
			return now < 0 ? null : { now, before: day.prices[at + 1] };
		},
	};
}
