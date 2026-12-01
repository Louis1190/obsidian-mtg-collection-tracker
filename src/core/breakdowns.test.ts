import { describe, expect, it } from "vitest";
import {
	availableBreakdowns,
	BREAKDOWN_TABS,
	computeBreakdown,
	computeConditionSlices,
	computeFinishSlices,
	computeLanguageSlices,
	computeTypeSlices,
	formatMoneyCompact,
	type BreakdownCard,
} from "./breakdowns";
import { CONDITIONS } from "./card-model";
import { computeColorBreakdown, computeRarityBreakdown } from "./deck-stats";

function card(overrides: Partial<BreakdownCard> = {}): BreakdownCard {
	return {
		colors: [],
		typeLine: "Creature — Human",
		count: 1,
		rarity: "common",
		finish: "regular",
		condition: "NM",
		language: "en",
		...overrides,
	};
}

const labels = (slices: { label: string }[]) => slices.map((s) => s.label);
const counts = (slices: { label: string; count: number }[]) => Object.fromEntries(slices.map((s) => [s.label, s.count]));

describe("computeTypeSlices", () => {
	it("names six types, folds every other into one catch-all and puts it last", () => {
		const slices = computeTypeSlices([
			card({ typeLine: "Creature — Elf", count: 5 }),
			card({ typeLine: "Land", count: 4 }),
			card({ typeLine: "Planeswalker — Jace", count: 9 }),
			card({ typeLine: "Battle — Siege", count: 2 }),
			card({ typeLine: "Instant", count: 3 }),
		]);
		// the catch-all is last although it is the biggest (11)
		expect(labels(slices)).toEqual(["Creature", "Land", "Instant", "Other"]);
		expect(counts(slices)).toEqual({ Creature: 5, Land: 4, Instant: 3, Other: 11 });
	});

	it("keeps a type's colour whatever its rank", () => {
		const bigCreatures = computeTypeSlices([card({ count: 10 }), card({ typeLine: "Land", count: 1 })]);
		const fewCreatures = computeTypeSlices([card({ count: 1 }), card({ typeLine: "Land", count: 10 })]);
		const creature = (s: { label: string; color: string }[]) => s.find((x) => x.label === "Creature")?.color;
		expect(creature(bigCreatures)).toBe(creature(fewCreatures));
		expect(creature(bigCreatures)).toBe("var(--mtg-cat-1)");
	});

	it("files an artifact creature under Creature and a land creature under Land (the plugin's primary type)", () => {
		const slices = computeTypeSlices([
			card({ typeLine: "Artifact Creature — Golem", count: 2 }),
			card({ typeLine: "Land Creature — Forest Dryad", count: 1 }),
		]);
		expect(counts(slices)).toEqual({ Creature: 2, Land: 1 });
	});

	it("orders equal sizes the way the types are listed", () => {
		const slices = computeTypeSlices([card({ typeLine: "Sorcery" }), card({ typeLine: "Creature" }), card({ typeLine: "Land" })]);
		expect(labels(slices)).toEqual(["Creature", "Land", "Sorcery"]);
	});
});

describe("computeFinishSlices", () => {
	it("keeps one colour per finish and reads an unknown finish as regular", () => {
		const slices = computeFinishSlices([
			card({ finish: "regular", count: 3 }),
			card({ finish: "foiled", count: 2 }),
			card({ finish: "mystery", count: 1 }),
			card({ finish: "proxy", count: 1 }),
		]);
		expect(counts(slices)).toEqual({ Regular: 4, Foiled: 2, Proxy: 1 });
		expect(slices.find((s) => s.label === "Regular")?.color).toBe("var(--mtg-cat-1)");
		expect(slices.find((s) => s.label === "Foiled")?.color).toBe("var(--mtg-cat-2)");
		expect(slices.find((s) => s.label === "Proxy")?.color).toBe("var(--mtg-cat-5)");
	});
});

describe("computeConditionSlices", () => {
	it("keeps the tiers' order and the colours of the condition badges", () => {
		const slices = computeConditionSlices([
			card({ condition: "PO", count: 1 }),
			card({ condition: "NM", count: 7 }),
			card({ condition: "LP", count: 2 }),
		]);
		expect(labels(slices)).toEqual(["Near Mint", "Light Played", "Poor"]);
		const nm = CONDITIONS.find((c) => c.value === "NM");
		expect(slices[0].color).toBe(nm?.color);
	});

	it("puts a copy with no (or an unknown) condition in a grey 'Not set' slice at the end", () => {
		const slices = computeConditionSlices([card({ condition: "", count: 2 }), card({ condition: "ZZ", count: 1 }), card({ condition: "MT" })]);
		expect(labels(slices)).toEqual(["Mint", "Not set"]);
		expect(slices[1].count).toBe(3);
		expect(slices[1].color).toBe("var(--mtg-cat-other)");
	});
});

describe("computeLanguageSlices", () => {
	it("names six languages, folds the rest and the unset into 'Other', last", () => {
		const slices = computeLanguageSlices([
			card({ language: "en", count: 5 }),
			card({ language: "fr", count: 2 }),
			card({ language: "pt", count: 4 }),
			card({ language: "zhs", count: 3 }),
			card({ language: "", count: 1 }),
		]);
		expect(labels(slices)).toEqual(["English", "French", "Other"]);
		expect(counts(slices)).toEqual({ English: 5, French: 2, Other: 8 });
	});

	it("keeps a language's colour when another one overtakes it", () => {
		const french = (s: { label: string; color: string }[]) => s.find((x) => x.label === "French")?.color;
		const first = computeLanguageSlices([card({ language: "fr", count: 9 }), card({ language: "en", count: 1 })]);
		const second = computeLanguageSlices([card({ language: "fr", count: 1 }), card({ language: "en", count: 9 })]);
		expect(french(first)).toBe(french(second));
		expect(french(first)).toBe("var(--mtg-cat-4)");
	});
});

describe("computeBreakdown", () => {
	const cards = [
		card({ rarity: "rare", colors: ["U"], typeLine: "Instant", finish: "foiled", condition: "EX", language: "de", count: 2 }),
		card({ rarity: "common", colors: ["B"], typeLine: "Creature", finish: "regular", condition: "NM", language: "en", count: 3 }),
	];

	it("sends each tab to its own cut", () => {
		expect(computeBreakdown("color", cards)).toEqual(computeColorBreakdown(cards));
		expect(computeBreakdown("rarity", cards)).toEqual(computeRarityBreakdown(cards));
		expect(computeBreakdown("type", cards)).toEqual(computeTypeSlices(cards));
		expect(computeBreakdown("finish", cards)).toEqual(computeFinishSlices(cards));
		expect(computeBreakdown("condition", cards)).toEqual(computeConditionSlices(cards));
		expect(computeBreakdown("language", cards)).toEqual(computeLanguageSlices(cards));
		// and the six cuts really are six different things
		const all = BREAKDOWN_TABS.map((t) => JSON.stringify(computeBreakdown(t.key, cards)));
		expect(new Set(all).size).toBe(6);
	});
});

describe("the weight of a card", () => {
	const cards = [
		card({ rarity: "mythic", colors: ["R"], finish: "foiled", typeLine: "Creature", language: "ja", condition: "NM", count: 1 }),
		card({ rarity: "common", colors: ["G"], finish: "regular", typeLine: "Land", language: "en", condition: "EX", count: 10 }),
	];
	const value = (c: BreakdownCard) => (c.rarity === "mythic" ? 100 : 0.5 * c.count);

	it("is the number of copies unless told otherwise", () => {
		for (const key of ["color", "rarity", "type", "finish", "condition", "language"] as const) {
			expect(computeBreakdown(key, cards).reduce((s, x) => s + x.count, 0)).toBe(11);
		}
	});

	it("turns every cut into a share of value when a value function is given", () => {
		for (const key of ["color", "rarity", "type", "finish", "condition", "language"] as const) {
			expect(computeBreakdown(key, cards, value).reduce((s, x) => s + x.count, 0)).toBeCloseTo(105, 9);
		}
		const rarity = computeRarityBreakdown(cards, value);
		expect(rarity.find((s) => s.label === "Mythic")?.count).toBe(100);
	});

	it("leaves a card that weighs nothing out of every slice, so no empty row is listed", () => {
		const noPrice = () => 0;
		for (const key of ["color", "rarity", "type", "finish", "condition", "language"] as const) {
			expect(computeBreakdown(key, cards, noPrice)).toEqual([]);
		}
		expect(computeColorBreakdown(cards, (c) => (c.colors[0] === "R" ? 4 : 0)).map((s) => s.label)).toEqual(["Red"]);
		expect(computeBreakdown("type", cards, () => Number.NaN)).toEqual([]);
	});
});

describe("availableBreakdowns", () => {
	it("always offers colour and rarity, even for an empty collection", () => {
		expect(availableBreakdowns([])).toEqual(["color", "rarity"]);
	});

	it("hides a cut that has only one kind of card", () => {
		// all regular, all English, all NM, all creatures
		expect(availableBreakdowns([card(), card({ rarity: "rare" })])).toEqual(["color", "rarity"]);
	});

	it("offers a cut as soon as two kinds exist, in the tabs' own order", () => {
		const keys = availableBreakdowns([
			card({ typeLine: "Land" }),
			card(),
			card({ finish: "foiled" }),
			card({ condition: "EX" }),
			card({ language: "de" }),
		]);
		expect(keys).toEqual(BREAKDOWN_TABS.map((t) => t.key));
	});

	it("counts a catch-all as a kind, so 'English' plus 'Other' is worth a tab", () => {
		expect(availableBreakdowns([card(), card({ language: "ko" })])).toContain("language");
	});
});

describe("formatMoneyCompact", () => {
	it("writes whole units with the currency's symbol and thousands separated", () => {
		expect(formatMoneyCompact(636.35, "usd")).toBe("$636");
		expect(formatMoneyCompact(12345.6, "eur")).toBe("€12,346");
		expect(formatMoneyCompact(0, "usd")).toBe("$0");
	});

	it("goes to millions with one decimal so it still fits the hole", () => {
		expect(formatMoneyCompact(999_999, "usd")).toBe("$999,999");
		expect(formatMoneyCompact(1_240_000, "usd")).toBe("$1.2M");
		expect(formatMoneyCompact(1_000_000, "usd")).toBe("$1.0M");
	});
});
