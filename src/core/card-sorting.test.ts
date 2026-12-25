import { describe, it, expect } from "vitest";
import {
	withRecentlyAdded,
	effectiveViewMode,
	viewModeClass,
	primaryType,
	isLand,
	colorSortKey,
	colorGroupLabel,
	deckColorIdentity,
	collectorNumberCompare,
	groupSortValue,
	groupLabelFor,
	sliceGroupsForRender,
	compareCardsBy,
	groupAndSortCards,
	groupAndSortWithTokensLast,
	goesWithTokens,
	isTokenCard,
	topCountTitle,
	SortableCard,
	CardGroup,
	DECK_GROUP_BY_OPTIONS,
	DECK_SORT_BY_OPTIONS,
	WANTLIST_SORT_BY_OPTIONS,
	WANTLIST_GROUP_BY_OPTIONS,
	SORT_BY_OPTIONS,
	GROUP_BY_OPTIONS,
	estimateStackColumnHeight,
} from "./card-sorting";
import { getCardPriceNumber, toDeckPricedCard } from "./price";

function makeCard(overrides: Partial<SortableCard> & { releasedAt?: string; listId?: string } = {}): SortableCard {
	return {
		name: "Card",
		setName: "Set",
		setCode: "set",
		collectorNumber: "1",
		rarity: "common",
		manaValue: 0,
		typeLine: "Creature — Human",
		artist: "Artist",
		colors: [],
		count: 1,
		dateAdded: 0,
		dateModified: 0,
		...overrides,
	};
}

// Stand-in for the displayed-price function the views inject (USD, regular finish).
const noPrice = () => 0;

const lists = [
	{ id: "list1", name: "Zeta list" },
	{ id: "list2", name: "Alpha list" },
];

describe("viewModeClass", () => {
	it("returns the grid class regardless of scope", () => {
		expect(viewModeClass("grid", "list")).toBe(" mtg-collection-list-grid");
		expect(viewModeClass("grid", "deck")).toBe(" mtg-collection-list-grid");
	});

	it("returns the stacks class regardless of scope", () => {
		expect(viewModeClass("stacks", "deck")).toBe(" mtg-collection-list-stacks");
		expect(viewModeClass("stacks", "list")).toBe(" mtg-collection-list-stacks");
	});

	it("returns a scope-specific table class", () => {
		expect(viewModeClass("table", "list")).toBe(
			" mtg-collection-list-table mtg-collection-list-table-collection"
		);
		expect(viewModeClass("table", "deck")).toBe(
			" mtg-collection-list-table mtg-collection-list-table-deck"
		);
		expect(viewModeClass("table", "wantlist")).toBe(
			" mtg-collection-list-table mtg-collection-list-table-wantlist"
		);
	});

	it("returns an empty class for list mode", () => {
		expect(viewModeClass("list", "list")).toBe("");
	});

	it("returns the cards class regardless of scope", () => {
		expect(viewModeClass("card", "list")).toBe(" mtg-collection-list-cards");
		expect(viewModeClass("card", "deck")).toBe(" mtg-collection-list-cards");
		expect(viewModeClass("card", "wantlist")).toBe(" mtg-collection-list-cards");
	});
});

describe("primaryType", () => {
	it("extracts the main type before the em dash", () => {
		expect(primaryType("Creature — Human Wizard")).toBe("Creature");
		expect(primaryType("Legendary Creature — Elf Warrior")).toBe("Creature");
		expect(primaryType("Land")).toBe("Land");
	});

	it("falls back to the raw prefix, then Other, when no known type matches", () => {
		expect(primaryType("Nonsense Card Type")).toBe("Nonsense Card Type");
		expect(primaryType("")).toBe("Other");
	});
});

describe("isLand", () => {
	it("matches the whole word Land", () => {
		expect(isLand("Land")).toBe(true);
		expect(isLand("Basic Land — Forest")).toBe(true);
	});

	it("does not match on a case-insensitive substring like 'Island'", () => {
		expect(isLand("Island")).toBe(false);
	});

	it("is false for non-land types and empty input", () => {
		expect(isLand("Creature")).toBe(false);
		expect(isLand("")).toBe(false);
	});
});

describe("colorSortKey", () => {
	it("puts lands at 6 regardless of colors", () => {
		expect(colorSortKey(makeCard({ typeLine: "Land", colors: ["U"] }))).toBe(6);
	});

	it("puts colorless non-lands at 7", () => {
		expect(colorSortKey(makeCard({ typeLine: "Artifact", colors: [] }))).toBe(7);
	});

	it("orders single colors WUBRG", () => {
		expect(colorSortKey(makeCard({ colors: ["W"] }))).toBe(0);
		expect(colorSortKey(makeCard({ colors: ["U"] }))).toBe(1);
		expect(colorSortKey(makeCard({ colors: ["G"] }))).toBe(4);
	});

	it("keeps multicolor cards strictly between single-color and Land (5,6)", () => {
		const key = colorSortKey(makeCard({ colors: ["W", "U"] }));
		expect(key).toBeGreaterThan(5);
		expect(key).toBeLessThan(6);
	});
});

describe("colorGroupLabel", () => {
	it("labels lands and colorless separately", () => {
		expect(colorGroupLabel(makeCard({ typeLine: "Land", colors: [] }))).toBe("Land");
		expect(colorGroupLabel(makeCard({ typeLine: "Artifact", colors: [] }))).toBe("Colorless");
	});

	it("labels a single color by name", () => {
		expect(colorGroupLabel(makeCard({ colors: ["B"] }))).toBe("Black");
	});

	it("joins multicolor combinations in WUBRG order", () => {
		expect(colorGroupLabel(makeCard({ colors: ["U", "W"] }))).toBe("White/Blue");
	});
});

describe("deckColorIdentity", () => {
	const colored = (...colors: string[]) => makeCard({ colors });

	it("returns an empty array for an all-colorless deck", () => {
		expect(deckColorIdentity([colored(), colored()])).toEqual([]);
	});

	it("unions colors across every card, deduplicated", () => {
		expect(deckColorIdentity([colored("U"), colored("U", "W"), colored()])).toEqual(["W", "U"]);
	});

	it("sorts the result in canonical WUBRG order regardless of card order", () => {
		expect(deckColorIdentity([colored("G"), colored("R"), colored("W")])).toEqual(["W", "R", "G"]);
	});

	it("takes no color from the tokens and the like, which are no part of a deck", () => {
		const token = makeCard({ colors: ["W"], typeLine: "Token Creature — Soldier", setName: "A Set Tokens" });
		const art = makeCard({ colors: ["U"], typeLine: "Card // Card", setName: "A Set Art Series" });
		expect(deckColorIdentity([colored("R"), token, art])).toEqual(["R"]);
		expect(deckColorIdentity([token, art])).toEqual([]);
	});
});

describe("collectorNumberCompare", () => {
	it("compares purely numeric collector numbers numerically", () => {
		expect(collectorNumberCompare("2", "10")).toBeLessThan(0);
	});

	it("falls back to alphabetical comparison when the numeric prefixes tie", () => {
		// parseInt("23a") === parseInt("23b") === 23: the number alone doesn't
		// tell these two collector numbers apart.
		expect(collectorNumberCompare("23a", "23b")).toBeLessThan(0);
	});

	it("falls back to alphabetical comparison when either side isn't numeric", () => {
		expect(collectorNumberCompare("abc", "abd")).toBeLessThan(0);
	});
});

describe("groupSortValue / groupLabelFor", () => {
	it("sorts and labels by rarity consistently", () => {
		const mythic = makeCard({ rarity: "mythic" });
		const common = makeCard({ rarity: "common" });
		expect(groupSortValue("rarity", mythic) as number).toBeGreaterThan(groupSortValue("rarity", common) as number);
		expect(groupLabelFor("rarity", mythic)).toBe("Mythic");
	});

	it("labels a missing artist as Unknown artist", () => {
		expect(groupLabelFor("artist", makeCard({ artist: "" }))).toBe("Unknown artist");
	});

	it("labels mana value and quantity groups", () => {
		expect(groupLabelFor("manaValue", makeCard({ manaValue: 3 }))).toBe("Mana value 3");
		expect(groupLabelFor("quantity", makeCard({ count: 4 }))).toBe("4x");
	});

	it("groups by Function: override wins, then auto-detection, then falls back to card type", () => {
		const overridden = makeCard({ deckFunctionOverride: "Wincon", typeLine: "Creature — Dragon" });
		const detected = makeCard({ typeLine: "Sorcery", oracleText: "Draw two cards." });
		const fallback = makeCard({ typeLine: "Creature — Human", oracleText: "A perfectly vanilla bear." });
		expect(groupLabelFor("function", overridden)).toBe("Wincon");
		expect(groupLabelFor("function", detected)).toBe("Draw");
		expect(groupLabelFor("function", fallback)).toBe("Creature");
		// Land (a known category of DECK_FUNCTION_CATEGORIES) must sort before an
		// unknown-type fallback of this same list (e.g. "Creature" is in there, so
		// this test rather compares two known categories with each other to
		// confirm that the sort does follow DECK_FUNCTION_CATEGORIES and not
		// alphabetical order).
		const land = makeCard({ typeLine: "Land" });
		const ramp = makeCard({ typeLine: "Artifact", oracleText: "{T}: Add {C}." });
		expect(String(groupSortValue("function", land)).localeCompare(String(groupSortValue("function", ramp)))).toBeLessThan(
			0
		);
	});
});

describe("DECK_GROUP_BY_OPTIONS", () => {
	it("adds Function right after Don't group, keeping every other option from GROUP_BY_OPTIONS in order", () => {
		// "Category" removed on 2026-09-07 (Commander became a Function, not a
		// category — see DeckCardCategory, data-model.ts): Function is now the
		// only option specific to decks.
		expect(DECK_GROUP_BY_OPTIONS[0]).toEqual(GROUP_BY_OPTIONS[0]);
		expect(DECK_GROUP_BY_OPTIONS[1]).toEqual({ value: "function", label: "Function" });
		expect(DECK_GROUP_BY_OPTIONS.slice(2)).toEqual(GROUP_BY_OPTIONS.slice(1));
	});
});

describe("sliceGroupsForRender", () => {
	const groups: CardGroup<number>[] = [
		{ label: "A", cards: [1, 2, 3] },
		{ label: "B", cards: [4, 5] },
	];

	it("cuts the last visible group in the middle to hit the exact limit", () => {
		const result = sliceGroupsForRender(groups, 4);
		expect(result).toEqual([
			{ label: "A", cards: [1, 2, 3] },
			{ label: "B", cards: [4] },
		]);
	});

	it("returns everything when the limit exceeds the total card count", () => {
		expect(sliceGroupsForRender(groups, 100)).toEqual(groups);
	});

	it("returns nothing for a zero limit", () => {
		expect(sliceGroupsForRender(groups, 0)).toEqual([]);
	});
});

describe("compareCardsBy", () => {
	const priceUsdOf = (c: SortableCard) => parseFloat((c as unknown as { priceUsd: string }).priceUsd) || 0;
	const a = makeCard({
		name: "Beta",
		artist: "Zed",
		collectorNumber: "20",
		colors: ["U"],
		manaValue: 5,
		count: 1,
		dateAdded: 100,
		dateModified: 200,
		rarity: "common",
		setName: "Alpha Set",
		typeLine: "Instant",
		priceUsd: "1.00",
		listId: "list2",
		releasedAt: "2020-01-01",
	} as any);
	const b = makeCard({
		name: "Alpha",
		artist: "Amy",
		collectorNumber: "3",
		colors: ["B"],
		manaValue: 2,
		count: 3,
		dateAdded: 50,
		dateModified: 400,
		rarity: "mythic",
		setName: "Beta Set",
		typeLine: "Creature",
		priceUsd: "9.00",
		listId: "list1",
		releasedAt: "2021-01-01",
	} as any);

	it("sorts by name by default", () => {
		expect(compareCardsBy("name", lists, noPrice)(a, b)).toBeGreaterThan(0);
	});

	it.each([
		["artist", 1],
		["collectorNumber", 1],
		["color", -1],
		["manaValue", 1],
		["quantity", -1],
		["dateAdded", 1],
		["dateModified", -1],
		["rarity", -1],
		["price", -1],
		["set", -1],
		["type", 1],
		["releasedAt", -1],
	] as const)("sorts by %s in the expected direction", (sortBy, expectedSign) => {
		const result = compareCardsBy(sortBy, lists, priceUsdOf)(a, b);
		expect(Math.sign(result)).toBe(expectedSign);
	});

	it("resolves listName sort against the collection's lists", () => {
		// a is on "list2" (Alpha list), b on "list1" (Zeta list): "Alpha list" <
		// "Zeta list" so a must come before b.
		expect(compareCardsBy("listName", lists, noPrice)(a, b)).toBeLessThan(0);
	});
});

describe("sort options per section", () => {
	const values = (opts: { value: string }[]) => opts.map((o) => o.value);

	it("offers Price for the cards of a deck, which have real prices", () => {
		expect(values(DECK_SORT_BY_OPTIONS)).toContain("price");
	});

	it("still leaves out what a deck card does not have", () => {
		expect(values(DECK_SORT_BY_OPTIONS)).not.toContain("listName");
		expect(values(DECK_SORT_BY_OPTIONS)).not.toContain("releasedAt");
	});

	it("keeps Price for wantlist cards and leaves out the collection-only list name", () => {
		expect(values(WANTLIST_SORT_BY_OPTIONS)).toContain("price");
		expect(values(WANTLIST_SORT_BY_OPTIONS)).not.toContain("listName");
	});
});

describe("sorting by the displayed price", () => {
	type PricedSortable = SortableCard & Parameters<typeof toDeckPricedCard>[0];
	const priced = (overrides: Partial<PricedSortable>): PricedSortable => ({
		...makeCard(),
		finish: "regular",
		...overrides,
	});
	const displayed = (currency: "usd" | "eur") => (c: PricedSortable) =>
		getCardPriceNumber(toDeckPricedCard(c), currency);
	const order = (cards: PricedSortable[], currency: "usd" | "eur") =>
		groupAndSortCards(cards, "none", "price", false, false, lists, displayed(currency))[0].cards.map((c) => c.name);

	it("uses the foil price for a foil copy", () => {
		const regular = priced({ name: "Regular", priceUsd: "5.00", priceUsdFoil: "6.00" });
		const foil = priced({ name: "Foil", finish: "foiled", priceUsd: "0.10", priceUsdFoil: "30.00" });
		expect(order([foil, regular], "usd")).toEqual(["Regular", "Foil"]);
	});

	it("sorts by the display currency, not always by USD", () => {
		const a = priced({ name: "A", priceUsd: "10.00", priceEur: "5.00" });
		const b = priced({ name: "B", priceUsd: "8.00", priceEur: "7.00" });
		expect(order([a, b], "usd")).toEqual(["B", "A"]);
		expect(order([a, b], "eur")).toEqual(["A", "B"]);
	});

	it("keeps a card that only has a EUR price in its place instead of putting it first", () => {
		const eurOnly = priced({ name: "EurOnly", priceUsd: "", priceEur: "3.00" });
		const cheap = priced({ name: "Cheap", priceUsd: "1.00", priceEur: "1.00" });
		const dear = priced({ name: "Dear", priceUsd: "5.00", priceEur: "5.00" });
		expect(order([dear, eurOnly, cheap], "eur")).toEqual(["Cheap", "EurOnly", "Dear"]);
	});

	it("treats a proxy as free, whatever price Scryfall lists for the printing", () => {
		const proxy = priced({ name: "Proxy", finish: "proxy", priceUsd: "40.00" });
		const real = priced({ name: "Real", priceUsd: "0.50" });
		expect(order([real, proxy], "usd")).toEqual(["Proxy", "Real"]);
	});

	it("puts the most expensive first when the order is reversed, within each group", () => {
		const cheap = priced({ name: "Cheap", rarity: "rare", priceUsd: "1.00" });
		const dear = priced({ name: "Dear", rarity: "rare", priceUsd: "9.00" });
		const other = priced({ name: "Other", rarity: "common", priceUsd: "50.00" });
		const groups = groupAndSortCards([cheap, other, dear], "rarity", "price", true, false, lists, displayed("usd"));
		expect(groups.map((g) => g.cards.map((c) => c.name))).toEqual([["Other"], ["Dear", "Cheap"]]);
	});
});

describe("groupAndSortCards", () => {
	const cards: SortableCard[] = [
		makeCard({ name: "Bolt", rarity: "common", colors: ["R"], manaValue: 1 }),
		makeCard({ name: "Ancestral", rarity: "mythic", colors: ["U"], manaValue: 1 }),
		makeCard({ name: "Colorless Golem", rarity: "uncommon", colors: [], typeLine: "Artifact" }),
	];

	it("returns a single unlabeled group when not grouping, sorted per sortBy", () => {
		const groups = groupAndSortCards(cards, "none", "name", false, false, lists, noPrice);
		expect(groups).toHaveLength(1);
		expect(groups[0].label).toBe("");
		expect(groups[0].cards.map((c) => c.name)).toEqual(["Ancestral", "Bolt", "Colorless Golem"]);
	});

	it("respects sortReverse within groups", () => {
		const groups = groupAndSortCards(cards, "none", "name", true, false, lists, noPrice);
		expect(groups[0].cards.map((c) => c.name)).toEqual(["Colorless Golem", "Bolt", "Ancestral"]);
	});

	it("groups by rarity in RARITY_ORDER (common, uncommon, mythic)", () => {
		const groups = groupAndSortCards(cards, "rarity", "name", false, false, lists, noPrice);
		expect(groups.map((g) => g.label)).toEqual(["Common", "Uncommon", "Mythic"]);
	});

	it("reverses group order when groupReverse is set", () => {
		const groups = groupAndSortCards(cards, "rarity", "name", false, true, lists, noPrice);
		expect(groups.map((g) => g.label)).toEqual(["Mythic", "Uncommon", "Common"]);
	});

	it("attaches colorKeys for single-color groups and the Colorless special case", () => {
		const groups = groupAndSortCards(cards, "color", "name", false, false, lists, noPrice);
		const colorless = groups.find((g) => g.label === "Colorless");
		expect(colorless?.colorKeys).toEqual(["C"]);
		const red = groups.find((g) => g.label === "Red");
		expect(red?.colorKeys).toEqual(["R"]);
	});
});

describe("estimateStackColumnHeight", () => {
	// Recomputed independently of the module's internal constants (not an
	// import) so that this test truly detects a change in the card
	// ratio/overlap, not just that it "matches what the code already does".
	const HEADER = 47;
	const W = 220;
	const cardHeight = W * (680 / 488);
	const sliverHeight = cardHeight - 1.2 * W;

	it("a single-card pile is just the header plus one full card, no sliver", () => {
		expect(estimateStackColumnHeight(1)).toBeCloseTo(HEADER + cardHeight, 5);
	});

	it("adds exactly one sliver height per card beyond the first", () => {
		expect(estimateStackColumnHeight(5)).toBeCloseTo(HEADER + cardHeight + 4 * sliverHeight, 5);
		expect(estimateStackColumnHeight(45)).toBeCloseTo(HEADER + cardHeight + 44 * sliverHeight, 5);
	});

	it("treats a zero/negative count the same as a single card", () => {
		expect(estimateStackColumnHeight(0)).toBe(estimateStackColumnHeight(1));
		expect(estimateStackColumnHeight(-3)).toBe(estimateStackColumnHeight(1));
	});

	it("is strictly increasing with card count", () => {
		const heights = [1, 2, 5, 10, 45].map(estimateStackColumnHeight);
		for (let i = 1; i < heights.length; i++) {
			expect(heights[i]).toBeGreaterThan(heights[i - 1]);
		}
	});

	// The real disparity that made the number of columns collapse that
	// column-fill: balance chose to populate for "Group by Type" (see
	// docs/history/deck-stats-and-stacks-views.md) — a single group much
	// longer than the others sets a target column height that balance could
	// never bring back down.
	it("a 45-card pile is dramatically taller than four separate 4-card piles combined", () => {
		expect(estimateStackColumnHeight(45)).toBeGreaterThan(estimateStackColumnHeight(4) * 4);
	});
});

describe("effectiveViewMode", () => {
	it("falls back to list on a phone for the modes whose buttons are hidden there", () => {
		expect(effectiveViewMode("grid", true)).toBe("list");
		expect(effectiveViewMode("table", true)).toBe("list");
		expect(effectiveViewMode("stacks", true)).toBe("list");
	});

	it("keeps the two modes a phone offers", () => {
		expect(effectiveViewMode("list", true)).toBe("list");
		expect(effectiveViewMode("card", true)).toBe("card");
	});

	it("never changes anything off a phone", () => {
		for (const mode of ["list", "grid", "table", "card", "stacks"] as const) {
			expect(effectiveViewMode(mode, false)).toBe(mode);
		}
	});
});

describe("a name sort and a group by name follow the displayed name", () => {
	const cards = [
		makeCard({ name: "Rocky Rebuke" }),
		makeCard({ name: "Sol Ring" }),
		makeCard({ name: "Arc Lightning" }),
	];
	// "Rocky Rebuke" is displayed as its French printed name
	const nameOf = (c: SortableCard) => (c.name === "Rocky Rebuke" ? "Blâme de pierre" : c.name);

	it("sorts on the displayed name", () => {
		const byEnglish = [...cards].sort(compareCardsBy("name", lists, noPrice)).map((c) => c.name);
		expect(byEnglish).toEqual(["Arc Lightning", "Rocky Rebuke", "Sol Ring"]);
		// a printed name that sorts after "Sol Ring" moves the copy to the end
		const moved = (c: SortableCard) => (c.name === "Rocky Rebuke" ? "Zèbre" : c.name);
		const byDisplayed = [...cards].sort(compareCardsBy("name", lists, noPrice, moved)).map((c) => c.name);
		expect(byDisplayed).toEqual(["Arc Lightning", "Sol Ring", "Rocky Rebuke"]);
	});

	it("labels and orders a group by name with the displayed name's first letter", () => {
		expect(groupLabelFor("name", cards[0])).toBe("R");
		expect(groupLabelFor("name", cards[0], nameOf)).toBe("B");
		expect(groupSortValue("name", cards[0], nameOf)).toBe("Blâme de pierre");
		const groups = groupAndSortCards(cards, "name", "name", false, false, lists, noPrice, nameOf);
		expect(groups.map((g) => g.label)).toEqual(["A", "B", "S"]);
	});

	it("keeps the English name when no function is given", () => {
		const groups = groupAndSortCards(cards, "name", "name", false, false, lists, noPrice);
		expect(groups.map((g) => g.label)).toEqual(["A", "R", "S"]);
	});
});

describe("language", () => {
	const copies = [
		makeCard({ name: "Opt", language: "ja" }),
		makeCard({ name: "Shock", language: "" }),
		makeCard({ name: "Duress", language: "fr" }),
		makeCard({ name: "Negate", language: "zhs" }),
		makeCard({ name: "Bolt", language: "fr" }),
		makeCard({ name: "Abrade", language: "xx" }),
		makeCard({ name: "Cancel", language: "en" }),
		makeCard({ name: "Dismiss" }),
		makeCard({ name: "Essence Scatter", language: "de" }),
	];
	const names = (cards: SortableCard[]) => cards.map((c) => c.name);

	it("sorts by the language's English name, then by card name, copies with no language last", () => {
		// Chinese, English, French, German, Japanese: the NAMES' order, not the codes' (de < en < fr < ja < zhs)
		expect(names([...copies].sort(compareCardsBy("language", lists, noPrice)))).toEqual([
			"Negate",
			"Cancel",
			"Bolt",
			"Duress",
			"Essence Scatter",
			"Opt",
			"Abrade",
			"Dismiss",
			"Shock",
		]);
	});

	it("breaks a tie on the displayed name", () => {
		const nameOf = (c: SortableCard) => (c.name === "Bolt" ? "Éclair" : c.name);
		const french = copies.filter((c) => c.language === "fr");
		expect(names([...french].sort(compareCardsBy("language", lists, noPrice, nameOf)))).toEqual(["Duress", "Bolt"]);
	});

	it("groups under the language's name, with its code for the flag", () => {
		const groups = groupAndSortCards(copies, "language", "name", false, false, lists, noPrice);
		expect(groups.map((g) => [g.label, g.languageKey, g.cards.length])).toEqual([
			["Chinese (Simplified)", "zhs", 1],
			["English", "en", 1],
			["French", "fr", 2],
			["German", "de", 1],
			["Japanese", "ja", 1],
			["No language", undefined, 3],
		]);
	});

	it("orders the cards of a language group by the chosen sort", () => {
		const groups = groupAndSortCards(copies, "language", "name", true, false, lists, noPrice);
		expect(names(groups.find((g) => g.label === "French")!.cards)).toEqual(["Duress", "Bolt"]);
	});

	it("reverses the order of the groups", () => {
		const groups = groupAndSortCards(copies, "language", "name", false, true, lists, noPrice);
		expect(groups[0].label).toBe("No language");
		expect(groups[groups.length - 1].label).toBe("Chinese (Simplified)");
	});

	it("gives a flag key to a group by language only", () => {
		const groups = groupAndSortCards(copies, "rarity", "name", false, false, lists, noPrice);
		expect(groups.every((g) => g.languageKey === undefined)).toBe(true);
	});

	it("is offered for the cards of a list and of a deck, never for wanted cards, which have none", () => {
		const values = (opts: { value: string }[]) => opts.map((o) => o.value);
		for (const offered of [GROUP_BY_OPTIONS, DECK_GROUP_BY_OPTIONS, SORT_BY_OPTIONS, DECK_SORT_BY_OPTIONS]) {
			expect(values(offered)).toContain("language");
		}
		expect(values(WANTLIST_GROUP_BY_OPTIONS)).not.toContain("language");
		expect(values(WANTLIST_SORT_BY_OPTIONS)).not.toContain("language");
		expect(values(WANTLIST_GROUP_BY_OPTIONS)).toEqual(values(GROUP_BY_OPTIONS).filter((v) => v !== "language"));
	});
});

describe("isTokenCard", () => {
	const is = (typeLine: string, setName = "Dominaria") => isTokenCard({ typeLine, setName });

	it("reads a token or an emblem in the type line, whatever the set it is filed in", () => {
		expect(is("Token Creature — Goblin")).toBe(true);
		expect(is("Token Legendary Artifact Creature — Construct")).toBe(true);
		expect(is("Token Enchantment — Aura Role // Token Enchantment — Aura Role", "The List")).toBe(true);
		expect(is("Emblem — Ajani")).toBe(true);
		expect(is("Emblem // Card")).toBe(true);
	});

	it("takes the helper cards of a token set, which say neither", () => {
		expect(is("Card", "The Hobbit Tokens")).toBe(true);
		expect(is("Dungeon", "Adventures in the Forgotten Realms Tokens")).toBe(true);
	});

	it("calls neither a card nor an art card or a substitute card a token", () => {
		expect(is("Creature — Goblin")).toBe(false);
		// A card that makes tokens is not one.
		expect(is("Sorcery")).toBe(false);
		expect(is("Card // Card", "Tales of Middle-earth Art Series")).toBe(false);
		expect(is("Card", "Kamigawa: Neon Dynasty Substitute Cards")).toBe(false);
		expect(is("")).toBe(false);
	});
});

describe("goesWithTokens", () => {
	const goes = (typeLine: string, setName = "Dominaria") => goesWithTokens({ typeLine, setName });

	it("takes the tokens", () => {
		expect(goes("Token Creature — Goblin")).toBe(true);
		expect(goes("Dungeon", "Adventures in the Forgotten Realms Tokens")).toBe(true);
	});

	it("takes the art cards, substitute cards, minigames and theme cards, whatever their set is called", () => {
		expect(goes("Card // Card", "Tales of Middle-earth Art Series")).toBe(true);
		// Scryfall's own spelling of that set.
		expect(goes("Card", "Marvel Super Heroes Substitue Cards")).toBe(true);
		expect(goes("Card", "The Lord of the Rings: Tales of Middle-earth Minigames")).toBe(true);
		expect(goes("Card", "Jumpstart 2022 Front Cards")).toBe(true);
	});

	it("takes no card one plays with", () => {
		expect(goes("Creature — Goblin")).toBe(false);
		expect(goes("Legendary Creature — Cardassian Rogue", "Star Trek")).toBe(false);
		expect(goes("Instant // Land")).toBe(false);
		expect(goes("")).toBe(false);
	});
});

describe("topCountTitle", () => {
	const card = { typeLine: "Creature — Goblin", setName: "Dominaria" };
	const token = { typeLine: "Token Creature — Goblin", setName: "Dominaria Tokens" };
	const art = { typeLine: "Card // Card", setName: "Tales of Middle-earth Art Series" };
	const counted = (pool: (typeof card)[]) => {
		const title = topCountTitle(pool);
		return { noun: title.noun, count: pool.filter(title.counts).length };
	};

	it("counts the cards without the last block", () => {
		expect(counted([card, token, art, card])).toEqual({ noun: "card", count: 2 });
	});

	it("counts tokens, and calls them so, in a view that holds nothing else", () => {
		expect(counted([token, token])).toEqual({ noun: "token", count: 2 });
	});

	it("calls a view of art cards, with or without tokens among them, a view of cards", () => {
		expect(counted([art, art])).toEqual({ noun: "card", count: 2 });
		expect(counted([art, token])).toEqual({ noun: "card", count: 2 });
	});

	it("counts no cards in an empty view", () => {
		expect(counted([])).toEqual({ noun: "card", count: 0 });
	});
});

describe("groupAndSortWithTokensLast", () => {
	const card = (name: string, collectorNumber: string, extra: Partial<SortableCard> = {}) =>
		makeCard({ name, collectorNumber, ...extra });
	const token = (name: string, collectorNumber: string, extra: Partial<SortableCard> = {}) =>
		card(name, collectorNumber, { typeLine: "Token Creature — Goblin", setName: "Set Tokens", ...extra });
	const mixed = [
		card("Ten", "10", { colors: ["W"] }),
		token("Token two", "2", { colors: ["W"] }),
		card("One", "1", { colors: ["U"] }),
		token("Token one", "1"),
		card("Three", "3", { colors: ["W"] }),
	];
	const names = (groups: CardGroup<SortableCard>[]) => groups.map((g) => g.cards.map((c) => c.name));

	it("puts the tokens in a last block of their own instead of among the collector numbers", () => {
		const groups = groupAndSortWithTokensLast(mixed, mixed, "none", "collectorNumber", false, false, lists, noPrice);
		expect(names(groups)).toEqual([
			["One", "Three", "Ten"],
			["Token one", "Token two"],
		]);
		expect(groups.map((g) => !!g.isTokens)).toEqual([false, true]);
		expect(groups[1].label).toBe("");
	});

	it("keeps them last when the sort is reversed, and sorts them the same way", () => {
		const groups = groupAndSortWithTokensLast(mixed, mixed, "none", "collectorNumber", true, false, lists, noPrice);
		expect(names(groups)).toEqual([
			["Ten", "Three", "One"],
			["Token two", "Token one"],
		]);
	});

	it("groups the cards only, and keeps the tokens last when the groups are reversed", () => {
		const groups = groupAndSortWithTokensLast(mixed, mixed, "color", "collectorNumber", false, true, lists, noPrice);
		expect(groups.map((g) => g.label)).toEqual(["Blue", "White", ""]);
		expect(names(groups)[2]).toEqual(["Token one", "Token two"]);
		expect(groups[2].isTokens).toBe(true);
	});

	it("sends art cards to the last block with the tokens, and groups a list of art cards like any other", () => {
		const artCard = (name: string, collectorNumber: string) =>
			card(name, collectorNumber, { typeLine: "Card // Card", setName: "Set Art Series" });
		const withArt = [...mixed, artCard("Art", "5")];
		const groups = groupAndSortWithTokensLast(withArt, withArt, "none", "collectorNumber", false, false, lists, noPrice);
		expect(names(groups)[1]).toEqual(["Token one", "Token two", "Art"]);
		const artOnly = [artCard("Art two", "2"), artCard("Art one", "1")];
		const alone = groupAndSortWithTokensLast(artOnly, artOnly, "set", "collectorNumber", false, false, lists, noPrice);
		expect(alone.map((g) => [g.label, !!g.isTokens])).toEqual([["Set Art Series", false]]);
	});

	it("groups a view that holds only tokens like any other", () => {
		const tokens = mixed.filter(isTokenCard);
		const groups = groupAndSortWithTokensLast(tokens, tokens, "color", "name", false, false, lists, noPrice);
		expect(groups.map((g) => g.label)).toEqual(["White", "Colorless"]);
		expect(groups.some((g) => g.isTokens)).toBe(false);
	});

	it("keeps the two blocks when a search keeps only tokens of a view that holds cards", () => {
		const found = mixed.filter(isTokenCard);
		const groups = groupAndSortWithTokensLast(mixed, found, "color", "name", false, false, lists, noPrice);
		expect(groups.map((g) => [g.label, !!g.isTokens])).toEqual([["", true]]);
	});

	it("adds no empty block, and nothing at all when a search keeps nothing", () => {
		const cards = mixed.filter((c) => !isTokenCard(c));
		expect(groupAndSortWithTokensLast(mixed, cards, "none", "name", false, false, lists, noPrice)).toHaveLength(1);
		expect(groupAndSortWithTokensLast(mixed, [], "none", "name", false, false, lists, noPrice)).toEqual([]);
		// An empty view answers what groupAndSortCards answers.
		expect(groupAndSortWithTokensLast([], [], "none", "name", false, false, lists, noPrice)).toEqual(
			groupAndSortCards([], "none", "name", false, false, lists, noPrice)
		);
	});

	it("stays last through pagination, with its mark", () => {
		const groups = groupAndSortWithTokensLast(mixed, mixed, "none", "name", false, false, lists, noPrice);
		expect(sliceGroupsForRender(groups, 3)).toHaveLength(1);
		const sliced = sliceGroupsForRender(groups, 4);
		expect(sliced[1].isTokens).toBe(true);
		expect(sliced[1].cards).toHaveLength(1);
	});
});

describe("withRecentlyAdded", () => {
	const card = (id: string) => ({ id });
	const groups = () => [{ label: "Common", cards: [card("a"), card("b"), card("c")] }];
	const all = [card("a"), card("b"), card("c")];

	it("pins the recent cards first, the latest first, and leaves them in their own group", () => {
		const out = withRecentlyAdded(groups(), all, new Set(["a", "c"]), "rarity");
		expect(out.map((g) => g.label)).toEqual(["Recently added", "Common"]);
		expect(out[0].isRecentlyAdded).toBe(true);
		expect(out[0].cards.map((c) => c.id)).toEqual(["c", "a"]);
		expect(out[1].cards.map((c) => c.id)).toEqual(["a", "b", "c"]);
	});

	it("shows only the recent cards the search keeps", () => {
		const out = withRecentlyAdded(groups(), [card("b")], new Set(["a", "b", "z"]), "rarity");
		expect(out[0].cards.map((c) => c.id)).toEqual(["b"]);
	});

	it("adds no group for a flat list, for none added, or for none of them shown", () => {
		const before = groups();
		expect(withRecentlyAdded(before, all, new Set(["a"]), "none")).toBe(before);
		expect(withRecentlyAdded(before, all, new Set(), "rarity")).toBe(before);
		expect(withRecentlyAdded(before, [], new Set(["a"]), "rarity")).toBe(before);
	});
});
