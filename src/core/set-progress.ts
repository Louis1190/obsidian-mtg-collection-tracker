import type { CollectionCard } from "./card-model";
import { formatCount } from "./number-format";

// The progress of a list linked to a set (CollectionList.linkedSet): how many cards of the set the list holds, out of how many. The pure half:
// reading the file of set sizes (sets.json, written by the price-history data job from MTGJSON's list of sets) and counting. No network.

export interface SetSize {
	// MTGJSON's size of the base set and of everything printed under the set code.
	base: number;
	total: number;
	type: string;
}

export interface SetSizes {
	// MTGJSON's day of the data.
	asOf: string;
	sets: ReadonlyMap<string, SetSize>;
}

// MTGJSON's base size was checked for these types only (against Scryfall's official sizes and on the cards of recent sets). For the others it is often
// absurd (Zendikar Rising Commander: a base of 1 card out of 142), so their goal is the whole set.
const BASE_SIZE_SET_TYPES: ReadonlySet<string> = new Set(["core", "expansion", "masters", "draft_innovation"]);

// Far more than exist (813 paper sets in November 2026) and than a set holds: past them the file is not ours.
const MAX_SETS = 5000;
const MAX_CARDS = 20000;

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_CARDS;

// sets.json: { "v": 1, "asOf": "2026-11-25", "sets": { "dsk": [286, 417, "expansion"], … } }. The entries that are not of that shape are skipped;
// null when the file itself is not one of ours, or holds nothing usable.
export function parseSetSizes(json: unknown): SetSizes | null {
	if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
	const { v, asOf, sets } = json as { v?: unknown; asOf?: unknown; sets?: unknown };
	if (v !== 1 || typeof asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return null;
	if (typeof sets !== "object" || sets === null || Array.isArray(sets)) return null;
	const entries = Object.entries(sets);
	if (entries.length > MAX_SETS) return null;
	const parsed = new Map<string, SetSize>();
	for (const [code, entry] of entries) {
		if (!Array.isArray(entry)) continue;
		const [base, total, type] = entry as unknown[];
		if (!isCount(base) || !isCount(total) || total === 0 || typeof type !== "string") continue;
		parsed.set(code, { base, total, type });
	}
	return parsed.size > 0 ? { asOf, sets: parsed } : null;
}

export interface SetProgress {
	owned: number;
	size: number;
	// True when the goal is every card of the set, false when it is its base set (the plain numbers up to the base size).
	wholeSet: boolean;
}

// Scryfall numbers the foil twin of a card "123\u2605" (Seventh and Eighth Edition): the same card of the set as "123", since any finish counts.
export const slotOf = (collectorNumber: string) => collectorNumber.replace(/\u2605/g, "").trim();

type HeldCard = Pick<CollectionCard, "setCode" | "collectorNumber" | "finish" | "count">;

// Whether a row of a list counts as holding its card of a set: any finish or language, but not a proxy.
export const countsAsHeld = (card: Pick<HeldCard, "finish" | "count">) => card.finish !== "proxy" && card.count > 0;

// The slots of a set that some cards hold. A card of another set (a token or a promo of the set included: it has its own set code) holds none.
export function heldSlots(cards: readonly HeldCard[], code: string): Set<string> {
	const slots = new Set<string>();
	for (const card of cards) {
		if ((card.setCode ?? "").toLowerCase() !== code || !countsAsHeld(card)) continue;
		const slot = slotOf(card.collectorNumber ?? "");
		if (slot) slots.add(slot);
	}
	return slots;
}

// The List numbers each card after the set it reprints ("JUD-76"): no card of such a set could ever count towards a base, so its whole set is the
// goal. Only that shape: a set (or a list) holding nothing but lettered or special cards ("12a", "S1") keeps its base goal.
const numberedBySource = (slots: readonly string[]) => slots.length > 0 && slots.every((s) => /^[A-Z0-9]+-./i.test(s));

// Whether the goal of a set can be its base alone (see setProgress for the rule).
const hasBase = (size: SetSize) => BASE_SIZE_SET_TYPES.has(size.type) && size.base > 0 && size.base < size.total;

// Whether "count the variants too" means something for a set: it has a base, and cards past it. Undefined while that cannot be told (the sizes are
// not read yet, or do not have the set).
export function setHasVariants(sizes: SetSizes | null | undefined, code: string): boolean | undefined {
	const size = sizes?.sets.get(code.toLowerCase());
	return size && hasBase(size);
}

export interface SetGoal {
	// The slots to collect, in the order of the card list.
	slots: string[];
	wholeSet: boolean;
	// True when the set has a base and cards past it: the "include variants" choice means something.
	hasVariants: boolean;
}

// The goal of a set read from its card list (every slot Scryfall lists for it, in order). The base is the plain numbers 1 to the base size, plus the
// lettered artworks of a number that has no plain card ("160a" and "160b" in Champions of Kamigawa). A number with a plain card AND a lettered one
// ("75" and "75s" in Fifth Edition) counts once: the lettered one is a variant. `size` is absent for a set MTGJSON does not size (a token set).
export function goalOfSlots(slots: readonly string[], size: SetSize | undefined, includeVariants: boolean): SetGoal {
	if (size && hasBase(size)) {
		const plain = new Set(slots.filter((s) => /^\d+$/.test(s)).map(Number));
		const inBase = slots.filter((s) => {
			const match = /^(\d+)([a-z]?)$/.exec(s);
			if (!match) return false;
			const number = Number(match[1]);
			return number >= 1 && number <= size.base && (match[2] === "" || !plain.has(number));
		});
		if (inBase.length > 0) {
			const hasVariants = inBase.length < slots.length;
			if (!includeVariants || !hasVariants) return { slots: inBase, wholeSet: !hasVariants, hasVariants };
			return { slots: [...slots], wholeSet: true, hasVariants };
		}
	}
	return { slots: [...slots], wholeSet: true, hasVariants: false };
}

export interface ProgressOptions {
	// CollectionList.linkedSet.includeVariants: the goal is every card of the set, not its base alone.
	includeVariants?: boolean;
	// Every slot of the set, from its card list, once that has been read (plugin/set-cards.ts). It is what the "missing cards" view counts from.
	outline?: readonly string[];
}

// How much of its set a list holds. A card counts once whatever its finish, language or number of copies; a proxy does not count. The goal:
//   - a core, expansion, masters or draft innovation set with more cards than its base: the base, unless the list includes the variants;
//   - otherwise the whole set, where every collector number is a card of its own (old sets number each artwork: "1a", "1b").
// With the set's card list (`outline`) the goal is exactly the cards listed (goalOfSlots). Without it, only the sizes are known: the base counts the
// NUMBERS 1 to the base size, an "a" or "b" artwork standing for its number, so that a number printed only as "160a" and "160b" can still be held.
// Null when the goal cannot be told: no size and no card list, or the variants asked for without the card list (MTGJSON's total counts the foil
// twins and other entries that are not cards to collect: it was wrong for 26 of 104 sets).
export function setProgress(cards: readonly HeldCard[], code: string, size: SetSize | undefined, options: ProgressOptions = {}): SetProgress | null {
	const held = heldSlots(cards, code);
	if (options.outline && options.outline.length > 0) {
		const goal = goalOfSlots(options.outline, size, !!options.includeVariants);
		return { owned: goal.slots.filter((s) => held.has(s)).length, size: goal.slots.length, wholeSet: goal.wholeSet };
	}
	if (!size || (options.includeVariants && hasBase(size))) return null;
	const slots = [...held];
	if (hasBase(size) && !numberedBySource(slots)) {
		const numbers = new Set<number>();
		for (const s of slots) {
			const match = /^(\d+)[ab]?$/.exec(s);
			if (match && Number(match[1]) >= 1 && Number(match[1]) <= size.base) numbers.add(Number(match[1]));
		}
		return { owned: numbers.size, size: size.base, wholeSet: false };
	}
	const whole = Math.max(size.base, size.total);
	return { owned: Math.min(held.size, whole), size: whole, wholeSet: true };
}

// What is written on a list's tile and at the top of the list. The space does not break, so the count never ends up
// under its word.
export const formatSetProgress = (p: SetProgress) => `Set\u00a0${formatCount(p.owned)}/${formatCount(p.size)}`;

// The same, spelled out (the tooltip).
export function describeSetProgress(p: SetProgress, set: { code: string; name: string }): string {
	const what = p.wholeSet ? `${set.name} (${set.code.toUpperCase()}), the whole set` : `the base set of ${set.name} (${set.code.toUpperCase()})`;
	return `This list holds ${formatCount(p.owned)} of the ${formatCount(p.size)} cards of ${what}. Any finish or language counts, proxies don't.`;
}
