import { describe, it, expect } from "vitest";
import {
	IDENTITY_CODES,
	identityLabel,
	identityMatchTexts,
	identityName,
	identitySentenceLabel,
	parseIdentityValue,
} from "./color-identity";

describe("parseIdentityValue", () => {
	it("returns the colors in WUBRG order, in lower case", () => {
		expect(parseIdentityValue("ug")).toBe("ug");
		expect(parseIdentityValue("GU")).toBe("ug");
		expect(parseIdentityValue("rgw")).toBe("wrg");
		expect(parseIdentityValue(" WUBRG ")).toBe("wubrg");
	});

	it("knows colorless", () => {
		expect(parseIdentityValue("c")).toBe("c");
		expect(parseIdentityValue("Colorless")).toBe("c");
	});

	it("refuses what is not a set of colors", () => {
		expect(parseIdentityValue("")).toBeNull();
		expect(parseIdentityValue("uu")).toBeNull();
		expect(parseIdentityValue("ugx")).toBeNull();
		expect(parseIdentityValue("uc")).toBeNull();
		expect(parseIdentityValue("simic")).toBeNull();
		expect(parseIdentityValue("wubrgw")).toBeNull();
	});
});

describe("IDENTITY_CODES", () => {
	it("holds every non-empty combination of the five colors once, plus colorless", () => {
		const all: string[] = [];
		for (let mask = 1; mask < 32; mask++) {
			all.push([..."wubrg"].filter((_, i) => mask & (1 << i)).join(""));
		}
		expect([...IDENTITY_CODES].sort()).toEqual([...all, "c"].sort());
	});

	it("only holds codes parseIdentityValue gives back unchanged, each with its own name", () => {
		IDENTITY_CODES.forEach((code) => {
			expect(parseIdentityValue(code)).toBe(code);
			// a code with no name would fall back to its letters
			expect(identityName(code)).not.toBe(code.toUpperCase());
		});
	});
});

describe("labels", () => {
	it("names the guilds, shards and wedges", () => {
		expect(identityLabel("ug")).toBe("Simic (UG)");
		expect(identityLabel("wug")).toBe("Bant (WUG)");
		expect(identityLabel("urg")).toBe("Temur (URG)");
		expect(identityLabel("c")).toBe("Colorless (C)");
		expect(identityLabel("wubrg")).toBe("Five colors (WUBRG)");
	});

	it("spells the colors out in a sentence only where the name does not say them", () => {
		expect(identitySentenceLabel("ug")).toBe("Simic (blue, green)");
		expect(identitySentenceLabel("wbg")).toBe("Abzan (white, black, green)");
		expect(identitySentenceLabel("u")).toBe("mono-blue");
		expect(identitySentenceLabel("c")).toBe("colorless");
		expect(identitySentenceLabel("wubrg")).toBe("five colors");
		expect(identitySentenceLabel("wubr")).toBe("four colors, no green");
	});
});

describe("identityMatchTexts", () => {
	it("starts every text with 'id:', in lower case, with no space", () => {
		IDENTITY_CODES.forEach((code) => {
			identityMatchTexts(code).forEach((t) => {
				expect(t.startsWith("id:")).toBe(true);
				expect(t).toBe(t.toLowerCase());
				expect(t).not.toContain(" ");
			});
		});
	});

	it("adds the name of a guild and the color word of a mono color", () => {
		expect(identityMatchTexts("ug")).toEqual(["id:ug", "id:simic"]);
		expect(identityMatchTexts("u")).toEqual(["id:u", "id:blue"]);
		expect(identityMatchTexts("c")).toEqual(["id:c"]);
	});
});
