import { describe, expect, it } from "vitest";
import { cardColors, cardManaCost } from "./card-faces";

const face = (colors: string[] | undefined, mana_cost: string) => ({ colors, mana_cost });

describe("cardColors / cardManaCost", () => {
	it("reads the front face of a double-faced card, which has neither at the root", () => {
		const card = { card_faces: [face(["U"], "{3}{U}{U}"), face(["G"], "")] };
		expect(cardColors(card)).toEqual(["U"]);
		expect(cardManaCost(card)).toBe("{3}{U}{U}");
	});

	it("reads the root first: split and adventure cards have theirs there", () => {
		const card = { colors: ["B"], mana_cost: "{2} // {3}{B}", card_faces: [face(undefined, "{2}"), face(undefined, "{3}{B}")] };
		expect(cardColors(card)).toEqual(["B"]);
		expect(cardManaCost(card)).toBe("{2} // {3}{B}");
	});

	it("keeps a colorless card colorless and free of cost", () => {
		expect(cardColors({ colors: [], mana_cost: "" })).toEqual([]);
		expect(cardManaCost({ colors: [], mana_cost: "" })).toBe("");
	});

	it("says nothing when Scryfall says nothing", () => {
		expect(cardColors({})).toEqual([]);
		expect(cardManaCost({})).toBeUndefined();
	});
});
