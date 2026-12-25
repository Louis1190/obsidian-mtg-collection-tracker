// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// The three CSV exports, read back by the three importers: each file names the exact printing (ScryfallId), so importing it
// again searches Scryfall for nothing, and the day each card was added (DateAdded). Only the functions that talk to Scryfall are replaced.
// The view modules extend and import Obsidian classes: the stand-ins only have to exist.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, Platform: {}, requestUrl: () => {} }));
// The card recognition embeds files only the build can read, and has nothing to do with a CSV file.
vi.mock("../card-recognition-entry", () => ({}));
vi.mock("../api/scryfall", async (importOriginal) => ({
	...(await importOriginal<typeof import("../api/scryfall")>()),
	searchScryfall: vi.fn(),
	fetchScryfallCollection: vi.fn(),
	sleep: vi.fn(async () => {}),
}));

import { fetchScryfallCollection, parseCsv, searchScryfall } from "../api/scryfall";
import type { ScryfallCard } from "../api/scryfall";
import type { CollectionCard, WantlistCard } from "../core/card-model";
import type { DeckCard } from "../core/data-model";
import { parseDecklistText } from "../core/decklist-import";
import { colCard, deckCard, makePlugin, scry, wantCard } from "../plugin/__tests__/plugin-harness";
import type { Obj, TestPlugin } from "../plugin/__tests__/plugin-harness";
import * as collectionMutations from "../plugin/collection-mutations";
import * as importExport from "../plugin/import-export";
import * as wantlistMutations from "../plugin/wantlist-mutations";
import type { MTGCollectionView } from "../view";
import { buildListCsvString, listGroupsToTxtLines, listTxtLines } from "./collection-render";
import { buildDeckCsvString, decksToTxtLines, deckTxtLines } from "./deck-render";
import { buildWantlistCsvString, wantlistGroupsToTxtLines, wantlistTxtLines } from "./wantlist-render";

const searchMock = vi.mocked(searchScryfall);
const fetchMock = vi.mocked(fetchScryfallCollection);

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const ID_C = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
	searchMock.mockReset();
	searchMock.mockResolvedValue({ cards: [], hasMore: false, totalCards: 0 });
	fetchMock.mockReset();
	fetchMock.mockImplementation(async (ids: string[]) => new Map<string, ScryfallCard>(ids.map((id) => [id, scry(id)])));
});

function plugin(settings: Obj = {}): TestPlugin {
	return makePlugin([importExport, collectionMutations, wantlistMutations], {
		lists: [{ id: "lA", name: "Alpha", dateCreated: 1 }],
		wantlists: [{ id: "wA", name: "Wanted", dateCreated: 1 }],
		decks: [{ id: "d1", name: "Deck", cards: [], dateCreated: 1 }],
		...settings,
	});
}
const view = (p: TestPlugin) => ({ plugin: p }) as unknown as MTGCollectionView;
const progress = () => {};

// Added long before the import, so that "as it was" cannot be mistaken for "now".
const ADDED_A = new Date(2024, 2, 9, 8, 5, 7).getTime();
const ADDED_B = new Date(2025, 10, 30, 23, 59, 59).getTime();

// The file's header and rows, as the importers see them.
const table = (csv: string) => {
	const [header, ...rows] = parseCsv(csv);
	return { header, ids: rows.map((r) => r[header.indexOf("ScryfallId")]) };
};
const identity = (rows: Obj[]) => rows.map((r) => [r.scryfallId, r.count]);

describe("a CSV export imported again", () => {
	it("a list: the file ends with the Scryfall id and the date, and the import searches nothing", async () => {
		const source = plugin();
		const cards = [
			colCard({ id: "c1", listId: "lA", scryfallId: ID_A, count: 3, dateAdded: ADDED_A }),
			colCard({ id: "c2", listId: "lA", scryfallId: ID_B, count: 1, dateAdded: ADDED_B }),
		];
		const csv = buildListCsvString.call(view(source), cards as unknown as CollectionCard[]);

		expect(table(csv).header.slice(-2)).toEqual(["ScryfallId", "DateAdded"]);
		expect(table(csv).ids).toEqual([ID_A, ID_B]);

		const target = plugin();
		const result = await target.importCsv(csv, progress, "lA");
		expect(result).toMatchObject({ added: 2, skipped: 0 });
		expect(searchMock).not.toHaveBeenCalled();
		expect(identity(target.settings.collection as unknown as Obj[])).toEqual([[ID_A, 3], [ID_B, 1]]);
		expect(target.settings.collection.map((c) => c.dateAdded)).toEqual([ADDED_A, ADDED_B]);
	});

	// What the column spares: the same file without it is searched row by row.
	it("the same list file without the Scryfall id is searched row by row", async () => {
		const source = plugin();
		const cards = [colCard({ id: "c1", listId: "lA", scryfallId: ID_A }), colCard({ id: "c2", listId: "lA", scryfallId: ID_B })];
		const csv = buildListCsvString.call(view(source), cards as unknown as CollectionCard[]).replace(/,[^,\n]*,[^,\n]*$/gm, "");

		await plugin().importCsv(csv, progress, "lA");
		expect(searchMock).toHaveBeenCalledTimes(2);
	});

	it("a deck: the file ends with the Scryfall id and the date, and the import searches nothing", async () => {
		const source = plugin();
		const entries = [
			{ card: deckCard({ scryfallId: ID_A, count: 2, dateAdded: ADDED_A }) as unknown as DeckCard, deckName: "Deck" },
			{ card: deckCard({ scryfallId: ID_B, count: 2, dateAdded: ADDED_B }) as unknown as DeckCard, deckName: "Deck" },
		];
		const csv = buildDeckCsvString.call(view(source), entries);

		expect(table(csv).header.slice(-2)).toEqual(["ScryfallId", "DateAdded"]);
		expect(table(csv).ids).toEqual([ID_A, ID_B]);

		const target = plugin();
		const result = await target.importDeckCsv("d1", csv, progress);
		expect(result).toMatchObject({ added: 2, skipped: 0 });
		expect(searchMock).not.toHaveBeenCalled();
		expect(identity(target.settings.decks[0].cards as unknown as Obj[])).toEqual([[ID_A, 2], [ID_B, 2]]);
		expect(target.settings.decks[0].cards.map((c) => c.dateAdded)).toEqual([ADDED_A, ADDED_B]);
	});

	it("a wantlist: the file ends with the Scryfall id and the date, and the import searches nothing", async () => {
		const source = plugin();
		const cards = [wantCard({ id: "w1", listId: "wA", scryfallId: ID_A, count: 4, dateAdded: ADDED_A })];
		const csv = buildWantlistCsvString.call(view(source), cards as unknown as WantlistCard[]);

		expect(table(csv).header.slice(-2)).toEqual(["ScryfallId", "DateAdded"]);
		expect(table(csv).ids).toEqual([ID_A]);

		const target = plugin();
		const result = await target.importWantlistCsv(csv, progress, "wA");
		expect(result).toMatchObject({ added: 1, skipped: 0 });
		expect(searchMock).not.toHaveBeenCalled();
		expect(identity(target.settings.wantlist as unknown as Obj[])).toEqual([[ID_A, 4]]);
		expect(target.settings.wantlist[0].dateAdded).toBe(ADDED_A);
	});

	describe("what a deck says of each card", () => {
		// The same printing twice on purpose: as the commander and beside it, then on two boards.
		const rows = [
			deckCard({ scryfallId: ID_A, count: 1, deckFunctionOverride: "Commander" }),
			deckCard({ scryfallId: ID_A, count: 2 }),
			deckCard({ scryfallId: ID_B, count: 3, deckFunctionOverride: "Ramp" }),
			deckCard({ scryfallId: ID_B, count: 1, category: "sideboard" }),
			deckCard({ scryfallId: ID_C, count: 2, category: "maybeboard", owned: false }),
		] as unknown as DeckCard[];
		const exported = () => buildDeckCsvString.call(view(plugin()), rows.map((card) => ({ card, deckName: "Deck" })));
		const shape = (p: TestPlugin) => p.settings.decks[0].cards.map((c) => [c.scryfallId, c.count, c.category, c.deckFunctionOverride, c.owned]);
		const expected = (times: number) => [
			[ID_A, 1 * times, undefined, "Commander", undefined],
			[ID_A, 2 * times, undefined, undefined, undefined],
			[ID_B, 3 * times, undefined, "Ramp", undefined],
			[ID_B, 1 * times, "sideboard", undefined, undefined],
			[ID_C, 2 * times, "maybeboard", undefined, false],
		];

		it("board, function (the commander included) and owned come back in an empty deck", async () => {
			const target = plugin();
			expect(await target.importDeckCsv("d1", exported(), progress)).toMatchObject({ added: 5, updated: 0 });
			expect(shape(target)).toEqual(expected(1));
		});

		it("imported twice, each row finds its own again: the counts double and no row appears", async () => {
			const target = plugin();
			await target.importDeckCsv("d1", exported(), progress);
			expect(await target.importDeckCsv("d1", exported(), progress)).toMatchObject({ added: 0, updated: 5 });
			expect(shape(target)).toEqual(expected(2));
		});

		it("a row already in the deck keeps its own function and owned mark", async () => {
			const target = plugin({ decks: [{ id: "d1", name: "Deck", dateCreated: 1, cards: [deckCard({ scryfallId: ID_B, count: 1, owned: false })] }] });
			await target.importDeckCsv("d1", exported(), progress);
			expect(shape(target)[0]).toEqual([ID_B, 4, undefined, undefined, false]);
		});

		// A file written before these columns, or by another tool: as before them.
		it("a file without the columns adds mainboard cards and still finds the commander's row", async () => {
			const target = plugin({ decks: [{ id: "d1", name: "Deck", dateCreated: 1, cards: [deckCard({ scryfallId: ID_A, count: 1, deckFunctionOverride: "Commander" })] }] });
			await target.importDeckCsv("d1", `Name,Count,ScryfallId\nA,1,${ID_A}\nB,2,${ID_B}`, progress);
			expect(shape(target)).toEqual([
				[ID_A, 2, undefined, "Commander", undefined],
				[ID_B, 2, undefined, undefined, undefined],
			]);
		});
	});

});

// A card can hold text the plugin did not write: a cell of somebody else's file kept as it was for a card Scryfall did
// not answer for, or a restored backup. Every text column of the three exports is written as text, never as a formula,
// and never breaks into more columns.
// The TXT files hold names and counts only: what matters is that every line is read back as the card it was written for.
describe("a TXT export read back", () => {
	const cards = [
		{ name: "Sol Ring", count: 3 },
		{ name: "Delver of Secrets // Insectile Aberration", count: 1 },
	];
	const rows = cards.map((c, i) => ({ ...c, id: `c${i}`, listId: "x", scryfallId: ID_A }));
	const group = [{ name: "Commander", cards: rows }, { name: "Alpha", cards: rows.slice(0, 1) }];
	const decks = group.map((g, i) => ({ id: `d${i}`, name: g.name, cards: g.cards, dateCreated: 1 }));
	const source = () => view(plugin({ collection: rows, wantlist: rows, decks: [{ ...decks[0], id: "x" }] }));
	type Txt = (this: MTGCollectionView, arg: never) => string;

	it.each<[string, Txt, unknown, number]>([
		["a list", listTxtLines as Txt, "x", 1],
		["a wantlist", wantlistTxtLines as Txt, "x", 1],
		["a deck", deckTxtLines as Txt, "x", 1],
		["several lists", listGroupsToTxtLines as Txt, group, 2],
		["several wantlists", wantlistGroupsToTxtLines as Txt, group, 2],
		["several decks", decksToTxtLines as Txt, decks, 2],
	])("of %s", (_what, write, arg, files) => {
		const { lines, unparsedLines } = parseDecklistText(write.call(source(), arg as never));
		const expected = [...cards, ...(files === 2 ? cards.slice(0, 1) : [])];
		expect(unparsedLines).toEqual([]);
		expect(lines.map((l) => [l.name, l.quantity, l.isCommander])).toEqual(expected.map((c) => [c.name, c.count, false]));
	});
});

describe("what a spreadsheet gets", () => {
	const POISON = '=1+1,"x"';
	// Every text field of a stored card poisoned; the numbers (count, dates) stay numbers.
	const poisoned = (card: Obj): Obj => ({
		...Object.fromEntries(Object.entries(card).map(([key, value]) => [key, typeof value === "string" ? POISON : value])),
		finish: POISON,
		language: POISON,
		condition: POISON,
		priceUsd: POISON,
		gradingCompany: POISON,
		gradingLabel: POISON,
		customPrice: POISON,
		category: POISON,
		deckFunctionOverride: POISON,
		listId: "x",
	});
	const owners = { lists: [{ id: "x", name: POISON }], wantlists: [{ id: "x", name: POISON }] };
	const check = (csv: string, textColumns: number) => {
		const [header, row, ...rest] = parseCsv(csv);
		expect(rest).toEqual([]);
		expect(row).toHaveLength(header.length);
		expect(row.filter((cell) => cell.startsWith("="))).toEqual([]);
		expect(row.filter((cell) => cell === `'${POISON}`)).toHaveLength(textColumns);
	};

	it("from a list", () => {
		check(buildListCsvString.call(view(plugin(owners)), [poisoned(colCard()) as unknown as CollectionCard]), 14);
	});

	it("from a deck", () => {
		check(buildDeckCsvString.call(view(plugin()), [{ card: poisoned(deckCard()) as unknown as DeckCard, deckName: POISON }]), 16);
	});

	it("from a wantlist", () => {
		check(buildWantlistCsvString.call(view(plugin(owners)), [poisoned(wantCard()) as unknown as WantlistCard]), 9);
	});

	// Rows stored by old versions can lack a field altogether: an empty cell, not an export that fails.
	it("from a card that lacks fields: empty cells", () => {
		const bare = (card: Obj): Obj => {
			const { setCode: _a, collectorNumber: _b, rarity: _c, finish: _d, language: _e, condition: _f, scryfallId: _g, dateAdded: _h, ...rest } = card;
			return rest;
		};
		const list = buildListCsvString.call(view(plugin()), [bare(colCard({ listId: "lA" })) as unknown as CollectionCard]);
		const wanted = buildWantlistCsvString.call(view(plugin()), [bare(wantCard({ listId: "wA" })) as unknown as WantlistCard]);
		const deck = buildDeckCsvString.call(view(plugin()), [{ card: bare(deckCard()) as unknown as DeckCard, deckName: "Deck" }]);
		for (const csv of [list, wanted, deck]) {
			const [header, row] = parseCsv(csv);
			const names = ["SetCode", "CollectorNumber", "Rarity", "ScryfallId", "DateAdded"];
			expect(names.map((name) => row[header.indexOf(name)])).toEqual(["", "", "", "", ""]);
		}
	});
});
