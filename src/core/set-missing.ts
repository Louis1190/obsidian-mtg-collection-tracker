import type { ScryfallCard } from "../api/scryfall";
import type { CollectionCard, Finish, WantlistCard } from "./card-model";
import {
	GROUP_BY_OPTIONS,
	SORT_BY_OPTIONS,
	groupAndSortCards,
	type GroupByOption,
	type SortByOption,
	type SortableCard,
} from "./card-sorting";
import type { CollectionList } from "./data-model";
import { formatMoney, getCardPriceNumber, type PricedCard, type PriceCurrency } from "./price";
import { savedPictureUris } from "./scryfall-images";
import { countsAsHeld, goalOfSlots, heldSlots, slotOf, type SetSize } from "./set-progress";
import { formatCount } from "./number-format";

// The cards a list linked to a set still misses, and what they cost. The pure half: it takes the card list of the set (as Scryfall gives it) and the
// person's cards. No network, no Obsidian.

// What is kept of a card of a set: what the missing-cards view shows and what adding the card to a wantlist reads (addCardToWantlist). A set holds
// hundreds of cards and Scryfall's object is several KB, most of it never read.
export function slimSetCard(card: ScryfallCard): ScryfallCard {
	const pictures = (uris: ScryfallCard["image_uris"]) => (uris ? savedPictureUris(uris) : undefined);
	return {
		id: card.id,
		name: card.name,
		set: card.set,
		set_name: card.set_name,
		collector_number: card.collector_number,
		rarity: card.rarity,
		mana_cost: card.mana_cost,
		cmc: card.cmc,
		type_line: card.type_line,
		oracle_text: card.oracle_text,
		power: card.power,
		toughness: card.toughness,
		loyalty: card.loyalty,
		artist: card.artist,
		colors: card.colors,
		keywords: card.keywords,
		released_at: card.released_at,
		layout: card.layout,
		image_uris: pictures(card.image_uris),
		card_faces: card.card_faces?.map((face) => ({
			name: face.name,
			mana_cost: face.mana_cost,
			type_line: face.type_line,
			oracle_text: face.oracle_text,
			power: face.power,
			toughness: face.toughness,
			loyalty: face.loyalty,
			colors: face.colors,
			image_uris: pictures(face.image_uris),
		})),
		prices: card.prices,
		finishes: card.finishes,
		games: card.games,
		border_color: card.border_color,
		frame: card.frame,
		frame_effects: card.frame_effects,
	};
}

// A printing that only exists online is not a card anyone can collect (Khans of Tarkir has 24 such entries).
export const isPaperCard = (card: Pick<ScryfallCard, "games">) => !card.games || card.games.includes("paper");

// The slots of a card list, once each, in the order of the list.
export function outlineOfCards(cards: readonly Pick<ScryfallCard, "collector_number">[]): string[] {
	return [...new Set(cards.map((c) => slotOf(c.collector_number ?? "")).filter((s) => s !== ""))];
}

// The day a set came out: the earliest day among its cards ("" when none says).
export function releaseDayOfCards(cards: readonly Pick<ScryfallCard, "released_at">[]): string {
	return cards.map((c) => c.released_at ?? "").filter((d) => d !== "").sort()[0] ?? "";
}

// Scryfall lists a set while it is still being previewed: until a week after its release the card list may be incomplete, so it must not become
// the goal of a list (a list could read as complete when half of the set is not shown yet).
const SETTLED_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
export function isOutlineSettled(releaseDay: string, readAt: number): boolean {
	// No day, no date: never settled (a comparison with NaN is false).
	return readAt >= Date.parse(releaseDay) + SETTLED_AFTER_MS;
}

// The finish a card goes to a wantlist with: regular whenever it exists that way, otherwise the only way it exists.
export function finishToWant(card: Pick<ScryfallCard, "finishes">): Finish {
	const finishes = card.finishes ?? [];
	if (finishes.length === 0 || finishes.includes("nonfoil")) return "regular";
	if (finishes.includes("foil")) return "foiled";
	return finishes.includes("etched") ? "etched" : "regular";
}

// What one copy costs in the display currency, by the same rule as every price of the plugin (core/price.ts), for the finish above. Null when
// Scryfall gives none: a price is never borrowed from another currency.
export function priceToWant(card: Pick<ScryfallCard, "finishes" | "prices">, currency: PriceCurrency): number | null {
	const priced: PricedCard = {
		finish: finishToWant(card),
		count: 1,
		priceUsd: card.prices?.usd ?? "",
		priceUsdFoil: card.prices?.usd_foil ?? "",
		priceEur: card.prices?.eur ?? "",
		priceEurFoil: card.prices?.eur_foil ?? "",
		priceUsdEtched: card.prices?.usd_etched ?? "",
		priceEurEtched: card.prices?.eur_etched ?? "",
	};
	return getCardPriceNumber(priced, currency) || null;
}

export interface MissingCard {
	slot: string;
	// The card that stands for the slot: the plain number rather than its foil twin.
	card: ScryfallCard;
	price: number | null;
	// The OTHER lists of My Collection that hold it (names, no duplicate): it is still missing here, but need not be bought.
	heldIn: string[];
	// The wantlists that already ask for it (ids, no duplicate).
	wantedIn: string[];
}

export interface MissingReport {
	// How many cards the goal holds, and how many of them the list has.
	goal: number;
	owned: number;
	wholeSet: boolean;
	hasVariants: boolean;
	// In the order of the card list.
	missing: MissingCard[];
	// The sum of the known prices, and how many missing cards have none.
	cost: number;
	unpriced: number;
}

export interface MissingInput {
	// The set's paper cards, in Scryfall's order.
	setCards: readonly ScryfallCard[];
	code: string;
	size: SetSize | undefined;
	includeVariants: boolean;
	listId: string;
	collection: readonly CollectionCard[];
	lists: readonly CollectionList[];
	wantlist: readonly WantlistCard[];
	currency: PriceCurrency;
}

export function missingReport(input: MissingInput): MissingReport {
	const { setCards, code } = input;
	const goal = goalOfSlots(outlineOfCards(setCards), input.size, input.includeVariants);

	const standsFor = new Map<string, ScryfallCard>();
	for (const card of setCards) {
		const slot = slotOf(card.collector_number ?? "");
		if (!standsFor.has(slot) || card.collector_number === slot) standsFor.set(slot, card);
	}

	const inList = heldSlots(input.collection.filter((c) => c.listId === input.listId), code);

	// (A card of this list never shows here: the slot it holds is not missing.)
	const listNames = new Map(input.lists.map((l) => [l.id, l.name]));
	const elsewhere = new Map<string, Set<string>>();
	for (const card of input.collection) {
		if ((card.setCode ?? "").toLowerCase() !== code || !countsAsHeld(card)) continue;
		const name = listNames.get(card.listId);
		if (name !== undefined) addTo(elsewhere, slotOf(card.collectorNumber ?? ""), name);
	}
	const wanted = new Map<string, Set<string>>();
	for (const card of input.wantlist) {
		if ((card.setCode ?? "").toLowerCase() === code) addTo(wanted, slotOf(card.collectorNumber ?? ""), card.listId);
	}

	const missing: MissingCard[] = [];
	let cost = 0;
	let unpriced = 0;
	for (const slot of goal.slots) {
		const card = standsFor.get(slot);
		if (!card || inList.has(slot)) continue;
		const price = priceToWant(card, input.currency);
		if (price === null) unpriced++;
		else cost += price;
		missing.push({ slot, card, price, heldIn: [...(elsewhere.get(slot) ?? [])], wantedIn: [...(wanted.get(slot) ?? [])] });
	}
	return {
		goal: goal.slots.length,
		owned: goal.slots.length - missing.length,
		wholeSet: goal.wholeSet,
		hasVariants: goal.hasVariants,
		missing,
		cost,
		unpriced,
	};
}

/* ------------------------------ Group and sort ----------------------------- */
// The missing cards are grouped and sorted by the engine of the lists (core/card-sorting.ts), with the choices that mean something for cards nobody
// holds yet: no quantity, no date, no list name, and one set only.

const GROUP_CHOICES: ReadonlySet<GroupByOption> = new Set(["none", "artist", "color", "manaValue", "rarity", "type"]);
const SORT_CHOICES: ReadonlySet<SortByOption> = new Set(["artist", "collectorNumber", "color", "manaValue", "name", "price", "rarity", "type"]);
export const MISSING_GROUP_BY_OPTIONS = GROUP_BY_OPTIONS.filter((o) => GROUP_CHOICES.has(o.value));
export const MISSING_SORT_BY_OPTIONS = SORT_BY_OPTIONS.filter((o) => SORT_CHOICES.has(o.value));

export interface MissingArrangement {
	groupBy: GroupByOption;
	sortBy: SortByOption;
	groupReverse: boolean;
	sortReverse: boolean;
}

// The stored choice, brought back to one this window offers (a value written by another version must not leave the menus empty).
export function missingArrangement(stored: Partial<Record<keyof MissingArrangement, unknown>>): MissingArrangement {
	return {
		groupBy: GROUP_CHOICES.has(stored.groupBy as GroupByOption) ? (stored.groupBy as GroupByOption) : "none",
		sortBy: SORT_CHOICES.has(stored.sortBy as SortByOption) ? (stored.sortBy as SortByOption) : "collectorNumber",
		groupReverse: stored.groupReverse === true,
		sortReverse: stored.sortReverse === true,
	};
}

export interface MissingGroup {
	// "" when the cards are not grouped.
	label: string;
	cards: MissingCard[];
	cost: number;
	unpriced: number;
}

// What the engine reads of a card. The type and colors are those of the FRONT face: a double-faced card has no colors at the root, and its whole type
// line ("Sorcery // Land") would file it under its back. The "collector's number" is the card's place in the set's list: that is Scryfall's own
// numbering order, which comparing the numbers as text does not give back for every set (The List, the starter cards of Eighth Edition).
function sortable(missing: MissingCard, place: number): SortableCard & { missing: MissingCard } {
	const { card } = missing;
	const front = card.card_faces?.[0];
	return {
		missing,
		name: card.name,
		setName: card.set_name,
		setCode: card.set,
		collectorNumber: String(place),
		rarity: card.rarity,
		manaValue: card.cmc ?? 0,
		typeLine: front?.type_line ?? (card.type_line ?? "").split(" // ")[0],
		artist: card.artist ?? "",
		colors: card.colors ?? front?.colors ?? [],
		count: 1,
		dateAdded: 0,
		dateModified: 0,
	};
}

// `missing` must be in the order of the set's card list (as missingReport gives it). A card without a price sorts as free, as in the lists.
export function arrangeMissing(missing: readonly MissingCard[], how: MissingArrangement): MissingGroup[] {
	const groups = groupAndSortCards(
		missing.map(sortable),
		how.groupBy,
		how.sortBy,
		how.sortReverse,
		how.groupReverse,
		[],
		(entry) => entry.missing.price ?? 0
	);
	return groups
		.filter((group) => group.cards.length > 0)
		.map((group) => {
			const cards = group.cards.map((entry) => entry.missing);
			return {
				label: group.label,
				cards,
				cost: cards.reduce((sum, m) => sum + (m.price ?? 0), 0),
				unpriced: cards.filter((m) => m.price === null).length,
			};
		});
}

// The right-hand side of a group's header: "12 cards · $84.20", and what the sum leaves out.
export function describeMissingGroup(group: Pick<MissingGroup, "cards" | "cost" | "unpriced">, currency: PriceCurrency): string {
	const count = group.cards.length;
	const cards = `${formatCount(count)} card${count === 1 ? "" : "s"}`;
	if (group.unpriced === count) return `${cards} · no price`;
	const without = group.unpriced > 0 ? ` · ${formatCount(group.unpriced)} without a price` : "";
	return `${cards} · ${formatMoney(group.cost, currency)}${without}`;
}

function addTo(map: Map<string, Set<string>>, key: string, value: string) {
	const values = map.get(key);
	if (values) values.add(value);
	else map.set(key, new Set([value]));
}
