import type { CardbaseFinish } from "../api/cardbase";
import { MOVER_HIGH_PRICE, MOVER_HIGH_PRICE_MAX_JUMP_RATIO, MOVER_MAX_JUMP_RATIO, MOVER_MIN_PRICE, moverFinishOf } from "./market-movers";
import { cardValue, effectiveFinish, type PricedCard, type PriceCurrency } from "./price";
import { formatCount, groupThousands } from "./number-format";

/* -------------------------------------------------------------------------- */
/* The price trend of a list or a deck: the percentage next to its total.

    It answers "did the market move", not "did my total move": the cards held NOW are priced twice, today and
    PRICE_TREND_DAYS earlier, so adding or removing a card never reads as a rise or a fall. Both prices come from
    our own price summary (price-summary.ts), never one of them from the Scryfall price stored on the card.

    Pure and free of Obsidian: getting and keeping the summary is plugin/price-trend.ts. */
/* -------------------------------------------------------------------------- */

export const PRICE_TREND_DAYS = 7;
/** Under this, up or down, the change is shown as neutral. */
export const PRICE_TREND_NEUTRAL_PERCENT = 0.5;
/** The percentage stands next to the displayed total: under this share of that total, it would not speak for it. */
export const PRICE_TREND_MIN_COVERAGE = 0.5;

export type PriceTrendCard = PricedCard & { scryfallId: string };

/** One series to read: a printing, the finish it is priced as, and (through the key) the currency. */
export interface PriceTrendRequest {
	key: string;
	scryfallId: string;
	finish: CardbaseFinish;
}

/** A unit price in cents, now and PRICE_TREND_DAYS earlier. */
export interface PricePair {
	now: number;
	before: number;
}

export type PriceTrendDirection = "up" | "down" | "flat";

export interface PriceTrend {
	/** Rounded to one decimal, which is what is shown: the colour never contradicts the figure. */
	percent: number;
	direction: PriceTrendDirection;
	/** Copies the percentage is computed from, out of those that can have a price (a proxy can't). */
	countedCopies: number;
	pricedCopies: number;
}

/** The series a card is priced from, or null when it has no market price (a proxy, or a row without a printing). */
export function priceTrendRequest(card: PriceTrendCard, currency: PriceCurrency): PriceTrendRequest | null {
	// The same finish rule as the displayed price (a foil-only printing left on "regular" is a foil).
	const finish = moverFinishOf(effectiveFinish(card));
	if (!finish || !card.scryfallId) return null;
	return { key: `${card.scryfallId}|${finish}|${currency}`, scryfallId: card.scryfallId, finish };
}

/**
 * A change no real market makes in a week: a vendor's placeholder price (999, 99999...), which would swing a whole list. The limits are those of Home's
 * market movers (market-movers.ts), without their price floor, which only exists to keep cents out of a ranking: here, cards under MOVER_MIN_PRICE on
 * both days are always counted, since they weigh next to nothing. In dollars or euros alike.
 */
export function isImplausibleJump({ now, before }: PricePair): boolean {
	const high = Math.max(now, before) / 100;
	const low = Math.min(now, before) / 100;
	if (high < MOVER_MIN_PRICE) return false;
	if (low <= 0 || high / low > MOVER_MAX_JUMP_RATIO) return true;
	return high >= MOVER_HIGH_PRICE && high / low > MOVER_HIGH_PRICE_MAX_JUMP_RATIO;
}

/**
 * The trend of these cards in one currency, `pairOf` giving the two prices of a series (null or undefined: none). null = nothing to show: no card to
 * compare, no total on display, or too small a share of that total could be compared.
 */
export function computePriceTrend(
	cards: readonly PriceTrendCard[],
	currency: PriceCurrency,
	pairOf: (request: PriceTrendRequest) => PricePair | null | undefined
): PriceTrend | null {
	let now = 0;
	let before = 0;
	let shownTotal = 0;
	let shownCounted = 0;
	let countedCopies = 0;
	let pricedCopies = 0;
	for (const card of cards) {
		const request = priceTrendRequest(card, currency);
		if (!request) continue;
		const shown = cardValue(card, currency);
		shownTotal += shown;
		pricedCopies += card.count;
		const pair = pairOf(request);
		if (!pair || isImplausibleJump(pair)) continue;
		now += pair.now * card.count;
		before += pair.before * card.count;
		shownCounted += shown;
		countedCopies += card.count;
	}
	if (before <= 0 || shownTotal <= 0 || shownCounted / shownTotal < PRICE_TREND_MIN_COVERAGE) return null;
	// "|| 0": a tiny fall rounds to -0, which must read as 0.
	const percent = Math.round((now / before - 1) * 1000) / 10 || 0;
	const direction: PriceTrendDirection = Math.abs(percent) < PRICE_TREND_NEUTRAL_PERCENT ? "flat" : percent > 0 ? "up" : "down";
	return { percent, direction, countedCopies, pricedCopies };
}

/** "+2.3% (7d)", "-1.8% (7d)". The period is written out: a phone has no tooltip to say it. The arrow of a rise or a fall is drawn beside it by the view. */
export function formatPriceTrend(trend: PriceTrend): string {
	const sign = trend.percent > 0 ? "+" : "";
	return `${sign}${groupThousands(trend.percent.toFixed(1))}% (${PRICE_TREND_DAYS}d)`;
}

export function describePriceTrend(trend: PriceTrend, currency: PriceCurrency): string {
	const market = currency === "eur" ? "Cardmarket" : "TCGplayer";
	const copies = `${formatCount(trend.countedCopies)} of ${formatCount(trend.pricedCopies)} ${trend.pricedCopies === 1 ? "copy" : "copies"}`;
	return `${market} price change over ${PRICE_TREND_DAYS} days for the cards now here (${copies} compared)`;
}
