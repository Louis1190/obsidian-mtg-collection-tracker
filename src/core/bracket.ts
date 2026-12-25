import { getDeckCardCategory, isDeckCommander, type DeckCard } from "./data-model";
import { goesWithTokens } from "./card-sorting";

/* -------------------------------------------------------------------------- */
/* Commander bracket: the LOWEST bracket a decklist can claim */
/* -------------------------------------------------------------------------- */
// Wizards' brackets (beta) are partly a matter of intent: bracket 1 is a question of theme, and no decklist shows it. What
// a list does show forces a floor, never a verdict: "3 or higher". The rules below are those of BRACKET_RULES_DATE
// (https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026); they change now and
// then, on dates Wizards announces, and only a new version of the plugin follows them.
//   - Cards: 1 to 3 Game Changers make it 3 or higher. 4 to 6 make it 4, and so does any permanent fast mana among them.
//     More than 6, or more than 3 of fast mana, make it 5, and so does any mass land denial card.
//   - Extra turns: below 4 there is no intent to take more than one. Wizards' own rule of thumb, more than one extra
//     turn card in the deck, makes it 4. The intent itself is not readable: one extra turn card beside many ways to copy or
//     replay spells is only SAID (suggestsExtraTurnIntent), never counted in the floor.
//   - Combos: two cards are barred below 4, however slow. What Commander Spellbook says of each combo is read here,
//     applied one by one so that the window can name the one that raises the floor.

export const BRACKET_RULES_DATE = "December 14, 2026";

export type BracketFloor = 2 | 3 | 4 | 5;

export const BRACKET_NAMES: Record<BracketFloor, string> = { 2: "Battlecruiser", 3: "Clash", 4: "High-Power", 5: "Unlimited" };

// Up to this many Game Changers still fit bracket 3, and bracket 4.
export const MAX_GAME_CHANGERS_IN_BRACKET_3 = 3;
export const MAX_GAME_CHANGERS_IN_BRACKET_4 = 6;
export const MAX_FAST_MANA_IN_BRACKET_4 = 3;

// Wizards' example of intent that a count of extra turn cards misses: one of them in a deck that has "a lot" of ways to
// replay instants and sorceries. They give no number: this one is ours, and it only decides whether a note is shown.
export const REPLAYERS_FOR_INTENT_NOTE = 3;

// The Game Changers Wizards files under "Permanent Fast Mana": no list of Scryfall's says which they are. One of them
// counts only while Scryfall lists it as a Game Changer.
export const PERMANENT_FAST_MANA = [
	"Ancient Tomb",
	"Chrome Mox",
	"Gaea's Cradle",
	"Gemstone Caverns",
	"Grim Monolith",
	"Lion's Eye Diamond",
	"Mana Vault",
	"Mishra's Workshop",
	"Mox Amber",
	"Mox Diamond",
	"Mox Opal",
	"Serra's Sanctum",
];

// What an owner can say a deck is: 1 (a theme, which no list shows) to 5.
export type DeclaredBracket = 1 | 2 | 3 | 4 | 5;

export const DECLARED_BRACKET_NAMES: Record<DeclaredBracket, string> = { 1: "Exhibition", ...BRACKET_NAMES };

// Bracket 5 includes cEDH without being limited to it: Wizards merged the old bracket named for it into this one on December 14,
// 2026. Said wherever the name is read in a window (the choice in a deck's settings, Deck stats), so that someone looking for
// cEDH finds it; the tile and header keep "Bracket 5".
export function bracketOptionText(bracket: DeclaredBracket): string {
	return `${bracket} · ${DECLARED_BRACKET_NAMES[bracket]}${bracket === 5 ? " (cEDH included)" : ""}`;
}

export function bracketStatsName(bracket: DeclaredBracket): string {
	return `${DECLARED_BRACKET_NAMES[bracket]}${bracket === 5 ? " · includes cEDH" : ""}`;
}

// The bracket a deck says it is, or null for "Automatic": a stored value that is not a whole number from 1 to 5 counts as none.
export function readDeclaredBracket(value: unknown): DeclaredBracket | null {
	return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5 ? (value as DeclaredBracket) : null;
}

// Whether the cards force more than the owner chose. Kept and said, never corrected. Floor 2 is where every list starts: it
// never forces anything above bracket 1, which is a matter of theme.
export function cardsReachMoreThan(floor: BracketFloor, declared: DeclaredBracket | null): boolean {
	return declared !== null && floor > 2 && floor > declared;
}

// The short form of a deck's tile and header when the owner chose: a statement, not a floor, so no "+".
export function declaredBadge(bracket: DeclaredBracket): string {
	return `Bracket ${bracket}`;
}

// Bracket 5 is the last: nothing is "higher".
export function floorText(floor: BracketFloor): string {
	return floor === 5 ? "5" : `${floor} or higher`;
}

// The short form of a deck's tile and header.
export function floorBadge(floor: BracketFloor): string {
	return floor === 5 ? "Bracket 5" : `Bracket ${floor}+`;
}

export interface BracketLists {
	gameChangers: string[];
	massLandDenial: string[];
	extraTurns: string[];
	// Cards that copy an instant or sorcery or play one again. Absent until it has been read once: it only feeds a note, so
	// the three lists above never wait for it.
	replay?: string[];
}

// One combo of the deck, as Commander Spellbook describes it.
export interface SpellbookCombo {
	cards: string[];
	results: string[];
	definitelyTwoCard: boolean;
	arguablyTwoCard: boolean;
	relevant: boolean;
	borderlineRelevant: boolean;
	massLandDenial: boolean;
	extraTurn: boolean;
	lock: boolean;
	skipTurns: boolean;
	controlAllOpponents: boolean;
	controlSomeOpponents: boolean;
	// 1 (slow) to 5 (needs no more mana).
	speed: number;
}

export interface BracketCombo {
	cards: string[];
	results: string[];
	floor: 3 | 4 | 5;
}

export interface BracketReport {
	floor: BracketFloor;
	gameChangers: string[];
	// Those of them that are permanent fast mana.
	fastMana: string[];
	massLandDenial: string[];
	extraTurns: string[];
	// Those of the deck that copy or replay an instant or sorcery, the extra turn cards themselves left out.
	replayers: string[];
	// Only the combos that raise the floor, the highest first.
	combos: BracketCombo[];
	// False when Commander Spellbook could not be asked: the floor then rests on the cards alone.
	combosChecked: boolean;
	// Lists of cards that could not be renewed for a long time, with the day of the copy used.
	outdated?: { list: BracketListKey; since: number }[];
}

// Four of BracketReport's parts rest on a list of Scryfall's each.
export type BracketListKey = keyof BracketLists;

// One extra turn card is fine below bracket 4, unless the deck is built to take several: which no list shows, but a deck
// that can copy or replay its spells many times over looks like it. Said as a question to the owner, never added to the floor.
// Not worth saying once the cards already make it 4, or when the count of extra turn cards already did.
export function suggestsExtraTurnIntent(report: Pick<BracketReport, "floor" | "extraTurns" | "replayers">): boolean {
	return report.floor < 4 && report.extraTurns.length === 1 && report.replayers.length >= REPLAYERS_FOR_INTENT_NOTE;
}

export interface BracketDeckEntry {
	name: string;
	count: number;
}

export interface BracketDeck {
	commanders: BracketDeckEntry[];
	main: BracketDeckEntry[];
}

// A reversible card is one card printed on both sides, named "X // X": it is "X" everywhere else.
function playedName(name: string): string {
	const faces = name.split(" // ");
	return faces.length === 2 && faces[0] === faces[1] ? faces[0] : name;
}

// Two sources may write a double-faced card with or without its back: the front face is what identifies it.
function frontKey(name: string): string {
	return name.split(" // ")[0].trim().toLowerCase();
}

// The deck as played: its mainboard without the tokens and the like, one entry per name, the commanders apart.
export function bracketDeck(cards: readonly DeckCard[]): BracketDeck {
	const commanders = new Map<string, number>();
	const main = new Map<string, number>();
	for (const card of cards) {
		if (getDeckCardCategory(card) !== "mainboard" || goesWithTokens(card)) continue;
		const into = isDeckCommander(card) ? commanders : main;
		const name = playedName(card.name);
		into.set(name, (into.get(name) ?? 0) + card.count);
	}
	// A commander is one card: a second row of it (an oversized one beside its card) is not one more card of the deck.
	for (const name of commanders.keys()) main.delete(name);
	const entries = (of: Map<string, number>) =>
		Array.from(of, ([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
	return { commanders: entries(commanders), main: entries(main) };
}

// Names one list of cards: two decks playing the same cards give the same answer. A 53-bit hash (cyrb53) of the list.
export function deckSignature(deck: BracketDeck): string {
	const text = JSON.stringify(deck);
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		a = Math.imul(a ^ code, 2654435761);
		b = Math.imul(b ^ code, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}-${text.length}`;
}

// What one combo forces on the deck, or null when it forces nothing above the lowest floor. "Two cards" is Commander
// Spellbook's: their commander does not count as one, and "arguably" two is two with one more condition to meet.
export function comboFloor(combo: SpellbookCombo): 3 | 4 | 5 | null {
	if (combo.massLandDenial) return 5;
	if (combo.extraTurn || combo.controlAllOpponents) return 4;
	// A result worth something on its own, out of two cards.
	if (combo.relevant && combo.arguablyTwoCard) return 4;
	// Theirs, which Wizards' text does not name.
	if (combo.speed >= 4 && combo.borderlineRelevant && combo.definitelyTwoCard) return 3;
	if (combo.lock || combo.skipTurns || combo.controlSomeOpponents) return 3;
	return null;
}

export function computeBracket(deck: BracketDeck, lists: BracketLists, combos: readonly SpellbookCombo[] | null): BracketReport {
	const entries = [...deck.commanders, ...deck.main];
	const held = (names: string[]) => {
		const keys = new Set(names.map(frontKey));
		return entries.filter((e) => keys.has(frontKey(e.name)));
	};
	const gameChangers = held(lists.gameChangers);
	const fastKeys = new Set(PERMANENT_FAST_MANA.map(frontKey));
	const fastMana = gameChangers.filter((e) => fastKeys.has(frontKey(e.name)));
	const massLandDenial = held(lists.massLandDenial);
	const extraTurns = held(lists.extraTurns);
	const extraKeys = new Set(extraTurns.map((e) => frontKey(e.name)));
	const replayers = held(lists.replay ?? []).filter((e) => !extraKeys.has(frontKey(e.name)));

	const raising: BracketCombo[] = [];
	for (const combo of combos ?? []) {
		const floor = comboFloor(combo);
		if (floor !== null) raising.push({ cards: combo.cards, results: combo.results, floor });
	}
	raising.sort((a, b) => b.floor - a.floor || a.cards.length - b.cards.length || a.cards.join().localeCompare(b.cards.join()));

	// Counted by card, not by copy: Commander allows one of each, and a second copy in a list is not a second card.
	let floor: BracketFloor = 2;
	const atLeast = (wanted: BracketFloor, when: boolean) => {
		if (when && floor < wanted) floor = wanted;
	};
	atLeast(3, gameChangers.length > 0);
	atLeast(4, gameChangers.length > MAX_GAME_CHANGERS_IN_BRACKET_3 || fastMana.length > 0 || extraTurns.length > 1);
	atLeast(5, gameChangers.length > MAX_GAME_CHANGERS_IN_BRACKET_4 || fastMana.length > MAX_FAST_MANA_IN_BRACKET_4 || massLandDenial.length > 0);
	if (raising.length > 0) atLeast(raising[0].floor, true);

	return {
		floor,
		gameChangers: gameChangers.map((e) => e.name),
		fastMana: fastMana.map((e) => e.name),
		massLandDenial: massLandDenial.map((e) => e.name),
		extraTurns: extraTurns.map((e) => e.name),
		replayers: replayers.map((e) => e.name),
		combos: raising,
		combosChecked: combos !== null,
	};
}
