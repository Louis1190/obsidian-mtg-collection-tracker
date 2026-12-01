import { describe, expect, it } from "vitest";
import type { ScryfallCard } from "../../api/scryfall";
import type { Match } from "./database";
import { buildFingerprintCards, carriesFoundPicture, cornerCouldTell, preferenceChooses, SET_CODE_PRINTED_SINCE, CORNER_CHECK_SCORE, isNoMatch, MAX_FINGERPRINT_TILES, NEAR_TIE, NO_MATCH_SCORE, WEAK_SCORE, worthLookingUp } from "./tiles";

const match = (id: string, score: number): Match => ({ row: 0, id, score });
const card = (id: string, illustration: string | undefined): ScryfallCard => ({ id, name: "N", set: "s", collector_number: id, illustration_id: illustration }) as unknown as ScryfallCard;
const ids = (t: { cards: ScryfallCard[] } | null) => t?.cards.map((c) => c.id);

describe("isNoMatch / worthLookingUp", () => {
	it("is no match for nothing and for a best score above the bound", () => {
		expect(isNoMatch([])).toBe(true);
		expect(isNoMatch([match("a", NO_MATCH_SCORE + 0.1)])).toBe(true);
		expect(isNoMatch([match("a", NO_MATCH_SCORE - 0.1)])).toBe(false);
	});
	it("looks up the best always and the others only when within a near tie of it", () => {
		const m = [match("a", -14), match("b", -14 + NEAR_TIE), match("c", -14 + NEAR_TIE + 0.01)];
		expect(worthLookingUp(m).map((x) => x.id)).toEqual(["a", "b"]);
		expect(worthLookingUp([])).toEqual([]);
	});
});

describe("buildFingerprintCards", () => {
	it("shows the printings of the best illustration first, in the order of their look, then Scryfall's order", () => {
		const m = [match("A", -15)];
		const printings = [card("p1", "A"), card("p2", "A"), card("p3", "A"), card("p4", "A")];
		const t = buildFingerprintCards(m, printings, new Map([["p3", 0], ["p2", 1]]));
		expect(ids(t)).toEqual(["p3", "p2", "p1", "p4"]);
		expect(t?.note).toBe("4 editions of the card in your photo. Pick the one that matches your card.");
		expect(t?.weak).toBe(false);
	});

	it("puts the near tie's printings after the best's, and says so", () => {
		const m = [match("A", -15), match("B", -14.5), match("C", -9)];
		const printings = [card("b1", "B"), card("a1", "A"), card("c1", "C"), card("a2", "A")];
		const t = buildFingerprintCards(m, printings);
		expect(ids(t)).toEqual(["a1", "a2", "b1", "c1"]); // C is no near tie: after everything shown (its group is the 'other' one)
		expect(t?.note).toBe("4 editions of the cards that look like your photo. Pick the one that matches your card.");
	});

	it("is faint, and says it, when the best score is above the weak bound", () => {
		const weak = buildFingerprintCards([match("A", WEAK_SCORE + 0.5)], [card("a1", "A"), card("a2", "A")]);
		expect(weak?.weak).toBe(true);
		expect(weak?.note).toBe("2 editions of the possible cards from your photo, but they only partly match. Check them against your card.");
		const one = buildFingerprintCards([match("A", WEAK_SCORE + 0.5)], [card("a1", "A")]);
		expect(one?.note).toBe("1 possible card from your photo, but it only partly matches. Check it against your card.");
	});

	it("shows one printing as one possible card", () => {
		expect(buildFingerprintCards([match("A", -15)], [card("a1", "A")])?.note).toBe("1 possible card from your photo");
	});

	it("shows at most the limit, and nothing for nothing", () => {
		const many = Array.from({ length: MAX_FINGERPRINT_TILES + 10 }, (_, i) => card(`p${i}`, "A"));
		expect(buildFingerprintCards([match("A", -15)], many)?.cards.length).toBe(MAX_FINGERPRINT_TILES);
		expect(buildFingerprintCards([], [card("a", "A")])).toBeNull();
		expect(buildFingerprintCards([match("A", -15)], [])).toBeNull();
	});

	it("puts a printing of no known illustration last", () => {
		const t = buildFingerprintCards([match("A", -15)], [card("x", undefined), card("a1", "A")]);
		expect(ids(t)).toEqual(["a1", "x"]);
	});
});

describe("the corner's printing", () => {
	const cornerCard = (id: string, illustration: string | undefined, over: Partial<ScryfallCard> = {}): ScryfallCard => ({ ...card(id, illustration), set: "hob", collector_number: "1", ...over }) as ScryfallCard;

	it("is checked below a bound that sits between what the right cards score and what the base's wrong answers do", () => {
		// the right cards of the 49 real photos were -29 to -11.5, the wrong answers for a card the base does not hold -12.4 to -6: above the weak bound, below the no-match one
		expect(CORNER_CHECK_SCORE).toBeLessThan(WEAK_SCORE);
		expect(CORNER_CHECK_SCORE).toBeLessThan(NO_MATCH_SCORE);
		expect(CORNER_CHECK_SCORE).toBeLessThanOrEqual(-12.4);
	});

	it("goes first when it carries one of the illustrations found, and the picture is said to agree", () => {
		const t = buildFingerprintCards([match("A", -12)], [card("p1", "A"), card("p2", "A"), card("p3", "A")], new Map(), cornerCard("p3", "A"));
		expect(ids(t)).toEqual(["p3", "p1", "p2"]);
		expect(t?.note).toBe("Matched by the number printed on your card (HOB 1), and the picture agrees. Other editions follow.");
		expect(t?.weak).toBe(false);
	});

	it("goes first, and the person is asked to check, when it carries none of them (a card the base does not hold, or a number misread)", () => {
		const t = buildFingerprintCards([match("A", -9)], [card("p1", "A"), card("p2", "A")], new Map(), cornerCard("token", "T"));
		expect(ids(t)).toEqual(["token", "p1", "p2"]);
		expect(t?.note).toBe("Matched by the number printed on your card (HOB 1), but the picture does not confirm it. Check it against your card. Other editions follow.");
		expect(t?.weak).toBe(true);
	});

	it("counts an illustration of a near tie, and a face of a double-faced card, as found", () => {
		const near = buildFingerprintCards([match("A", -12), match("B", -11.5)], [card("a1", "A"), card("b1", "B")], new Map(), cornerCard("b1", "B"));
		expect(near?.weak).toBe(false);
		const faces = cornerCard("dfc", undefined, { card_faces: [{ illustration_id: "Z" }, { illustration_id: "A" }] });
		expect(buildFingerprintCards([match("A", -12)], [card("a1", "A")], new Map(), faces)?.weak).toBe(false);
		const far = buildFingerprintCards([match("A", -12), match("B", -9)], [card("a1", "A")], new Map(), cornerCard("b1", "B"));
		expect(far?.weak).toBe(true); // B is no near tie of A: it is not among the illustrations the picture found
	});

	it("is shown once, and alone with the others cut at the limit", () => {
		const many = Array.from({ length: MAX_FINGERPRINT_TILES + 5 }, (_, i) => card(`p${i}`, "A"));
		const t = buildFingerprintCards([match("A", -12)], many, new Map(), cornerCard("p7", "A"));
		expect(t?.cards.length).toBe(MAX_FINGERPRINT_TILES);
		expect(t?.cards.filter((c) => c.id === "p7")).toHaveLength(1);
		expect(t?.cards[0].id).toBe("p7");
		expect(buildFingerprintCards([match("A", -12)], [card("p1", "A")], new Map(), cornerCard("p1", "A"))?.note).toBe("Matched by the number printed on your card (HOB 1), and the picture agrees.");
	});

	it("changes nothing when there is none", () => {
		const m = [match("A", -12)];
		const printings = [card("p1", "A"), card("p2", "A")];
		expect(buildFingerprintCards(m, printings, new Map(), null)).toEqual(buildFingerprintCards(m, printings));
	});
});

describe("the sets the search asks for", () => {
	const of = (id: string, set: string, illustration: string): ScryfallCard => ({ ...card(id, illustration), set }) as ScryfallCard;
	const dsk = new Set(["dsk"]);
	const m = [match("A", -15)];
	const SHARED = [of("new", "aaa", "A"), of("mine", "dsk", "A"), of("old", "bbb", "A")];

	it("puts their printing of the picture first, even against the look, and says why before anything else", () => {
		const t = buildFingerprintCards(m, SHARED, new Map([["old", 0], ["new", 1], ["mine", 2]]), null, dsk);
		expect(ids(t)).toEqual(["mine", "old", "new"]);
		expect(t?.note).toBe("DSK first, as in your search. Check your card.");
		expect(t?.weak).toBe(false);
	});

	it("says a faint match is faint too", () => {
		const t = buildFingerprintCards([match("A", WEAK_SCORE + 0.5)], SHARED, new Map(), null, dsk);
		expect(t?.note).toBe("Faint match: check it. DSK first, as in your search.");
		expect(t?.weak).toBe(true);
	});

	it("keeps the usual order and note when there was nothing to choose: no set asked for, none of them, or only them", () => {
		const look = new Map([["old", 0]]);
		for (const preferred of [new Set<string>(), new Set(["zzz"])]) {
			const t = buildFingerprintCards(m, SHARED, look, null, preferred);
			expect(ids(t)).toEqual(["old", "new", "mine"]);
			expect(t?.note).toBe("3 editions of the card in your photo. Pick the one that matches your card.");
		}
		const only = buildFingerprintCards(m, [of("a", "dsk", "A"), of("b", "dsk", "A")], new Map([["b", 0]]), null, dsk);
		expect(ids(only)).toEqual(["b", "a"]);
		expect(only?.note).toBe("2 editions of the card in your photo. Pick the one that matches your card.");
	});

	it("orders by look between several sets asked for", () => {
		const t = buildFingerprintCards(m, SHARED, new Map([["old", 0], ["mine", 1]]), null, new Set(["dsk", "bbb"]));
		expect(ids(t)).toEqual(["old", "mine", "new"]);
	});

	it("never lifts another picture over the one the photo shows", () => {
		const near = [match("A", -15), match("B", -14.5)];
		const t = buildFingerprintCards(near, [of("best", "aaa", "A"), of("near-mine", "dsk", "B")], new Map(), null, dsk);
		expect(ids(t)).toEqual(["best", "near-mine"]);
		expect(t?.note).not.toMatch(/first, as in your search/);
		expect(preferenceChooses(near, [of("best", "aaa", "A"), of("near-mine", "dsk", "B")], dsk)).toBe(false);
	});

	it("acts before the cut at the most tiles shown", () => {
		const many = Array.from({ length: MAX_FINGERPRINT_TILES + 10 }, (_, i) => of(`p${i}`, "aaa", "A"));
		const t = buildFingerprintCards(m, [...many, of("mine", "dsk", "A")], new Map(), null, dsk);
		expect(ids(t)?.[0]).toBe("mine");
		expect(t?.cards.length).toBe(MAX_FINGERPRINT_TILES);
	});

	it("gives way to the printing the card's own corner names", () => {
		const t = buildFingerprintCards(m, SHARED, new Map(), SHARED[2], dsk);
		expect(ids(t)).toEqual(["old", "mine", "new"]);
		expect(t?.note).toMatch(/^Matched by the number printed on your card \(BBB old\), and the picture agrees\./);
	});

	it("chooses only between printings of the first picture there is", () => {
		expect(preferenceChooses(m, SHARED, dsk)).toBe(true);
		expect(preferenceChooses(m, SHARED, new Set())).toBe(false);
		expect(preferenceChooses(m, SHARED, new Set(["zzz"]))).toBe(false);
		expect(preferenceChooses(m, [of("a", "dsk", "A")], dsk)).toBe(false);
		expect(preferenceChooses(m, [], dsk)).toBe(false);
		expect(preferenceChooses([], SHARED, dsk)).toBe(false);
		// Scryfall had nothing for the best picture: the near tie's printings are the first ones, and the choice is between them
		const near = [match("A", -15), match("B", -14.5)];
		expect(preferenceChooses(near, [of("x", "aaa", "B"), of("y", "dsk", "B")], dsk)).toBe(true);
	});

	it("reads the picture of a double-faced printing on its faces: grouped with it, and preferred only within it", () => {
		const twoFaced = (id: string, set: string, illustration: string): ScryfallCard =>
			({ ...card(id, undefined), set, card_faces: [{ illustration_id: illustration }, { illustration_id: `${illustration}-back` }] }) as unknown as ScryfallCard;
		const near = [match("A", -15), match("B", -14.5)];
		const printings = [twoFaced("near-mine", "dsk", "B"), twoFaced("best-other", "aaa", "A"), twoFaced("best-mine", "dsk", "A")];
		expect(ids(buildFingerprintCards(near, printings, new Map(), null, dsk))).toEqual(["best-mine", "best-other", "near-mine"]);
		expect(ids(buildFingerprintCards(near, printings))).toEqual(["best-other", "best-mine", "near-mine"]);
	});

	it("knows when no printing it chooses between can print a set code", () => {
		const dated = (id: string, released: string | undefined, frame = "2003", illustration = "A"): ScryfallCard => ({ ...card(id, illustration), released_at: released, frame }) as ScryfallCard;
		expect(cornerCouldTell(m, [dated("a", "1999-02-15", "1997"), dated("b", "2014-07-17")])).toBe(false);
		expect(cornerCouldTell(m, [dated("a", "1999-02-15"), dated("b", SET_CODE_PRINTED_SINCE)])).toBe(true); // the day it started
		expect(cornerCouldTell(m, [dated("a", "2021-06-18", "1997")])).toBe(true); // a recent reprint in the old frame prints its code
		expect(cornerCouldTell(m, [dated("a", "2014-07-12", "2015")])).toBe(true); // the new frame, given out just before
		expect(cornerCouldTell(m, [dated("a", undefined)])).toBe(true); // no date: it may
		// only the printings of the first picture count
		expect(cornerCouldTell([match("A", -15), match("B", -14.5)], [dated("a", "1999-02-15"), dated("b", "2024-01-01", "2015", "B")])).toBe(false);
		expect(cornerCouldTell(m, [])).toBe(false);
		expect(cornerCouldTell([], [dated("a", "2024-01-01")])).toBe(false);
	});

	it("knows whether a printing carries a picture that was found", () => {
		const near = [match("A", -15), match("B", -14.5), match("C", -9)];
		expect(carriesFoundPicture(card("x", "A"), near)).toBe(true);
		expect(carriesFoundPicture(card("x", "B"), near)).toBe(true);
		expect(carriesFoundPicture(card("x", "C"), near)).toBe(false);
		expect(carriesFoundPicture(card("x", undefined), near)).toBe(false);
	});
});
