import { describe, expect, it } from "vitest";
import {
	DECLARED_BRACKET_NAMES,
	bracketDeck,
	bracketOptionText,
	bracketStatsName,
	cardsReachMoreThan,
	comboFloor,
	computeBracket,
	declaredBadge,
	floorBadge,
	floorText,
	readDeclaredBracket,
	suggestsExtraTurnIntent,
	REPLAYERS_FOR_INTENT_NOTE,
	type BracketLists,
	type SpellbookCombo,
	deckSignature,
} from "./bracket";
import type { DeckCard } from "./data-model";

const card = (name: string, extra: Partial<DeckCard> = {}): DeckCard => ({
	scryfallId: name, name, setCode: "tst", setName: "Test", collectorNumber: "1", imageUrl: "", artCropUrl: "", manaCost: "", manaValue: 0,
	typeLine: "Creature", rarity: "rare", artist: "", colors: [], keywords: [], count: 1, dateAdded: 0, dateModified: 0, ...extra,
});

const lists: BracketLists = {
	gameChangers: ["Rhystic Study", "Demonic Tutor", "Smothering Tithe", "Cyclonic Rift"],
	massLandDenial: ["Armageddon"],
	extraTurns: ["Time Warp"],
	replay: ["Archaeomancer", "Mizzix's Mastery", "Past in Flames", "Mystic Sanctuary", "Reverberate", "Time Warp"],
};

const combo = (flags: Partial<SpellbookCombo> = {}): SpellbookCombo => ({
	cards: ["A", "B"], results: ["Win the game"], definitelyTwoCard: false, arguablyTwoCard: false, relevant: false, borderlineRelevant: false,
	massLandDenial: false, extraTurn: false, lock: false, skipTurns: false, controlAllOpponents: false, controlSomeOpponents: false, speed: 1,
	...flags,
});

const report = (names: string[], combos: SpellbookCombo[] | null = []) => computeBracket(bracketDeck(names.map((n) => card(n))), lists, combos);

describe("bracketDeck", () => {
	it("keeps the mainboard without tokens, the commander apart, one entry per name", () => {
		const deck = bracketDeck([
			card("Atraxa", { deckFunctionOverride: "Commander" }),
			card("Forest", { count: 3 }),
			card("Forest", { count: 2, scryfallId: "other printing" }),
			card("Side card", { category: "sideboard" }),
			card("Maybe card", { category: "maybeboard" }),
			card("Saproling", { typeLine: "Token Creature — Saproling" }),
		]);
		expect(deck.commanders).toEqual([{ name: "Atraxa", count: 1 }]);
		expect(deck.main).toEqual([{ name: "Forest", count: 5 }]);
	});

	it("names a reversible card once, and keeps both faces of a double-faced one", () => {
		const names = bracketDeck([card("Zndrsplt, Eye of Wisdom // Zndrsplt, Eye of Wisdom"), card("Jace, Vryn's Prodigy // Jace, Telepath Unbound")]).main;
		expect(names.map((e) => e.name)).toEqual(["Jace, Vryn's Prodigy // Jace, Telepath Unbound", "Zndrsplt, Eye of Wisdom"]);
	});
});

describe("comboFloor", () => {
	// The classifications Commander Spellbook gave these combos on 2026-12-14.
	it("puts two cards that do something on their own at 4, however slow", () => {
		for (const speed of [5, 2, 1]) {
			expect(comboFloor(combo({ definitelyTwoCard: true, arguablyTwoCard: true, relevant: true, borderlineRelevant: true, speed }))).toBe(4);
		}
		// Exquisite Blood + Sanguine Bond: two cards with one more condition.
		expect(comboFloor(combo({ arguablyTwoCard: true, relevant: true, borderlineRelevant: true, speed: 5 }))).toBe(4);
	});
	it("puts an early two-card combo whose result needs something else at 3", () => {
		expect(comboFloor(combo({ definitelyTwoCard: true, arguablyTwoCard: true, borderlineRelevant: true, speed: 4 }))).toBe(3);
		expect(comboFloor(combo({ definitelyTwoCard: true, arguablyTwoCard: true, borderlineRelevant: true, speed: 3 }))).toBeNull();
	});
	it("ignores a combo of more cards, however fast", () => {
		expect(comboFloor(combo({ relevant: true, borderlineRelevant: true, speed: 5 }))).toBeNull();
	});
	it("puts extra turns and controlling every opponent at 4, land denial at 5", () => {
		expect(comboFloor(combo({ extraTurn: true }))).toBe(4);
		expect(comboFloor(combo({ controlAllOpponents: true }))).toBe(4);
		expect(comboFloor(combo({ massLandDenial: true, extraTurn: true }))).toBe(5);
	});
	it("puts a lock, skipped turns and controlling an opponent at 3", () => {
		expect(comboFloor(combo({ lock: true }))).toBe(3);
		expect(comboFloor(combo({ skipTurns: true }))).toBe(3);
		expect(comboFloor(combo({ controlSomeOpponents: true }))).toBe(3);
	});
});

describe("computeBracket", () => {
	it("starts at 2 when nothing raises it", () => {
		expect(report(["Llanowar Elves"])).toMatchObject({ floor: 2, gameChangers: [], fastMana: [], combos: [], combosChecked: true });
	});
	it("goes to 3 with one to three Game Changers, to 4 with up to six, to 5 with more", () => {
		const many = ["G1", "G2", "G3", "G4", "G5", "G6", "G7"];
		const got = (n: number) => computeBracket(bracketDeck(many.slice(0, n).map((name) => card(name))), { ...lists, gameChangers: many }, []).floor;
		expect([1, 3, 4, 6, 7].map(got)).toEqual([3, 3, 4, 4, 5]);
	});
	it("goes to 4 with one permanent fast mana Game Changer, to 5 with a fourth", () => {
		const fast = ["Ancient Tomb", "Chrome Mox", "Mana Vault", "Mox Diamond"];
		const listed = { ...lists, gameChangers: fast };
		const got = (n: number) => computeBracket(bracketDeck(fast.slice(0, n).map((name) => card(name))), listed, []);
		expect(got(1)).toMatchObject({ floor: 4, fastMana: ["Ancient Tomb"], gameChangers: ["Ancient Tomb"] });
		expect([3, 4].map((n) => got(n).floor)).toEqual([4, 5]);
		// Fast mana that is not a Game Changer (Sol Ring, or a card taken off the list) is nobody's business.
		expect(report(["Mox Diamond"])).toMatchObject({ floor: 2, fastMana: [] });
	});
	it("counts a Game Changer that is the commander", () => {
		const deck = bracketDeck([card("Rhystic Study", { deckFunctionOverride: "Commander" })]);
		expect(computeBracket(deck, lists, []).floor).toBe(3);
	});
	// Commander allows one copy of a card: a second row is an oversized commander beside its card, or a slip.
	it("counts and names a Game Changer once, however many rows hold it", () => {
		const deck = bracketDeck([
			card("Rhystic Study", { deckFunctionOverride: "Commander" }),
			card("Rhystic Study", { scryfallId: "the card of the oversized one" }),
			card("Demonic Tutor", { count: 2 }),
			card("Smothering Tithe"),
		]);
		expect(deck.main.map((e) => e.name)).toEqual(["Demonic Tutor", "Smothering Tithe"]);
		const got = computeBracket(deck, lists, []);
		expect(got.floor).toBe(3);
		expect([...got.gameChangers].sort()).toEqual(["Demonic Tutor", "Rhystic Study", "Smothering Tithe"]);
	});
	it("goes to 5 with one mass land denial card", () => {
		expect(report(["Armageddon"])).toMatchObject({ floor: 5, massLandDenial: ["Armageddon"] });
	});
	it("allows one extra turn card, and goes to 4 with a second one", () => {
		expect(report(["Time Warp"])).toMatchObject({ floor: 2, extraTurns: ["Time Warp"] });
		const two = { ...lists, extraTurns: ["Time Warp", "Time Walk"] };
		expect(computeBracket(bracketDeck([card("Time Warp"), card("Time Walk")]), two, []).floor).toBe(4);
		expect(computeBracket(bracketDeck([card("Time Warp", { count: 2 })]), two, []).floor).toBe(2);
	});
	it("finds a double-faced card by its front face", () => {
		expect(computeBracket({ commanders: [], main: [{ name: "Armageddon // Back", count: 1 }] }, lists, []).floor).toBe(5);
	});
	it("takes the highest combo, lists the ones that raise, highest first", () => {
		const low = combo({ cards: ["C", "D", "E"], lock: true });
		const high = combo({ cards: ["A", "B"], extraTurn: true });
		const nothing = combo({ cards: ["F", "G", "H"] });
		const got = report(["Llanowar Elves"], [low, nothing, high]);
		expect(got.floor).toBe(4);
		expect(got.combos.map((c) => [c.floor, c.cards.join("+")])).toEqual([[4, "A+B"], [3, "C+D+E"]]);
	});
	it("says when the combos could not be checked", () => {
		expect(report(["Rhystic Study"], null)).toMatchObject({ floor: 3, combosChecked: false, combos: [] });
	});
});

describe("the intent to take extra turns", () => {
	const REPLAYING = ["Archaeomancer", "Mizzix's Mastery", "Past in Flames"];
	const intent = (names: string[], from: BracketLists = lists) => {
		const got = computeBracket(bracketDeck(names.map((n) => card(n))), from, []);
		return { got, said: suggestsExtraTurnIntent(got) };
	};

	it("names the cards of the deck that copy or replay spells, and leaves the extra turn cards out of them", () => {
		// Time Warp is on both lists here: it is the extra turn, not a way to replay one.
		const { got } = intent(["Time Warp", ...REPLAYING, "Llanowar Elves"]);
		expect(got.extraTurns).toEqual(["Time Warp"]);
		expect([...got.replayers].sort()).toEqual([...REPLAYING].sort());
	});
	it("is said for one extra turn card and enough of them, and only then", () => {
		expect(intent(["Time Warp", ...REPLAYING]).said).toBe(true);
		expect(intent(["Time Warp", ...REPLAYING.slice(0, REPLAYERS_FOR_INTENT_NOTE - 1)]).said).toBe(false);
		// No extra turn at all: nothing to chain.
		expect(intent(REPLAYING).said).toBe(false);
	});
	it("is not said once the count of extra turn cards already makes it 4", () => {
		const two = { ...lists, extraTurns: ["Time Warp", "Time Walk"] };
		const { got, said } = intent(["Time Warp", "Time Walk", ...REPLAYING], two);
		expect(got.floor).toBe(4);
		expect(said).toBe(false);
	});
	it("is not said once the cards make it 4 for another reason", () => {
		const { got, said } = intent(["Time Warp", "Rhystic Study", "Demonic Tutor", "Smothering Tithe", "Cyclonic Rift", ...REPLAYING]);
		expect(got.floor).toBe(4);
		expect(said).toBe(false);
	});
	// A note, never a verdict: the minimum is what it was.
	it("never raises the floor", () => {
		const without = { ...lists, replay: undefined };
		for (const names of [["Time Warp", ...REPLAYING], ["Time Warp", "Rhystic Study", ...REPLAYING], REPLAYING]) {
			expect(intent(names).got.floor).toBe(intent(names, without).got.floor);
		}
		expect(intent(["Time Warp", ...REPLAYING]).got.floor).toBe(2);
	});
	it("finds a double-faced card by its front face, and counts a card once", () => {
		const deck = {
			commanders: [],
			main: [{ name: "Time Warp", count: 1 }, { name: "Archaeomancer", count: 3 }, { name: "Mystic Sanctuary // Back", count: 1 }, { name: "Past in Flames", count: 1 }],
		};
		const got = computeBracket(deck, lists, []);
		expect(got.replayers).toEqual(["Archaeomancer", "Mystic Sanctuary // Back", "Past in Flames"]);
		expect(suggestsExtraTurnIntent(got)).toBe(true);
	});
	it("says nothing while the list was never read", () => {
		const { got, said } = intent(["Time Warp", ...REPLAYING], { ...lists, replay: undefined });
		expect(got.replayers).toEqual([]);
		expect(said).toBe(false);
	});
});

describe("deckSignature", () => {
	const deck = (main: { name: string; count: number }[]) => ({ commanders: [{ name: "Atraxa", count: 1 }], main });

	it("is the same for the same list, and changes with a name, a count or a commander", () => {
		const base = deck([{ name: "Sol Ring", count: 1 }]);
		expect(deckSignature(deck([{ name: "Sol Ring", count: 1 }]))).toBe(deckSignature(base));
		for (const other of [
			deck([{ name: "Sol Rings", count: 1 }]),
			deck([{ name: "Sol Ring", count: 2 }]),
			{ commanders: [], main: base.main },
		]) {
			expect(deckSignature(other)).not.toBe(deckSignature(base));
		}
	});
});

describe("how a floor is written", () => {
	it("has nothing higher than 5", () => {
		expect([floorText(3), floorText(5)]).toEqual(["3 or higher", "5"]);
		expect([floorBadge(2), floorBadge(5)]).toEqual(["Bracket 2+", "Bracket 5"]);
	});
});

describe("the bracket an owner chooses", () => {
	it("reads a whole number from 1 to 5 and nothing else: anything else is Automatic", () => {
		for (const n of [1, 2, 3, 4, 5]) expect(readDeclaredBracket(n)).toBe(n);
		for (const bad of [0, 6, -1, 2.5, NaN, Infinity, "3", null, undefined, true, [], {}]) expect(readDeclaredBracket(bad)).toBeNull();
	});

	it("names the five brackets, bracket 1 included", () => {
		expect(DECLARED_BRACKET_NAMES).toEqual({ 1: "Exhibition", 2: "Battlecruiser", 3: "Clash", 4: "High-Power", 5: "Unlimited" });
	});

	it("says in windows that bracket 5 includes cEDH, and only there: the tile keeps \"Bracket 5\"", () => {
		expect(bracketOptionText(5)).toBe("5 · Unlimited (cEDH included)");
		expect(bracketStatsName(5)).toBe("Unlimited · includes cEDH");
		expect(declaredBadge(5)).toBe("Bracket 5");
		expect(floorBadge(5)).toBe("Bracket 5");
		for (const n of [1, 2, 3, 4] as const) {
			expect(bracketOptionText(n)).toBe(`${n} · ${DECLARED_BRACKET_NAMES[n]}`);
			expect(bracketStatsName(n)).toBe(DECLARED_BRACKET_NAMES[n]);
		}
	});

	it("is written without a plus: a statement, not a floor", () => {
		expect(declaredBadge(3)).toBe("Bracket 3");
		expect(declaredBadge(5)).toBe("Bracket 5");
		expect(floorBadge(3)).toBe("Bracket 3+");
	});

	it("is said to be below the cards only when the cards force more than it", () => {
		expect(cardsReachMoreThan(4, 2)).toBe(true);
		expect(cardsReachMoreThan(3, 1)).toBe(true);
		expect(cardsReachMoreThan(5, 4)).toBe(true);
		expect(cardsReachMoreThan(4, 4)).toBe(false);
		expect(cardsReachMoreThan(3, 5)).toBe(false);
		expect(cardsReachMoreThan(4, null)).toBe(false);
	});

	it("never says a bracket 1 is below a list that forces nothing: floor 2 is where every list starts", () => {
		expect(cardsReachMoreThan(2, 1)).toBe(false);
		expect(cardsReachMoreThan(2, 2)).toBe(false);
	});
});
