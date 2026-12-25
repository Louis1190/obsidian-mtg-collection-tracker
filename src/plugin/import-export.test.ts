import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// import-export.ts imports api/scryfall.ts (which imports `requestUrl` from "obsidian": types only, no runtime). The
// three functions that talk to Scryfall are replaced; everything else of that module (the CSV parser, the picture
// helpers) is the real one.
vi.mock("obsidian", () => ({ requestUrl: vi.fn() }));
vi.mock("../api/scryfall", async (importOriginal) => ({
	...(await importOriginal<typeof import("../api/scryfall")>()),
	searchScryfall: vi.fn(),
	fetchScryfallCollection: vi.fn(),
	sleep: vi.fn(async () => {}),
}));
// The ids of these tests are short names ("s1", "s-bolt") standing for Scryfall's UUIDs. The rule that tells an id from
// anything else is the real one for every other value (see "a Scryfall id column holding something else").
vi.mock("../core/card-model", async (importOriginal) => {
	const real = await importOriginal<typeof import("../core/card-model")>();
	const standIn = /^s(-[a-z]+|\d)$/;
	return { ...real, parseScryfallIdValue: (v: string | undefined) => (v && standIn.test(v) ? v : real.parseScryfallIdValue(v)) };
});

import { fetchScryfallCollection, searchScryfall, sleep } from "../api/scryfall";
import type { ScryfallCard } from "../api/scryfall";
import * as collectionMutations from "./collection-mutations";
import * as importExport from "./import-export";
import * as wantlistMutations from "./wantlist-mutations";
import { colCard, deckCard, makePlugin, saves, scry, wantCard } from "./__tests__/plugin-harness";
import type { Obj, TestPlugin } from "./__tests__/plugin-harness";

// Characterization tests (audit of 2026-11-15, lot 2): what the importers do TODAY with a file or a pasted list that
// comes from somewhere else. The quantity clamps, the merge keys, what is "skipped" or "unresolved".

const NOW = 5000;
const searchMock = vi.mocked(searchScryfall);
const fetchMock = vi.mocked(fetchScryfallCollection);
const sleepMock = vi.mocked(sleep);

// "By name" resolution of Scryfall's search: the ids it knows by (lower-cased) name; any other name finds nothing. Like
// the importers, it takes the exact-name form only (`!"…"`): a plain word search finds nothing here.
const asked = (query: string) => /^!"(.*)"$/.exec(query)?.[1];
function searchKnows(byName: Record<string, string>) {
	searchMock.mockImplementation(async (name: string) => {
		const id = byName[asked(name)?.toLowerCase() ?? ""];
		return { cards: id ? [scry(id)] : [], hasMore: false, totalCards: id ? 1 : 0 };
	});
}
// What the grouped fetch answers for the ids it knows, calling the per-batch callback like the real one.
function scryfallKnows(cards: Record<string, Partial<ScryfallCard>> | string[]) {
	const table: Record<string, Partial<ScryfallCard>> = Array.isArray(cards) ? Object.fromEntries(cards.map((id) => [id, {}])) : cards;
	fetchMock.mockImplementation(async (ids: string[]) => new Map<string, ScryfallCard>(ids.filter((id) => id in table).map((id) => [id, scry(id, table[id])])));
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	searchMock.mockReset();
	fetchMock.mockReset();
	sleepMock.mockClear();
	searchMock.mockResolvedValue({ cards: [], hasMore: false, totalCards: 0 });
	fetchMock.mockResolvedValue(new Map());
});
afterEach(() => vi.useRealTimers());

function plugin(settings: Obj = {}): TestPlugin {
	return makePlugin([importExport, collectionMutations, wantlistMutations], {
		lists: [{ id: "lA", name: "Alpha", dateCreated: 1 }],
		wantlists: [{ id: "wA", name: "Wanted", dateCreated: 1 }],
		decks: [{ id: "d1", name: "Deck", cards: [], dateCreated: 1 }],
		...settings,
	});
}
const progress = () => vi.fn<(msg: string) => void>();
const deckCards = (p: TestPlugin): Obj[] => p.settings.decks[0].cards;
const byScryfallId = (rows: Obj[], id: string): Obj => rows.find((r) => r.scryfallId === id)!;

describe("decklist pasted into a deck (importDecklistToDeck)", () => {
	const list = "Commander\n1 Atraxa, Praetors' Voice\n\nDeck\n4 Lightning Bolt\n1 Sol Ring (C21) 263\n\nSideboard\n2 Negate";
	const names = { "atraxa, praetors' voice": "s-atraxa", "lightning bolt": "s-bolt", "sol ring": "s-ring", negate: "s-negate" };

	it("throws for an unknown deck, and asks Scryfall nothing for an empty text", async () => {
		const p = plugin();
		await expect(p.importDecklistToDeck("nope", "1 Bolt", progress())).rejects.toThrow("Deck not found.");
		expect(await p.importDecklistToDeck("d1", "", progress())).toEqual({ added: 0, unresolved: [] });
		expect(searchMock).not.toHaveBeenCalled();
		expect(saves(p)).toBe(0);
	});

	it("adds each resolved line with its quantity, board and Commander role, and asks for the ids in one grouped call", async () => {
		searchKnows(names);
		scryfallKnows(["s-atraxa", "s-bolt", "s-ring", "s-negate"]);
		const p = plugin();
		const r = await p.importDecklistToDeck("d1", list, progress());
		expect(r).toEqual({ added: 4, unresolved: [] });
		expect(deckCards(p)).toHaveLength(4);
		expect(byScryfallId(deckCards(p), "s-atraxa")).toMatchObject({ count: 1, deckFunctionOverride: "Commander", dateAdded: NOW, name: "Card s-atraxa" });
		expect(byScryfallId(deckCards(p), "s-atraxa").category).toBeUndefined();
		expect(byScryfallId(deckCards(p), "s-bolt")).toMatchObject({ count: 4 });
		expect(byScryfallId(deckCards(p), "s-bolt").deckFunctionOverride).toBeUndefined();
		expect(byScryfallId(deckCards(p), "s-negate")).toMatchObject({ count: 2, category: "sideboard" });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0][0]).toEqual(["s-atraxa", "s-bolt", "s-ring", "s-negate"]);
		expect(saves(p)).toBe(1);
	});

	it("passes the set and number written on a line to the search, and nothing otherwise", async () => {
		searchKnows(names);
		scryfallKnows(["s-ring", "s-bolt"]);
		const p = plugin();
		await p.importDecklistToDeck("d1", "1 Sol Ring (C21) 263\n4 Lightning Bolt", progress());
		expect(searchMock.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([['!"Sol Ring"', "c21", "263"], ['!"Lightning Bolt"', "", ""]]);
	});

	it("reports a line Scryfall does not know as unresolved (with its text), and does not count it", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt"]);
		const p = plugin();
		const r = await p.importDecklistToDeck("d1", "4 Lightning Bolt\n3 Not A Real Card", progress());
		expect(r).toEqual({ added: 1, unresolved: ["3 Not A Real Card"] });
		expect(deckCards(p)).toHaveLength(1);
	});

	it("a line resolved by the search but missing from the grouped answer is dropped, not counted, not reported", async () => {
		searchKnows(names);
		scryfallKnows([]);
		const p = plugin();
		const r = await p.importDecklistToDeck("d1", "4 Lightning Bolt", progress());
		expect(r).toEqual({ added: 0, unresolved: [] });
		expect(deckCards(p)).toEqual([]);
	});

	it("retries a search that failed once, after a pause; a line that fails twice is unresolved", async () => {
		scryfallKnows(["s-bolt"]);
		let calls = 0;
		searchMock.mockImplementation(async (name: string) => {
			calls++;
			if (asked(name) === "Lightning Bolt") {
				if (calls === 1) throw new Error("429");
				return { cards: [scry("s-bolt")], hasMore: false, totalCards: 1 };
			}
			throw new Error("network down");
		});
		const p = plugin();
		const r = await p.importDecklistToDeck("d1", "4 Lightning Bolt\n1 Negate", progress());
		expect(r).toEqual({ added: 1, unresolved: ["1 Negate"] });
		expect(sleepMock).toHaveBeenCalledWith(300);
		expect(sleepMock).toHaveBeenCalledTimes(2);
		expect(searchMock).toHaveBeenCalledTimes(4);
	});

	it("adds to a row already in the deck for the same board and Commander role, and keeps a Commander row apart", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt", "s-atraxa"]);
		const p = plugin({
			decks: [{ id: "d1", name: "D", dateCreated: 1, cards: [deckCard({ scryfallId: "s-bolt", count: 2, dateModified: 1 }), deckCard({ scryfallId: "s-atraxa", count: 1 })] }],
		});
		await p.importDecklistToDeck("d1", "Commander\n1 Atraxa, Praetors' Voice\n\nDeck\n4 Lightning Bolt", progress());
		expect(byScryfallId(deckCards(p), "s-bolt")).toMatchObject({ count: 6, dateModified: NOW });
		// the existing Atraxa is NOT a Commander: the imported Commander line is a separate row
		expect(deckCards(p).filter((c) => c.scryfallId === "s-atraxa")).toHaveLength(2);
	});

	it("the same card on two lines of the text ends up as one row with both quantities", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt"]);
		const p = plugin();
		const r = await p.importDecklistToDeck("d1", "2 Lightning Bolt\n3 Lightning Bolt", progress());
		expect(deckCards(p)).toHaveLength(1);
		expect(deckCards(p)[0].count).toBe(5);
		expect(r.added).toBe(2);
		expect(fetchMock.mock.calls[0][0]).toEqual(["s-bolt"]);
	});

	it("reports its progress", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt", "s-ring"]);
		const onProgress = progress();
		await plugin().importDecklistToDeck("d1", "4 Lightning Bolt\n1 Sol Ring", onProgress);
		const messages = onProgress.mock.calls.map((c) => c[0]);
		expect(messages).toContain("Parsed 2 card(s)…");
		expect(messages).toContain("Resolving Lightning Bolt (1/2)…");
		expect(messages).toContain("Resolving Sol Ring (2/2)…");
	});
});

describe("decklist pasted into a collection list or a wantlist", () => {
	const names = { "lightning bolt": "s-bolt", "sol ring": "s-ring" };

	it("importDecklistToList creates owned cards with no language or condition, in the list, and lights 'recently added'", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt", "s-ring"]);
		const p = plugin();
		const r = await p.importDecklistToList("lA", "4 Lightning Bolt\n1 Sol Ring\n1 Unknown", progress());
		expect(r).toEqual({ added: 2, updated: 0, unresolved: ["1 Unknown"] });
		expect(p.settings.collection.map((c: Obj) => [c.scryfallId, c.count, c.finish, c.language, c.condition, c.listId])).toEqual([
			["s-bolt", 4, "regular", "", "", "lA"],
			["s-ring", 1, "regular", "", "", "lA"],
		]);
		expect(p.recentlyAddedCollectionCardIds.size).toBe(2);
	});

	it("importDecklistToList adds to an existing regular row with no language or condition, and not to any other", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt"]);
		// the rows that must NOT be merged into come first: only the right key reaches the plain one
		const p = plugin({
			collection: [
				colCard({ id: "fr", scryfallId: "s-bolt", listId: "lA", language: "fr", condition: "", count: 7 }),
				colCard({ id: "lp", scryfallId: "s-bolt", listId: "lA", language: "", condition: "LP", count: 8 }),
				colCard({ id: "plain", scryfallId: "s-bolt", listId: "lA", language: "", condition: "", count: 2 }),
			],
		});
		const r = await p.importDecklistToList("lA", "3 Lightning Bolt", progress());
		expect(r).toMatchObject({ added: 0, updated: 1 });
		expect(p.settings.collection.map((c: Obj) => c.count)).toEqual([7, 8, 5]);
		expect(p.settings.collection[2].dateModified).toBe(NOW);
	});

	it("importDecklistToWantlist adds to an existing REGULAR wanted card only, never to a foil one", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt"]);
		const p = plugin({
			wantlist: [
				wantCard({ id: "foil", scryfallId: "s-bolt", listId: "wA", finish: "foiled", count: 7 }),
				wantCard({ id: "plain", scryfallId: "s-bolt", listId: "wA", finish: "regular", count: 2 }),
			],
		});
		await p.importDecklistToWantlist("wA", "3 Lightning Bolt", progress());
		expect(p.settings.wantlist.map((c: Obj) => c.count)).toEqual([7, 5]);
		const q = plugin({ wantlist: [wantCard({ id: "foil", scryfallId: "s-bolt", listId: "wA", finish: "foiled", count: 7 })] });
		await q.importDecklistToWantlist("wA", "3 Lightning Bolt", progress());
		expect(q.settings.wantlist).toHaveLength(2);
	});

	it("importDecklistToList and importDecklistToWantlist throw for an unknown target", async () => {
		const p = plugin();
		await expect(p.importDecklistToList("nope", "1 Bolt", progress())).rejects.toThrow("List not found.");
		await expect(p.importDecklistToWantlist("nope", "1 Bolt", progress())).rejects.toThrow("Wantlist not found.");
	});

	it("importDecklistToWantlist creates wanted cards (no language/condition) and merges by card + wantlist + finish", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt", "s-ring"]);
		const p = plugin({ wantlist: [wantCard({ id: "w", scryfallId: "s-bolt", listId: "wA", count: 1 })] });
		const r = await p.importDecklistToWantlist("wA", "4 Lightning Bolt\n1 Sol Ring", progress());
		expect(r).toEqual({ added: 1, updated: 1, unresolved: [] });
		expect(p.settings.wantlist.map((c: Obj) => [c.scryfallId, c.count])).toEqual([["s-bolt", 5], ["s-ring", 1]]);
		expect(p.settings.wantlist[1]).not.toHaveProperty("language");
		expect(p.recentlyAddedWantlistCardIds.size).toBe(2);
	});

	it("an empty text answers its unparsed lines and changes nothing", async () => {
		const p = plugin();
		expect(await p.importDecklistToList("lA", "", progress())).toEqual({ added: 0, updated: 0, unresolved: [] });
		expect(await p.importDecklistToWantlist("wA", "", progress())).toEqual({ added: 0, updated: 0, unresolved: [] });
		expect(saves(p)).toBe(0);
	});
});

// What every importer shares: a search that fails gets one more try after a pause, and a line that is not a card at
// all is handed back to the person. Run on the three decklist importers and the three CSV importers.
describe("what all the importers do the same way", () => {
	const csvHeader = "Quantity,Card Name,Set Code,Number,Finish,Language,Condition,Scryfall ID";
	const importers: [string, (p: TestPlugin, onProgress: (m: string) => void) => Promise<Obj>, string][] = [
		["importDecklistToDeck", (p, pr) => p.importDecklistToDeck("d1", "4 Bolt", pr), "decklist"],
		["importDecklistToList", (p, pr) => p.importDecklistToList("lA", "4 Bolt", pr), "decklist"],
		["importDecklistToWantlist", (p, pr) => p.importDecklistToWantlist("wA", "4 Bolt", pr), "decklist"],
		["importDeckCsv", (p, pr) => p.importDeckCsv("d1", `${csvHeader}\n1,Bolt,,,,,,`, pr), "csv"],
		["importCsv", (p, pr) => p.importCsv(`${csvHeader}\n1,Bolt,,,,,,`, pr, "lA"), "csv"],
		["importWantlistCsv", (p, pr) => p.importWantlistCsv(`${csvHeader}\n1,Bolt,,,,,,`, pr, "wA"), "csv"],
	];

	it.each(importers)("%s retries a search that failed once, after a pause of 300 ms", async (_name, run) => {
		scryfallKnows(["s1"]);
		let n = 0;
		searchMock.mockImplementation(async () => {
			if (n++ === 0) throw new Error("429");
			return { cards: [scry("s1")], hasMore: false, totalCards: 1 };
		});
		const r = await run(plugin(), progress());
		expect(r.added).toBe(1);
		expect(sleepMock).toHaveBeenCalledWith(300);
		expect(searchMock).toHaveBeenCalledTimes(2);
	});

	it.each(importers)("%s gives up on a card whose search fails twice, and still finishes", async (_name, run) => {
		searchMock.mockRejectedValue(new Error("offline"));
		const p = plugin();
		const r = await run(p, progress());
		expect(r.added).toBe(0);
		expect(searchMock).toHaveBeenCalledTimes(2);
		expect(saves(p)).toBe(1);
	});

	it.each(importers.filter((i) => i[2] === "decklist"))("%s hands back a line that is not a card instead of dropping it", async (name) => {
		searchKnows({ bolt: "s1" });
		scryfallKnows(["s1"]);
		const text = "4 Bolt\n(C21) 263";
		const p = plugin();
		const call: Record<string, () => Promise<Obj>> = {
			importDecklistToDeck: () => p.importDecklistToDeck("d1", text, progress()),
			importDecklistToList: () => p.importDecklistToList("lA", text, progress()),
			importDecklistToWantlist: () => p.importDecklistToWantlist("wA", text, progress()),
		};
		const r = await call[name]();
		expect(r.unresolved).toEqual(["(C21) 263"]);
		expect(r.added).toBe(1);
	});
});

describe("CSV into a collection (importCsv)", () => {
	const header = "Quantity,Card Name,Set Code,Number,Finish,Language,Condition,Scryfall ID";

	it("throws for an empty file, a file with only a header, and a file with no name column (naming the columns found)", async () => {
		const p = plugin();
		await expect(p.importCsv("", progress())).rejects.toThrow("Empty or invalid CSV file.");
		await expect(p.importCsv(header, progress())).rejects.toThrow("Empty or invalid CSV file.");
		await expect(p.importCsv("Qty,Edition\n1,Alpha", progress())).rejects.toThrow("Columns found: Qty, Edition");
		expect(saves(p)).toBe(0);
	});

	it("imports rows that carry a Scryfall id without searching, into the given list", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		const r = await p.importCsv(`${header}\n3,Lightning Bolt,lea,161,foil,fr,LP,s1`, progress(), "lA");
		expect(r).toEqual({ added: 1, updated: 0, skipped: 0 });
		expect(searchMock).not.toHaveBeenCalled();
		expect(p.settings.collection[0]).toMatchObject({
			scryfallId: "s1",
			name: "Card s1",
			listId: "lA",
			count: 3,
			finish: "foiled",
			language: "fr",
			condition: "LP",
			dateAdded: NOW,
			imageUrl: "https://img/s1-normal.jpg",
		});
		expect(p.recentlyAddedCollectionCardIds.size).toBe(1);
		expect(saves(p)).toBe(1);
	});

	it("without a target list, files each card in a list named after its set, creating it", async () => {
		scryfallKnows({ s1: { set_name: "Alpha" }, s2: { set_name: "Magic 2010" } });
		const p = plugin();
		await p.importCsv(`${header}\n1,A,lea,1,,,,s1\n1,B,m10,2,,,,s2`, progress());
		// A list called "Alpha" is already there: the import makes its own beside it.
		const alpha = p.settings.lists.find((l: Obj) => l.name === "Alpha (2)")!;
		const m10 = p.settings.lists.find((l: Obj) => l.name === "Magic 2010")!;
		expect(p.settings.lists).toHaveLength(3);
		expect(byScryfallId(p.settings.collection, "s1").listId).toBe(alpha.id);
		expect(byScryfallId(p.settings.collection, "s2").listId).toBe(m10.id);
	});

	it.each([
		["0", 1],
		["-4", 1],
		["abc", 1],
		["", 1],
		["2.9", 2],
		["12", 12],
	])("a quantity of %j is imported as %s (never zero or negative)", async (qty, stored) => {
		scryfallKnows(["s1"]);
		const p = plugin();
		await p.importCsv(`${header}\n${qty},Bolt,,,,,,s1`, progress(), "lA");
		expect(p.settings.collection[0].count).toBe(stored);
	});

	it("understands the other spellings of the columns, case and spaces aside", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		await p.importCsv("Count, NAME ,SetCode,Collector Number,Foil,Lang,Condition,ScryfallID\n2,Bolt,lea,161,yes,DE,PL,s1", progress(), "lA");
		expect(p.settings.collection[0]).toMatchObject({ count: 2, finish: "foiled", language: "de", condition: "PL" });
	});

	it("an unknown language or finish falls back to 'no language' / regular", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		await p.importCsv(`${header}\n1,Bolt,,,sparkly,Klingon,,s1`, progress(), "lA");
		expect(p.settings.collection[0]).toMatchObject({ finish: "regular", language: "" });
	});

	// What other collection apps export: the language and the condition as English words, "-" for a custom price nobody set, and
	// several columns written twice (the first one of a name is the one read).
	const otherAppHeader =
		"Quantity,Card Name,Set,Set Code,Number,Foil/Etched,Unit Price,Total Price,Custom Price,Scryfall Id,Language,Foil/Etched,Quantity,Condition,Set";

	it("reads a file from another collection app: the language and condition words become the plugin's codes, and the '-' custom price is no price", async () => {
		scryfallKnows(["s1", "s2", "s3", "s4"]);
		const p = plugin();
		const csv = [
			otherAppHeader,
			'2,Tymna the Weaver,Commander 2016,C16,48,foil,"€ 27,04","€ 54,09",-,s1,French,foil,2,Light Played,Commander 2016',
			"1,Plaguebearer,Exodus,EXO,71,,\"€ 0,10\",\"€ 0,10\",-,s2,English,,1,Near Mint,Exodus",
			"1,Ancient Den,Mirrodin,MRD,278,,\"€ 1,00\",\"€ 1,00\",-,s3,Chinese Traditional,,1,Damaged,Mirrodin",
			"1,Island,Mirrodin,MRD,300,,\"€ 0,10\",\"€ 0,10\",-,s4,,,1,,Mirrodin",
		].join("\n");
		const r = await p.importCsv(csv, progress(), "lA");
		expect(r).toEqual({ added: 4, updated: 0, skipped: 0 });
		expect(byScryfallId(p.settings.collection, "s1")).toMatchObject({ count: 2, finish: "foiled", language: "fr", condition: "LP", customPrice: "" });
		expect(byScryfallId(p.settings.collection, "s2")).toMatchObject({ finish: "regular", language: "en", condition: "NM", customPrice: "" });
		expect(byScryfallId(p.settings.collection, "s3")).toMatchObject({ language: "zht", condition: "PO", customPrice: "" });
		expect(byScryfallId(p.settings.collection, "s4")).toMatchObject({ language: "", condition: "", customPrice: "" });
	});

	it("a language or condition written as a word merges with the copy already stored under its code", async () => {
		scryfallKnows(["s1"]);
		const p = plugin({ collection: [colCard({ id: "have", scryfallId: "s1", listId: "lA", finish: "regular", language: "fr", condition: "LP", count: 2 })] });
		const r = await p.importCsv(`${header}\n1,Bolt,,,,French,Light Played,s1\n1,Bolt,,,,fr,lp,s1\n1,Bolt,,,,French,Near Mint,s1`, progress(), "lA");
		expect(r).toEqual({ added: 1, updated: 2, skipped: 0 });
		expect(p.settings.collection).toHaveLength(2);
		expect(byScryfallId(p.settings.collection, "s1")).toMatchObject({ id: "have", count: 4 });
	});

	it("a condition the scale has no tier for is no condition, never kept as typed", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		await p.importCsv(`${header}\n1,Bolt,,,,,Heavily Played,s1`, progress(), "lA");
		expect(p.settings.collection[0].condition).toBe("");
	});

	it("keeps a custom price that was typed, and drops only a placeholder made of dashes", async () => {
		scryfallKnows(["s1", "s2", "s3"]);
		const p = plugin();
		await p.importCsv("Name,Scryfall ID,Custom Price\nBolt,s1,45.5\nBolt,s2,-\nBolt,s3,about 10", progress(), "lA");
		expect(byScryfallId(p.settings.collection, "s1").customPrice).toBe("45.5");
		expect(byScryfallId(p.settings.collection, "s2").customPrice).toBe("");
		expect(byScryfallId(p.settings.collection, "s3").customPrice).toBe("about 10");
	});

	it("reads grading and custom price columns, keeping only a known company and a numeric grade", async () => {
		scryfallKnows(["s1", "s2"]);
		const p = plugin();
		await p.importCsv("Name,Scryfall ID,Grading Company,Grade,Grading Label,Custom Price\nBolt,s1,PSA,9.5,Gem Mint,45.5\nBolt,s2,Acme,n/a,,", progress(), "lA");
		expect(byScryfallId(p.settings.collection, "s1")).toMatchObject({ gradingCompany: "PSA", gradingGrade: 9.5, gradingLabel: "Gem Mint", customPrice: "45.5" });
		const s2 = byScryfallId(p.settings.collection, "s2");
		expect(s2.gradingCompany).toBeUndefined();
		expect(s2.gradingGrade).toBeUndefined();
	});

	it("adds the quantity to a row already in the list with the same card, finish, language and condition, and refreshes its price", async () => {
		scryfallKnows({ s1: { prices: { usd: "9.99" } } });
		const p = plugin({ collection: [colCard({ id: "have", scryfallId: "s1", listId: "lA", finish: "foiled", language: "fr", condition: "LP", count: 2, priceUsd: "1.00" })] });
		const r = await p.importCsv(`${header}\n3,Bolt,,,foil,fr,LP,s1`, progress(), "lA");
		expect(r).toEqual({ added: 0, updated: 1, skipped: 0 });
		expect(p.settings.collection).toHaveLength(1);
		expect(p.settings.collection[0]).toMatchObject({ count: 5, priceUsd: "9.99", dateModified: NOW });
		expect(p.recentlyAddedCollectionCardIds.has("have")).toBe(true);
	});

	it.each([
		["finish", "regular,fr,LP"],
		["language", "foil,de,LP"],
		["condition", "foil,fr,NM"],
	])("a row that differs only by %s is a separate row", async (_label, cells) => {
		scryfallKnows(["s1"]);
		const p = plugin({ collection: [colCard({ id: "have", scryfallId: "s1", listId: "lA", finish: "foiled", language: "fr", condition: "LP", count: 2 })] });
		await p.importCsv(`${header}\n1,Bolt,,,${cells},s1`, progress(), "lA");
		expect(p.settings.collection).toHaveLength(2);
	});

	it("resolves a row with no Scryfall id by name, set and number; a row Scryfall does not know is skipped", async () => {
		searchKnows({ bolt: "s1" });
		scryfallKnows(["s1"]);
		const p = plugin();
		const r = await p.importCsv(`${header}\n1,Bolt,lea,161,,,,\n1,Not A Card,xxx,1,,,,`, progress(), "lA");
		expect(r).toEqual({ added: 1, updated: 0, skipped: 1 });
		expect(searchMock.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([['!"Bolt"', "lea", "161"], ['!"Not A Card"', "xxx", "1"]]);
		expect(p.settings.collection).toHaveLength(1);
	});

	it("ignores a row with no name, and imports a name that has a comma or a quote in it", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		const r = await p.importCsv(`${header}\n2,,,,,,,s1\n1,"Urza, Lord ""High"" Artificer",,,,,,s1`, progress(), "lA");
		expect(r.added).toBe(1);
		expect(p.settings.collection[0].count).toBe(1);
	});

	it("retries a failed search once, after a pause", async () => {
		scryfallKnows(["s1"]);
		let n = 0;
		searchMock.mockImplementation(async () => {
			if (n++ === 0) throw new Error("429");
			return { cards: [scry("s1")], hasMore: false, totalCards: 1 };
		});
		const p = plugin();
		const r = await p.importCsv(`${header}\n1,Bolt,,,,,,`, progress(), "lA");
		expect(r).toMatchObject({ added: 1, skipped: 0 });
		expect(sleepMock).toHaveBeenCalledWith(300);
	});

	it("a row whose card Scryfall's grouped answer lacks is still imported, from the CSV's own data", async () => {
		scryfallKnows([]);
		const p = plugin();
		await p.importCsv(`${header}\n2,Bolt,LEA,161,,,,s1`, progress(), "lA");
		expect(p.settings.collection[0]).toMatchObject({ scryfallId: "s1", name: "Bolt", setCode: "lea", collectorNumber: "161", count: 2, imageUrl: "", manaValue: 0 });
	});

	// Regression tests for a defect found by the audit of 2026-11-15 (lot 2) and fixed in the same series.
	// `(scry?.set ?? row.setCode).toLowerCase()` threw when Scryfall did not answer for a row AND that row was shorter
	// than the header (a cell of the set-code column missing): the import stopped half way with "Cannot read properties
	// of undefined" and the rows added before stayed in memory, to be saved by the next save. A missing cell is now an
	// empty cell (`cell()` in import-export.ts), in the three CSV importers.
	it("a row shorter than the header, for a card Scryfall does not answer for, does not abort the import", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		const csv = "Name,Scryfall ID,Set Code\nBolt,s1,lea\nShort row,s-unknown";
		await expect(p.importCsv(csv, progress(), "lA")).resolves.toMatchObject({ added: 2 });
		expect(p.settings.collection.map((c: Obj) => [c.name, c.setCode])).toEqual([["Card s1", "lea"], ["Short row", ""]]);
		expect(saves(p)).toBe(1);
	});

	it("a missing cell is an empty cell for every text column, as if the row had been padded", async () => {
		scryfallKnows([]);
		const csv = "Name,Scryfall ID,Set Code,Set,Number,Rarity,Type Line,Mana Cost,Condition\nShort row,s-unknown";
		const p = plugin();
		await p.importCsv(csv, progress(), "lA");
		expect(p.settings.collection[0]).toMatchObject({ name: "Short row", setCode: "", setName: "", collectorNumber: "", rarity: "", typeLine: "", manaCost: "", condition: "" });
	});

	it("a short row merges with an existing card exactly like the same row with empty trailing cells", async () => {
		scryfallKnows(["s1"]);
		const header = "Name,Scryfall ID,Language,Condition";
		const make = () => plugin({ collection: [colCard({ id: "have", scryfallId: "s1", listId: "lA", finish: "regular", language: "", condition: "", count: 2 })] });
		const short = make();
		await short.importCsv(`${header}\nBolt,s1`, progress(), "lA");
		const padded = make();
		await padded.importCsv(`${header}\nBolt,s1,,`, progress(), "lA");
		expect(short.settings.collection).toHaveLength(1);
		expect(short.settings.collection[0].count).toBe(3);
		expect(short.settings.collection).toEqual(padded.settings.collection);
	});

	it("importWantlistCsv and importDeckCsv do not abort on a short row either", async () => {
		scryfallKnows(["s1"]);
		const csv = "Name,Scryfall ID,Set Code\nBolt,s1,lea\nShort row,s-unknown";
		const w = plugin();
		await expect(w.importWantlistCsv(csv, progress(), "wA")).resolves.toMatchObject({ added: 2 });
		expect(w.settings.wantlist.map((c: Obj) => c.setCode)).toEqual(["lea", ""]);
		const d = plugin();
		await expect(d.importDeckCsv("d1", csv, progress())).resolves.toMatchObject({ added: 2 });
		expect(deckCards(d).map((c) => c.setCode)).toEqual(["lea", ""]);
	});

	it("a row whose set-code cell is present is unchanged: still lower-cased and trimmed", async () => {
		scryfallKnows([]);
		const p = plugin();
		await p.importCsv("Name,Scryfall ID,Set Code,Number\nBolt,s-unknown, LEA ,  161 ", progress(), "lA");
		expect(p.settings.collection[0]).toMatchObject({ setCode: "lea", collectorNumber: "161" });
	});
});

describe("CSV into a wantlist (importWantlistCsv)", () => {
	const header = "Quantity,Card Name,Set Code,Number,Finish,Language,Condition,Scryfall ID";

	it("throws like the collection import for an invalid file", async () => {
		const p = plugin();
		await expect(p.importWantlistCsv("", progress())).rejects.toThrow("Empty or invalid CSV file.");
		await expect(p.importWantlistCsv("Qty\n1", progress())).rejects.toThrow("Columns found: Qty");
	});

	it("imports into the given wantlist and ignores the language and condition columns", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		const r = await p.importWantlistCsv(`${header}\n3,Bolt,lea,161,etched,fr,LP,s1`, progress(), "wA");
		expect(r).toEqual({ added: 1, updated: 0, skipped: 0 });
		expect(p.settings.wantlist[0]).toMatchObject({ scryfallId: "s1", listId: "wA", count: 3, finish: "etched" });
		expect(p.settings.wantlist[0]).not.toHaveProperty("language");
		expect(p.settings.wantlist[0]).not.toHaveProperty("condition");
	});

	it("without a target, files each card in a wantlist named after its set", async () => {
		scryfallKnows({ s1: { set_name: "Alpha" } });
		const p = plugin();
		await p.importWantlistCsv(`${header}\n1,Bolt,lea,1,,,,s1`, progress());
		const created = p.settings.wantlists.find((w: Obj) => w.name === "Alpha")!;
		expect(p.settings.wantlist[0].listId).toBe(created.id);
	});

	it("adds the quantity to a wanted card with the same card, wantlist and finish", async () => {
		scryfallKnows(["s1"]);
		const p = plugin({ wantlist: [wantCard({ id: "w", scryfallId: "s1", listId: "wA", finish: "regular", count: 2 })] });
		const r = await p.importWantlistCsv(`${header}\n3,Bolt,,,,en,NM,s1`, progress(), "wA");
		expect(r).toEqual({ added: 0, updated: 1, skipped: 0 });
		expect(p.settings.wantlist[0].count).toBe(5);
		const q = plugin({ wantlist: [wantCard({ id: "w", scryfallId: "s1", listId: "wA", finish: "foiled", count: 2 })] });
		await q.importWantlistCsv(`${header}\n3,Bolt,,,regular,,,s1`, progress(), "wA");
		expect(q.settings.wantlist).toHaveLength(2);
	});

	it.each([
		["0", 1],
		["-1", 1],
		["x", 1],
		["4", 4],
	])("a quantity of %j is imported as %s", async (qty, stored) => {
		scryfallKnows(["s1"]);
		const p = plugin();
		await p.importWantlistCsv(`${header}\n${qty},Bolt,,,,,,s1`, progress(), "wA");
		expect(p.settings.wantlist[0].count).toBe(stored);
	});

	it("skips what Scryfall does not know", async () => {
		const p = plugin();
		const r = await p.importWantlistCsv(`${header}\n1,Not A Card,,,,,,`, progress(), "wA");
		expect(r).toEqual({ added: 0, updated: 0, skipped: 1 });
	});
});

describe("CSV into one deck (importDeckCsv)", () => {
	const header = "Quantity,Card Name,Set Code,Number,Finish,Language,Condition,Scryfall ID";

	it("throws for an unknown deck, an empty file and a file with no name column", async () => {
		const p = plugin();
		await expect(p.importDeckCsv("nope", `${header}\n1,Bolt,,,,,,s1`, progress())).rejects.toThrow("Deck not found.");
		await expect(p.importDeckCsv("d1", "", progress())).rejects.toThrow("Empty or invalid CSV file.");
		await expect(p.importDeckCsv("d1", "Qty\n1", progress())).rejects.toThrow("Columns found: Qty");
	});

	it("adds each row as a mainboard card with the file's finish, language, condition, grading and custom price", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		const r = await p.importDeckCsv("d1", "Quantity,Card Name,Finish,Language,Condition,Grading Company,Grade,Custom Price,Scryfall ID\n2,Bolt,foil,fr,LP,BGS,9,12,s1", progress());
		expect(r).toEqual({ added: 1, updated: 0, skipped: 0 });
		expect(deckCards(p)[0]).toMatchObject({ scryfallId: "s1", count: 2, finish: "foiled", language: "fr", condition: "LP", gradingCompany: "BGS", gradingGrade: 9, customPrice: "12", dateAdded: NOW });
		expect(deckCards(p)[0].category).toBeUndefined();
	});

	it("adds to an existing MAINBOARD row of the card without touching its finish, language or condition, and refreshes its price", async () => {
		scryfallKnows({ s1: { prices: { usd: "7.00" } } });
		const p = plugin({ decks: [{ id: "d1", name: "D", dateCreated: 1, cards: [deckCard({ scryfallId: "s1", count: 2, finish: "etched", language: "de", condition: "NM", priceUsd: "1.00" })] }] });
		const r = await p.importDeckCsv("d1", `${header}\n3,Bolt,,,foil,fr,LP,s1`, progress());
		expect(r).toEqual({ added: 0, updated: 1, skipped: 0 });
		expect(deckCards(p)).toHaveLength(1);
		expect(deckCards(p)[0]).toMatchObject({ count: 5, finish: "etched", language: "de", condition: "NM", priceUsd: "7.00", dateModified: NOW });
	});

	it("does not add to a sideboard row of the same card: that is another board", async () => {
		scryfallKnows(["s1"]);
		const p = plugin({ decks: [{ id: "d1", name: "D", dateCreated: 1, cards: [deckCard({ scryfallId: "s1", count: 2, category: "sideboard" })] }] });
		await p.importDeckCsv("d1", `${header}\n1,Bolt,,,,,,s1`, progress());
		expect(deckCards(p)).toHaveLength(2);
	});

	it("an unknown language or finish falls back to none / regular, and an unknown grading company or a non-numeric grade is ignored", async () => {
		scryfallKnows(["s1"]);
		const p = plugin();
		await p.importDeckCsv("d1", "Name,Finish,Language,Grading Company,Grade,Scryfall ID\nBolt,sparkly,Klingon,Acme,n/a,s1", progress());
		expect(deckCards(p)[0]).toMatchObject({ finish: "regular", language: "" });
		expect(deckCards(p)[0].gradingCompany).toBeUndefined();
		expect(deckCards(p)[0].gradingGrade).toBeUndefined();
	});

	it("reads such a file like the collection import does: words become codes, '-' is no custom price, an unknown condition is none", async () => {
		scryfallKnows(["s1", "s2"]);
		const p = plugin();
		const csv = "Quantity,Card Name,Foil/Etched,Custom Price,Scryfall Id,Language,Condition\n2,Bolt,foil,-,s1,French,Played\n1,Bolt,,-,s2,German,Heavily Played";
		await p.importDeckCsv("d1", csv, progress());
		expect(byScryfallId(deckCards(p), "s1")).toMatchObject({ count: 2, finish: "foiled", language: "fr", condition: "PL", customPrice: "" });
		expect(byScryfallId(deckCards(p), "s2")).toMatchObject({ language: "de", condition: "", customPrice: "" });
	});

	it("resolves a row with no Scryfall id by name and skips what Scryfall does not know", async () => {
		searchKnows({ bolt: "s1" });
		scryfallKnows(["s1"]);
		const p = plugin();
		const r = await p.importDeckCsv("d1", `${header}\n1,Bolt,lea,161,,,,\n1,Nothing,,,,,,`, progress());
		expect(r).toEqual({ added: 1, updated: 0, skipped: 1 });
	});

	it.each([
		["0", 1],
		["-9", 1],
		["many", 1],
		["3", 3],
	])("a quantity of %j is imported as %s", async (qty, stored) => {
		scryfallKnows(["s1"]);
		const p = plugin();
		await p.importDeckCsv("d1", `${header}\n${qty},Bolt,,,,,,s1`, progress());
		expect(deckCards(p)[0].count).toBe(stored);
	});
});

// What a file says about WHERE a card goes ("List Name" of other apps, "List" of this plugin's own export) and WHEN it was entered
// ("Creation Date" of other apps): read by the CSV importers, the list only when no target list was chosen.
describe("the lists and the dates a CSV file names", () => {
	const TODAY = Date.UTC(2026, 10, 24, 12, 0, 0);
	beforeEach(() => vi.setSystemTime(TODAY));
	const listsOf = (p: TestPlugin) => p.settings.lists.map((l: Obj) => l.name);
	const listNamed = (p: TestPlugin, name: string): Obj => p.settings.lists.find((l: Obj) => l.name === name)!;

	describe("list names (importCsv without a target list)", () => {
		const header = "Quantity,Card Name,Set Code,Number,Scryfall Id,List Name";

		it("creates one new list per List Name and files each card in its own, numbering a name that is already taken", async () => {
			scryfallKnows(["s1", "s2", "s3", "s4"]);
			const p = plugin();
			const csv = [
				header,
				"2,A,fem,1,s1,1994 - Fallen Empires",
				"1,B,fem,2,s2,1994 - Fallen Empires",
				"1,C,tmp,3,s3,1997 - Tempest",
				"1,D,lea,4,s4,Alpha",
			].join("\n");
			const r = await p.importCsv(csv, progress());
			expect(r).toEqual({ added: 4, updated: 0, skipped: 0, lists: 3 });
			expect(listsOf(p)).toEqual(["Alpha", "1994 - Fallen Empires", "1997 - Tempest", "Alpha (2)"]);
			expect(byScryfallId(p.settings.collection, "s1").listId).toBe(listNamed(p, "1994 - Fallen Empires").id);
			expect(byScryfallId(p.settings.collection, "s2").listId).toBe(listNamed(p, "1994 - Fallen Empires").id);
			expect(byScryfallId(p.settings.collection, "s3").listId).toBe(listNamed(p, "1997 - Tempest").id);
			expect(byScryfallId(p.settings.collection, "s4").listId).toBe(listNamed(p, "Alpha (2)").id);
		});

		// The real case: a list exported, then imported from "+ New list", had its copies doubled.
		it("never adds to a list that is already there, however many times a file is imported", async () => {
			scryfallKnows(["s1"]);
			const p = plugin();
			const csv = "Name,Scryfall ID,Count,List\nBolt,s1,2,Alpha";
			await p.importCsv(csv, progress(), "lA");
			const r = await p.importCsv(csv, progress());
			await p.importCsv(csv, progress());
			expect(r).toEqual({ added: 1, updated: 0, skipped: 0, lists: 1 });
			expect(listsOf(p)).toEqual(["Alpha", "Alpha (2)", "Alpha (3)"]);
			expect(p.settings.collection.map((c: Obj) => c.count)).toEqual([2, 2, 2]);
			expect(p.settings.collection.map((c: Obj) => c.listId)).toEqual(["lA", listNamed(p, "Alpha (2)").id, listNamed(p, "Alpha (3)").id]);
		});

		it("files every card in the one list asked for, whatever the file names, numbering its name when taken", async () => {
			scryfallKnows(["s1", "s2", "s3"]);
			const p = plugin();
			const csv = "Name,Scryfall ID,List\nA,s1,Mine\nB,s2,Elsewhere\nC,s3,";
			const r = await p.importCsv(csv, progress(), undefined, { name: "Burn" });
			expect(r).toEqual({ added: 3, updated: 0, skipped: 0, lists: 1 });
			expect(listsOf(p)).toEqual(["Alpha", "Burn"]);
			expect(p.settings.collection.map((c: Obj) => c.listId)).toEqual(Array(3).fill(listNamed(p, "Burn").id));
			await p.importCsv(csv, progress(), undefined, { name: "Alpha" });
			expect(listsOf(p)).toEqual(["Alpha", "Burn", "Alpha (2)"]);
			expect(p.settings.collection.filter((c: Obj) => c.listId === "lA")).toEqual([]);
		});

		it("links the list asked for to the chosen set, with its symbol as icon", async () => {
			scryfallKnows(["s1"]);
			const p = plugin();
			await p.importCsv("Name,Scryfall ID\nA,s1", progress(), undefined, { name: "Duskmourn", linkedSet: { code: "dsk", name: "Duskmourn", includeVariants: true } });
			expect(listNamed(p, "Duskmourn").linkedSet).toEqual({ code: "dsk", name: "Duskmourn", includeVariants: true });
			expect(listNamed(p, "Duskmourn").listIcon).toEqual({ kind: "set", value: "dsk" });
		});

		it("makes no list when no card of the file is found", async () => {
			scryfallKnows([]);
			const p = plugin();
			await p.importCsv("Name,Set Code\nNope,xxx", progress(), undefined, { name: "Burn" });
			expect(listsOf(p)).toEqual(["Alpha"]);
		});

		it("keeps apart two names of one file, even when numbering one gives the other", async () => {
			scryfallKnows(["s1", "s2", "s3"]);
			const p = plugin();
			const r = await p.importCsv("Name,Scryfall ID,List\nA,s1,Alpha\nB,s2,Alpha (2)\nC,s3,Alpha", progress());
			expect(r.lists).toBe(2);
			expect(listsOf(p)).toEqual(["Alpha", "Alpha (2)", "Alpha (2) (2)"]);
			expect(byScryfallId(p.settings.collection, "s1").listId).toBe(listNamed(p, "Alpha (2)").id);
			expect(byScryfallId(p.settings.collection, "s2").listId).toBe(listNamed(p, "Alpha (2) (2)").id);
			expect(byScryfallId(p.settings.collection, "s3").listId).toBe(listNamed(p, "Alpha (2)").id);
		});

		it("files a row with an empty List Name in a list named after its set, like a file with no list column", async () => {
			scryfallKnows({ s1: { set_name: "Tempest" }, s2: { set_name: "Tempest" } });
			const p = plugin();
			const r = await p.importCsv(`${header}\n1,A,tmp,1,s1,Mine\n1,B,tmp,2,s2,`, progress());
			expect(r.lists).toBe(2);
			expect(listsOf(p)).toEqual(["Alpha", "Mine", "Tempest"]);
			expect(byScryfallId(p.settings.collection, "s2").listId).toBe(listNamed(p, "Tempest").id);
		});

		it("reads the 'List' column of this plugin's own export the same way, and trims the name", async () => {
			scryfallKnows(["s1"]);
			const p = plugin();
			await p.importCsv("Name,Scryfall ID,List\nBolt,s1,  Mine  ", progress());
			expect(listsOf(p)).toEqual(["Alpha", "Mine"]);
			expect(p.settings.collection[0].listId).toBe(listNamed(p, "Mine").id);
		});

		it("leaves the Inbox alone too: a list the file calls 'Inbox' becomes an ordinary list beside it", async () => {
			scryfallKnows(["s1"]);
			const p = plugin({ lists: [{ id: "lA", name: "Alpha", dateCreated: 1 }, { id: "ib", name: "Inbox", isInbox: true, dateCreated: 1 }] });
			await p.importCsv("Name,Scryfall ID,List\nBolt,s1,Inbox", progress());
			expect(listsOf(p)).toEqual(["Alpha", "Inbox", "Inbox (2)"]);
			expect(listNamed(p, "Inbox (2)").isInbox).toBeUndefined();
			expect(p.settings.collection[0].listId).toBe(listNamed(p, "Inbox (2)").id);
		});

		it("with a target list, every card goes to it whatever the file says: no list is created and no list count is given", async () => {
			scryfallKnows(["s1", "s2"]);
			const p = plugin();
			const r = await p.importCsv(`${header}\n1,A,fem,1,s1,Somewhere\n1,B,fem,2,s2,Elsewhere`, progress(), "lA");
			expect(r).toEqual({ added: 2, updated: 0, skipped: 0 });
			expect(r).not.toHaveProperty("lists");
			expect(listsOf(p)).toEqual(["Alpha"]);
			expect(p.settings.collection.map((c: Obj) => c.listId)).toEqual(["lA", "lA"]);
		});

		it("merges a card that the file lists twice in one list, and counts that list once", async () => {
			scryfallKnows(["s1"]);
			const p = plugin();
			const r = await p.importCsv(`${header}\n1,A,fem,1,s1,Mine\n2,A,fem,1,s1,Mine`, progress());
			expect(r).toEqual({ added: 1, updated: 1, skipped: 0, lists: 1 });
			expect(p.settings.collection).toHaveLength(1);
			expect(p.settings.collection[0].count).toBe(3);
		});
	});

	describe("Creation Date becomes the date a card was added", () => {
		const local = (y: number, m: number, d: number, h = 0, mi = 0, sec = 0) => new Date(y, m - 1, d, h, mi, sec).getTime();

		it("is read for a new card of a collection list, in this device's time, while the card stays the newest write for the sync", async () => {
			scryfallKnows(["s1"]);
			const p = plugin();
			await p.importCsv("Name,Scryfall ID,Creation Date\nBolt,s1,2026-05-27T23:59:57", progress(), "lA");
			expect(p.settings.collection[0].dateAdded).toBe(local(2026, 5, 27, 23, 59, 57));
			expect(p.settings.collection[0].dateModified).toBe(TODAY);
		});

		it("also answers to a 'Date Added' column", async () => {
			scryfallKnows(["s1"]);
			const p = plugin();
			await p.importCsv("Name,Scryfall ID,Date Added\nBolt,s1,2026-05-27", progress(), "lA");
			expect(p.settings.collection[0].dateAdded).toBe(local(2026, 5, 27));
		});

		// The release is built in UTC, where the two readings of a day give the same instant: the zone is set here.
		it("keeps a day without a time on that day west of Greenwich", async () => {
			vi.stubEnv("TZ", "America/New_York");
			try {
				expect(new Date(2026, 4, 27).getTimezoneOffset()).toBe(240);
				scryfallKnows(["s1"]);
				const p = plugin();
				await p.importCsv("Name,Scryfall ID,Creation Date\nBolt,s1,2026-05-27", progress(), "lA");
				expect(new Date(p.settings.collection[0].dateAdded).getDate()).toBe(27);
			} finally {
				vi.unstubAllEnvs();
			}
		});

		it("uses the moment of the import when the cell is empty, is not a date, is from before Magic, and caps a future date at it", async () => {
			scryfallKnows(["s1", "s2", "s3", "s4", "s5"]);
			const p = plugin();
			await p.importCsv(
				"Name,Scryfall ID,Creation Date\nA,s1,\nB,s2,yesterday\nC,s3,1980-01-01\nD,s4,2099-01-01T00:00:00\nE,s5,05/06/2026",
				progress(),
				"lA"
			);
			expect(p.settings.collection.map((c: Obj) => c.dateAdded)).toEqual([TODAY, TODAY, TODAY, TODAY, TODAY]);
		});

		it("leaves the date added of a card that is already in the list as it was, and only adds the quantity", async () => {
			scryfallKnows(["s1"]);
			const p = plugin({ collection: [colCard({ id: "have", scryfallId: "s1", listId: "lA", finish: "regular", language: "", condition: "", count: 1, dateAdded: 111 })] });
			await p.importCsv("Name,Scryfall ID,Creation Date\nBolt,s1,2026-05-27T23:59:57", progress(), "lA");
			expect(p.settings.collection).toHaveLength(1);
			expect(p.settings.collection[0]).toMatchObject({ id: "have", count: 2, dateAdded: 111 });
		});

		it("is read by the deck and the wantlist importers too", async () => {
			scryfallKnows(["s1"]);
			const csv = "Name,Scryfall ID,Creation Date\nBolt,s1,2026-05-27T23:59:57";
			const p = plugin();
			await p.importDeckCsv("d1", csv, progress());
			await p.importWantlistCsv(csv, progress(), "wA");
			expect(deckCards(p)[0].dateAdded).toBe(local(2026, 5, 27, 23, 59, 57));
			expect(p.settings.wantlist[0].dateAdded).toBe(local(2026, 5, 27, 23, 59, 57));
			expect(deckCards(p)[0].dateModified).toBe(TODAY);
			expect(p.settings.wantlist[0].dateModified).toBe(TODAY);
		});
	});
});

describe("saved search filters", () => {
	it("saveSearchFilter stores a COPY of the chips, so the window changing its own list later changes nothing", () => {
		const p = plugin();
		const tokens = ["red", "rare"];
		const f = p.saveSearchFilter("Red rares", tokens, { order: "usd", dir: "desc" });
		tokens.push("mythic");
		expect(f).toMatchObject({ label: "Red rares", tokens: ["red", "rare"], sortOverride: { order: "usd", dir: "desc" } });
		expect(f.id).toBeTruthy();
		expect(p.settings.savedSearchFilters).toEqual([f]);
		expect(saves(p)).toBe(1);
		expect(p.saveSearchFilter("None", [], null).sortOverride).toBeNull();
	});

	it("deleteSearchFilter removes only that filter", () => {
		const p = plugin();
		const a = p.saveSearchFilter("A", ["x"], null);
		const b = p.saveSearchFilter("B", ["y"], null);
		p.deleteSearchFilter(a.id);
		expect(p.settings.savedSearchFilters).toEqual([b]);
		p.deleteSearchFilter("unknown");
		expect(p.settings.savedSearchFilters).toEqual([b]);
	});
});

// The CSV files of the plugin carry the grading: a row of the file only joins a row of the list graded the same way.
describe("a graded row of a CSV file", () => {
	it("stays graded when the list holds an ungraded copy of that card", async () => {
		scryfallKnows(["s1"]);
		const p = plugin({ collection: [colCard({ id: "r", scryfallId: "s1", listId: "lA" })] });
		await p.importCsv("Quantity,Name,ScryfallId,Finish,Language,Condition,GradingCompany,GradingGrade\n1,Bolt,s1,regular,en,NM,PSA,10", progress(), "lA");
		const graded = p.settings.collection.filter((c: Obj) => c.gradingCompany === "PSA");
		expect(graded.reduce((n: number, c: Obj) => n + c.count, 0)).toBe(1);
	});

	it("is not joined by a line of a decklist, which names a plain copy", async () => {
		searchKnows({ "lightning bolt": "s-bolt" });
		scryfallKnows(["s-bolt"]);
		const slab = colCard({ id: "g", scryfallId: "s-bolt", listId: "lA", language: "", condition: "", gradingGrade: 10 });
		const p = plugin({ collection: [slab] });
		await p.importDecklistToList("lA", "3 Lightning Bolt", progress());
		expect(p.settings.collection.map((c: Obj) => c.count)).toEqual([1, 3]);
	});
});

// One value that is no id, in a batch of 75, made Scryfall refuse them all, and it stayed in the data (until 2026-12-08).
describe("a Scryfall id column holding something else", () => {
	const csv = (id: string) => `Quantity,Name,ScryfallId\n1,Bolt,${id}`;

	it.each([
		["a list", (p: TestPlugin) => p.importCsv(csv("N/A"), progress(), "lA"), (p: TestPlugin): Obj[] => p.settings.collection],
		["a wantlist", (p: TestPlugin) => p.importWantlistCsv(csv("N/A"), progress(), "wA"), (p: TestPlugin): Obj[] => p.settings.wantlist],
		["a deck", (p: TestPlugin) => p.importDeckCsv("d1", csv("N/A"), progress()), deckCards],
	])("looks the card up by its name instead of keeping the value, for %s", async (_what, run, rows) => {
		searchKnows({ bolt: "s-bolt" });
		scryfallKnows(["s-bolt"]);
		const p = plugin();
		await run(p);
		expect(rows(p).map((c) => c.scryfallId)).toEqual(["s-bolt"]);
	});

	it("keeps a real id without searching, in lower case as Scryfall writes it", async () => {
		const id = "abcdef12-3456-789a-bcde-f0123456789a";
		scryfallKnows([id]);
		const p = plugin();
		await p.importCsv(csv(id.toUpperCase()), progress(), "lA");
		expect(p.settings.collection.map((c: Obj) => c.scryfallId)).toEqual([id]);
		expect(searchMock).not.toHaveBeenCalled();
	});
});

// A plain search for "Opt" answered with "Ornithopter", newest first, and the importers took the first answer (until
// 2026-12-12).
describe("the card a file names", () => {
	const header = "Quantity,Name";

	it.each([
		["a decklist into a deck", (p: TestPlugin) => p.importDecklistToDeck("d1", "1 Opt", progress())],
		["a decklist into a list", (p: TestPlugin) => p.importDecklistToList("lA", "1 Opt", progress())],
		["a decklist into a wantlist", (p: TestPlugin) => p.importDecklistToWantlist("wA", "1 Opt", progress())],
		["a CSV into a list", (p: TestPlugin) => p.importCsv(`${header}\n1,Opt`, progress(), "lA")],
		["a CSV into a wantlist", (p: TestPlugin) => p.importWantlistCsv(`${header}\n1,Opt`, progress(), "wA")],
		["a CSV into a deck", (p: TestPlugin) => p.importDeckCsv("d1", `${header}\n1,Opt`, progress())],
	])("is asked for by its exact name: %s", async (_what, run) => {
		await run(plugin());
		expect(searchMock.mock.calls.map((c) => c[0])).toEqual(['!"Opt"']);
	});

	it("drops the quotes of a name, which would end the search's own", async () => {
		await plugin().importDecklistToList("lA", '1 Kongming, "Sleeping Dragon"', progress());
		expect(searchMock.mock.calls[0][0]).toBe('!"Kongming, Sleeping Dragon"');
	});

	const answers = (cards: ScryfallCard[]) => searchMock.mockResolvedValue({ cards, hasMore: false, totalCards: cards.length });

	it("takes the card of that very name before a reversible printing of it", async () => {
		answers([scry("s-rev", { name: "Island // Island" }), scry("s-isl", { name: "Island" })]);
		scryfallKnows(["s-rev", "s-isl"]);
		const p = plugin();
		await p.importDecklistToList("lA", "1 island", progress());
		expect(p.settings.collection.map((c: Obj) => c.scryfallId)).toEqual(["s-isl"]);
	});

	it("takes Scryfall's answer when its name is not the one written (a front face, a flavor name)", async () => {
		answers([scry("s-z", { name: "Zilortha, Strength Incarnate" })]);
		scryfallKnows(["s-z"]);
		const p = plugin();
		await p.importDecklistToList("lA", "1 Godzilla, King of the Monsters", progress());
		expect(p.settings.collection.map((c: Obj) => c.scryfallId)).toEqual(["s-z"]);
	});

	// Scryfall answers newest first, and the newest can be of a set that is not out yet ("20 Forest" took one of April
	// 2027, on 2026-12-13, and had no price) or one that exists online only.
	it("takes the newest printing that can be held: not one still to come, not an online-only one", async () => {
		vi.setSystemTime(new Date(2026, 11, 13, 12));
		answers([
			scry("s-next", { name: "Island", released_at: "2027-04-09" }),
			scry("s-arena", { name: "Island", released_at: "2026-12-01", digital: true }),
			scry("s-isl", { name: "Island", released_at: "2026-11-13" }),
		]);
		scryfallKnows(["s-next", "s-arena", "s-isl"]);
		const p = plugin();
		await p.importDecklistToList("lA", "20 Island", progress());
		expect(p.settings.collection.map((c: Obj) => c.scryfallId)).toEqual(["s-isl"]);
	});
});

describe("the foil and etched marks of a decklist", () => {
	const names = { "lightning bolt": "s-bolt" };
	const text = "1 Lightning Bolt *F*\n2 Lightning Bolt\n4 Lightning Bolt *E*";
	const byFinish = (rows: Obj[]) => rows.map((c) => [c.finish, c.count]);

	it("go to a row of that finish in a list, beside the regular one", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt"]);
		const p = plugin({ collection: [colCard({ id: "foil", scryfallId: "s-bolt", listId: "lA", finish: "foiled", language: "", condition: "", count: 5 })] });
		const r = await p.importDecklistToList("lA", text, progress());
		expect(r).toMatchObject({ added: 2, updated: 1 });
		expect(byFinish(p.settings.collection)).toEqual([["foiled", 6], ["regular", 2], ["etched", 4]]);
	});

	it("do the same in a wantlist", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt"]);
		const p = plugin();
		await p.importDecklistToWantlist("wA", text, progress());
		expect(byFinish(p.settings.wantlist)).toEqual([["foiled", 1], ["regular", 2], ["etched", 4]]);
	});

	it("give a new deck card its finish; a deck keeps one row a card, so a card already there keeps its own", async () => {
		searchKnows(names);
		scryfallKnows(["s-bolt"]);
		const p = plugin();
		await p.importDecklistToDeck("d1", "1 Lightning Bolt *F*", progress());
		await p.importDecklistToDeck("d1", "2 Lightning Bolt", progress());
		expect(byFinish(deckCards(p))).toEqual([["foiled", 3]]);
	});
});
