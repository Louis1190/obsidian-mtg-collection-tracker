import { isImplausibleJump, priceTrendRequest, type PricePair, type PriceTrendCard, type PriceTrendRequest } from "./price-trend";
import type { PriceCurrency } from "./price";


/** How many cards each side of the block shows. */
export const COLLECTION_MOVERS_LIMIT = 5;

export interface CollectionMover<C> {
	/** The trend's key: printing, finish it is priced as, currency. */
	key: string;
	/** The row of this printing and finish that holds the most copies: the one a click opens. */
	card: C;
	/** Every copy of this printing and finish in the collection. */
	copies: number;
	/** Unit prices in cents, now and before. */
	now: number;
	before: number;
	/** What all the copies gained (positive) or lost (negative), in cents. */
	change: number;
	/** The unit change, rounded to one decimal like the trend: the colour never contradicts the figure. */
	percent: number;
}

export interface CollectionMovers<C> {
	rises: CollectionMover<C>[];
	falls: CollectionMover<C>[];
}

export function computeCollectionMovers<C extends PriceTrendCard>(
	cards: readonly C[],
	currency: PriceCurrency,
	pairOf: (request: PriceTrendRequest) => PricePair | null | undefined,
	limit = COLLECTION_MOVERS_LIMIT
): CollectionMovers<C> {
	const byKey = new Map<string, { pair: PricePair; copies: number; card: C; cardCopies: number }>();
	// Keys already asked for and left out: their other rows are not asked again.
	const leftOut = new Set<string>();
	for (const card of cards) {
		if (!(card.count > 0)) continue;
		const request = priceTrendRequest(card, currency);
		if (!request || leftOut.has(request.key)) continue;
		const held = byKey.get(request.key);
		if (held) {
			held.copies += card.count;
			if (card.count > held.cardCopies) {
				held.card = card;
				held.cardCopies = card.count;
			}
			continue;
		}
		const pair = pairOf(request);
		// A price of 0 on either day says nothing about a market, and gives no percentage.
		if (!pair || pair.now <= 0 || pair.before <= 0 || isImplausibleJump(pair)) {
			leftOut.add(request.key);
			continue;
		}
		byKey.set(request.key, { pair, copies: card.count, card, cardCopies: card.count });
	}

	const moved: CollectionMover<C>[] = [];
	for (const [key, { pair, copies, card }] of byKey) {
		const change = (pair.now - pair.before) * copies;
		if (change === 0) continue;
		// "|| 0": a tiny move rounds to -0, which must read as 0.
		const percent = Math.round((pair.now / pair.before - 1) * 1000) / 10 || 0;
		moved.push({ key, card, copies, now: pair.now, before: pair.before, change, percent });
	}
	// Biggest amount first; then the biggest percentage; then the key, so that two devices list the same cards alike.
	const byKeyOrder = (a: CollectionMover<C>, b: CollectionMover<C>) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
	const rises = moved
		.filter((m) => m.change > 0)
		.sort((a, b) => b.change - a.change || b.percent - a.percent || byKeyOrder(a, b))
		.slice(0, limit);
	const falls = moved
		.filter((m) => m.change < 0)
		.sort((a, b) => a.change - b.change || a.percent - b.percent || byKeyOrder(a, b))
		.slice(0, limit);
	return { rises, falls };
}
