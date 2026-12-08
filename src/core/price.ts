import { artworkUrl, pictureKey, CollectionCard, WantlistCard, Finish } from "./card-model";
import type { ScryfallCard } from "../api/scryfall";
import type { CollectionList, LinkedSet, Wantlist, ListIcon } from "./data-model";
import { LEGALITY_SEARCH_FORMATS } from "./card-search";
import { groupThousands } from "./number-format";

export interface ListGroup {
	id: string;
	name: string;
	cards: CollectionCard[];
	totalQty: number;
	totalValue: number;
	cover: Cover;
	// See CollectionList.listIcon (data-model.ts) — a simple pass-through,
	// never resolved here (this module has no access to Scryfall/the plugin).
	icon?: ListIcon;
	// CollectionList.linkedSet, the same kind of pass-through.
	linkedSet?: LinkedSet;
}

// The three price "sources" actually available at Scryfall (see
// discussion: Scryfall exposes only one figure per currency/finish, unlike
// services that aggregate several sources per currency
// - TCGPlayer Low/Mid/High, CardKingdom, etc.).
export type PriceCurrency = "usd" | "eur";

export const CURRENCY_LABELS: Record<PriceCurrency, { name: string; symbol: string }> = {
	usd: { name: "USD ($)", symbol: "$" },
	eur: { name: "EUR (€)", symbol: "€" },
};

// Subset of fields used by the price calculations below: both CollectionCard
// and WantlistCard satisfy it, no need to duplicate this logic for the
// wantlist.
export interface PricedCard {
	finish: Finish;
	priceUsd: string;
	priceUsdFoil: string;
	priceEur: string;
	priceEurFoil: string;
	priceUsdEtched: string;
	priceEurEtched: string;
	count: number;
}

function isPricedInFoilOnly(card: PricedCard): boolean {
	return !card.priceUsd && !card.priceEur && Boolean(card.priceUsdFoil || card.priceEurFoil);
}

/**
 * The finish a card is TREATED as wherever something is looked up for it (its price, a store's price, its price history, the Home movers it
 * matches): "foiled" for a copy left on "regular" of a printing that exists only in foil (isPricedInFoilOnly above), its own finish otherwise.
 * ONE rule, written once: the displayed price followed it from 1.0.546 while the store columns, the history and the Home matching each
 * reinvented their own, so a foil-only printing followed as "regular" showed a price in one place and "—" or cardbase in the others.
 */
export function effectiveFinish(card: PricedCard): Finish {
	return card.finish === "regular" && isPricedInFoilOnly(card) ? "foiled" : card.finish;
}

export function getRawCardPrice(card: PricedCard, currency: PriceCurrency): string {
	const finish = effectiveFinish(card);
	if (finish === "proxy") return "";
	if (finish === "etched") {
		const etched = currency === "eur" ? card.priceEurEtched : card.priceUsdEtched;
		if (etched) return etched;
		return (currency === "eur" ? card.priceEur : card.priceUsd) || "";
	}
	const usesFoilPrice = finish === "foiled" || finish === "surged";
	if (currency === "eur") return (usesFoilPrice ? card.priceEurFoil : card.priceEur) || "";
	return (usesFoilPrice ? card.priceUsdFoil : card.priceUsd) || card.priceUsd || "";
}

export function getCardPriceNumber(card: PricedCard, currency: PriceCurrency): number {
	return parseFloat(getRawCardPrice(card, currency)) || 0;
}

export function formatCardPrice(card: PricedCard, currency: PriceCurrency): string {
	const raw = getRawCardPrice(card, currency);
	if (!raw) return "—";
	return `${CURRENCY_LABELS[currency].symbol}${groupThousands(raw)}`;
}

export function cardValue(card: PricedCard, currency: PriceCurrency = "usd"): number {
	return getCardPriceNumber(card, currency) * card.count;
}

// Builds a PricedCard from a DeckCard (2026-09-02) —
// DeckCard.finish/priceUsd/etc. are all optional (see its own comment,
// data-model.ts: an already mature data model, caught up once for existing
// entries rather than guaranteed present from the start), so they don't
// structurally satisfy PricedCard (non-optional finish/priceUsd/etc.) without
// this small fallback — the same "Regular"/empty string as
// getDeckCardFinish/etc. (data-model.ts) for a field not yet caught up. Once
// this PricedCard is built, getRawCardPrice/formatCardPrice/cardValue apply
// to a deck card exactly as to a CollectionCard/WantlistCard — same
// etched/surged/proxy handling, no duplicated logic.
export function toDeckPricedCard(card: {
	finish?: Finish;
	priceUsd?: string;
	priceUsdFoil?: string;
	priceEur?: string;
	priceEurFoil?: string;
	priceUsdEtched?: string;
	priceEurEtched?: string;
	count: number;
}): PricedCard {
	return {
		finish: card.finish ?? "regular",
		priceUsd: card.priceUsd ?? "",
		priceUsdFoil: card.priceUsdFoil ?? "",
		priceEur: card.priceEur ?? "",
		priceEurFoil: card.priceEurFoil ?? "",
		priceUsdEtched: card.priceUsdEtched ?? "",
		priceEurEtched: card.priceEurEtched ?? "",
		count: card.count,
	};
}

// The price fields of a card of ANY section, every one optional (a deck card not caught up yet,
// a SearchableCard): what displayedPriceOf reads, count left out since a unit price has none.
export type UnitPriceFields = Partial<Omit<PricedCard, "count">>;

// The unit price a card is DISPLAYED at, as a number, for code that only holds a card of
// unknown section (the filter chips, see SearchableCard) — the same figure as the row shows,
// since it goes through getCardPriceNumber (finish, foil-only printings, proxy, currency).
// Returned as a function because the callers hand it over to cardMatchesTokens.
export function displayedPriceOf(currency: PriceCurrency): (card: UnitPriceFields) => number {
	return (card) =>
		getCardPriceNumber(
			toDeckPricedCard({
				finish: card.finish,
				priceUsd: card.priceUsd,
				priceUsdFoil: card.priceUsdFoil,
				priceEur: card.priceEur,
				priceEurFoil: card.priceEurFoil,
				priceUsdEtched: card.priceUsdEtched,
				priceEurEtched: card.priceEurEtched,
				count: 1,
			}),
			currency
		);
}

export const LEGALITY_FORMATS: { key: string; label: string }[] = LEGALITY_SEARCH_FORMATS;

// Formats an already computed amount (e.g. a total sum), unlike
// formatCardPrice which reads the raw price of a specific card.
export function formatMoney(amount: number, currency: PriceCurrency): string {
	return `${CURRENCY_LABELS[currency].symbol}${groupThousands(amount.toFixed(2))}`;
}

// Signed change ("+€2.50" / "-$1.05"), for a price difference rather than an
// absolute amount — the sign comes BEFORE the symbol (common convention for
// a change), and a zero difference displays "+€0.00", never "-€0.00" (the
// sign comes from the rounded amount, not from a floating -0).
export function formatSignedMoney(amount: number, currency: PriceCurrency): string {
	const rounded = Math.abs(amount).toFixed(2);
	const sign = amount < 0 && parseFloat(rounded) !== 0 ? "-" : "+";
	return `${sign}${CURRENCY_LABELS[currency].symbol}${groupThousands(rounded)}`;
}

// Same principle as formatCardPrice, but for a raw search result (not yet a
// CollectionCard) — used in previews before adding.
export function formatScryfallPrice(card: ScryfallCard, currency: PriceCurrency): string {
	const raw = currency === "eur" ? card.prices?.eur : card.prices?.usd;
	if (!raw) return "";
	return `${CURRENCY_LABELS[currency].symbol}${groupThousands(raw)}`;
}

// The picture a tile or a banner takes from a card (its artwork, else the whole card), with that card's artist:
// the name must go wherever the artwork is shown alone (ui/cover-credit.ts). Both are "" when there is no picture.
export interface Cover {
	image: string;
	artist: string;
}

export const NO_COVER: Readonly<Cover> = Object.freeze({ image: "", artist: "" });

interface CoverSource {
	artCropUrl: string;
	imageUrl: string;
	artist?: string;
}

const coverOf = (card: CoverSource): Cover => {
	const image = artworkUrl(card) || card.imageUrl;
	return image ? { image, artist: card.artist ?? "" } : NO_COVER;
};

// Cover rule of a list: empty -> no image, 1 card -> its artwork, 2 or more
// cards -> the artwork of the most expensive card (unit price). The artwork
// alone (art_crop) is used rather than the whole card scan, much better
// suited to a tile background. "Most expensive" is judged on the price the
// card is DISPLAYED at (finish and display currency, getCardPriceNumber), never
// on priceUsd alone: a list shown in EUR got the cover of its priciest card in
// dollars (found 2026-10-12, same bug as the price sort fixed in 1.0.544).
// One pass instead of a sort: same result (the first of several equally priced
// cards wins, as the stable sort made it) without copying and re-pricing a
// 10k-card collection at every render of the gallery.
export function pickCover(cards: (PricedCard & CoverSource)[], currency: PriceCurrency): Cover {
	if (cards.length === 0) return NO_COVER;
	if (cards.length === 1) return coverOf(cards[0]);
	let mostExpensive = cards[0];
	let topPrice = getCardPriceNumber(mostExpensive, currency);
	for (let i = 1; i < cards.length; i++) {
		const price = getCardPriceNumber(cards[i], currency);
		if (price > topPrice) {
			mostExpensive = cards[i];
			topPrice = price;
		}
	}
	const top = coverOf(mostExpensive);
	return top.image ? top : coverOf(cards[0]);
}

// The row a hand-chosen cover stands on: the chosen copy, or, once it has left the list, another showing the same
// picture (an English and a French copy, two conditions).
export function findCoverCard<T extends CoverSource & { id: string }>(
	cards: T[],
	coverCardId: string | undefined,
	coverPicture: string | undefined
): T | undefined {
	if (!coverCardId) return undefined;
	const chosen = cards.find((c) => c.id === coverCardId);
	if (chosen || !coverPicture) return chosen;
	// Through pictureKey too: the stored address may be in a format Scryfall has retired since.
	const picture = pictureKey({ artCropUrl: coverPicture });
	return cards.find((c) => pictureKey(c) === picture);
}

// Same rule as pickCover above, except that a manual choice
// (CollectionList.coverCardId, ListSettingsModal's "Cover image")
// wins while a card of the list answers for it (findCoverCard above) —
// otherwise (no copy of it left) silent fallback to the usual
// auto-selection rather than a broken image or an exception.
export function resolveCover(
	cards: (PricedCard & CoverSource & { id: string })[],
	currency: PriceCurrency,
	coverCardId?: string,
	coverPicture?: string
): Cover {
	const chosen = findCoverCard(cards, coverCardId, coverPicture);
	return chosen ? coverOf(chosen) : pickCover(cards, currency);
}

// Same principle as pickCover above, but for a Deck: falls back to the
// deck's Commander if it has one (idiomatic concept for a Commander/EDH
// deck — see isDeckCommander, data-model.ts) rather than "the most
// expensive card" like pickCover, otherwise the deck's first card
// (order of addition). DeckCard now carries a real persisted price
// (2026-09-02, see "Data model notes", CLAUDE.md), so "the most expensive
// card" would now be computable here with no network round trip — but this
// Commander fallback remains deliberate, not a technical limitation: more
// idiomatic for a deck, and not called into question by the sole fact that
// the price is now available. Reads deckFunctionOverride directly (not
// isDeckCommander/getDeckCardFunction, data-model.ts) rather than widening
// this already deliberately narrow interface with
// typeLine/oracleText/keywords — Commander only ever exists through this
// manual designation anyway (see its own comment), never through automatic
// detection/the card-type fallback.
export function pickDeckCover(cards: (CoverSource & { deckFunctionOverride?: string })[]): Cover {
	if (cards.length === 0) return NO_COVER;
	const commander = cards.find((c) => c.deckFunctionOverride === "Commander");
	return coverOf(commander ?? cards[0]);
}

// Same principle as resolveCover above — a manual choice
// (Deck.coverCardId, DeckSettingsModal's "Cover image") wins if it
// still points to a card actually present in the deck, identified by
// scryfallId (DeckCard has no id field of its own) rather than by id as for
// a list.
export function resolveDeckCover(
	cards: (CoverSource & { scryfallId: string; deckFunctionOverride?: string })[],
	coverCardId?: string
): Cover {
	if (coverCardId) {
		const chosen = cards.find((c) => c.scryfallId === coverCardId);
		if (chosen) return coverOf(chosen);
	}
	return pickDeckCover(cards);
}

export function groupByList(
	lists: CollectionList[],
	collection: CollectionCard[],
	currency: PriceCurrency
): ListGroup[] {
	return lists
		.map((list) => {
			const cards = collection.filter((c) => c.listId === list.id);
			return {
				id: list.id,
				name: list.name,
				cards,
				totalQty: cards.reduce((s, c) => s + c.count, 0),
				totalValue: cards.reduce((s, c) => s + cardValue(c, currency), 0),
				cover: resolveCover(cards, currency, list.coverCardId, list.coverPicture),
				icon: list.listIcon,
				linkedSet: list.linkedSet,
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

export interface WantlistGroup {
	id: string;
	name: string;
	cards: WantlistCard[];
	totalQty: number;
	totalValue: number;
	cover: Cover;
	// See ListGroup.icon above — same pass-through, on the wantlist side.
	icon?: ListIcon;
}

export function groupByWantlist(
	wantlists: Wantlist[],
	wantlistCards: WantlistCard[],
	currency: PriceCurrency
): WantlistGroup[] {
	return wantlists
		.map((wantlist) => {
			const cards = wantlistCards.filter((c) => c.listId === wantlist.id);
			return {
				id: wantlist.id,
				name: wantlist.name,
				cards,
				totalQty: cards.reduce((s, c) => s + c.count, 0),
				totalValue: cards.reduce((s, c) => s + cardValue(c, currency), 0),
				cover: resolveCover(cards, currency, wantlist.coverCardId, wantlist.coverPicture),
				icon: wantlist.listIcon,
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}
