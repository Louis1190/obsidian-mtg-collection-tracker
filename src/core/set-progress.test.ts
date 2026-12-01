import { describe, expect, it } from "vitest";
import { describeSetProgress, formatSetProgress, goalOfSlots, parseSetSizes, setHasVariants, setProgress, type SetSize } from "./set-progress";

const file = (sets: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ v: 1, asOf: "2026-11-25", sets, ...over });

describe("parseSetSizes", () => {
	it("reads the base size, total size and type of each set", () => {
		const parsed = parseSetSizes(file({ dsk: [286, 417, "expansion"], znc: [1, 142, "commander"] }));
		expect(parsed?.asOf).toBe("2026-11-25");
		expect(parsed?.sets.get("dsk")).toEqual({ base: 286, total: 417, type: "expansion" });
		expect(parsed?.sets.get("znc")).toEqual({ base: 1, total: 142, type: "commander" });
	});

	it("keeps a base of 0 and a base over the total, as the source gives them", () => {
		const parsed = parseSetSizes(file({ h2r: [0, 16, "masterpiece"], ddq: [80, 76, "duel_deck"] }));
		expect(parsed?.sets.get("h2r")?.base).toBe(0);
		expect(parsed?.sets.get("ddq")).toEqual({ base: 80, total: 76, type: "duel_deck" });
	});

	it("skips the entries that are not of that shape", () => {
		const parsed = parseSetSizes(
			file({ ok: [1, 2, "core"], a: [1, 2], b: "x", c: [-1, 2, "core"], d: [1, 0, "core"], e: [1.5, 2, "core"], f: [1, 999999, "core"], g: [1, 2, 3], h: ["1", 2, "core"] })
		);
		// "a" has no type, so it is skipped like the others.
		expect([...(parsed?.sets.keys() ?? [])]).toEqual(["ok"]);
	});

	it("refuses what is not our file", () => {
		// The two other versions and days carry a usable set, so that only the version or the day can refuse them.
		const usable = { dsk: [286, 417, "expansion"] };
		for (const bad of [null, 5, "x", [], {}, file(usable, { v: 2 }), file(usable, { asOf: "today" }), file({}), { v: 1, asOf: "2026-11-25" }, { v: 1, asOf: "2026-11-25", sets: [] }]) {
			expect(parseSetSizes(bad)).toBeNull();
		}
		const huge = Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`s${i}`, [1, 2, "core"]]));
		expect(parseSetSizes(file(huge))).toBeNull();
	});
});

const card = (collectorNumber: string, over: Partial<{ setCode: string; finish: string; count: number }> = {}) =>
	({ setCode: "dsk", collectorNumber, finish: "regular", count: 1, ...over }) as Parameters<typeof setProgress>[0][number];

const DSK: SetSize = { base: 286, total: 417, type: "expansion" };

describe("setProgress: a main set with more cards than its base", () => {
	it("counts the plain numbers up to the base size, out of the base size", () => {
		expect(setProgress([card("1"), card("286"), card("287"), card("400")], "dsk", DSK)).toEqual({ owned: 2, size: 286, wholeSet: false });
	});

	it("counts a card once, whatever its copies, finishes and languages", () => {
		const cards = [card("5", { count: 4 }), card("5", { finish: "foiled" }), card("5\u2605"), card("6", { finish: "etched" })];
		expect(setProgress(cards, "dsk", DSK)?.owned).toBe(2);
	});

	it("takes the star-numbered foil twin for its card", () => {
		expect(setProgress([card("12\u2605", { finish: "foiled" })], "dsk", DSK)).toEqual({ owned: 1, size: 286, wholeSet: false });
	});

	it("leaves out proxies, empty rows, other sets and the set's tokens", () => {
		const cards = [card("1", { finish: "proxy" }), card("2", { count: 0 }), card("3", { setCode: "dom" }), card("4", { setCode: "tdsk" }), card("7")];
		expect(setProgress(cards, "dsk", DSK)?.owned).toBe(1);
	});

	it("ignores the case of the card's set code, and numbers that are not of the base", () => {
		expect(setProgress([card("8", { setCode: "DSK" }), card("75s"), card("S1"), card("0"), card("287a")], "dsk", DSK)?.owned).toBe(1);
	});

	it("lets an a or b artwork stand for its number, once", () => {
		// Champions of Kamigawa prints number 160 only as "160a" and "160b": without this, a full set would stay one short.
		const chk: SetSize = { base: 306, total: 307, type: "expansion" };
		expect(setProgress([card("160a", { setCode: "chk" }), card("160b", { setCode: "chk" })], "chk", chk)).toEqual({ owned: 1, size: 306, wholeSet: false });
	});

	it("cannot say what the goal with the variants is before the card list is read", () => {
		expect(setProgress([card("1")], "dsk", DSK, { includeVariants: true })).toBeNull();
		// A set without a base is its whole self either way.
		const znc: SetSize = { base: 1, total: 142, type: "commander" };
		expect(setProgress([], "znc", znc, { includeVariants: true })).toEqual({ owned: 0, size: 142, wholeSet: true });
	});

	it("is 0 out of the base for a list with no card of the set", () => {
		expect(setProgress([card("3", { setCode: "dom" })], "dsk", DSK)).toEqual({ owned: 0, size: 286, wholeSet: false });
		expect(setProgress([], "dsk", DSK)).toEqual({ owned: 0, size: 286, wholeSet: false });
	});

	it("stays on the base for a list that only holds variants", () => {
		expect(setProgress([card("300"), card("301")], "dsk", DSK)).toEqual({ owned: 0, size: 286, wholeSet: false });
	});

	it("stays on the base for a list that only holds lettered or special cards", () => {
		expect(setProgress([card("12a"), card("S1")], "dsk", DSK)).toEqual({ owned: 1, size: 286, wholeSet: false });
		expect(setProgress([card("JUD-76"), card("12")], "dsk", DSK)).toEqual({ owned: 1, size: 286, wholeSet: false });
	});

	it("takes the whole set when the set is not numbered 1, 2, 3 (The List)", () => {
		const plst: SetSize = { base: 5075, total: 5659, type: "masters" };
		// The last three are real numbers of The List that carry letters.
		const cards = ["JUD-76", "M19-185j", "POR-57s", "TD0-A80"].map((n) => card(n, { setCode: "plst" }));
		expect(setProgress(cards, "plst", plst)).toEqual({ owned: 4, size: 5659, wholeSet: true });
	});
});

describe("setProgress: the whole set", () => {
	it("is the goal of an old set where every printing is in the base, each numbered artwork counting", () => {
		const fem: SetSize = { base: 187, total: 187, type: "expansion" };
		const cards = ["1a", "1b", "1c", "2"].map((n) => card(n, { setCode: "fem" }));
		expect(setProgress(cards, "fem", fem)).toEqual({ owned: 4, size: 187, wholeSet: true });
	});

	it("is the goal of a set outside the four main types, whose base size means nothing", () => {
		const znc: SetSize = { base: 1, total: 142, type: "commander" };
		expect(setProgress([card("1", { setCode: "znc" }), card("90", { setCode: "znc" })], "znc", znc)).toEqual({ owned: 2, size: 142, wholeSet: true });
	});

	it("takes the larger of the two sizes when the base is over the total", () => {
		const ddq: SetSize = { base: 80, total: 76, type: "duel_deck" };
		expect(setProgress([], "ddq", ddq)).toEqual({ owned: 0, size: 80, wholeSet: true });
	});

	it("is the goal of a main set whose base is unknown (0)", () => {
		expect(setProgress([card("1", { setCode: "zzz" })], "zzz", { base: 0, total: 16, type: "expansion" })).toEqual({ owned: 1, size: 16, wholeSet: true });
	});

	it("never says more than the size", () => {
		const cards = Array.from({ length: 5 }, (_, i) => card(String(i + 1), { setCode: "tiny" }));
		expect(setProgress(cards, "tiny", { base: 3, total: 3, type: "promo" })).toEqual({ owned: 3, size: 3, wholeSet: true });
	});
});

describe("goalOfSlots: the goal read from the set's card list", () => {
	const main = (base: number, total: number): SetSize => ({ base, total, type: "expansion" });

	it("is the plain numbers up to the base, and says there are variants past them", () => {
		expect(goalOfSlots(["1", "2", "3", "4", "5"], main(3, 5), false)).toEqual({ slots: ["1", "2", "3"], wholeSet: false, hasVariants: true });
	});

	it("is every slot when the variants are asked for", () => {
		expect(goalOfSlots(["1", "2", "3", "4", "5"], main(3, 5), true)).toEqual({ slots: ["1", "2", "3", "4", "5"], wholeSet: true, hasVariants: true });
	});

	it("counts the two artworks of a number that has no plain card, and not the lettered twin of one that has", () => {
		const slots = ["159", "160a", "160b", "161", "161s", "162"];
		expect(goalOfSlots(slots, main(161, 170), false).slots).toEqual(["159", "160a", "160b", "161"]);
	});

	it("leaves out what is past the base, numbered 0, or not a number", () => {
		expect(goalOfSlots(["0", "1", "2", "3a", "S1", "1701D"], main(2, 6), false).slots).toEqual(["1", "2"]);
	});

	it("is the numbers that exist when the source's base is over them (Fifth Edition: 449 cards for a base of 455)", () => {
		expect(goalOfSlots(["1", "2", "2s"], main(5, 6), false)).toEqual({ slots: ["1", "2"], wholeSet: false, hasVariants: true });
	});

	it("is the whole list, without a variants choice, when the base is the whole list", () => {
		expect(goalOfSlots(["1", "2", "3"], main(3, 5), false)).toEqual({ slots: ["1", "2", "3"], wholeSet: true, hasVariants: false });
		expect(goalOfSlots(["1", "2", "3"], main(3, 5), true)).toEqual({ slots: ["1", "2", "3"], wholeSet: true, hasVariants: false });
	});

	it("is the whole list for another type of set, an unsized one, a list numbered by source, or one with no number in the base", () => {
		const whole = (slots: string[], size: SetSize | undefined) => goalOfSlots(slots, size, false);
		expect(whole(["1", "2", "3"], { base: 1, total: 3, type: "commander" })).toEqual({ slots: ["1", "2", "3"], wholeSet: true, hasVariants: false });
		expect(whole(["1", "2"], undefined)).toEqual({ slots: ["1", "2"], wholeSet: true, hasVariants: false });
		expect(whole(["JUD-76", "10E-1"], main(5075, 5659)).wholeSet).toBe(true);
		expect(whole(["A1", "A2"], main(2, 3))).toEqual({ slots: ["A1", "A2"], wholeSet: true, hasVariants: false });
	});
});

describe("setProgress with the set's card list", () => {
	const outline = ["1", "2", "3", "4"];
	const size: SetSize = { base: 2, total: 9, type: "expansion" };

	it("counts the cards of the goal the list holds", () => {
		expect(setProgress([card("1"), card("4"), card("77")], "dsk", size, { outline })).toEqual({ owned: 1, size: 2, wholeSet: false });
		expect(setProgress([card("1"), card("4"), card("77")], "dsk", size, { outline, includeVariants: true })).toEqual({ owned: 2, size: 4, wholeSet: true });
	});

	it("works for a set that has no size at all (a token set)", () => {
		expect(setProgress([card("2")], "dsk", undefined, { outline })).toEqual({ owned: 1, size: 4, wholeSet: true });
	});

	it("falls back on the sizes when the card list is empty", () => {
		expect(setProgress([card("1")], "dsk", size, { outline: [] })).toEqual({ owned: 1, size: 2, wholeSet: false });
		expect(setProgress([card("1")], "dsk", undefined, { outline: [] })).toBeNull();
	});
});

describe("the words", () => {
	const dsk = { code: "dsk", name: "Duskmourn: House of Horror" };

	it("writes the count and says in full which goal it is", () => {
		expect(formatSetProgress({ owned: 187, size: 286, wholeSet: false })).toBe("Set\u00a0187/286");
		expect(describeSetProgress({ owned: 187, size: 286, wholeSet: false }, dsk)).toBe(
			"This list holds 187 of the 286 cards of the base set of Duskmourn: House of Horror (DSK). Any finish or language counts, proxies don't."
		);
		expect(describeSetProgress({ owned: 3, size: 142, wholeSet: true }, { code: "znc", name: "Zendikar Rising Commander" })).toContain(
			"142 cards of Zendikar Rising Commander (ZNC), the whole set."
		);
	});
});

describe("setHasVariants", () => {
	const sizes = {
		asOf: "2026-11-27",
		sets: new Map<string, SetSize>([
			["dsk", DSK],
			["flat", { base: 100, total: 100, type: "expansion" }],
			["znc", { base: 1, total: 142, type: "commander" }],
		]),
	};

	it("is true for a main set with cards past its base, false for a set whose whole self is the goal", () => {
		expect(setHasVariants(sizes, "DSK")).toBe(true);
		expect(setHasVariants(sizes, "flat")).toBe(false);
		expect(setHasVariants(sizes, "znc")).toBe(false);
	});

	it("cannot tell without the sizes, or for a set they do not have", () => {
		expect(setHasVariants(null, "dsk")).toBeUndefined();
		expect(setHasVariants(sizes, "tdsk")).toBeUndefined();
	});
});
