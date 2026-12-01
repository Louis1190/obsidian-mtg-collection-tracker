import { describe, expect, it } from "vitest";
import type { ScryfallSetSummary } from "../api/scryfall";
import { MIN_CARDS_FOR_CONFIDENT_SUGGESTION, searchSets, suggestSetForCards, suggestSetsForLists } from "./set-link";

const set = (code: string, name: string, set_type: string, released_at: string, parent_set_code?: string): ScryfallSetSummary => ({
	code,
	name,
	set_type,
	released_at,
	parent_set_code,
	digital: false,
});

const SETS = [
	set("dsk", "Duskmourn: House of Horror", "expansion", "2024-09-27"),
	set("tdsk", "Duskmourn: House of Horror Tokens", "token", "2024-09-27", "dsk"),
	set("pdsk", "Duskmourn: House of Horror Promos", "promo", "2024-09-27", "dsk"),
	set("dsc", "Duskmourn: House of Horror Commander", "commander", "2024-09-27", "dsk"),
	set("tdsc", "Duskmourn Commander Tokens", "token", "2024-09-27", "dsc"),
	set("dom", "Dominaria", "expansion", "2018-04-27"),
	set("dmu", "Dominaria United", "expansion", "2022-09-09"),
	set("usg", "Urza's Saga", "expansion", "1998-10-12"),
	set("lci", "The Lost Caverns of Ixalan", "expansion", "2023-11-17"),
	set("fut", "Far Future", "expansion", "2030-01-01"),
	set("sld", "Secret Lair Drop", "box", "2019-12-02"),
];

const cards = (...rows: [string, number][]) => rows.map(([setCode, count]) => ({ setCode, count }));

describe("suggestSetForCards", () => {
	it("suggests the only set of a list", () => {
		expect(suggestSetForCards(cards(["dsk", 1], ["dsk", 4]), SETS)).toEqual({
			set: { code: "dsk", name: "Duskmourn: House of Horror" },
			inSet: 5,
			total: 5,
			confident: true,
		});
	});

	it("accepts the sets attached to it, down to a Commander deck's tokens", () => {
		const result = suggestSetForCards(cards(["dsk", 10], ["tdsk", 2], ["pdsk", 1], ["tdsc", 1]), SETS);
		expect(result?.set.code).toBe("dsk");
		expect(result).toMatchObject({ inSet: 10, total: 14 });
	});

	it("suggests an attached set when the list holds that set alone", () => {
		expect(suggestSetForCards(cards(["tdsk", 6]), SETS)?.set.code).toBe("tdsk");
		expect(suggestSetForCards(cards(["dsc", 20], ["tdsc", 3]), SETS)?.set.code).toBe("dsc");
	});

	it("never takes an attached set for its parent", () => {
		// Most cards are tokens: the parent covers the list but holds less than half of it.
		expect(suggestSetForCards(cards(["tdsk", 8], ["dsk", 2]), SETS)).toBeNull();
	});

	it("wants at least half of the copies in the set itself", () => {
		expect(suggestSetForCards(cards(["dsk", 5], ["tdsk", 5]), SETS)?.set.code).toBe("dsk");
		expect(suggestSetForCards(cards(["dsk", 4], ["tdsk", 5]), SETS)).toBeNull();
	});

	it("counts copies, not rows", () => {
		expect(suggestSetForCards(cards(["dsk", 20], ["tdsk", 1], ["tdsk", 1], ["pdsk", 1]), SETS)?.set.code).toBe("dsk");
	});

	it("gives up on a single card from an unrelated set", () => {
		expect(suggestSetForCards(cards(["dsk", 80], ["dom", 1]), SETS)).toBeNull();
	});

	it("gives up on a set Scryfall's list does not know, and on a card with no set", () => {
		expect(suggestSetForCards(cards(["xxx", 9]), SETS)).toBeNull();
		expect(suggestSetForCards(cards(["dsk", 9], ["", 1]), SETS)).toBeNull();
		expect(suggestSetForCards(cards(["dsk", 9]), [])).toBeNull();
	});

	it("still suggests for a small list, without being sure of it", () => {
		expect(suggestSetForCards(cards(["dsk", 1]), SETS)).toMatchObject({ confident: false, total: 1 });
		expect(suggestSetForCards(cards(["dsk", MIN_CARDS_FOR_CONFIDENT_SUGGESTION - 1]), SETS)?.confident).toBe(false);
		expect(suggestSetForCards(cards(["dsk", MIN_CARDS_FOR_CONFIDENT_SUGGESTION]), SETS)?.confident).toBe(true);
	});

	it("says nothing about an empty list", () => {
		expect(suggestSetForCards([], SETS)).toBeNull();
	});

	it("ignores the letter case of a stored set code", () => {
		expect(suggestSetForCards(cards(["DSK", 3]), SETS)?.set.code).toBe("dsk");
	});

	it("does not hang on parents that point at each other", () => {
		const loop = [set("aaa", "A", "expansion", "2000-01-01", "bbb"), set("bbb", "B", "token", "2000-01-01", "aaa")];
		expect(suggestSetForCards(cards(["aaa", 9], ["zzz", 1]), loop)).toBeNull();
	});
});

describe("suggestSetsForLists", () => {
	const lists = [
		{ id: "inbox", name: "Inbox", isInbox: true },
		{ id: "z", name: "Zombies" },
		{ id: "a", name: "Alpha binder" },
		{ id: "m", name: "Mixed" },
		{ id: "done", name: "Already linked", linkedSet: { code: "dom", name: "Dominaria" } },
		{ id: "empty", name: "Empty" },
	];
	const row = (listId: string, setCode: string, count: number) => ({ listId, setCode, count });
	const collection = [
		row("inbox", "dsk", 9),
		row("z", "dsk", 4),
		row("a", "dom", 1),
		row("z", "tdsk", 1),
		row("m", "dsk", 5),
		row("m", "dom", 5),
		row("done", "dsk", 7),
	];

	it("lists the unlinked lists about one set, by name, with each list's own cards", () => {
		const result = suggestSetsForLists(lists, collection, SETS);
		expect(result.map((r) => r.listId)).toEqual(["a", "z"]);
		expect(result[0]).toMatchObject({ listName: "Alpha binder", set: { code: "dom" }, total: 1, confident: false });
		expect(result[1]).toMatchObject({ listName: "Zombies", set: { code: "dsk" }, inSet: 4, total: 5, confident: true });
	});
});

describe("searchSets", () => {
	const codes = (q: string, limit = 20) => searchSets(SETS, q, limit).map((s) => s.code);

	it("offers the newest main sets when nothing is typed", () => {
		expect(codes("", 4)).toEqual(["fut", "dsk", "dsc", "lci"]);
		expect(codes("   ")).not.toContain("tdsk");
		expect(codes("")).not.toContain("sld");
	});

	it("puts an exact code first", () => {
		expect(codes("dom")[0]).toBe("dom");
		expect(codes("TDSK")).toEqual(["tdsk"]);
	});

	it("puts main sets before attached ones", () => {
		expect(codes("duskmourn").slice(0, 2).sort()).toEqual(["dsc", "dsk"]);
		expect(codes("duskmourn")).toHaveLength(5);
	});

	it("puts a name that starts with the text before one that only holds it", () => {
		expect(codes("dominaria")).toEqual(["dmu", "dom"]);
		expect(codes("saga")).toEqual(["usg"]);
	});

	it("finds words in any order and without apostrophes or punctuation", () => {
		expect(codes("commander duskmourn")).toEqual(["dsc", "tdsc"]);
		expect(codes("urzas saga")).toEqual(["usg"]);
		expect(codes("urza's")).toEqual(["usg"]);
		expect(codes("duskmourn: house")[0]).toMatch(/^ds[kc]$/);
	});

	it("finds a set by the beginning of its code", () => {
		expect(codes("lc")).toEqual(["lci"]);
	});

	it("keeps to the limit and answers nothing for an unknown text", () => {
		expect(codes("duskmourn", 2)).toHaveLength(2);
		expect(codes("qwertyuiop")).toEqual([]);
	});
});
