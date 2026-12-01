import type { ScryfallSetSummary } from "../api/scryfall";
import type { CollectionList, LinkedSet } from "./data-model";

// A list of My Collection can be linked to ONE set (CollectionList.linkedSet): the pure half of that, the guess of
// which set an existing list is about and the search behind the set field. No Obsidian, no network.

// Below this many cards, "they all come from one set" says little: such a suggestion is offered but not ticked in
// advance where several lists are linked at once.
export const MIN_CARDS_FOR_CONFIDENT_SUGGESTION = 3;

export interface SetSuggestion {
	set: LinkedSet;
	// Copies that belong to the set itself, and to the list as a whole. The difference is made of sets attached to it.
	inSet: number;
	total: number;
	// False for a list too small to be sure of (MIN_CARDS_FOR_CONFIDENT_SUGGESTION).
	confident: boolean;
}

// How far up Scryfall's parent chain we look. Two steps exist today (tokens of a Commander deck of a set); the
// limit only makes sure that a loop in bad data cannot hang.
const MAX_PARENT_STEPS = 6;

// The set a group of cards is about, or null when that is not clear. A set qualifies when EVERY card belongs to it
// or to a set attached to it (Scryfall's `parent_set_code`: tokens, promos, art cards…) and when it holds at least
// half of the copies itself. Deliberately strict: a wrong suggestion costs more than a missing one, and the set can
// always be chosen by hand.
export function suggestSetForCards(
	cards: readonly { setCode: string; count: number }[],
	sets: readonly ScryfallSetSummary[]
): SetSuggestion | null {
	const copiesByCode = new Map<string, number>();
	let total = 0;
	for (const c of cards) {
		const code = (c.setCode ?? "").toLowerCase();
		copiesByCode.set(code, (copiesByCode.get(code) ?? 0) + c.count);
		total += c.count;
	}

	const byCode = new Map(sets.map((s) => [s.code.toLowerCase(), s]));
	const belongsTo = (code: string, ancestor: string): boolean => {
		let current: string | undefined = code;
		for (let step = 0; current !== undefined && step <= MAX_PARENT_STEPS; step++) {
			if (current === ancestor) return true;
			current = byCode.get(current)?.parent_set_code?.toLowerCase();
		}
		return false;
	};

	let best: SetSuggestion | null = null;
	for (const [code, copies] of copiesByCode) {
		const set = byCode.get(code);
		if (!set || copies * 2 < total || (best && copies <= best.inSet)) continue;
		if (![...copiesByCode.keys()].every((other) => belongsTo(other, code))) continue;
		best = { set: { code, name: set.name }, inSet: copies, total, confident: total >= MIN_CARDS_FOR_CONFIDENT_SUGGESTION };
	}
	return best;
}

export interface ListSetSuggestion extends SetSuggestion {
	listId: string;
	listName: string;
}

// The lists that could be linked: not linked yet, not the Inbox, and clearly about one set. By name.
export function suggestSetsForLists(
	lists: readonly CollectionList[],
	collection: readonly { listId: string; setCode: string; count: number }[],
	sets: readonly ScryfallSetSummary[]
): ListSetSuggestion[] {
	const cardsByList = new Map<string, { setCode: string; count: number }[]>();
	for (const card of collection) {
		const cards = cardsByList.get(card.listId);
		if (cards) cards.push(card);
		else cardsByList.set(card.listId, [card]);
	}
	const result: ListSetSuggestion[] = [];
	for (const list of lists) {
		if (list.isInbox || list.linkedSet) continue;
		const suggestion = suggestSetForCards(cardsByList.get(list.id) ?? [], sets);
		if (suggestion) result.push({ ...suggestion, listId: list.id, listName: list.name });
	}
	return result.sort((a, b) => a.listName.localeCompare(b.listName));
}

// The set types a person usually means; the others (tokens, promos, art cards…) come after them.
const MAIN_SET_TYPES: ReadonlySet<string> = new Set(["core", "expansion", "masters", "draft_innovation", "commander"]);

// "Urza's Saga" and "urzas saga" must meet: lower case, no accents, no apostrophes, other punctuation as spaces.
function normalizeSetText(text: string): string {
	return text
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/['\u2019]/g, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

// The sets to offer for what has been typed: by exact code, then by the beginning of the name or of the code, then
// by words found anywhere in the name; inside each rank the main sets come first, the newest first. With nothing
// typed, the newest main sets.
export function searchSets(sets: readonly ScryfallSetSummary[], query: string, limit: number): ScryfallSetSummary[] {
	const q = normalizeSetText(query);
	const words = q.split(" ");
	const ranked: { set: ScryfallSetSummary; rank: number; main: boolean }[] = [];
	for (const set of sets) {
		const main = MAIN_SET_TYPES.has(set.set_type);
		if (!q) {
			if (main) ranked.push({ set, rank: 0, main });
			continue;
		}
		const code = set.code.toLowerCase();
		const name = normalizeSetText(set.name);
		let rank: number;
		if (code === q) rank = 0;
		else if (name.startsWith(q)) rank = 1;
		else if (code.startsWith(q)) rank = 2;
		else if (words.every((w) => name.includes(w))) rank = 3;
		else continue;
		ranked.push({ set, rank, main });
	}
	ranked.sort(
		(a, b) =>
			a.rank - b.rank ||
			Number(b.main) - Number(a.main) ||
			(b.set.released_at ?? "").localeCompare(a.set.released_at ?? "") ||
			a.set.name.localeCompare(b.set.name)
	);
	return ranked.slice(0, limit).map((r) => r.set);
}
