import { describe, it, expect } from "vitest";
import {
	getFinishLabel,
	finishHasFoilLook,
	parseFinishValue,
	getLanguage,
	LANGUAGES,
	getCondition,
	CONDITIONS,
	parseLanguageValue,
	parseConditionValue,
	parseCustomPriceValue,
	parseDateAddedValue,
	parseDeckBoardValue,
	parseDeckFunctionValue,
	parseOwnedValue,
	pickImportedPrinting,
	isAlphaSet,
	hasDistinctArtCrop,
	formatArtistCredit,
	CARD_COPYRIGHT_LINE,
} from "./card-model";

describe("getFinishLabel", () => {
	it("returns the matching label for each known finish", () => {
		expect(getFinishLabel("regular")).toBe("Regular");
		expect(getFinishLabel("foiled")).toBe("Foiled");
		expect(getFinishLabel("etched")).toBe("Etched");
		expect(getFinishLabel("surged")).toBe("Surge Foil");
		expect(getFinishLabel("proxy")).toBe("Proxy");
	});
});

describe("finishHasFoilLook", () => {
	it("is true for foiled, etched, and surged", () => {
		expect(finishHasFoilLook("foiled")).toBe(true);
		expect(finishHasFoilLook("etched")).toBe(true);
		expect(finishHasFoilLook("surged")).toBe(true);
	});

	it("is false for regular and proxy", () => {
		expect(finishHasFoilLook("regular")).toBe(false);
		expect(finishHasFoilLook("proxy")).toBe(false);
	});
});

describe("parseFinishValue", () => {
	it("recognizes the current Finish column values", () => {
		expect(parseFinishValue("Etched")).toBe("etched");
		expect(parseFinishValue("etched")).toBe("etched");
		expect(parseFinishValue("Surge Foil")).toBe("surged");
		expect(parseFinishValue("surged")).toBe("surged");
		expect(parseFinishValue("surge")).toBe("surged");
		expect(parseFinishValue("Proxy")).toBe("proxy");
		expect(parseFinishValue("Foiled")).toBe("foiled");
	});

	it("falls back to the legacy Foil boolean column values", () => {
		expect(parseFinishValue("foil")).toBe("foiled");
		expect(parseFinishValue("true")).toBe("foiled");
		expect(parseFinishValue("yes")).toBe("foiled");
		expect(parseFinishValue("1")).toBe("foiled");
	});

	it("defaults to regular for empty or unrecognized values", () => {
		expect(parseFinishValue(undefined)).toBe("regular");
		expect(parseFinishValue("")).toBe("regular");
		expect(parseFinishValue("false")).toBe("regular");
		expect(parseFinishValue("0")).toBe("regular");
		expect(parseFinishValue("garbage")).toBe("regular");
	});

	it("never produces etched/surged/proxy from a legacy boolean value", () => {
		// Regression: migrateFoilToFinish (main.ts) must never invent a finish
		// that didn't exist before Finish was introduced.
		for (const legacy of ["true", "false", "1", "0", "yes", "", undefined]) {
			const result = parseFinishValue(legacy);
			expect(["regular", "foiled"]).toContain(result);
		}
	});
});

describe("getLanguage", () => {
	it("returns the matching language for a known code", () => {
		expect(getLanguage("fr").label).toBe("French");
		expect(getLanguage("ja").label).toBe("Japanese");
	});

	it("returns a virtual \"None\" entry for an unknown or empty code, without it being a member of LANGUAGES", () => {
		// "None" was tried as a real LANGUAGES[0] entry before being removed on
		// explicit request (types.ts) — this test guards against a regression that
		// would reintroduce it in the array itself, which would make it reappear
		// as a choice in all the language pickers.
		expect(LANGUAGES.some((l) => !l.code)).toBe(false);
		expect(getLanguage("").label).toBe("None");
		expect(getLanguage("xx").label).toBe("None");
	});
});

describe("getCondition", () => {
	it("returns the matching condition for a known value", () => {
		expect(getCondition("NM").label).toBe("Near Mint");
		expect(getCondition("PO").label).toBe("Poor");
	});

	it("returns a virtual \"None\" entry for an empty or unknown value, without it being a member of CONDITIONS", () => {
		// Same safeguard as for LANGUAGES above — "None" must not reappear as a
		// choice in the condition picker.
		expect(CONDITIONS.some((c) => !c.value)).toBe(false);
		expect(getCondition("").label).toBe("None");
		expect(getCondition("xx").label).toBe("None");
	});
});

// The CSV cells of other tools: they write "French" and "Near Mint" where the plugin's own export writes "fr" and "NM".
describe("parseLanguageValue", () => {
	it.each([
		["fr", "fr"],
		["FR", "fr"],
		[" zht ", "zht"],
		["French", "fr"],
		["english", "en"],
		["Japanese", "ja"],
		["German", "de"],
		["Italian", "it"],
		["Korean", "ko"],
		["Portuguese", "pt"],
		["Spanish", "es"],
		["Russian", "ru"],
		["Chinese Traditional", "zht"],
		["Chinese (Traditional)", "zht"],
		["Chinese Simplified", "zhs"],
		["Chinese  (Simplified) ", "zhs"],
		["Traditional Chinese", "zht"],
		["Simplified Chinese", "zhs"],
	])("reads %j as %j", (raw, code) => {
		expect(parseLanguageValue(raw)).toBe(code);
	});

	it.each([[""], ["   "], [undefined], ["Klingon"], ["Phyrexian"], ["Chinese"], ["fre"], ["frenchy"]])(
		"reads %j as no language",
		(raw) => {
			expect(parseLanguageValue(raw)).toBe("");
		}
	);

	it("understands the code and the label of every language of the picker", () => {
		for (const l of LANGUAGES) {
			expect(parseLanguageValue(l.code)).toBe(l.code);
			expect(parseLanguageValue(l.label)).toBe(l.code);
		}
	});
});

describe("parseConditionValue", () => {
	it.each([
		["NM", "NM"],
		["nm", "NM"],
		[" lp ", "LP"],
		["Near Mint", "NM"],
		["near  mint", "NM"],
		["Light Played", "LP"],
		["Lightly Played", "LP"],
		["Played", "PL"],
		["Mint", "MT"],
		["Excellent", "EX"],
		["Good", "GD"],
		["Poor", "PO"],
		["Damaged", "PO"],
		["DMG", "PO"],
	])("reads %j as %j", (raw, value) => {
		expect(parseConditionValue(raw)).toBe(value);
	});

	it.each([[""], ["   "], [undefined], ["Klingon"], ["Heavily Played"], ["N"], ["near"]])(
		"reads %j as no condition",
		(raw) => {
			expect(parseConditionValue(raw)).toBe("");
		}
	);

	it("understands the code and the label of every tier of the scale", () => {
		for (const c of CONDITIONS) {
			expect(parseConditionValue(c.value)).toBe(c.value);
			expect(parseConditionValue(c.label)).toBe(c.value);
		}
	});
});

describe("parseCustomPriceValue", () => {
	it.each([["-"], ["--"], [" - "], ["\u2013"], ["\u2014"], ["\u2212"], [""], ["   "], [undefined]])(
		"reads %j as no custom price (a placeholder or nothing)",
		(raw) => {
			expect(parseCustomPriceValue(raw)).toBe("");
		}
	);

	it.each([
		["45.5", "45.5"],
		[" 12 ", "12"],
		["-5", "-5"],
		["about 10 EUR", "about 10 EUR"],
		["n/a", "n/a"],
		["0", "0"],
	])("keeps what was typed: %j stays %j", (raw, kept) => {
		expect(parseCustomPriceValue(raw)).toBe(kept);
	});
});

describe("what a deck's CSV says of a card", () => {
	it("reads a board by its name, whatever the case, and nothing else", () => {
		expect(["mainboard", "Sideboard", " MAYBEBOARD "].map(parseDeckBoardValue)).toEqual(["mainboard", "sideboard", "maybeboard"]);
		expect(["", "side", "commander", undefined].map(parseDeckBoardValue)).toEqual([undefined, undefined, undefined, undefined]);
	});

	it("reads a function of the plugin's list, spelled as the plugin does, and nothing else", () => {
		expect(["commander", "RAMP", "Draw"].map(parseDeckFunctionValue)).toEqual(["Commander", "Ramp", "Draw"]);
		expect(["", "Ramps", "=1+1", undefined].map(parseDeckFunctionValue)).toEqual([undefined, undefined, undefined, undefined]);
	});

	it("reads owned as yes or no, and says nothing of anything else", () => {
		expect(["yes", "True", "1"].map(parseOwnedValue)).toEqual([true, true, true]);
		expect(["no", "FALSE", "0"].map(parseOwnedValue)).toEqual([false, false, false]);
		expect(["", "3", "maybe", undefined].map(parseOwnedValue)).toEqual([undefined, undefined, undefined, undefined]);
	});
});

describe("parseDateAddedValue", () => {
	const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
	const local = (y: number, m: number, d: number, h = 0, mi = 0, sec = 0) => new Date(y, m - 1, d, h, mi, sec).getTime();

	it.each([
		["2026-05-27T23:59:57", local(2026, 5, 27, 23, 59, 57)],
		["2026-05-27 23:59:57", local(2026, 5, 27, 23, 59, 57)],
		["2026-05-27T23:59", local(2026, 5, 27, 23, 59)],
		[" 2026-05-27T23:59:57 ", local(2026, 5, 27, 23, 59, 57)],
		["2026-05-27T23:59:57Z", Date.UTC(2026, 4, 27, 23, 59, 57)],
		["2026-05-27T23:59:57+02:00", Date.UTC(2026, 4, 27, 21, 59, 57)],
		["2026-05-27T23:59:57.250", local(2026, 5, 27, 23, 59, 57) + 250],
		["2026-05-27", local(2026, 5, 27)],
		["1993-01-01", local(1993, 1, 1)],
	])("reads %j", (raw, ms) => {
		expect(parseDateAddedValue(raw, NOW)).toBe(ms);
	});

	it("caps a date later than now at now, and keeps one equal to it", () => {
		expect(parseDateAddedValue("2099-01-01T00:00:00", NOW)).toBe(NOW);
		expect(parseDateAddedValue("2026-11-24T14:00:00Z", NOW)).toBe(NOW);
		expect(parseDateAddedValue("2026-11-24T12:00:00Z", NOW)).toBe(NOW);
		expect(parseDateAddedValue("2026-11-24T11:59:59Z", NOW)).toBe(NOW - 1000);
	});

	it.each([[""], ["   "], [undefined], ["yesterday"], ["05/06/2026"], ["2026/05/27"], ["27-05-2026"], ["2026-13-01"], ["2026-00-10"], ["2026-05-32"], ["2026-05-27T25:00:00"], ["2026-05-27T10:61"], ["1992-12-31"], ["1980-01-01"], ["2026-05-27T"], ["2026-05"], ["1779919197"]])(
		"reads %j as no date",
		(raw) => {
			expect(parseDateAddedValue(raw, NOW)).toBeUndefined();
		}
	);
});

describe("hasDistinctArtCrop", () => {
	it("is true when the art crop is its own picture", () => {
		expect(hasDistinctArtCrop({ artCropUrl: "art.jpg", imageUrl: "card.jpg" })).toBe(true);
	});

	it("is false when there is no art crop, or it is just the whole-card scan", () => {
		expect(hasDistinctArtCrop({ artCropUrl: "", imageUrl: "card.jpg" })).toBe(false);
		expect(hasDistinctArtCrop({ imageUrl: "card.jpg" })).toBe(false);
		expect(hasDistinctArtCrop({ artCropUrl: "card.jpg", imageUrl: "card.jpg" })).toBe(false);
	});
});

describe("isAlphaSet", () => {
	it("is true only for Limited Edition Alpha, case-insensitively", () => {
		expect(isAlphaSet("lea")).toBe(true);
		expect(isAlphaSet("LEA")).toBe(true);
	});

	it("is false for any other set code", () => {
		expect(isAlphaSet("leb")).toBe(false);
		expect(isAlphaSet("")).toBe(false);
	});
});

describe("formatArtistCredit", () => {
	it("names the illustrator", () => {
		expect(formatArtistCredit("Seb McKinnon")).toBe("Illustrated by Seb McKinnon");
	});

	it("is empty when the artist is unknown, so only the copyright line remains", () => {
		expect(formatArtistCredit("")).toBe("");
		expect(formatArtistCredit("   ")).toBe("");
		expect(formatArtistCredit(undefined)).toBe("");
	});

	it("trims stray spaces", () => {
		expect(formatArtistCredit("  Rebecca Guay ")).toBe("Illustrated by Rebecca Guay");
	});

	it("keeps the copyright wording Scryfall asks to list next to an artwork", () => {
		expect(CARD_COPYRIGHT_LINE).toContain("Wizards of the Coast");
	});
});

describe("pickImportedPrinting", () => {
	const card = (id: string, released_at: string, over: { name?: string; digital?: boolean } = {}) => ({ id, name: "Island", released_at, ...over });
	const pick = (cards: ReturnType<typeof card>[]) => pickImportedPrinting(cards, "island", "2026-12-13")?.id;

	it("takes a printing released today, not tomorrow", () => {
		expect(pick([card("tomorrow", "2026-12-14"), card("today", "2026-12-13")])).toBe("today");
	});
	it("takes a held card of another name before one of this name that cannot be held", () => {
		expect(pick([card("online", "2026-01-01", { digital: true }), card("reversible", "2025-01-01", { name: "Island // Island" })])).toBe("reversible");
	});
	it("takes Scryfall's answer when nothing can be held, and nothing when there is none", () => {
		expect(pick([card("next", "2027-04-09", { name: "Island // Island" }), card("later", "2027-04-09")])).toBe("later");
		expect(pick([])).toBeUndefined();
	});
});

