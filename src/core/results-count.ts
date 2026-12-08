import { formatCount } from "./number-format";
// The line under the "Add cards" search bar that says how many results the search gave.
//
// The search asks Scryfall for printings (the person picks WHICH printing to add), so the raw number counts a card once
// per printing: a dragon reprinted in eight sets counts eight times. Someone exploring "what can my deck play" wants the
// number of different cards, so the line gives both once everything is loaded.

export interface CountableCard {
	// Scryfall's id for the card itself, the same on every printing; the name stands in when it is missing.
	oracle_id?: string;
	name: string;
}

export function countDistinctCards(cards: readonly CountableCard[]): number {
	return new Set(cards.map((c) => c.oracle_id ?? c.name)).size;
}

// `shown`: the cards loaded so far; `total`: Scryfall's `total_cards` for the search (printings, every page).
// - pages left to load: "X of Y cards found" (Y counts printings, and the distinct number of the pages not read yet is
//   unknown: asking for it would cost one more request on a hard-limited endpoint per search);
// - everything loaded and some cards printed more than once: "20 cards · 35 printings";
// - everything loaded, one printing each: "N cards found".
export function formatResultsCount(cards: readonly CountableCard[], total?: number): string {
	const shown = cards.length;
	if (total !== undefined && total > shown) return `${formatCount(shown)} of ${formatCount(total)} cards found`;
	const distinct = countDistinctCards(cards);
	if (distinct < shown) return `${formatCount(distinct)} card${distinct === 1 ? "" : "s"} · ${formatCount(shown)} printings`;
	return `${formatCount(shown)} card${shown === 1 ? "" : "s"} found`;
}
