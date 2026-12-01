import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardbaseFinish } from "../api/cardbase";
import { buildPriceSummary, decodeCardList, decodeSummaryDay, type PriceSummary } from "./price-summary";

// Written by tools/price-history/golden.mjs with the TOOL's encoder: a card list and one day per currency over it (two cards travel as the day's extra
// ones), next to what every card and finish must give. tools/ is never imported from src/, so this file is what keeps the two in step.
const golden = JSON.parse(readFileSync(new URL("./price-summary.golden.json", import.meta.url), "utf8")) as {
	list: string;
	days: { usd: string; eur: string };
	expected: ["usd" | "eur", string, CardbaseFinish, [number, number] | null][];
	absent: string[];
	extraCards: number;
};
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));
const listBytes = bytes(golden.list);
const summaryOf = (currency: "usd" | "eur"): PriceSummary => buildPriceSummary(decodeCardList(listBytes)!, decodeSummaryDay(bytes(golden.days[currency]))!)!;

describe("the price summary files", () => {
	it("gives every card and finish exactly what the tool wrote, extra cards included", () => {
		const summaries = { usd: summaryOf("usd"), eur: summaryOf("eur") };
		expect(golden.extraCards).toBe(2);
		expect(golden.expected.filter((e) => e[3]).length).toBeGreaterThan(40);
		const wrong = golden.expected.filter(([currency, id, finish, pair]) => {
			const got = summaries[currency].pairOf(id, finish);
			return JSON.stringify(got ? [got.now, got.before] : null) !== JSON.stringify(pair);
		});
		expect(wrong).toEqual([]);
	});

	it("knows its day and currency", () => {
		expect(summaryOf("eur")).toMatchObject({ currency: "eur", asOfDay: 20739 });
	});

	it("has nothing for a card it does not hold, or for something that is not a Scryfall id", () => {
		const summary = summaryOf("usd");
		for (const id of [...golden.absent, "00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff", "", "not-an-id"]) {
			expect(summary.pairOf(id, "normal")).toBeNull();
		}
	});

	it("refuses a day that does not go with the card list", () => {
		const list = decodeCardList(listBytes)!;
		const day = decodeSummaryDay(bytes(golden.days.usd))!;
		expect(buildPriceSummary({ ...list, tag: "00000000" }, day)).toBeUndefined();
		expect(buildPriceSummary({ ...list, count: list.count - 1 }, day)).toBeUndefined();
	});

	it("refuses anything cut short, of the wrong kind, of another format or over another number of days", () => {
		const day = bytes(golden.days.usd);
		expect(decodeSummaryDay(listBytes)).toBeUndefined();
		expect(decodeCardList(day)).toBeUndefined();
		expect(decodeCardList(listBytes.subarray(0, listBytes.length - 1))).toBeUndefined();
		for (let cut = 0; cut < day.length; cut++) expect(decodeSummaryDay(day.subarray(0, cut))).toBeUndefined();
		expect(decodeSummaryDay(new Uint8Array([...day, 0]))).toBeUndefined();
		const changed = (at: number, value: number) => { const copy = day.slice(); copy[at] = value; return copy; };
		expect(decodeSummaryDay(changed(0, 0))).toBeUndefined(); // not ours
		expect(decodeSummaryDay(changed(4, 2))).toBeUndefined(); // a later format
		expect(decodeSummaryDay(changed(10, 3))).toBeUndefined(); // no such currency
		expect(decodeSummaryDay(changed(11, 30))).toBeUndefined(); // compares over 30 days
	});

	it("does not allocate for a count the file is too small to hold", () => {
		const day = bytes(golden.days.usd).slice();
		// The list count, 4 bytes at 20: four billion rows.
		day.set([255, 255, 255, 255], 20);
		expect(decodeSummaryDay(day)).toBeUndefined();
		const list = listBytes.slice();
		list.set([255, 255, 255, 255], 10);
		expect(decodeCardList(list)).toBeUndefined();
	});
});
