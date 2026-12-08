// What a card of the plugin stores that Scryfall may only give per face. A double-faced card (transform, modal
// double-faced) has NO `colors` and NO `mana_cost` of its own: they are on `card_faces[]`, and the card's are those of
// its front face (outside the battlefield it has only the front face's characteristics). Split and adventure cards do
// have them at the root, which is read first. Every row written from a Scryfall card goes through these two.

export interface CardWithFaces {
	colors?: string[];
	mana_cost?: string;
	card_faces?: { colors?: string[]; mana_cost?: string }[];
}

export function cardColors(card: CardWithFaces): string[] {
	return card.colors ?? card.card_faces?.[0]?.colors ?? [];
}

/** undefined when Scryfall gives none at all, so a caller can fall back on what it already holds. */
export function cardManaCost(card: CardWithFaces): string | undefined {
	return card.mana_cost ?? card.card_faces?.[0]?.mana_cost;
}
