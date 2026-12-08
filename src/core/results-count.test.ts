import { describe, it, expect } from "vitest";
import { countDistinctCards, formatResultsCount } from "./results-count";

const print = (name: string, oracle_id?: string) => ({ name, oracle_id });

describe("countDistinctCards", () => {
	it("counts a card once however many printings there are", () => {
		const cards = [print("Dragon A", "a"), print("Dragon A", "a"), print("Dragon B", "b")];
		expect(countDistinctCards(cards)).toBe(2);
	});

	it("falls back on the name when the id is missing", () => {
		expect(countDistinctCards([print("Dragon A"), print("Dragon A"), print("Dragon B")])).toBe(2);
	});

	it("is zero for no card", () => {
		expect(countDistinctCards([])).toBe(0);
	});
});

describe("formatResultsCount", () => {
	it("gives both numbers once everything is loaded and cards are printed more than once", () => {
		const cards = [print("A", "a"), print("A", "a"), print("A", "a"), print("B", "b")];
		expect(formatResultsCount(cards)).toBe("2 cards · 4 printings");
		expect(formatResultsCount(cards, 4)).toBe("2 cards · 4 printings");
	});

	it("says '1 card' with the singular", () => {
		expect(formatResultsCount([print("A", "a"), print("A", "a")])).toBe("1 card · 2 printings");
	});

	it("keeps the plain line when each card has one printing", () => {
		expect(formatResultsCount([print("A", "a"), print("B", "b")])).toBe("2 cards found");
		expect(formatResultsCount([print("A", "a")])).toBe("1 card found");
		expect(formatResultsCount([])).toBe("0 cards found");
	});

	it("keeps 'X of Y' while pages are left, whatever the loaded ones hold", () => {
		const cards = [print("A", "a"), print("A", "a"), print("B", "b")];
		expect(formatResultsCount(cards, 400)).toBe("3 of 400 cards found");
	});

	it("does not take a total equal to what is loaded for pages left", () => {
		const cards = [print("A", "a"), print("A", "a")];
		expect(formatResultsCount(cards, 2)).toBe("1 card · 2 printings");
	});
});
