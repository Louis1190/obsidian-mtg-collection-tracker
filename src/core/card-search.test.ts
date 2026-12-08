import { describe, it, expect } from "vitest";
import {
	categorizeToken,
	colorTokenMatches,
	rarityTokenMatches,
	languageTokenMatches,
	conditionTokenMatches,
	foilTokenMatches,
	typeTokenMatches,
	artistTokenMatches,
	setTokenMatches,
	cardNumTokenMatches,
	keywordTokenMatches,
	textTokenMatches,
	matchNumericField,
	parseNumericToken,
	numericTokenMatches,
	isNegatedToken,
	stripNegation,
	isExactToken,
	stripExact,
	chipTokenToScryfallClause,
	buildScryfallQueryFromChips,
	extractExactLookupHints,
	requestedSetCodes,
	cardMatchesTokens,
	recognizeKeywordToken,
	SearchableCard,
	SUGGESTABLE_KEYWORDS,
	legalityTokenMatches,
	tokensNeedLegalityData,
	LEGALITY_SEARCH_FORMATS,
	borderTokenMatches,
	BORDER_SEARCH_OPTIONS,
	oracleTokenMatches,
	hasUnclosedQuote,
	stripQuotesFromCommittedToken,
	describeSearchFilters,
	legalityStatusClass,
	deckLegalityBadge,
	IDENTITY_SUGGESTIONS,
	isIdentityToken,
	CATEGORY_LABELS,
	parseTypeToken,
} from "./card-search";
import { CARD_SUBTYPES } from "./card-subtypes";

function makeSearchableCard(overrides: Partial<SearchableCard> = {}): SearchableCard {
	return {
		name: "Lightning Bolt",
		rarity: "common",
		typeLine: "Instant",
		setName: "Set",
		setCode: "set",
		collectorNumber: "1",
		artist: "Christopher Rush",
		colors: ["R"],
		...overrides,
	};
}

describe("categorizeToken", () => {
	it.each([
		["", "text"],
		["artist:John Avon", "artist"],
		["set:mid", "set"],
		["#235", "cardnum"],
		["#235a", "cardnum"],
		["cmc>3", "numeric_cmc"],
		["price<=5", "numeric_price"],
		["qty>=2", "numeric_qty"],
		["added=2026-01-01", "numeric_added"],
		["white", "color"],
		["mythic", "rarity"],
		["french", "language"],
		["nm", "condition"],
		["etched", "foil"],
		["recent", "recentlyadded"],
		["legal:modern", "legality"],
		["legal:", "legality"],
		["banned:legacy", "legality"],
		["restricted:vintage", "legality"],
		["border:showcase", "border"],
		["border:", "border"],
		["oracle:draw a card", "oracle"],
		["oracle:", "oracle"],
		["creature", "type"],
		["flying", "keyword"],
		["xyznonsense", "text"],
	])("categorizes %s as %s", (token, expected) => {
		expect(categorizeToken(token)).toBe(expected);
	});
});

describe("colorTokenMatches", () => {
	it("matches a card that has the named color", () => {
		expect(colorTokenMatches(makeSearchableCard({ colors: ["W"] }), "white")).toBe(true);
		expect(colorTokenMatches(makeSearchableCard({ colors: ["U"] }), "white")).toBe(false);
	});

	it("matches multicolor for 2+ colors", () => {
		expect(colorTokenMatches(makeSearchableCard({ colors: ["W", "U"] }), "multicolor")).toBe(true);
		expect(colorTokenMatches(makeSearchableCard({ colors: ["W"] }), "multicolor")).toBe(false);
	});

	it("matches colorless only for a non-land card with no colors", () => {
		expect(
			colorTokenMatches(makeSearchableCard({ colors: [], typeLine: "Artifact" }), "colorless")
		).toBe(true);
	});

	it("does not match colorless for a colorless land (excluded, same as colorGroupLabel)", () => {
		expect(colorTokenMatches(makeSearchableCard({ colors: [], typeLine: "Land" }), "colorless")).toBe(
			false
		);
	});
});

describe("rarityTokenMatches", () => {
	it("prefix-matches the card's rarity", () => {
		expect(rarityTokenMatches(makeSearchableCard({ rarity: "rare" }), "rare")).toBe(true);
		expect(rarityTokenMatches(makeSearchableCard({ rarity: "rare" }), "myth")).toBe(false);
	});
});

describe("languageTokenMatches", () => {
	it("matches the card's language, defaulting to English", () => {
		expect(languageTokenMatches(makeSearchableCard({ language: "fr" }), "french")).toBe(true);
		expect(languageTokenMatches(makeSearchableCard({ language: undefined }), "english")).toBe(true);
	});
});

describe("conditionTokenMatches", () => {
	it("matches via any of a condition's known keywords", () => {
		expect(conditionTokenMatches(makeSearchableCard({ condition: "NM" }), "near")).toBe(true);
		// "mint" alone now designates MT (Mint), a tier distinct from NM since the
		// switch to the Cardmarket scale — see CONDITION_SEARCH_ENTRIES.
		expect(conditionTokenMatches(makeSearchableCard({ condition: "MT" }), "mint")).toBe(true);
	});

	it("matches 'none' for an empty/missing condition", () => {
		expect(conditionTokenMatches(makeSearchableCard({ condition: "" }), "none")).toBe(true);
		expect(conditionTokenMatches(makeSearchableCard({ condition: undefined }), "none")).toBe(true);
	});
});

describe("foilTokenMatches", () => {
	it("matches etched/surged/proxy only against their exact finish", () => {
		expect(foilTokenMatches(makeSearchableCard({ finish: "etched" }), "etched")).toBe(true);
		expect(foilTokenMatches(makeSearchableCard({ finish: "surged" }), "surge")).toBe(true);
		expect(foilTokenMatches(makeSearchableCard({ finish: "proxy" }), "proxy")).toBe(true);
	});

	it("matches nonfoil for regular or proxy", () => {
		expect(foilTokenMatches(makeSearchableCard({ finish: "regular" }), "nonfoil")).toBe(true);
		expect(foilTokenMatches(makeSearchableCard({ finish: "proxy" }), "nonfoil")).toBe(true);
		expect(foilTokenMatches(makeSearchableCard({ finish: "foiled" }), "nonfoil")).toBe(false);
	});

	it("matches 'foil' for any finish with a foil look, including etched and surged", () => {
		expect(foilTokenMatches(makeSearchableCard({ finish: "foiled" }), "foil")).toBe(true);
		expect(foilTokenMatches(makeSearchableCard({ finish: "etched" }), "foil")).toBe(true);
		expect(foilTokenMatches(makeSearchableCard({ finish: "surged" }), "foil")).toBe(true);
		expect(foilTokenMatches(makeSearchableCard({ finish: "regular" }), "foil")).toBe(false);
	});

	it("defaults a missing finish to regular", () => {
		expect(foilTokenMatches(makeSearchableCard({ finish: undefined }), "foil")).toBe(false);
	});
});

describe("legalityTokenMatches", () => {
	const legalMap: Map<string, Record<string, string>> = new Map([
		["abc123", { modern: "legal", standard: "not_legal", legacy: "banned" }],
	]);

	it("matches only when the resolved format's status is exactly 'legal'", () => {
		const card = makeSearchableCard({ scryfallId: "abc123" });
		expect(legalityTokenMatches(card, "legal:modern", legalMap)).toBe(true);
		expect(legalityTokenMatches(card, "legal:standard", legalMap)).toBe(false);
		expect(legalityTokenMatches(card, "legal:legacy", legalMap)).toBe(false);
	});

	it("resolves the format by prefix, on either the key or the display label", () => {
		const card = makeSearchableCard({ scryfallId: "abc123" });
		expect(legalityTokenMatches(card, "legal:mod", legalMap)).toBe(true);
		// "tlr" (key) has the label "Tiny Leaders" — it doesn't start with "tlr"
		// but with "tiny", so only label resolution can make this prefix match.
		const tinyLeadersMap: Map<string, Record<string, string>> = new Map([["abc123", { tlr: "legal" }]]);
		expect(legalityTokenMatches(card, "legal:tiny", tinyLeadersMap)).toBe(true);
	});

	it("never matches (positively) when the card's legalities aren't in the map yet", () => {
		const card = makeSearchableCard({ scryfallId: "not-fetched-yet" });
		expect(legalityTokenMatches(card, "legal:modern", legalMap)).toBe(false);
	});

	it("never matches without a scryfallId, an unrecognized format, or a bare 'legal:'", () => {
		expect(legalityTokenMatches(makeSearchableCard({ scryfallId: undefined }), "legal:modern", legalMap)).toBe(
			false
		);
		expect(legalityTokenMatches(makeSearchableCard({ scryfallId: "abc123" }), "legal:xyz", legalMap)).toBe(
			false
		);
		expect(legalityTokenMatches(makeSearchableCard({ scryfallId: "abc123" }), "legal:", legalMap)).toBe(false);
		expect(legalityTokenMatches(makeSearchableCard({ scryfallId: "abc123" }), "modern", legalMap)).toBe(false);
	});

	it("covers every LEGALITY_SEARCH_FORMATS key against a real legalities-shaped object", () => {
		// A key missing/misspelled in LEGALITY_SEARCH_FORMATS wouldn't break
		// anything visible (just "never legal") — this test would catch it by
		// explicitly checking each format against an object where all the keys are
		// "legal".
		const allLegal = Object.fromEntries(LEGALITY_SEARCH_FORMATS.map((f) => [f.key, "legal"]));
		const map = new Map([["abc123", allLegal]]);
		const card = makeSearchableCard({ scryfallId: "abc123" });
		LEGALITY_SEARCH_FORMATS.forEach((f) => {
			expect(legalityTokenMatches(card, `legal:${f.key}`, map)).toBe(true);
		});
	});

	// "banned:"/"restricted:" share legalityTokenMatches with "legal:" (see
	// LEGALITY_STATUS_PREFIXES, card-search.ts) — checks that the status
	// searched for is the one actually compared, not always "legal".
	it("matches 'banned:'/'restricted:' against their own status, not 'legal'", () => {
		const card = makeSearchableCard({ scryfallId: "abc123" });
		expect(legalityTokenMatches(card, "banned:legacy", legalMap)).toBe(true);
		expect(legalityTokenMatches(card, "banned:modern", legalMap)).toBe(false);
		expect(legalityTokenMatches(card, "restricted:modern", legalMap)).toBe(false);
		const restrictedMap: Map<string, Record<string, string>> = new Map([
			["abc123", { vintage: "restricted" }],
		]);
		expect(legalityTokenMatches(card, "restricted:vintage", restrictedMap)).toBe(true);
		expect(legalityTokenMatches(card, "legal:vintage", restrictedMap)).toBe(false);
		expect(legalityTokenMatches(card, "banned:vintage", restrictedMap)).toBe(false);
	});

	it("covers every LEGALITY_SEARCH_FORMATS key for 'banned:' and 'restricted:' too", () => {
		const card = makeSearchableCard({ scryfallId: "abc123" });
		const allBanned = Object.fromEntries(LEGALITY_SEARCH_FORMATS.map((f) => [f.key, "banned"]));
		const bannedMap = new Map([["abc123", allBanned]]);
		LEGALITY_SEARCH_FORMATS.forEach((f) => {
			expect(legalityTokenMatches(card, `banned:${f.key}`, bannedMap)).toBe(true);
			expect(legalityTokenMatches(card, `legal:${f.key}`, bannedMap)).toBe(false);
		});
		const allRestricted = Object.fromEntries(
			LEGALITY_SEARCH_FORMATS.map((f) => [f.key, "restricted"])
		);
		const restrictedMap = new Map([["abc123", allRestricted]]);
		LEGALITY_SEARCH_FORMATS.forEach((f) => {
			expect(legalityTokenMatches(card, `restricted:${f.key}`, restrictedMap)).toBe(true);
			expect(legalityTokenMatches(card, `legal:${f.key}`, restrictedMap)).toBe(false);
		});
	});
});

describe("legalityStatusClass", () => {
	it("maps legal/restricted/banned to their own tile class", () => {
		expect(legalityStatusClass("legal")).toBe("is-legal");
		expect(legalityStatusClass("restricted")).toBe("is-restricted");
		expect(legalityStatusClass("banned")).toBe("is-banned");
	});

	it("returns null for 'not_legal' and any unknown/missing value (neutral tile look)", () => {
		expect(legalityStatusClass("not_legal")).toBeNull();
		expect(legalityStatusClass(undefined)).toBeNull();
		expect(legalityStatusClass("something_unexpected")).toBeNull();
	});
});

describe("deckLegalityBadge", () => {
	it("maps legal/restricted/banned to their own badge class with a descriptive title", () => {
		expect(deckLegalityBadge("legal", "Commander")).toEqual({
			cls: "is-legal",
			title: "Legal in Commander",
		});
		expect(deckLegalityBadge("restricted", "Vintage")).toEqual({
			cls: "is-restricted",
			title: "Restricted in Vintage",
		});
		expect(deckLegalityBadge("banned", "Modern")).toEqual({
			cls: "is-banned",
			title: "Banned in Modern",
		});
	});

	it("treats 'not_legal' as a real, distinct status (unlike legalityStatusClass)", () => {
		expect(deckLegalityBadge("not_legal", "Standard")).toEqual({
			cls: "is-not-legal",
			title: "Not legal in Standard",
		});
	});

	it("returns null when the status isn't known yet or is unrecognized", () => {
		expect(deckLegalityBadge(undefined, "Commander")).toBeNull();
		expect(deckLegalityBadge("something_unexpected", "Commander")).toBeNull();
	});
});

describe("borderTokenMatches", () => {
	it("matches a border color value against borderColor", () => {
		expect(borderTokenMatches(makeSearchableCard({ borderColor: "black" }), "border:black")).toBe(true);
		expect(borderTokenMatches(makeSearchableCard({ borderColor: "white" }), "border:black")).toBe(false);
		expect(borderTokenMatches(makeSearchableCard({ borderColor: "borderless" }), "border:borderless")).toBe(
			true
		);
	});

	it("matches extended/showcase against frameEffects, not borderColor", () => {
		const extended = makeSearchableCard({ borderColor: "black", frameEffects: ["legendary", "extendedart"] });
		expect(borderTokenMatches(extended, "border:extended")).toBe(true);
		expect(borderTokenMatches(extended, "border:showcase")).toBe(false);
		const showcase = makeSearchableCard({ borderColor: "borderless", frameEffects: ["showcase"] });
		expect(borderTokenMatches(showcase, "border:showcase")).toBe(true);
	});

	it("matches retro against frame, not a frameEffect or borderColor", () => {
		expect(borderTokenMatches(makeSearchableCard({ frame: "1997" }), "border:retro")).toBe(true);
		expect(borderTokenMatches(makeSearchableCard({ frame: "2015" }), "border:retro")).toBe(false);
	});

	it("resolves the option by prefix, on either the value or the display label", () => {
		const card = makeSearchableCard({ borderColor: "borderless" });
		expect(borderTokenMatches(card, "border:border")).toBe(true);
		// "showcase" (value) and its label "Showcase" coincide here, so we rather
		// check a case where only the label tells them apart (e.g. "Extended Art"
		// has a space, "extended" alone only appears in value/label both — used
		// "yellow" vs its label "Yellow Border" instead, "yellow bo" only matches
		// through the label).
		expect(borderTokenMatches(makeSearchableCard({ borderColor: "yellow" }), "border:yellow bo")).toBe(true);
	});

	it("never matches a card not yet backfilled (borderColor/frame/frameEffects all undefined)", () => {
		const card = makeSearchableCard({ borderColor: undefined, frame: undefined, frameEffects: undefined });
		BORDER_SEARCH_OPTIONS.forEach((o) => {
			expect(borderTokenMatches(card, `border:${o.value}`)).toBe(false);
		});
	});

	it("never matches an unrecognized value, a bare 'border:', or a token without the prefix", () => {
		expect(borderTokenMatches(makeSearchableCard({ borderColor: "black" }), "border:xyz")).toBe(false);
		expect(borderTokenMatches(makeSearchableCard({ borderColor: "black" }), "border:")).toBe(false);
		expect(borderTokenMatches(makeSearchableCard({ borderColor: "black" }), "black")).toBe(false);
	});

	it("covers every BORDER_SEARCH_OPTIONS entry against a real card-shaped object", () => {
		// Same safety net as the equivalent test for LEGALITY_SEARCH_FORMATS above
		// — an entry whose matches() never matches anything (a typo in a field
		// name, for example) wouldn't break anything visible, just "never found".
		BORDER_SEARCH_OPTIONS.forEach((o) => {
			const card = makeSearchableCard({
				borderColor: o.value,
				frame: o.value === "retro" ? "1997" : "2015",
				frameEffects: o.value === "extended" ? ["extendedart"] : o.value === "showcase" ? ["showcase"] : [],
			});
			expect(borderTokenMatches(card, `border:${o.value}`)).toBe(true);
		});
	});
});

describe("oracleTokenMatches", () => {
	it("matches a substring of oracleText, case-insensitively", () => {
		const card = makeSearchableCard({ oracleText: "Draw a card." });
		expect(oracleTokenMatches(card, "oracle:draw a card")).toBe(true);
		expect(oracleTokenMatches(card, "oracle:DRAW A CARD")).toBe(true);
		expect(oracleTokenMatches(card, "oracle:instant speed")).toBe(false);
	});

	it("never matches a card with no oracleText yet (not backfilled)", () => {
		expect(oracleTokenMatches(makeSearchableCard({ oracleText: undefined }), "oracle:draw")).toBe(false);
	});

	it("never matches a bare 'oracle:' or a token without the prefix", () => {
		const card = makeSearchableCard({ oracleText: "Draw a card." });
		expect(oracleTokenMatches(card, "oracle:")).toBe(false);
		expect(oracleTokenMatches(card, "draw a card")).toBe(false);
	});

	it("matches embedded mana symbol notation literally, not the English word", () => {
		// Scryfall writes the mana symbols "{C}"/"{X}" in oracle_text — documented
		// as a known limitation rather than normalized (see the comment of
		// oracleTokenMatches).
		const card = makeSearchableCard({ oracleText: "{T}: Add {C}." });
		expect(oracleTokenMatches(card, "oracle:{c}")).toBe(true);
		expect(oracleTokenMatches(card, "oracle:add mana")).toBe(false);
	});
});

describe("hasUnclosedQuote", () => {
	it("is false with no quotes, or an even count", () => {
		expect(hasUnclosedQuote("oracle:draw")).toBe(false);
		expect(hasUnclosedQuote('oracle:"draw a card"')).toBe(false);
		expect(hasUnclosedQuote('oracle:"draw a card" ')).toBe(false);
	});

	it("is true with an odd count (a still-open quoted phrase)", () => {
		expect(hasUnclosedQuote('oracle:"prevent all')).toBe(true);
		expect(hasUnclosedQuote('oracle:"prevent all ')).toBe(true);
	});
});

describe("stripQuotesFromCommittedToken", () => {
	it("unwraps a quoted oracle: value", () => {
		expect(stripQuotesFromCommittedToken('oracle:"prevent all damage"')).toBe(
			"oracle:prevent all damage"
		);
		expect(stripQuotesFromCommittedToken('-oracle:"prevent all damage"')).toBe(
			"-oracle:prevent all damage"
		);
	});

	it("leaves an unquoted oracle: value untouched", () => {
		expect(stripQuotesFromCommittedToken("oracle:reach")).toBe("oracle:reach");
	});

	it("leaves non-oracle tokens untouched, even with quotes", () => {
		expect(stripQuotesFromCommittedToken('blue')).toBe("blue");
		expect(stripQuotesFromCommittedToken('artist:"John Avon"')).toBe('artist:"John Avon"');
	});
});

describe("typeTokenMatches", () => {
	it("substring-matches the type line", () => {
		expect(typeTokenMatches(makeSearchableCard({ typeLine: "Creature — Human Wizard" }), "human")).toBe(
			true
		);
	});
});

describe("artistTokenMatches", () => {
	it("requires an exact (case-insensitive) match, not a prefix", () => {
		expect(artistTokenMatches(makeSearchableCard({ artist: "John Avon" }), "artist:john avon")).toBe(
			true
		);
		expect(artistTokenMatches(makeSearchableCard({ artist: "John Avon Jr" }), "artist:john avon")).toBe(
			false
		);
	});
});

describe("setTokenMatches / cardNumTokenMatches", () => {
	it("compares set code and collector number case-insensitively", () => {
		expect(setTokenMatches(makeSearchableCard({ setCode: "MID" }), "set:mid")).toBe(true);
		expect(cardNumTokenMatches(makeSearchableCard({ collectorNumber: "235" }), "#235")).toBe(true);
		expect(cardNumTokenMatches(makeSearchableCard({ collectorNumber: "236" }), "#235")).toBe(false);
	});
});

describe("keywordTokenMatches", () => {
	it("prefix-matches any of the card's keywords", () => {
		const card = makeSearchableCard({ keywords: ["Flying", "First strike"] });
		expect(keywordTokenMatches(card, "fly")).toBe(true);
		expect(keywordTokenMatches(card, "first")).toBe(true);
		expect(keywordTokenMatches(card, "trample")).toBe(false);
	});
});

describe("textTokenMatches", () => {
	it("matches name, type, set, artist, or keywords", () => {
		const card = makeSearchableCard({ name: "Lightning Bolt", artist: "Christopher Rush" });
		expect(textTokenMatches(card, "bolt")).toBe(true);
		expect(textTokenMatches(card, "rush")).toBe(true);
		expect(textTokenMatches(card, "nonexistent")).toBe(false);
	});

	it("matches everything for an empty token", () => {
		expect(textTokenMatches(makeSearchableCard(), "")).toBe(true);
	});
});

describe("matchNumericField", () => {
	it("prefix-matches a field alias", () => {
		expect(matchNumericField("cm")?.key).toBe("cmc");
		expect(matchNumericField("pri")?.key).toBe("price");
	});

	it("requires at least 2 characters and returns null otherwise", () => {
		expect(matchNumericField("q")).toBeNull();
		expect(matchNumericField("zzz")).toBeNull();
	});
});

describe("parseNumericToken", () => {
	it("parses a numeric comparison", () => {
		const parsed = parseNumericToken("cmc>3");
		expect(parsed?.field.key).toBe("cmc");
		expect(parsed?.operator).toBe(">");
		expect(parsed?.value).toBe(3);
	});

	it("parses a date comparison and keeps the raw date string", () => {
		const parsed = parseNumericToken("added=2026-01-15");
		expect(parsed?.field.key).toBe("added");
		expect(parsed?.rawDateStr).toBe("2026-01-15");
	});

	it("returns null for malformed or unknown-field tokens", () => {
		expect(parseNumericToken("cmc>>3")).toBeNull();
		expect(parseNumericToken("foo>3")).toBeNull();
	});
});

describe("numericTokenMatches", () => {
	it("compares number fields with all 5 operators", () => {
		const card = makeSearchableCard({ manaValue: 4 });
		expect(numericTokenMatches(card, "cmc>3")).toBe(true);
		expect(numericTokenMatches(card, "cmc<3")).toBe(false);
		expect(numericTokenMatches(card, "cmc=4")).toBe(true);
		expect(numericTokenMatches(card, "cmc>=4")).toBe(true);
		expect(numericTokenMatches(card, "cmc<=3")).toBe(false);
	});

	it("compares quantity fields", () => {
		expect(numericTokenMatches(makeSearchableCard({ count: 3 }), "qty>=3")).toBe(true);
	});

	// "price:" compares the price a card is DISPLAYED at, handed in by the caller (which knows the
	// currency and the finish): reading `priceUsd` here made a list shown in EUR filter on dollars
	// (found 2026-10-12, same bug as the "Sort by price" fixed in 1.0.544).
	describe("price", () => {
		const usdOnly = makeSearchableCard({ priceUsd: "1.00" });

		it("compares the price given by the caller, not the card's own priceUsd", () => {
			expect(numericTokenMatches(usdOnly, "price>2", () => 3)).toBe(true);
			expect(numericTokenMatches(usdOnly, "price<2", () => 3)).toBe(false);
			expect(numericTokenMatches(usdOnly, "price=3", () => 3)).toBe(true);
			expect(numericTokenMatches(usdOnly, "price>=3", () => 3)).toBe(true);
			expect(numericTokenMatches(usdOnly, "price<=2", () => 3)).toBe(false);
		});

		it("hands the card to the price function", () => {
			const seen: SearchableCard[] = [];
			numericTokenMatches(usdOnly, "price>2", (c) => (seen.push(c), 3));
			expect(seen).toEqual([usdOnly]);
		});

		it("never falls back to the raw USD field when no price function is given", () => {
			expect(numericTokenMatches(makeSearchableCard({ priceUsd: "2.50" }), "price>2")).toBe(false);
		});

		it("does not use the price function for the other fields", () => {
			const card = makeSearchableCard({ count: 3, manaValue: 4 });
			expect(numericTokenMatches(card, "qty>=3", () => 0)).toBe(true);
			expect(numericTokenMatches(card, "cmc>3", () => 0)).toBe(true);
		});
	});

	it("compares the date field by whole day, not exact timestamp", () => {
		const noon15th = new Date(2026, 0, 15, 12, 0, 0, 0).getTime();
		const card = makeSearchableCard({ dateAdded: noon15th });
		expect(numericTokenMatches(card, "added=2026-01-15")).toBe(true);
		expect(numericTokenMatches(card, "added>2026-01-15")).toBe(false);
		expect(numericTokenMatches(card, "added>=2026-01-15")).toBe(true);
		expect(numericTokenMatches(card, "added<2026-01-15")).toBe(false);
		expect(numericTokenMatches(card, "added<=2026-01-15")).toBe(true);
	});

	it("never matches a date field when dateAdded is missing", () => {
		expect(numericTokenMatches(makeSearchableCard({ dateAdded: undefined }), "added>=2020-01-01")).toBe(
			false
		);
	});

	it("returns false for an unparseable token", () => {
		expect(numericTokenMatches(makeSearchableCard(), "cmc?3")).toBe(false);
	});
});

describe("isNegatedToken / stripNegation", () => {
	it("recognizes a leading dash with content after it", () => {
		expect(isNegatedToken("-red")).toBe(true);
		expect(isNegatedToken("-")).toBe(false);
		expect(isNegatedToken("red")).toBe(false);
	});

	it("strips exactly the leading dash", () => {
		expect(stripNegation("-red")).toBe("red");
	});
});

describe("isExactToken / stripExact", () => {
	it("recognizes a leading equals sign with content after it", () => {
		expect(isExactToken("=blue")).toBe(true);
		expect(isExactToken("=")).toBe(false);
		expect(isExactToken("blue")).toBe(false);
		// Mutually exclusive with negation: a "-=blue" does not start with "=" (it
		// starts with "-"), so it isn't an "exact" token.
		expect(isExactToken("-blue")).toBe(false);
	});

	it("strips exactly the leading equals sign", () => {
		expect(stripExact("=blue")).toBe("blue");
	});
});

describe("chipTokenToScryfallClause", () => {
	it.each([
		["blue", "c:u"],
		["-blue", "-c:u"],
		["rare", "r:rare"],
		["creature", "t:creature"],
		["flying", 'keyword:"Flying"'],
		["etched", "is:etched"],
		["nonfoil", "-is:foil"],
		["-nonfoil", "is:foil"],
		["foil", "is:foil"],
		["french", "lang:fr"],
		["cmc>3", "cmc>3"],
		["price>3", "usd>3"],
		["legal:modern", "legal:modern"],
		["legal:mod", "legal:modern"],
		["-legal:modern", "-legal:modern"],
		["banned:legacy", "banned:legacy"],
		["restricted:vin", "restricted:vintage"],
		["-banned:legacy", "-banned:legacy"],
		["border:borderless", "border:borderless"],
		["border:black", "border:black"],
		["border:extended", "frame:extendedart"],
		["border:showcase", "frame:showcase"],
		["border:retro", "frame:1997"],
		["border:ext", "frame:extendedart"],
		["-border:black", "-border:black"],
		['oracle:draw a card', 'oracle:"draw a card"'],
		['-oracle:draw a card', '-oracle:"draw a card"'],
	])("translates %s to %s", (token, expected) => {
		expect(chipTokenToScryfallClause(token)).toBe(expected);
	});

	it("returns null for an unrecognized format after 'legal:'", () => {
		expect(chipTokenToScryfallClause("legal:xyz")).toBeNull();
	});

	it("returns null for an unrecognized value after 'border:'", () => {
		expect(chipTokenToScryfallClause("border:xyz")).toBeNull();
	});

	it("returns null for a bare 'oracle:' with no value, and strips a stray quote", () => {
		expect(chipTokenToScryfallClause("oracle:")).toBeNull();
		expect(chipTokenToScryfallClause('oracle:say "hello"')).toBe('oracle:"say hello"');
	});

	it("has no Scryfall equivalent for surged or proxy (collection-only concepts)", () => {
		expect(chipTokenToScryfallClause("surged")).toBeNull();
		expect(chipTokenToScryfallClause("proxy")).toBeNull();
	});

	it("translates multicolor/colorless to their Scryfall color clauses", () => {
		// categorizeToken's color check used to be only `COLOR_SEARCH_KEYWORDS
		// name startsWith(query)` — a prefix check the wrong way round for these
		// two values, since no 5-6 letter color name can start with the 9-10
		// letter "multicolor"/"colorless". Fixed by adding an explicit
		// fixed-string-startsWith-query check for these two values, so they now
		// reach chipTokenToScryfallClause's dedicated multicolor/colorless
		// branches like every other SUGGESTABLE_KEYWORDS color entry.
		expect(chipTokenToScryfallClause("multicolor")).toBe("c:m");
		expect(chipTokenToScryfallClause("colorless")).toBe("c:c");
	});

	it("returns null for excluded categories (condition, qty, added, recentlyadded, artist, set)", () => {
		expect(chipTokenToScryfallClause("nm")).toBeNull();
		expect(chipTokenToScryfallClause("qty>2")).toBeNull();
		expect(chipTokenToScryfallClause("added=2026-01-01")).toBeNull();
		expect(chipTokenToScryfallClause("recent")).toBeNull();
		expect(chipTokenToScryfallClause("artist:john")).toBeNull();
		expect(chipTokenToScryfallClause("set:mid")).toBeNull();
	});

	it("returns null for empty input and for plain unrecognized text", () => {
		expect(chipTokenToScryfallClause("")).toBeNull();
		expect(chipTokenToScryfallClause("xyzfreetext")).toBeNull();
	});

	it("returns null for a lone exact-color token — aggregation into 'c=' happens in buildScryfallQueryFromChips, not here", () => {
		// Deliberate: this isolated token doesn't know the other "=" tokens that
		// may be present, so it cannot build a correct combined c= clause on its
		// own — see buildScryfallQueryFromChips below.
		expect(chipTokenToScryfallClause("=blue")).toBeNull();
	});
});

describe("buildScryfallQueryFromChips", () => {
	it("combines recognized chips into Scryfall clauses", () => {
		expect(buildScryfallQueryFromChips(["blue", "rare"], "")).toBe("c:u r:rare");
	});

	it("passes free text through untouched, appending the draft", () => {
		expect(buildScryfallQueryFromChips([], "Lightning Bolt")).toBe("Lightning Bolt");
		expect(buildScryfallQueryFromChips(["blue"], "dragon")).toBe("c:u dragon");
	});

	it("intercepts set: and #number specially, ahead of the generic chip logic", () => {
		expect(buildScryfallQueryFromChips(["set:mid"], "")).toBe("s:mid");
		expect(buildScryfallQueryFromChips(["#235"], "")).toBe("cn:235");
	});

	it("merges several set: chips into ONE parenthesized OR clause, not separate AND'd ones", () => {
		// Reported bug: separate "s:znr s:khm" (joined by a space = AND for
		// Scryfall) would require a card to belong to TWO sets at once, which no
		// card can ever satisfy — same class of bug as exact color identity,
		// tested just further down in this file.
		expect(buildScryfallQueryFromChips(["set:znr", "set:khm"], "")).toBe("(s:znr or s:khm)");
	});

	it("keeps a single set: chip as a bare clause, no parentheses needed", () => {
		expect(buildScryfallQueryFromChips(["set:znr"], "")).toBe("s:znr");
	});

	it("keeps negated set: chips as separate AND'd clauses, not merged", () => {
		// Excluding two sets at once is a perfectly valid AND (unlike inclusion) —
		// not the same merge as the positive tokens above.
		expect(buildScryfallQueryFromChips(["-set:znr", "-set:khm"], "")).toBe("-s:znr -s:khm");
	});

	it("combines a merged set: OR-clause with an unrelated facet via AND", () => {
		expect(buildScryfallQueryFromChips(["set:znr", "set:khm", "rare"], "")).toBe(
			"(s:znr or s:khm) r:rare"
		);
	});

	it("negates a recognized chip's clause", () => {
		expect(buildScryfallQueryFromChips(["-red"], "")).toBe("-c:r");
	});

	it("drops chips from excluded categories entirely, rather than emitting an empty clause", () => {
		expect(buildScryfallQueryFromChips(["nm"], "")).toBe("");
	});

	it("translates a single exact-color chip to Scryfall's exact color identity operator", () => {
		expect(buildScryfallQueryFromChips(["=blue"], "")).toBe("c=u");
	});

	it("merges several exact-color chips into ONE combined c= clause, not several separate ones", () => {
		// Two separate c= clauses ("c=u c=w") would be contradictory for Scryfall
		// (an identity can't equal two values at once) — see the comment of
		// buildScryfallQueryFromChips.
		expect(buildScryfallQueryFromChips(["=blue", "=white"], "")).toBe("c=wu");
	});

	it("orders a merged exact-color clause canonically (WUBRG), regardless of chip insertion order", () => {
		expect(buildScryfallQueryFromChips(["=black", "=white"], "")).toBe("c=wb");
	});

	it("dedupes a repeated exact-color chip rather than doubling the letter", () => {
		expect(buildScryfallQueryFromChips(["=blue", "=blue"], "")).toBe("c=u");
	});

	it("combines an exact-color clause with an unrelated facet via AND, same as any other chip", () => {
		expect(buildScryfallQueryFromChips(["=blue", "rare"], "")).toBe("c=u r:rare");
	});

	it("falls back a non-color exact-marked chip to its ordinary bare clause", () => {
		// "=rare" is never produced by the UI (the "=" toggle only appears on a
		// color chip), but a hand-typed/imported token must remain useful rather
		// than be silently ignored.
		expect(buildScryfallQueryFromChips(["=rare"], "")).toBe("r:rare");
	});
});

describe("extractExactLookupHints", () => {
	it("extracts set code and collector number hints", () => {
		expect(extractExactLookupHints(["set:mid", "#235"], "")).toEqual({
			setCode: "mid",
			collectorNumber: "235",
		});
	});

	it("ignores negated hints", () => {
		expect(extractExactLookupHints(["-set:mid"], "")).toEqual({ setCode: "", collectorNumber: "" });
	});

	it("includes the in-progress draft", () => {
		expect(extractExactLookupHints([], "set:war")).toEqual({ setCode: "war", collectorNumber: "" });
	});

	it("skips the exact-lookup shortcut when two set: chips are active (bug: silently dropped one set)", () => {
		expect(extractExactLookupHints(["set:ltr", "set:lte", "#139"], "")).toEqual({
			setCode: "",
			collectorNumber: "139",
		});
	});
});

describe("cardMatchesTokens", () => {
	it("matches everything when there are no tokens", () => {
		expect(cardMatchesTokens(makeSearchableCard(), [], "")).toBe(true);
	});

	it("excludes a card matching a negative token", () => {
		const card = makeSearchableCard({ rarity: "rare" });
		expect(cardMatchesTokens(card, ["-rare"], "")).toBe(false);
	});

	describe("two chips of the same category", () => {
		it("AND for what a card can have several of: colors", () => {
			const blue = makeSearchableCard({ colors: ["U"] });
			const blueGreen = makeSearchableCard({ colors: ["U", "G"] });
			expect(cardMatchesTokens(blue, ["white", "blue"], "")).toBe(false);
			expect(cardMatchesTokens(blue, ["blue", "green"], "")).toBe(false);
			expect(cardMatchesTokens(blueGreen, ["blue", "green"], "")).toBe(true);
			expect(cardMatchesTokens(blueGreen, ["blue", "green", "red"], "")).toBe(false);
		});

		it("AND for card types: a legendary creature is both", () => {
			const legendaryCreature = makeSearchableCard({ typeLine: "Legendary Creature — Phyrexian Angel" });
			const plainCreature = makeSearchableCard({ typeLine: "Creature — Bear" });
			const legendaryLand = makeSearchableCard({ typeLine: "Legendary Land" });
			const tokens = ["legendary", "creature"];
			expect(cardMatchesTokens(legendaryCreature, tokens, "")).toBe(true);
			expect(cardMatchesTokens(plainCreature, tokens, "")).toBe(false);
			expect(cardMatchesTokens(legendaryLand, tokens, "")).toBe(false);
		});

		it("AND for abilities", () => {
			const flyer = makeSearchableCard({ keywords: ["Flying"] });
			const flyingTrampler = makeSearchableCard({ keywords: ["Flying", "Trample"] });
			expect(cardMatchesTokens(flyer, ["flying", "trample"], "")).toBe(false);
			expect(cardMatchesTokens(flyingTrampler, ["flying", "trample"], "")).toBe(true);
		});

		it("OR for what a copy has one of: rarity, language, set", () => {
			const common = makeSearchableCard({ rarity: "common", language: "fr", setName: "Dominaria" });
			expect(cardMatchesTokens(common, ["common", "uncommon"], "")).toBe(true);
			expect(cardMatchesTokens(common, ["rare", "uncommon"], "")).toBe(false);
			expect(cardMatchesTokens(common, ["french", "german"], "")).toBe(true);
			expect(cardMatchesTokens(common, ["english", "german"], "")).toBe(false);
		});

		it("still lets a negative chip exclude each value on its own", () => {
			const blue = makeSearchableCard({ colors: ["U"] });
			expect(cardMatchesTokens(blue, ["-white", "-green"], "")).toBe(true);
			expect(cardMatchesTokens(blue, ["-white", "-blue"], "")).toBe(false);
		});
	});

	describe("price chips", () => {
		const card = makeSearchableCard({ priceUsd: "1.00" });
		const eurPrice = () => 30; // what the row shows, in the display currency

		it("filter on the price function (the displayed price), not on priceUsd", () => {
			expect(cardMatchesTokens(card, ["price>10"], "", undefined, undefined, eurPrice)).toBe(true);
			expect(cardMatchesTokens(card, ["price<10"], "", undefined, undefined, eurPrice)).toBe(false);
		});

		it("combine as a range (AND), like the other numeric fields", () => {
			expect(cardMatchesTokens(card, ["price>10", "price<50"], "", undefined, undefined, eurPrice)).toBe(true);
			expect(cardMatchesTokens(card, ["price>10", "price<20"], "", undefined, undefined, eurPrice)).toBe(false);
		});

		it("can be negated", () => {
			expect(cardMatchesTokens(card, ["-price>10"], "", undefined, undefined, eurPrice)).toBe(false);
			expect(cardMatchesTokens(card, ["-price>100"], "", undefined, undefined, eurPrice)).toBe(true);
		});

		it("apply to a draft being typed too", () => {
			expect(cardMatchesTokens(card, [], "price>10", undefined, undefined, eurPrice)).toBe(true);
		});

		it("leave the other chips untouched", () => {
			const red = makeSearchableCard({ colors: ["R"] });
			expect(cardMatchesTokens(red, ["red", "price>10"], "", undefined, undefined, eurPrice)).toBe(true);
			expect(cardMatchesTokens(red, ["blue", "price>10"], "", undefined, undefined, eurPrice)).toBe(false);
		});
	});

	it("combines different-category chips with AND", () => {
		const card = makeSearchableCard({ colors: ["U"], rarity: "common" });
		expect(cardMatchesTokens(card, ["blue", "rare"], "")).toBe(false);
		expect(cardMatchesTokens(makeSearchableCard({ colors: ["U"], rarity: "rare" }), ["blue", "rare"], "")).toBe(
			true
		);
	});

	it("treats multiple numeric constraints on the same field as a range (AND)", () => {
		const card = makeSearchableCard({ manaValue: 3 });
		expect(cardMatchesTokens(card, ["cmc>2", "cmc<5"], "")).toBe(true);
		expect(cardMatchesTokens(makeSearchableCard({ manaValue: 6 }), ["cmc>2", "cmc<5"], "")).toBe(false);
	});

	it("handles the recentlyadded category via the session id set, positively and negatively", () => {
		const card = { ...makeSearchableCard(), id: "c1" };
		const recentIds = new Set(["c1"]);
		expect(cardMatchesTokens(card, ["recent"], "", recentIds)).toBe(true);
		expect(cardMatchesTokens(card, ["recent"], "", new Set())).toBe(false);
		expect(cardMatchesTokens(card, ["-recent"], "", recentIds)).toBe(false);
	});

	it("handles the legality category via the legalities map, positively, negatively, and AND'd across formats", () => {
		const card = makeSearchableCard({ scryfallId: "abc123" });
		const legalMap: Map<string, Record<string, string>> = new Map([
			["abc123", { modern: "legal", standard: "not_legal" }],
		]);
		expect(cardMatchesTokens(card, ["legal:modern"], "", undefined, legalMap)).toBe(true);
		expect(cardMatchesTokens(card, ["legal:standard"], "", undefined, legalMap)).toBe(false);
		// AND between several formats: a card can be legal in many, like the colors and types it has.
		expect(cardMatchesTokens(card, ["legal:standard", "legal:modern"], "", undefined, legalMap)).toBe(false);
		expect(cardMatchesTokens(card, ["legal:modern", "legal:modern"], "", undefined, legalMap)).toBe(true);
		expect(cardMatchesTokens(card, ["-legal:modern"], "", undefined, legalMap)).toBe(false);
		expect(cardMatchesTokens(card, ["-legal:standard"], "", undefined, legalMap)).toBe(true);
	});

	it("handles 'banned:'/'restricted:' tokens the same way, each against its own status", () => {
		const card = makeSearchableCard({ scryfallId: "abc123" });
		const map: Map<string, Record<string, string>> = new Map([
			["abc123", { legacy: "banned", vintage: "restricted", modern: "legal" }],
		]);
		expect(cardMatchesTokens(card, ["banned:legacy"], "", undefined, map)).toBe(true);
		expect(cardMatchesTokens(card, ["banned:modern"], "", undefined, map)).toBe(false);
		expect(cardMatchesTokens(card, ["restricted:vintage"], "", undefined, map)).toBe(true);
		expect(cardMatchesTokens(card, ["-banned:legacy"], "", undefined, map)).toBe(false);
		expect(cardMatchesTokens(card, ["-restricted:vintage"], "", undefined, map)).toBe(false);
		// Same "legality" bucket as legal: (AND across all, whatever the status
		// searched by each token) — see CATEGORY_CLAUSE_BUILDERS.
		expect(cardMatchesTokens(card, ["legal:modern", "banned:legacy"], "", undefined, map)).toBe(true);
		expect(cardMatchesTokens(card, ["legal:standard", "banned:legacy"], "", undefined, map)).toBe(false);
	});

	it("treats a card with no cached legalities yet as not (yet) matching, positive or negative", () => {
		const card = makeSearchableCard({ scryfallId: "not-fetched-yet" });
		const emptyMap: Map<string, Record<string, string>> = new Map();
		expect(cardMatchesTokens(card, ["legal:modern"], "", undefined, emptyMap)).toBe(false);
		// A negative token must NOT exclude a card whose legality isn't known yet
		// — see the comment of cardMatchesTokens.
		expect(cardMatchesTokens(card, ["-legal:modern"], "", undefined, emptyMap)).toBe(true);
	});

	it("handles the border category as an intrinsic card field, OR'd across values, AND'd with other categories", () => {
		const card = makeSearchableCard({ borderColor: "borderless", frameEffects: ["showcase"], rarity: "rare" });
		expect(cardMatchesTokens(card, ["border:showcase"], "")).toBe(true);
		expect(cardMatchesTokens(card, ["border:black"], "")).toBe(false);
		// OR between several values, same convention as legal:.
		expect(cardMatchesTokens(card, ["border:black", "border:showcase"], "")).toBe(true);
		// AND with another category.
		expect(cardMatchesTokens(card, ["border:showcase", "common"], "")).toBe(false);
		expect(cardMatchesTokens(card, ["-border:showcase"], "")).toBe(false);
		expect(cardMatchesTokens(card, ["-border:black"], "")).toBe(true);
	});

	it("handles the oracle category as an AND (every phrase must appear), unlike border's OR", () => {
		const card = makeSearchableCard({ oracleText: "Draw a card. Instant speed.", rarity: "rare" });
		expect(cardMatchesTokens(card, ['oracle:draw a card'], "")).toBe(true);
		expect(cardMatchesTokens(card, ['oracle:instant'], "")).toBe(true);
		// Two "oracle:" tokens = AND (both must appear), not OR like
		// border:/legal: — see the comment of oracleTokenMatches.
		expect(cardMatchesTokens(card, ['oracle:draw a card', 'oracle:instant'], "")).toBe(true);
		expect(cardMatchesTokens(card, ['oracle:draw a card', 'oracle:flying'], "")).toBe(false);
		// AND with another category.
		expect(cardMatchesTokens(card, ['oracle:draw a card', 'common'], "")).toBe(false);
		expect(cardMatchesTokens(card, ['-oracle:draw a card'], "")).toBe(false);
		expect(cardMatchesTokens(card, ['-oracle:flying'], "")).toBe(true);
	});

	it("a 'multicolor' chip includes a genuinely multicolor card via colorTokenMatches", () => {
		// Continuation of the same categorizeToken bug (now fixed): the token now
		// goes through the "color" bucket and therefore through colorTokenMatches,
		// which already knows how to recognize a multicolor card.
		const trulyMulticolor = makeSearchableCard({ colors: ["W", "U"], typeLine: "Legendary Creature" });
		expect(cardMatchesTokens(trulyMulticolor, ["multicolor"], "")).toBe(true);
	});

	it("an exact-color token ('=blue') only matches a card whose colors are EXACTLY that, unlike a plain 'blue' chip", () => {
		const monoBlue = makeSearchableCard({ colors: ["U"] });
		const azorius = makeSearchableCard({ colors: ["W", "U"] });
		// A plain "blue" token matches both (containment).
		expect(cardMatchesTokens(monoBlue, ["blue"], "")).toBe(true);
		expect(cardMatchesTokens(azorius, ["blue"], "")).toBe(true);
		// "=blue" only matches mono-blue.
		expect(cardMatchesTokens(monoBlue, ["=blue"], "")).toBe(true);
		expect(cardMatchesTokens(azorius, ["=blue"], "")).toBe(false);
	});

	it("combines several exact-color tokens with AND into an exact multicolor identity check", () => {
		const azorius = makeSearchableCard({ colors: ["W", "U"] });
		const monoBlue = makeSearchableCard({ colors: ["U"] });
		const jeskai = makeSearchableCard({ colors: ["W", "U", "R"] });
		expect(cardMatchesTokens(azorius, ["=blue", "=white"], "")).toBe(true);
		expect(cardMatchesTokens(monoBlue, ["=blue", "=white"], "")).toBe(false);
		// Neither more nor less: a 3rd color too many also excludes.
		expect(cardMatchesTokens(jeskai, ["=blue", "=white"], "")).toBe(false);
	});

	it("combines an exact-color constraint with an unrelated category via AND, same as any other facet", () => {
		const card = makeSearchableCard({ colors: ["U"], rarity: "common" });
		expect(cardMatchesTokens(card, ["=blue", "rare"], "")).toBe(false);
		expect(
			cardMatchesTokens(makeSearchableCard({ colors: ["U"], rarity: "rare" }), ["=blue", "rare"], "")
		).toBe(true);
	});

	it("still evaluates an exact-color constraint even when it's the only token present", () => {
		// Potential trap: positiveTokens can be empty once the "=" token is
		// extracted separately — the early "return true" for that case must not
		// short-circuit the exact-identity check.
		expect(cardMatchesTokens(makeSearchableCard({ colors: ["U", "W"] }), ["=blue"], "")).toBe(false);
	});

	it("falls back a non-color exact-marked token to an ordinary positive token", () => {
		expect(cardMatchesTokens(makeSearchableCard({ rarity: "rare" }), ["=rare"], "")).toBe(true);
		expect(cardMatchesTokens(makeSearchableCard({ rarity: "common" }), ["=rare"], "")).toBe(false);
	});
});

describe("recognizeKeywordToken", () => {
	it("recognizes artist/set/cardnum prefixed tokens", () => {
		expect(recognizeKeywordToken("artist:John Avon")).toEqual({ kind: "artist", label: "John Avon" });
		expect(recognizeKeywordToken("set:mid")).toEqual({ kind: "set", code: "mid", label: "MID" });
		expect(recognizeKeywordToken("#235")).toEqual({ kind: "cardnum", label: "# 235" });
	});

	it("recognizes a numeric token with its operator symbol", () => {
		expect(recognizeKeywordToken("cmc>3")).toEqual({ kind: "numeric", label: "Mana value > 3" });
		expect(recognizeKeywordToken("added=2026-01-01")).toEqual({
			kind: "numeric",
			label: "Date added = 2026-01-01",
		});
	});

	it("requires an exact match for color/rarity/language, not a prefix", () => {
		expect(recognizeKeywordToken("blue")).toEqual({ kind: "color", letter: "U" });
		expect(recognizeKeywordToken("bl")).toBeNull();
		expect(recognizeKeywordToken("rare")).toEqual({ kind: "rarity", label: "Rare" });
		expect(recognizeKeywordToken("french")).toEqual({ kind: "language", flag: "fr", label: "French" });
	});

	it("recognizes condition keywords and the special 'none' case", () => {
		expect(recognizeKeywordToken("nm")).toEqual({ kind: "condition", glyph: "NM", color: "#5fad60", label: "Near Mint" });
		expect(recognizeKeywordToken("none")).toEqual({
			kind: "condition",
			glyph: "–",
			color: "var(--text-faint)",
			label: "None",
		});
	});

	it("recognizes all foil-family literals", () => {
		expect(recognizeKeywordToken("foil")).toEqual({ kind: "foil", label: "Foil" });
		expect(recognizeKeywordToken("nonfoil")).toEqual({ kind: "foil", label: "Non-foil" });
		expect(recognizeKeywordToken("etched")).toEqual({ kind: "foil", label: "Etched" });
		expect(recognizeKeywordToken("surge")).toEqual({ kind: "foil", label: "Surge Foil" });
		expect(recognizeKeywordToken("proxy")).toEqual({ kind: "foil", label: "Proxy" });
	});

	it("recognizes 'recent' as a keyword-styled Recently added chip", () => {
		expect(recognizeKeywordToken("recent")).toEqual({ kind: "keyword", label: "Recently added" });
	});

	it("recognizes an exact 'legal:<key>' token as a keyword-styled chip", () => {
		expect(recognizeKeywordToken("legal:modern")).toEqual({ kind: "keyword", label: "Legal: Modern" });
		expect(recognizeKeywordToken("legal:tlr")).toEqual({ kind: "keyword", label: "Legal: Tiny Leaders" });
	});

	it("does not recognize a 'legal:' token that isn't an exact format key (only a prefix)", () => {
		// Still a valid filter (legalityTokenMatches matches by prefix), but no
		// "recognized" chip rendering — same trade-off as color/rarity/language
		// earlier in this describe.
		expect(recognizeKeywordToken("legal:mod")).toBeNull();
		expect(recognizeKeywordToken("legal:xyz")).toBeNull();
	});

	it("recognizes an exact 'banned:<key>'/'restricted:<key>' token too, labelled with its own status", () => {
		expect(recognizeKeywordToken("banned:legacy")).toEqual({
			kind: "keyword",
			label: "Banned: Legacy",
		});
		expect(recognizeKeywordToken("restricted:vintage")).toEqual({
			kind: "keyword",
			label: "Restricted: Vintage",
		});
		expect(recognizeKeywordToken("banned:mod")).toBeNull();
	});

	it("recognizes an exact 'border:<value>' token as a keyword-styled chip", () => {
		expect(recognizeKeywordToken("border:showcase")).toEqual({ kind: "keyword", label: "Border: Showcase" });
		expect(recognizeKeywordToken("border:extended")).toEqual({
			kind: "keyword",
			label: "Border: Extended art",
		});
	});

	it("does not recognize a 'border:' token that isn't an exact value (only a prefix)", () => {
		expect(recognizeKeywordToken("border:ext")).toBeNull();
		expect(recognizeKeywordToken("border:xyz")).toBeNull();
	});

	it("recognizes any non-empty 'oracle:<phrase>' as a keyword-styled chip, original case kept", () => {
		// Unlike border:/legal: above, there is no fixed value to match exactly —
		// any non-empty phrase counts.
		expect(recognizeKeywordToken("oracle:Draw a Card")).toEqual({
			kind: "keyword",
			label: 'Card text: "Draw a Card"',
		});
	});

	it("does not recognize a bare 'oracle:' with no value", () => {
		expect(recognizeKeywordToken("oracle:")).toBeNull();
	});

	it("recognizes exact type and keyword-ability matches", () => {
		expect(recognizeKeywordToken("creature")).toEqual({ kind: "type", label: "Creature" });
		expect(recognizeKeywordToken("flying")).toEqual({ kind: "keyword", label: "Flying" });
	});

	it("returns null for unrecognized text", () => {
		expect(recognizeKeywordToken("xyzfreetext")).toBeNull();
	});
});

describe("SUGGESTABLE_KEYWORDS consistency", () => {
	it("categorizeToken agrees with every suggestion's own declared category", () => {
		// This is exactly the test that would have caught the multicolor/colorless
		// bug directly: these two entries declare category "color" in
		// SUGGESTABLE_KEYWORDS, but categorizeToken(entry.value) was routing them
		// to "text" before the fix. Checked for the ~90 entries at once rather
		// than case by case.
		const mismatches = SUGGESTABLE_KEYWORDS.filter(
			(entry) => categorizeToken(entry.value) !== entry.category
		);
		expect(mismatches).toEqual([]);
	});
});

describe("tokensNeedLegalityData", () => {
	it("is true when a committed token is a legality filter", () => {
		expect(tokensNeedLegalityData(["legal:modern"], "")).toBe(true);
		expect(tokensNeedLegalityData(["-legal:modern"], "")).toBe(true);
	});

	it("is true for an in-progress draft too, so the prefetch can warm up before Enter", () => {
		expect(tokensNeedLegalityData([], "legal:mod")).toBe(true);
	});

	it("is false when no token/draft is a legality filter", () => {
		expect(tokensNeedLegalityData(["blue", "rare"], "")).toBe(false);
		expect(tokensNeedLegalityData([], "")).toBe(false);
		expect(tokensNeedLegalityData([], "modern")).toBe(false);
	});
});

describe("LEGALITY_SEARCH_FORMATS ordering", () => {
	// Reported bug: typing "legal:" alone (to browse the formats without yet
	// knowing which one to look for) never made "Legal: Commander" appear in
	// the suggestions — cut off by the suggestion cap (getKeywordSuggestions,
	// view.ts; renderChipSuggestions, add-cards-modal.ts) since the raw order
	// of the Scryfall API puts "commander" in 12th position. Fixed by moving
	// the 10 best-known formats to the front of this list, in that precise
	// order. Since LEGALITY_FORMATS (price.ts) became a simple alias of this
	// same list (2026-08-21, see its own comment), comparing the two no longer
	// locks anything down — the 10 expected keys are therefore hard-coded here
	// to keep guarding this order, regardless of whether LEGALITY_FORMATS
	// points to this list in the future.
	it("front-loads the 10 best-known formats, in a fixed order, before the rest", () => {
		const firstTen = LEGALITY_SEARCH_FORMATS.slice(0, 10).map((f) => f.key);
		expect(firstTen).toEqual([
			"standard",
			"pioneer",
			"modern",
			"legacy",
			"vintage",
			"commander",
			"pauper",
			"brawl",
			"gladiator",
			"timeless",
		]);
	});
});

describe("describeSearchFilters", () => {
	it("returns an empty string for no tokens", () => {
		expect(describeSearchFilters([])).toBe("");
	});

	it("matches the feature's own motivating example", () => {
		expect(describeSearchFilters(["green", "aragorn", "vigilance"])).toBe(
			'Show every green card containing "aragorn", with the "Vigilance" ability.'
		);
	});

	it("joins the values of a category a card can have several of with 'and'", () => {
		expect(describeSearchFilters(["green", "blue"])).toBe("Show every green and blue card.");
		expect(describeSearchFilters(["green", "blue", "red"])).toBe(
			"Show every green, blue, and red card."
		);
		expect(describeSearchFilters(["legendary", "creature"])).toBe(
			"Show every card of type Legendary and Creature."
		);
		expect(describeSearchFilters(["flying"])).toBe('Show every card with the "Flying" ability.');
		expect(describeSearchFilters(["flying", "trample"])).toBe(
			'Show every card with the "Flying" and "Trample" abilities.'
		);
	});

	it("joins the values of a one-value category with 'or'", () => {
		expect(describeSearchFilters(["common", "uncommon"])).toBe("Show every card with common or uncommon rarity.");
		expect(describeSearchFilters(["french", "german"])).toBe("Show every card in French or German.");
	});

	it("combines different categories with separate clauses", () => {
		expect(describeSearchFilters(["blue", "instant"])).toBe(
			"Show every blue card of type Instant."
		);
	});

	it("describes exact color identity as a subject qualifier", () => {
		expect(describeSearchFilters(["=blue", "=white"])).toBe(
			"Show every card whose color identity is exactly blue and white."
		);
	});

	it("describes negation independently per token, not grouped", () => {
		expect(describeSearchFilters(["-blue", "-black"])).toBe(
			"Show every card not blue, not black."
		);
	});

	it("describes oracle text and free text differently", () => {
		// The stored token no longer has its quotes at this stage — commitToken
		// (add-cards-modal.ts) already removes them via
		// stripQuotesFromCommittedToken before the token reaches chipTokens; this
		// test reflects the form actually stored, not what was typed.
		expect(describeSearchFilters(["oracle:draw a card"])).toBe(
			'Show every card whose rules text mentions "draw a card".'
		);
	});

	it("describes numeric comparisons using the field's own label", () => {
		expect(describeSearchFilters(["cmc>3"])).toBe("Show every card mana value > 3.");
	});

	it("describes 'legal:'/'banned:'/'restricted:' with their own status word", () => {
		expect(describeSearchFilters(["legal:modern"])).toBe("Show every card legal in Modern.");
		expect(describeSearchFilters(["banned:legacy"])).toBe("Show every card banned in Legacy.");
		expect(describeSearchFilters(["restricted:vintage"])).toBe(
			"Show every card restricted in Vintage."
		);
		expect(describeSearchFilters(["-banned:legacy"])).toBe(
			"Show every card not banned in Legacy."
		);
	});

	it("groups mixed legality statuses separately, so a mix isn't mislabelled 'legal in'", () => {
		// Two "legal:" tokens always group with "and" within the same status; a
		// "banned:" token next to them forms its own group rather than being
		// wrongly described as "legal in".
		expect(describeSearchFilters(["legal:modern", "legal:legacy"])).toBe(
			"Show every card legal in Modern and Legacy."
		);
		expect(describeSearchFilters(["legal:modern", "banned:legacy"])).toBe(
			"Show every card legal in Modern and banned in Legacy."
		);
	});

	it("describes set/artist/collector-number tokens", () => {
		expect(describeSearchFilters(["set:znr"])).toBe("Show every card from ZNR.");
		expect(describeSearchFilters(["artist:Rebecca Guay"])).toBe("Show every card by Rebecca Guay.");
		expect(describeSearchFilters(["#123"])).toBe("Show every card numbered #123.");
	});

	it("resolves a set code to its full name via the optional resolver, when given", () => {
		const resolve = (code: string) => (code === "inr" ? "Innistrad Remastered" : undefined);
		expect(describeSearchFilters(["set:inr"], resolve)).toBe(
			"Show every card from Innistrad Remastered."
		);
	});

	it("falls back to the uppercased code when the resolver doesn't know it (cache not warm yet)", () => {
		const resolve = () => undefined;
		expect(describeSearchFilters(["set:inr"], resolve)).toBe("Show every card from INR.");
	});

	it("resolves multiple set codes independently and joins them with 'or'", () => {
		const names: Record<string, string> = { znr: "Zendikar Rising", khm: "Kaldheim" };
		const resolve = (code: string) => names[code];
		expect(describeSearchFilters(["set:znr", "set:khm"], resolve)).toBe(
			"Show every card from Zendikar Rising or Kaldheim."
		);
	});

	it("resolves the set name for a negated set: chip too", () => {
		const resolve = (code: string) => (code === "inr" ? "Innistrad Remastered" : undefined);
		expect(describeSearchFilters(["-set:inr"], resolve)).toBe(
			"Show every card not from Innistrad Remastered."
		);
	});

	it("falls back to the raw token text for anything unrecognized", () => {
		// A word matching no known category is categorized "text" (free search of
		// name/type/set/artist) — same fallback as renderSearchChipBar for
		// displaying the chips themselves.
		expect(describeSearchFilters(["shivan dragon"])).toBe(
			'Show every card containing "shivan dragon".'
		);
	});
});

describe("searching by the name printed on a copy", () => {
	const card = makeSearchableCard({ name: "Rocky Rebuke", language: "fr" });
	const printedNameOf = (c: SearchableCard) => (c.name === "Rocky Rebuke" ? "Blâme de pierre" : undefined);

	it("textTokenMatches finds the printed name as well as the English one", () => {
		expect(textTokenMatches(card, "blâme", "Blâme de pierre")).toBe(true);
		expect(textTokenMatches(card, "rocky", "Blâme de pierre")).toBe(true);
		expect(textTokenMatches(card, "blâme")).toBe(false);
		expect(textTokenMatches(card, "zzz", "Blâme de pierre")).toBe(false);
	});

	it("textTokenMatches ignores accents and case on the printed name, whichever way they were typed", () => {
		const printed = "Production de l'île de Braise";
		for (const typed of ["ile", "île", "ÎLE", "braise", "l'ile de"]) {
			expect(textTokenMatches(card, typed, printed)).toBe(true);
		}
		expect(textTokenMatches(card, "iles", printed)).toBe(false);
	});

	it("cardMatchesTokens takes the printed name from the function it is given, for a positive and a negative text chip", () => {
		expect(cardMatchesTokens(card, ["pierre"], "", undefined, undefined, undefined, printedNameOf)).toBe(true);
		expect(cardMatchesTokens(card, ["pierre"], "", undefined, undefined, undefined)).toBe(false);
		expect(cardMatchesTokens(card, ["-pierre"], "", undefined, undefined, undefined, printedNameOf)).toBe(false);
		expect(cardMatchesTokens(card, ["-pierre"], "", undefined, undefined, undefined)).toBe(true);
		// a card with no printed name is not affected
		const plain = makeSearchableCard({ name: "Sol Ring" });
		expect(cardMatchesTokens(plain, ["pierre"], "", undefined, undefined, undefined, printedNameOf)).toBe(false);
	});
});

describe("requestedSetCodes: the sets the add search bar asks for", () => {
	it("is the codes of the positive set: chips, in lower case, once each", () => {
		expect(requestedSetCodes(["set:dsk", "red", "Set:ULG", "set:dsk"])).toEqual(["dsk", "ulg"]);
	});

	it("leaves out an excluded set, an empty chip and every other chip", () => {
		expect(requestedSetCodes(["-set:2x2", "set:", "offset:abc", "#139", "t:land", "forest"])).toEqual([]);
		expect(requestedSetCodes([])).toEqual([]);
	});
});

describe("the color identity chip (id:)", () => {
	it("is a chip only for a value that names a set of colors", () => {
		expect(categorizeToken("id:ug")).toBe("identity");
		expect(categorizeToken("id:GU")).toBe("identity");
		expect(categorizeToken("id:c")).toBe("identity");
		// not ours: left as the free text Scryfall's own search understands
		expect(categorizeToken("id:simic")).toBe("text");
		expect(categorizeToken("id:")).toBe("text");
		expect(categorizeToken("id:uu")).toBe("text");
		expect(categorizeToken("id:xyz")).toBe("text");
	});

	it("is spotted with or without a leading minus", () => {
		expect(isIdentityToken("id:ug")).toBe(true);
		expect(isIdentityToken("-id:ug")).toBe(true);
		expect(isIdentityToken("blue")).toBe(false);
		expect(isIdentityToken("id:simic")).toBe(false);
	});

	it("becomes Scryfall's 'fits inside', with the colors in WUBRG order", () => {
		expect(chipTokenToScryfallClause("id:ug")).toBe("id<=ug");
		expect(chipTokenToScryfallClause("id:gu")).toBe("id<=ug");
		expect(chipTokenToScryfallClause("id:WUBRG")).toBe("id<=wubrg");
		expect(chipTokenToScryfallClause("id:c")).toBe("id<=c");
		expect(chipTokenToScryfallClause("-id:ug")).toBe("-id<=ug");
	});

	it("goes into the query of the example that started it, next to the other chips", () => {
		expect(buildScryfallQueryFromChips(["common", "creature", "t:dragon", "id:ug"], "")).toBe(
			"r:common t:creature t:dragon id<=ug"
		);
	});

	it("leaves a hand-typed Scryfall color identity word as typed", () => {
		expect(buildScryfallQueryFromChips(["id:simic"], "")).toBe("id:simic");
	});

	it("is read as free text by a list's filter, as it was before the chip existed", () => {
		const card = makeSearchableCard({ name: "Simic Signet", colors: [] });
		expect(cardMatchesTokens(card, ["id:ug"], "")).toBe(false);
		expect(cardMatchesTokens(card, ["-id:ug"], "")).toBe(true);
		const named = makeSearchableCard({ name: "id:ug" });
		expect(cardMatchesTokens(named, ["id:ug"], "")).toBe(true);
	});

	it("has a sentence in the description of the bar", () => {
		expect(describeSearchFilters(["id:ug"])).toBe(
			"Show every card with a color identity that fits within Simic (blue, green)."
		);
		expect(describeSearchFilters(["common", "id:c"])).toBe(
			"Show every card with common rarity, with a color identity that fits within colorless."
		);
		expect(describeSearchFilters(["id:wubg"])).toBe(
			"Show every card with a color identity that fits within four colors, no red."
		);
		expect(describeSearchFilters(["-id:ug"])).toBe(
			"Show every card not with a color identity that fits within Simic (blue, green)."
		);
	});

	it("is not offered by the lists' suggestions", () => {
		expect(SUGGESTABLE_KEYWORDS.filter((k) => k.category === "identity")).toEqual([]);
		// and is not recognized as a chip of its own by the bars the lists share
		expect(recognizeKeywordToken("id:ug")).toBeNull();
	});

	describe("IDENTITY_SUGGESTIONS", () => {
		it("offers the 31 combinations of colors and colorless, once each", () => {
			expect(IDENTITY_SUGGESTIONS).toHaveLength(32);
			expect(new Set(IDENTITY_SUGGESTIONS.map((k) => k.value)).size).toBe(32);
		});

		it("is a chip that categorizeToken and the clause builder both understand", () => {
			const wrong = IDENTITY_SUGGESTIONS.filter(
				(k) =>
					categorizeToken(k.value) !== "identity" ||
					k.category !== "identity" ||
					!/^id<=[wubrg]{1,5}$|^id<=c$/.test(chipTokenToScryfallClause(k.value) ?? "")
			);
			expect(wrong).toEqual([]);
		});

		it("keeps its colors in WUBRG order and gives a name to every combination", () => {
			IDENTITY_SUGGESTIONS.forEach((k) => {
				const letters = k.value.slice(3);
				expect([...letters].sort((a, b) => "wubrgc".indexOf(a) - "wubrgc".indexOf(b)).join("")).toBe(letters);
				expect(k.display.startsWith("Fits ")).toBe(true);
				expect(k.display.endsWith(`(${letters.toUpperCase()})`)).toBe(true);
			});
		});

		it("is found by 'id:' and by the name of a guild, shard or wedge after it, never by the bare name", () => {
			const find = (q: string) => IDENTITY_SUGGESTIONS.filter((k) => k.matchTexts.some((m) => m.startsWith(q)));
			expect(find("id:")).toHaveLength(32);
			expect(find("id:simic").map((k) => k.value)).toEqual(["id:ug"]);
			expect(find("id:ban").map((k) => k.value)).toEqual(["id:wug"]);
			expect(find("id:blue").map((k) => k.value)).toEqual(["id:u"]);
			// a card name search must stay a card name search: "Simic Signet", "Rakdos Charm"…
			expect(find("simic")).toEqual([]);
			expect(find("rakdos")).toEqual([]);
		});

		it("labels the suggestion row 'Color identity'", () => {
			expect(CATEGORY_LABELS.identity).toBe("Color identity");
		});
	});
});


describe("what the Add cards query says about two chips of the same category", () => {
	it("ORs two rarities in one clause, where Scryfall's own AND could never match", () => {
		expect(buildScryfallQueryFromChips(["common", "uncommon"], "")).toBe("(r:common or r:uncommon)");
		expect(buildScryfallQueryFromChips(["common", "uncommon", "mythic"], "")).toBe(
			"(r:common or r:uncommon or r:mythic)"
		);
	});

	it("ORs two languages the same way", () => {
		expect(buildScryfallQueryFromChips(["french", "german"], "")).toBe("(lang:fr or lang:de)");
	});

	it("writes the clause where the first chip of its category stands", () => {
		expect(buildScryfallQueryFromChips(["common", "creature", "uncommon", "french"], "")).toBe(
			"(r:common or r:uncommon) t:creature lang:fr"
		);
	});

	it("leaves a single rarity or language as it was, and a repeated one alone", () => {
		expect(buildScryfallQueryFromChips(["rare"], "")).toBe("r:rare");
		expect(buildScryfallQueryFromChips(["rare", "rare"], "")).toBe("r:rare");
		expect(buildScryfallQueryFromChips(["french"], "")).toBe("lang:fr");
	});

	it("keeps a negative rarity or language as its own clause", () => {
		expect(buildScryfallQueryFromChips(["-common", "-uncommon"], "")).toBe("-r:common -r:uncommon");
		expect(buildScryfallQueryFromChips(["rare", "-common"], "")).toBe("r:rare -r:common");
	});

	it("still ANDs what a card can have several of, as Scryfall reads two words", () => {
		expect(buildScryfallQueryFromChips(["blue", "green"], "")).toBe("c:u c:g");
		expect(buildScryfallQueryFromChips(["legendary", "creature"], "")).toBe("t:legendary t:creature");
		expect(buildScryfallQueryFromChips(["flying", "trample"], "")).toBe('keyword:"Flying" keyword:"Trample"');
		expect(buildScryfallQueryFromChips(["legal:modern", "legal:legacy"], "")).toBe("legal:modern legal:legacy");
	});

	it("keeps the sets merged with OR, as before", () => {
		expect(buildScryfallQueryFromChips(["set:dsk", "set:blb"], "")).toBe("(s:dsk or s:blb)");
	});
});


describe("the type chip (t:dragon)", () => {
	it("reads one word after t: or type:, in lower case", () => {
		expect(parseTypeToken("t:dragon")).toBe("dragon");
		expect(parseTypeToken("T:Dragon")).toBe("dragon");
		expect(parseTypeToken("type:Equipment")).toBe("equipment");
		expect(parseTypeToken("t:assembly-worker")).toBe("assembly-worker");
		expect(parseTypeToken("t:urza's")).toBe("urza's");
	});

	it("refuses what is not a word of the type line", () => {
		expect(parseTypeToken("t:")).toBeNull();
		expect(parseTypeToken("t:two words")).toBeNull();
		expect(parseTypeToken("t:3")).toBeNull();
		expect(parseTypeToken("t:dra*")).toBeNull();
		expect(parseTypeToken("dragon")).toBeNull();
		expect(parseTypeToken("tt:dragon")).toBeNull();
	});

	it("is a type chip, with or without a minus, and an unfinished one stays free text", () => {
		expect(categorizeToken("t:dragon")).toBe("type");
		expect(categorizeToken("type:dragon")).toBe("type");
		expect(categorizeToken("-t:dragon".slice(1))).toBe("type");
		expect(categorizeToken("t:")).toBe("text");
	});

	it("goes to Scryfall as its own t: clause", () => {
		expect(chipTokenToScryfallClause("t:dragon")).toBe("t:dragon");
		expect(chipTokenToScryfallClause("T:Dragon")).toBe("t:dragon");
		expect(chipTokenToScryfallClause("type:dragon")).toBe("t:dragon");
		expect(chipTokenToScryfallClause("-t:dragon")).toBe("-t:dragon");
		expect(buildScryfallQueryFromChips(["common", "creature", "t:dragon", "id:ug"], "")).toBe(
			"r:common t:creature t:dragon id<=ug"
		);
	});

	it("is answered by a list too, from the type line it stores", () => {
		const dragon = makeSearchableCard({ name: "Atla Palani", typeLine: "Legendary Creature — Dragon" });
		const wurm = makeSearchableCard({ name: "Wurm", typeLine: "Creature — Wurm" });
		const dragonSpell = makeSearchableCard({ name: "Dragon Fire", typeLine: "Instant" });
		expect(cardMatchesTokens(dragon, ["t:dragon"], "")).toBe(true);
		expect(cardMatchesTokens(wurm, ["t:dragon"], "")).toBe(false);
		// a word of the NAME is not a word of the type line
		expect(cardMatchesTokens(dragonSpell, ["t:dragon"], "")).toBe(false);
		expect(cardMatchesTokens(dragon, ["creature", "t:dragon"], "")).toBe(true);
		expect(cardMatchesTokens(wurm, ["creature", "t:dragon"], "")).toBe(false);
		expect(cardMatchesTokens(dragon, ["-t:dragon"], "")).toBe(false);
		expect(cardMatchesTokens(wurm, ["-t:dragon"], "")).toBe(true);
	});

	it("is recognized as a chip, with the subtype as written on cards", () => {
		expect(recognizeKeywordToken("t:dragon")).toEqual({ kind: "type", label: "Type: Dragon" });
		expect(recognizeKeywordToken("t:equipment")).toEqual({ kind: "type", label: "Type: Equipment" });
		expect(recognizeKeywordToken("t:assembly-worker")).toEqual({ kind: "type", label: "Type: Assembly-Worker" });
		// not in the list: the typed word, capitalized
		expect(recognizeKeywordToken("t:foobar")).toEqual({ kind: "type", label: "Type: Foobar" });
		expect(recognizeKeywordToken("t:legendary")).toEqual({ kind: "type", label: "Type: Legendary" });
	});

	it("says 'of type Dragon' in the sentence under the bar, not 'containing t:dragon'", () => {
		expect(describeSearchFilters(["creature", "t:dragon"])).toBe("Show every card of type Creature and Dragon.");
		expect(describeSearchFilters(["t:dragon"])).toBe("Show every card of type Dragon.");
		expect(describeSearchFilters(["-t:dragon"])).toBe("Show every card not of type Dragon.");
		expect(describeSearchFilters(["common", "creature", "t:dragon", "id:ug"])).toBe(
			"Show every card with common rarity, of type Creature and Dragon, with a color identity that fits within Simic (blue, green)."
		);
	});

	describe("suggestions", () => {
		const find = (q: string) => SUGGESTABLE_KEYWORDS.filter((k) => k.matchTexts.some((m) => m.startsWith(q)));

		it("offers 'Type Dragon' after t:", () => {
			const dragon = find("t:dragon");
			expect(dragon).toHaveLength(1);
			expect(dragon[0]).toMatchObject({ value: "t:dragon", display: "Dragon", category: "type" });
			expect(CATEGORY_LABELS[dragon[0].category]).toBe("Type");
			expect(find("t:dr").map((k) => k.display)).toEqual(expect.arrayContaining(["Dragon", "Drake", "Druid"]));
		});

		it("never offers a subtype by its bare name: a card search for 'goblin' must stay a card search", () => {
			// the first suggestion is what Enter takes
			expect(find("dragon").map((k) => k.value)).not.toContain("t:dragon");
			expect(find("goblin").map((k) => k.value)).not.toContain("t:goblin");
			expect(find("elf").map((k) => k.value)).not.toContain("t:elf");
		});

		it("is a chip categorizeToken sends back to the type category, for every listed subtype", () => {
			const wrong = CARD_SUBTYPES.filter((name) => categorizeToken(`t:${name.toLowerCase()}`) !== "type");
			expect(wrong).toEqual([]);
		});
	});
});

describe("CARD_SUBTYPES", () => {
	it("holds each name once, as one word, and the common ones", () => {
		const lower = CARD_SUBTYPES.map((n) => n.toLowerCase());
		expect(new Set(lower).size).toBe(CARD_SUBTYPES.length);
		expect(CARD_SUBTYPES.filter((n) => /\s/.test(n))).toEqual([]);
		expect(CARD_SUBTYPES).toEqual(expect.arrayContaining(["Dragon", "Elf", "Goblin", "Equipment", "Aura", "Saga", "Vehicle", "Forest"]));
	});

	it("is sorted, so the suggestions come in alphabetical order", () => {
		const sorted = [...CARD_SUBTYPES].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
		expect(CARD_SUBTYPES.map((n) => n.toLowerCase())).toEqual(sorted.map((n) => n.toLowerCase()));
	});
});
