import { CONDITIONS, FINISH_OPTIONS, LANGUAGES } from "./card-model";
import { primaryType } from "./card-sorting";
import {
	computeColorBreakdown,
	computeRarityBreakdown,
	type ColorBreakdownCard,
	type ColorSlice,
	type RarityBreakdownCard,
} from "./deck-stats";
import { CURRENCY_LABELS, type PriceCurrency } from "./price";

/* -------------------------------------------------------------------------- */
/* The tabs of Home's "Breakdown" block (2026-11-23): one donut, six ways to cut the collection. */
/* Pure, like the rest of core/: each cut returns the same ColorSlice list the colour and rarity */
/* charts always drew, and takes a `weightOf` so the block's Cards / Value switch is one parameter. */
/* -------------------------------------------------------------------------- */

export type BreakdownKey = "color" | "rarity" | "type" | "finish" | "condition" | "language";
export type BreakdownMode = "cards" | "value";

export const BREAKDOWN_TABS: { key: BreakdownKey; label: string }[] = [
	{ key: "color", label: "Color" },
	{ key: "rarity", label: "Rarity" },
	{ key: "type", label: "Type" },
	{ key: "finish", label: "Finish" },
	{ key: "condition", label: "Condition" },
	{ key: "language", label: "Language" },
];

// What a breakdown reads of a card: the fields of CollectionCard it needs, nothing else.
export type BreakdownCard = ColorBreakdownCard &
	RarityBreakdownCard & { finish: string; condition: string; language: string };

const OTHER_LABEL = "Other";
const NOT_SET_LABEL = "Not set";

// Categorical colours are CSS custom properties (styles.css, `--mtg-cat-1` to `-6` and `-other`), not hex: the
// light and the dark theme each have their own steps of the same hues, validated against their own surface. Colour
// follows the ENTITY, never its rank: Creature is slot 1 whether it is the biggest slice or the fourth.
const catColor = (slot: number) => `var(--mtg-cat-${slot})`;
const OTHER_COLOR = "var(--mtg-cat-other)";

// Biggest first, ties in the entities' own order, and the catch-all last whatever its size.
function bySizeThenOrder(slices: (ColorSlice & { order: number; catchAll?: boolean })[]): ColorSlice[] {
	return slices
		.sort((a, b) => Number(a.catchAll ?? false) - Number(b.catchAll ?? false) || b.count - a.count || a.order - b.order)
		.map(({ label, count, color }) => ({ label, count, color }));
}

function tally<T>(cards: T[], keyOf: (card: T) => string, weightOf: (card: T) => number): Map<string, number> {
	const totals = new Map<string, number>();
	for (const card of cards) {
		const weight = weightOf(card);
		if (!Number.isFinite(weight) || weight <= 0) continue;
		const key = keyOf(card);
		totals.set(key, (totals.get(key) ?? 0) + weight);
	}
	return totals;
}

// Six named types with a colour each, the rest (Planeswalker, Battle, Kindred, odd type lines…) together: a donut
// with ten slivers reads worse than a bar chart.
const TYPE_SLOTS = ["Creature", "Land", "Instant", "Sorcery", "Artifact", "Enchantment"];

export function computeTypeSlices<T extends { typeLine: string; count: number }>(
	cards: T[],
	weightOf: (card: T) => number = (c) => c.count
): ColorSlice[] {
	const totals = tally(cards, (c) => (TYPE_SLOTS.includes(primaryType(c.typeLine)) ? primaryType(c.typeLine) : OTHER_LABEL), weightOf);
	return bySizeThenOrder(
		Array.from(totals, ([label, count]) => {
			const slot = TYPE_SLOTS.indexOf(label);
			return slot >= 0
				? { label, count, color: catColor(slot + 1), order: slot }
				: { label, count, color: OTHER_COLOR, order: TYPE_SLOTS.length, catchAll: true };
		})
	);
}

// What the person declared for the copy (a presentation of their choice, like the foil shine of a thumbnail), so
// `finish` is read as is. Always the five finishes in this order, each its own colour; none of them is a catch-all.
export function computeFinishSlices<T extends { finish: string; count: number }>(
	cards: T[],
	weightOf: (card: T) => number = (c) => c.count
): ColorSlice[] {
	const known = FINISH_OPTIONS.map((f) => f.value as string);
	const totals = tally(cards, (c) => (known.includes(c.finish) ? c.finish : "regular"), weightOf);
	return bySizeThenOrder(
		Array.from(totals, ([value, count]) => {
			const order = known.indexOf(value);
			return { label: FINISH_OPTIONS[order].label, count, color: catColor(order + 1), order };
		})
	);
}

// The seven tiers keep the colours the condition badges already have everywhere in the plugin (MT teal to PO red),
// in the tiers' own order, so the ring reads as the scale it is. A copy with no condition is "Not set", in grey.
export function computeConditionSlices<T extends { condition: string; count: number }>(
	cards: T[],
	weightOf: (card: T) => number = (c) => c.count
): ColorSlice[] {
	const known = CONDITIONS.map((c) => c.value);
	const totals = tally(cards, (c) => (known.includes(c.condition) ? c.condition : ""), weightOf);
	const slices: ColorSlice[] = [];
	CONDITIONS.forEach((tier) => {
		const count = totals.get(tier.value);
		if (count) slices.push({ label: tier.label, count, color: tier.color });
	});
	const unset = totals.get("");
	if (unset) slices.push({ label: NOT_SET_LABEL, count: unset, color: OTHER_COLOR });
	return slices;
}

// Six languages with a colour each, picked for how many Magic cards exist in them; the others and a copy with no
// language fall under "Other". Fixed, so a language never changes colour when another one overtakes it.
const LANGUAGE_SLOTS = ["en", "ja", "de", "fr", "es", "it"];

export function computeLanguageSlices<T extends { language: string; count: number }>(
	cards: T[],
	weightOf: (card: T) => number = (c) => c.count
): ColorSlice[] {
	const totals = tally(cards, (c) => (LANGUAGE_SLOTS.includes(c.language) ? c.language : OTHER_LABEL), weightOf);
	return bySizeThenOrder(
		Array.from(totals, ([key, count]) => {
			const slot = LANGUAGE_SLOTS.indexOf(key);
			if (slot < 0) return { label: OTHER_LABEL, count, color: OTHER_COLOR, order: LANGUAGE_SLOTS.length, catchAll: true };
			const label = LANGUAGES.find((l) => l.code === key)?.label ?? key;
			return { label, count, color: catColor(slot + 1), order: slot };
		})
	);
}

export function computeBreakdown<T extends BreakdownCard>(
	key: BreakdownKey,
	cards: T[],
	weightOf: (card: T) => number = (c) => c.count
): ColorSlice[] {
	switch (key) {
		case "color":
			return computeColorBreakdown(cards, weightOf);
		case "rarity":
			return computeRarityBreakdown(cards, weightOf);
		case "type":
			return computeTypeSlices(cards, weightOf);
		case "finish":
			return computeFinishSlices(cards, weightOf);
		case "condition":
			return computeConditionSlices(cards, weightOf);
		case "language":
			return computeLanguageSlices(cards, weightOf);
	}
}

// The tabs worth showing: colour and rarity always (they are what the block used to be), the others only when the
// collection actually has two or more kinds of that thing. A collection that is all English has nothing to say
// about language, and a one-slice ring would only say so (the same reason "Decks to finish" disappears when empty).
export function availableBreakdowns<T extends BreakdownCard>(cards: T[]): BreakdownKey[] {
	return BREAKDOWN_TABS.map((t) => t.key).filter(
		(key) => key === "color" || key === "rarity" || computeBreakdown(key, cards).length >= 2
	);
}

// A total that has to fit the hole of the donut: whole units, thousands separated, and "1.2M" past a million.
export function formatMoneyCompact(amount: number, currency: PriceCurrency): string {
	const symbol = CURRENCY_LABELS[currency].symbol;
	if (amount >= 1_000_000) return `${symbol}${(amount / 1_000_000).toFixed(1)}M`;
	return `${symbol}${Math.round(amount).toLocaleString("en-US")}`;
}
