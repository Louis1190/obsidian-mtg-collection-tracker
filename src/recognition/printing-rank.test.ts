import { describe, expect, it } from "vitest";
import type { PrintedInfo } from "./printed";
import { matchPrinting, rankPrintings, preferenceRank } from "./printing-rank";

const p = (id: string, set: string, collector_number: string) => ({ id, set, collector_number });
// The three printings of Masked Meower, newest first, as Scryfall gives them (the plugin proposed the first, the card is the second)
const MEOWER = [p("msc807", "msc", "807"), p("spm82", "spm", "82"), p("om1-96", "om1", "96")];
const read = (number: string | null, set: string | null, lang: string | null = "fr"): PrintedInfo => ({ number, set, lang, rarity: null });

describe("matchPrinting", () => {
	it("tells exact, number only, a slip away, set only and nothing apart", () => {
		expect(matchPrinting(MEOWER[1], read("82", "spm"))).toBe("exact");
		expect(matchPrinting(MEOWER[1], read("82", "xyz"))).toBe("number");
		expect(matchPrinting(MEOWER[1], read("82", null))).toBe("number");
		expect(matchPrinting(MEOWER[1], read("83", "spm"))).toBe("close");
		expect(matchPrinting(MEOWER[1], read("83", "xyz"))).toBe("none");
		expect(matchPrinting(MEOWER[1], read(null, "spm"))).toBe("set");
		expect(matchPrinting(MEOWER[0], read("82", "spm"))).toBe("none");
		expect(matchPrinting(MEOWER[1], null)).toBe("none");
	});
	it("takes a set code with its first or last letter lost for the set", () => {
		expect(matchPrinting(MEOWER[1], read("82", "pm"))).toBe("exact");
		expect(matchPrinting(MEOWER[1], read("82", "sp"))).toBe("exact");
		expect(matchPrinting(MEOWER[1], read("82", "p"))).toBe("number"); // one letter is not enough to say anything
	});
	it("compares collector numbers by their digits: leading zeros, a suffix letter or a star do not matter", () => {
		expect(matchPrinting(p("a", "spm", "0082"), read("82", "spm"))).toBe("exact");
		expect(matchPrinting(p("a", "spm", "82a"), read("82", "spm"))).toBe("exact");
		expect(matchPrinting(p("a", "spm", "★82"), read("82", "spm"))).toBe("exact");
	});
	it("calls a number one slip away close only when the set agrees, and never two slips", () => {
		expect(matchPrinting(p("a", "spm", "88"), read("86", "spm"))).toBe("close");
		expect(matchPrinting(p("a", "spm", "88"), read("8", "spm"))).toBe("close"); // a digit lost
		expect(matchPrinting(p("a", "spm", "88"), read("188", "spm"))).toBe("close"); // a digit added
		expect(matchPrinting(p("a", "spm", "88"), read("66", "spm"))).toBe("set");
		expect(matchPrinting(p("a", "spm", "88"), read("86", null))).toBe("none");
	});
});

describe("rankPrintings", () => {
	it("puts the printing the card carries first, the others after it in Scryfall's order", () => {
		const { ordered, best } = rankPrintings(MEOWER, () => 0, read("82", "spm"));
		expect(ordered.map((x) => x.id)).toEqual(["spm82", "msc807", "om1-96"]);
		expect(best).toBe("exact");
	});
	it("leaves the order alone when nothing was read, and says so", () => {
		const { ordered, best } = rankPrintings(MEOWER, () => 0, null);
		expect(ordered.map((x) => x.id)).toEqual(["msc807", "spm82", "om1-96"]);
		expect(best).toBe("none");
		expect(rankPrintings([], () => 0, read("1", "x")).best).toBe("none");
	});
	it("puts an exact match first even when it belongs to a name the title ranked second", () => {
		const unstable = [p("msc789", "msc", "789"), p("spm47", "spm", "47")];
		const experiment = [p("om1-1", "om1", "1")];
		const all = [...experiment, ...unstable];
		const idx = (x: { id: string }) => (x.id === "om1-1" ? 0 : 1);
		const { ordered } = rankPrintings(all, idx, read("47", "spm"));
		expect(ordered.map((x) => x.id)).toEqual(["spm47", "om1-1", "msc789"]);
	});
	it("keeps the title's order of names for weaker agreements, so a number alone does not reorder the cards", () => {
		const first = [p("a1", "aaa", "10"), p("a2", "aaa", "11")];
		const second = [p("b1", "bbb", "47")];
		const idx = (x: { id: string }) => (x.id.startsWith("a") ? 0 : 1);
		// "47" matches the second name's printing by number only (the set read does not match): the first name still leads
		const { ordered, best } = rankPrintings([...first, ...second], idx, read("47", "zzz"));
		expect(ordered.map((x) => x.id)).toEqual(["a1", "a2", "b1"]);
		expect(best).toBe("none");
	});
	it("inside one name ranks number only, then a slip away, then the set, then the rest", () => {
		const prints = [p("none", "x1", "5"), p("set", "spm", "5"), p("close", "spm", "89"), p("number", "x2", "88"), p("exact", "spm", "88")];
		const { ordered } = rankPrintings(prints, () => 0, read("88", "spm"));
		expect(ordered.map((x) => x.id)).toEqual(["exact", "number", "close", "set", "none"]);
	});
	it("does not lose or repeat a printing", () => {
		const { ordered } = rankPrintings(MEOWER, (x) => (x.id === "spm82" ? 2 : 0), read("96", null));
		expect([...ordered.map((x) => x.id)].sort()).toEqual(["msc807", "om1-96", "spm82"]);
	});
	it("among exact matches puts the plainest first: the set as read and the number as read, before a promo set or a suffixed number", () => {
		const prints = [p("promo", "pspm", "46s"), p("promo-set", "pspm", "46"), p("suffix", "spm", "46s"), p("plain", "spm", "46")];
		const { ordered } = rankPrintings(prints, () => 0, read("46", "spm"));
		expect(ordered.map((x) => x.id)).toEqual(["plain", "promo-set", "suffix", "promo"]);
	});
	it("does not let looseness reorder printings that are not exact matches", () => {
		const prints = [p("a", "x1", "5"), p("b", "x2", "6")];
		expect(rankPrintings(prints, () => 0, read("99", "zzz")).ordered.map((x) => x.id)).toEqual(["a", "b"]);
	});
});

describe("rankPrintings with the sets the search asks for", () => {
	const LANDS = [p("new", "aaa", "1"), p("mine", "dsk", "2"), p("old", "bbb", "3")];
	const dsk = new Set(["dsk"]);
	const ids = (r: { ordered: { id: string }[] }) => r.ordered.map((x) => x.id);

	it("puts their printing first among those nothing else tells apart, keeps the others' order, and says it chose", () => {
		const r = rankPrintings(LANDS, () => 0, null, dsk);
		expect(ids(r)).toEqual(["mine", "new", "old"]);
		expect(r.preferenceChose).toBe(true);
		expect(preferenceRank("DSK", dsk)).toBe(0); // whatever case a set code comes in
		expect(preferenceRank("dsk2", dsk)).toBe(1);
	});

	it("changes nothing without a set asked for, or when none of them has the card", () => {
		for (const preferred of [undefined, new Set<string>(), new Set(["zzz"])]) {
			const r = rankPrintings(LANDS, () => 0, null, preferred);
			expect(ids(r)).toEqual(["new", "mine", "old"]);
			expect(r.preferenceChose).toBe(false);
		}
	});

	it("did not choose when every printing it could have chosen between is of those sets", () => {
		const r = rankPrintings([p("a", "dsk", "1"), p("b", "dsk", "2")], () => 0, null, dsk);
		expect(r.preferenceChose).toBe(false);
		// two sets asked for: either may lead, and nothing else is passed over
		expect(rankPrintings([p("a", "dsk", "1"), p("b", "ulg", "2")], () => 0, null, new Set(["dsk", "ulg"])).preferenceChose).toBe(false);
	});

	it("never comes before what was read on the card: an exact match, a number, a set code", () => {
		const exact = rankPrintings(LANDS, () => 0, read("3", "bbb"), dsk);
		expect(ids(exact)[0]).toBe("old");
		expect(exact.preferenceChose).toBe(false);
		const number = rankPrintings(LANDS, () => 0, read("3", null), dsk);
		expect(ids(number)).toEqual(["old", "mine", "new"]);
		expect(number.preferenceChose).toBe(false);
		const setOnly = rankPrintings(LANDS, () => 0, read(null, "bbb"), dsk);
		expect(ids(setOnly)).toEqual(["old", "mine", "new"]);
		expect(setOnly.preferenceChose).toBe(false);
	});

	it("settles a tie between printings the read number matches alike", () => {
		const r = rankPrintings([p("other", "aaa", "7"), p("mine", "dsk", "7")], () => 0, read("7", null), dsk);
		expect(ids(r)).toEqual(["mine", "other"]);
		expect(r.preferenceChose).toBe(true);
	});

	it("does not beat the plainer of two exact matches (a promo's set code read short)", () => {
		const r = rankPrintings([p("plain", "spm", "46"), p("promo", "pspm", "46")], () => 0, read("46", "spm"), new Set(["pspm"]));
		expect(ids(r)).toEqual(["plain", "promo"]);
		expect(r.preferenceChose).toBe(false);
	});

	it("did not choose when what was read already put its printing ahead of the others", () => {
		// the plainer of two exact matches is the preferred one: the looser one was never a candidate to choose from
		expect(rankPrintings([p("plain", "spm", "46"), p("promo", "pspm", "46")], () => 0, read("46", "spm"), new Set(["spm"])).preferenceChose).toBe(false);
		// the number read is what put the preferred one first: it matches, the other does not
		expect(rankPrintings([p("other", "aaa", "1"), p("mine", "dsk", "7")], () => 0, read("7", null), dsk).preferenceChose).toBe(false);
		// nor is a printing of the next proposed name
		expect(rankPrintings([p("first-name-mine", "dsk", "1"), p("second-name", "aaa", "2")], (x) => (x.id === "first-name-mine" ? 0 : 1), null, dsk).preferenceChose).toBe(false);
	});

	it("never lifts one proposed name over another", () => {
		const r = rankPrintings([p("first-name", "aaa", "1"), p("second-name-mine", "dsk", "2")], (x) => (x.id === "first-name" ? 0 : 1), null, dsk);
		expect(ids(r)).toEqual(["first-name", "second-name-mine"]);
		expect(r.preferenceChose).toBe(false);
	});
});
