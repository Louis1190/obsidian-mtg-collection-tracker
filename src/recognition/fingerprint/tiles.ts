// What the fingerprint hands to the "Add cards" window: the printings of the illustrations it found, in the order the person should look at them, and the line that says how sure it is (never
// "sure"). Pure. PRIVATE like the rest of src/recognition/.

import type { ScryfallCard } from "../../api/scryfall";
import { NO_PREFERENCE, preferenceRank } from "../printing-rank";
import type { Match } from "./database";

/**
 * Scores are sums of z-scores (database.ts): lower is closer. On the 38 real photos the right card scored -24 to -12 and the best OTHER card -12 to -7.5 (docs/history/card-recognition-spike.md),
 * so these are first guesses, to be set on more photos (plan step P4): above NO_MATCH_SCORE nothing looks like a card of the base and the caller falls back to reading the title; above
 * WEAK_SCORE the match is shown with "check it against your card"; a second or third illustration is shown only when it is within NEAR_TIE of the best.
 */
export const NO_MATCH_SCORE = -6;
export const WEAK_SCORE = -11;
export const NEAR_TIE = 1.5;
export const MAX_FINGERPRINT_TILES = 24;

/**
 * A best score above this (closer to zero) is not trusted on its own: the card's corner is read too, and the printing it names is shown first. Measured (docs/history/card-recognition-fingerprint-plan.md):
 * a card the base does not hold (a token before the base had them, a set newer than the base) was answered a WRONG card at -12.4 to -6.0, the removed-card control reached about -11.8, and the right cards
 * scored -29 to -11.5 (median -16.9), so no score separates them, but everything wrong ever measured sits above -14 while about nine photos in ten of the right ones sit below it and skip the corner (and
 * the OCR engine it starts) altogether.
 */
export const CORNER_CHECK_SCORE = -14;

export interface FingerprintTiles {
	cards: ScryfallCard[];
	note: string;
	/** the best match is faint: the note says so */
	weak: boolean;
}

/** True when the best match is too far to be taken for a card of the base at all. */
export function isNoMatch(matches: readonly Match[]): boolean {
	return matches.length === 0 || matches[0].score > NO_MATCH_SCORE;
}

/** The matches worth looking up: the best always, the next ones when they are almost as close. */
export function worthLookingUp(matches: readonly Match[]): Match[] {
	if (matches.length === 0) return [];
	return matches.filter((m, i) => i === 0 || m.score - matches[0].score <= NEAR_TIE);
}

/** Which of the illustrations looked up a printing carries, best first (0 = the best match's); `shown.length` for none of them. */
function groupIn(shown: readonly Match[]): (card: ScryfallCard) => number {
	return (card) => {
		const own = illustrationsOf(card);
		const g = shown.findIndex((m) => own.includes(m.id));
		return g === -1 ? shown.length : g;
	};
}

/**
 * True when the sets the search asks for (`preferred`) are about to choose the first tile: the picture it comes from (the closest illustration that has printings) is carried by printings of such a
 * set AND by others. Nothing in the picture tells those apart.
 */
export function preferenceChooses(matches: readonly Match[], printings: readonly ScryfallCard[], preferred: ReadonlySet<string>): boolean {
	if (preferred.size === 0 || matches.length === 0 || printings.length === 0) return false;
	const groupOf = groupIn(worthLookingUp(matches));
	const first = Math.min(...printings.map(groupOf));
	const ranks = printings.filter((c) => groupOf(c) === first).map((c) => preferenceRank(c.set, preferred));
	return ranks.includes(0) && ranks.includes(1);
}

/** Cards print their set's code at the bottom since Magic 2015, whatever their frame (the old-style frames of recent reprints too). */
export const SET_CODE_PRINTED_SINCE = "2014-07-18";

/**
 * True when reading the corner could settle the choice `preferenceChooses` is about: one of the printings it is between may print its set's code. When all of them are older than that, so is the
 * card in the hand, and the reading (a second or more) could name nothing. A printing whose date is unknown counts as one that may print it.
 */
export function cornerCouldTell(matches: readonly Match[], printings: readonly ScryfallCard[]): boolean {
	if (matches.length === 0 || printings.length === 0) return false;
	const groupOf = groupIn(worthLookingUp(matches));
	const first = Math.min(...printings.map(groupOf));
	return printings.some((c) => groupOf(c) === first && (c.frame === "2015" || !c.released_at || c.released_at >= SET_CODE_PRINTED_SINCE));
}

/** True when the printing carries one of the illustrations the picture was matched to (the best, or a near tie). */
export function carriesFoundPicture(card: ScryfallCard, matches: readonly Match[]): boolean {
	const own = illustrationsOf(card);
	return worthLookingUp(matches).some((m) => own.includes(m.id));
}

/**
 * The tiles: the printings of the best illustration first, then those of the near ties; within a group, the sets the search asks for (`preferred`) first, then `lookOrder` (a printing id -> rank,
 * lower first; Scryfall's own order, newest first, for a printing with no rank), at most MAX_FINGERPRINT_TILES (the preference acts BEFORE that cut). `printings` is whatever Scryfall answered for
 * the illustrations asked; a printing of another illustration (or of none) goes last. Null when there is nothing to show.
 */
export function buildFingerprintCards(
	matches: readonly Match[],
	printings: readonly ScryfallCard[],
	lookOrder: ReadonlyMap<string, number> = new Map(),
	/** the printing the card's own corner names (set code + number read from the photo), when it was read and Scryfall has it */
	corner: ScryfallCard | null = null,
	/** the codes of the sets the search asks for */
	preferred: ReadonlySet<string> = NO_PREFERENCE,
): FingerprintTiles | null {
	if (matches.length === 0) return null;
	const shown = worthLookingUp(matches);
	const groupOf = groupIn(shown);
	const indexed = printings.map((card, i) => ({ card, i, group: groupOf(card), pref: preferenceRank(card.set, preferred) }));
	indexed.sort((a, b) => a.group - b.group || a.pref - b.pref || (lookOrder.get(a.card.id) ?? Infinity) - (lookOrder.get(b.card.id) ?? Infinity) || a.i - b.i);
	const ranked = indexed.map((x) => x.card);
	// what is read on the card comes before the preference: the corner's printing goes first whatever the search asks for
	if (corner) return cornerFirst(shown, ranked, corner);
	const cards = ranked.slice(0, MAX_FINGERPRINT_TILES);
	if (cards.length === 0) return null;
	const weak = matches[0].score > WEAK_SCORE;
	const manyIllustrations = shown.length > 1 && indexed.some((x) => x.group > 0 && x.group < shown.length);
	let note: string;
	// short, a warning first: on a phone a scanned card's block shows two lines of the note (measured at 390px with a four-letter code: these fit whole), and no pointer can open the rest
	if (preferenceChooses(matches, printings, preferred)) note = weak ? `Faint match: check it. ${preferenceNote(cards[0])}` : `${preferenceNote(cards[0])} Check your card.`;
	else if (weak) note = cards.length === 1 ? "1 possible card from your photo, but it only partly matches. Check it against your card." : `${cards.length} editions of the possible cards from your photo, but they only partly match. Check them against your card.`;
	else if (cards.length === 1) note = "1 possible card from your photo";
	else note = manyIllustrations ? `${cards.length} editions of the cards that look like your photo. Pick the one that matches your card.` : `${cards.length} editions of the card in your photo. Pick the one that matches your card.`;
	return { cards, note, weak };
}

/** Why the first tile leads when the search's sets chose it: one sentence of the note, shared with the title path (ui/card-scan.ts). The set code as the block's own line writes it. */
export function preferenceNote(first: ScryfallCard): string {
	return `${first.set.toUpperCase()} first, as in your search.`;
}

/** Every illustration a printing carries: its own, and each face's for a double-faced card (Scryfall puts `illustration_id` on the faces there). */
function illustrationsOf(card: ScryfallCard): string[] {
	const ids = [card.illustration_id, ...(card.card_faces ?? []).map((f) => f.illustration_id)];
	return ids.filter((id): id is string => !!id);
}

/**
 * The tiles when the card's corner named a printing: that printing first, then the fingerprint's own order. The two kinds of evidence are independent, so which of them the person is told about
 * depends on whether they meet: the printing carries one of the illustrations the fingerprint found (they agree: the edition is settled, a card the base had), or it does not (the base probably does
 * not hold the card, or the corner was misread: the corner's printing still goes first, as it does when the title is read, and the person is asked to check).
 */
function cornerFirst(shown: readonly Match[], ranked: readonly ScryfallCard[], corner: ScryfallCard): FingerprintTiles {
	const agrees = carriesFoundPicture(corner, shown);
	const cards = [corner, ...ranked.filter((c) => c.id !== corner.id)].slice(0, MAX_FINGERPRINT_TILES);
	const where = `${corner.set.toUpperCase()} ${corner.collector_number}`;
	const more = cards.length > 1 ? " Other editions follow." : "";
	const note = agrees
		? `Matched by the number printed on your card (${where}), and the picture agrees.${more}`
		: `Matched by the number printed on your card (${where}), but the picture does not confirm it. Check it against your card.${more}`;
	return { cards, note, weak: !agrees };
}
