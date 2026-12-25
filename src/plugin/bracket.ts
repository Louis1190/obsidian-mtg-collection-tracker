import { fetchSpellbookCombos } from "../api/commander-spellbook";
import { fetchScryfallCardNames } from "../api/scryfall";
import {
	bracketDeck,
	comboFloor,
	computeBracket,
	deckSignature,
	type BracketDeck,
	type BracketFloor,
	type BracketLists,
	type BracketReport,
	type SpellbookCombo,
} from "../core/bracket";
import type { Deck, DeckCard } from "../core/data-model";
import { parseExternalJsonObject } from "../core/safe-json";
import type MTGCollectionPlugin from "../plugin";

/* -------------------------------------------------------------------------- */
/* What a deck's bracket is read from (see core/bracket.ts) */
/* -------------------------------------------------------------------------- */
// Two sources, asked when a Commander deck is shown (its tile, its header, its Deck stats), each kept in a file of the
// plugin folder (the lists for a day, the combos for a week); an old copy is served when it cannot be renewed.
//   - Scryfall, for the four lists of cards (about 500 names).
//   - Commander Spellbook, for the combos of one deck. Asked once for a given list of cards; while a deck is being edited,
//     only once it has stopped changing; one request at a time.

export const BRACKET_LISTS_CACHE_FILENAME = "bracket-lists-cache.json";
export const BRACKET_LISTS_TTL_MS = 24 * 60 * 60 * 1000;
// A list not renewed for this long is said so in the stats: its search may have stopped answering for good.
export const BRACKET_LISTS_OUTDATED_MS = 30 * 24 * 60 * 60 * 1000;
// After a failure, how long before the lists are asked for again.
export const BRACKET_LISTS_PAUSE_MS = 5 * 60 * 1000;
export const BRACKET_COMBOS_CACHE_FILENAME = "bracket-combos-cache.json";
export const BRACKET_COMBOS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Lists of cards whose combos are kept at once: the oldest goes first.
export const BRACKET_COMBOS_KEPT = 32;
// The file holds only the combos that raise the floor: to be bumped when comboFloor changes.
const COMBOS_FILE_VERSION = 2;
// How long a deck must have stopped changing before it is asked about again.
export const BRACKET_SETTLE_MS = 3000;
// Between two requests to Commander Spellbook.
export const SPELLBOOK_GAP_MS = 1000;

// Each list is one or more searches whose answers are joined.
const LIST_QUERIES: Record<keyof BracketLists, string[]> = {
	gameChangers: ["is:gamechanger"],
	// Tags of Scryfall's community tagger: they hold every example Wizards gives of each effect.
	massLandDenial: ["otag:mass-land-denial"],
	extraTurns: ["otag:extra-turn"],
	// Three tags, three searches, none of them joined into one with "or": Scryfall answers an unknown tag inside an "or" with the
	// cards of the others, so a tag renamed on its side would shrink the list and nothing would say so.
	replay: ["otag:copy-spell", "otag:recursion-instant", "otag:recursion-sorcery"],
};

const LIST_KEYS = Object.keys(LIST_QUERIES) as (keyof BracketLists)[];
// What the floor cannot do without: no copy of these, no answer. The other list only feeds a note.
const REQUIRED_LIST_KEYS: (keyof BracketLists)[] = ["gameChangers", "massLandDenial", "extraTurns"];

export interface StoredBracketLists {
	// The oldest of the three required days: all that versions before `dates` read.
	fetchedAt: number;
	// 0 for a list never read (a file written before the replay list existed): it is then due at once.
	dates: Record<keyof BracketLists, number>;
	lists: BracketLists;
}

export interface StoredCombos {
	fetchedAt: number;
	combos: SpellbookCombo[];
}

// What a deck's tile and header show. retryAt: null when both sources answered, else when to ask again.
export interface ShownBracket {
	signature: string;
	floor: BracketFloor | null;
	retryAt: number | null;
}

export interface BracketJob {
	signature: string;
	deck: BracketDeck;
	timer: number | null;
	started: boolean;
	promise: Promise<BracketFloor | null>;
	resolve: (floor: BracketFloor | null) => void;
}

function filePath(plugin: MTGCollectionPlugin, name = BRACKET_LISTS_CACHE_FILENAME): string | null {
	return plugin.manifest.dir ? `${plugin.manifest.dir}/${name}` : null;
}

export function parseStoredBracketLists(text: string): StoredBracketLists | null {
	const body = parseExternalJsonObject(text);
	const lists = body?.lists as Record<string, unknown> | undefined;
	if (!body || typeof body.fetchedAt !== "number" || !lists) return null;
	const names = (value: unknown) =>
		Array.isArray(value) && value.length > 0 && value.every((name) => typeof name === "string") ? value : null;
	const gameChangers = names(lists.gameChangers);
	const massLandDenial = names(lists.massLandDenial);
	const extraTurns = names(lists.extraTurns);
	if (!gameChangers || !massLandDenial || !extraTurns) return null;
	// Missing or damaged, it is asked for again; the file is good without it.
	const replay = names(lists.replay) ?? undefined;
	const fetchedAt = body.fetchedAt;
	const written = body.dates as Record<string, unknown> | undefined;
	const date = (key: keyof BracketLists) => {
		const own = written?.[key];
		return typeof own === "number" ? own : fetchedAt;
	};
	return {
		fetchedAt,
		dates: {
			gameChangers: date("gameChangers"),
			massLandDenial: date("massLandDenial"),
			extraTurns: date("extraTurns"),
			replay: replay ? date("replay") : 0,
		},
		lists: { gameChangers, massLandDenial, extraTurns, ...(replay ? { replay } : {}) },
	};
}

async function readStoredLists(plugin: MTGCollectionPlugin): Promise<StoredBracketLists | null> {
	const path = filePath(plugin);
	if (!path) return null;
	try {
		if (!(await plugin.app.vault.adapter.exists(path))) return null;
		return parseStoredBracketLists(await plugin.app.vault.adapter.read(path));
	} catch {
		return null;
	}
}

// All the searches of a list or none of it: a part missing would read as "the deck has none of these".
async function fetchListNames(queries: string[]): Promise<string[] | null> {
	const joined = new Set<string>();
	for (const query of queries) {
		const names = await fetchScryfallCardNames(query);
		if (!names) return null;
		for (const name of names) joined.add(name);
	}
	return Array.from(joined);
}

async function loadLists(plugin: MTGCollectionPlugin): Promise<BracketLists | null> {
	plugin.bracketLists ??= await readStoredLists(plugin);
	const held = plugin.bracketLists;
	const now = Date.now();
	const due = LIST_KEYS.filter((key) => !held || now - held.dates[key] >= BRACKET_LISTS_TTL_MS);
	if (due.length === 0 || now < plugin.bracketListsRetryAt) return held?.lists ?? null;
	const lists: Partial<BracketLists> = { ...held?.lists };
	const dates: Partial<StoredBracketLists["dates"]> = { ...held?.dates };
	let renewed = 0;
	for (const key of due) {
		// Each list on its own: a search that stops answering must not freeze the two others.
		const names = await fetchListNames(LIST_QUERIES[key]);
		if (!names) continue;
		lists[key] = names;
		dates[key] = now;
		renewed++;
	}
	if (renewed < due.length) plugin.bracketListsRetryAt = now + BRACKET_LISTS_PAUSE_MS;
	if (renewed === 0 || REQUIRED_LIST_KEYS.some((key) => !lists[key])) return held?.lists ?? null;
	const all = { ...dates, replay: dates.replay ?? 0 } as StoredBracketLists["dates"];
	plugin.bracketLists = {
		fetchedAt: Math.min(...REQUIRED_LIST_KEYS.map((key) => all[key])),
		dates: all,
		lists: lists as BracketLists,
	};
	const path = filePath(plugin);
	try {
		if (path) await plugin.app.vault.adapter.write(path, JSON.stringify(plugin.bracketLists));
	} catch {
		// The lists stay good for this session; the next start asks again.
	}
	return plugin.bracketLists.lists;
}

export function getBracketLists(this: MTGCollectionPlugin): Promise<BracketLists | null> {
	this.bracketListsInFlight ??= loadLists(this).finally(() => {
		this.bracketListsInFlight = null;
	});
	return this.bracketListsInFlight;
}

function isStoredCombo(value: unknown): value is SpellbookCombo {
	const combo = value as Partial<SpellbookCombo> | null;
	const names = (list: unknown) => Array.isArray(list) && list.every((name) => typeof name === "string");
	return !!combo && typeof combo.speed === "number" && names(combo.cards) && names(combo.results);
}

export function parseStoredCombos(text: string): [string, StoredCombos][] {
	const body = parseExternalJsonObject(text);
	if (body?.version !== COMBOS_FILE_VERSION || !Array.isArray(body.decks)) return [];
	return (body.decks as unknown[]).flatMap((entry): [string, StoredCombos][] => {
		if (!Array.isArray(entry)) return [];
		const [signature, held] = entry as [unknown, Partial<StoredCombos> | null];
		if (typeof signature !== "string" || typeof held?.fetchedAt !== "number") return [];
		if (!Array.isArray(held.combos) || !held.combos.every(isStoredCombo)) return [];
		return [[signature, { fetchedAt: held.fetchedAt, combos: held.combos }]];
	});
}

// The file is read once, before the first question.
function loadStoredCombos(plugin: MTGCollectionPlugin): Promise<void> {
	plugin.bracketCombosLoad ??= (async () => {
		const path = filePath(plugin, BRACKET_COMBOS_CACHE_FILENAME);
		if (!path) return;
		try {
			if (!(await plugin.app.vault.adapter.exists(path))) return;
			for (const [signature, held] of parseStoredCombos(await plugin.app.vault.adapter.read(path))) {
				plugin.bracketCombos.set(signature, held);
			}
		} catch {
			// Unreadable: the decks are asked about again.
		}
	})();
	return plugin.bracketCombosLoad;
}

async function keepCombos(plugin: MTGCollectionPlugin, signature: string, combos: SpellbookCombo[]): Promise<void> {
	// Removed first, so that it goes to the end: a Map keeps the order of insertion.
	plugin.bracketCombos.delete(signature);
	plugin.bracketCombos.set(signature, { fetchedAt: Date.now(), combos });
	for (const old of plugin.bracketCombos.keys()) {
		if (plugin.bracketCombos.size <= BRACKET_COMBOS_KEPT) break;
		plugin.bracketCombos.delete(old);
	}
	const path = filePath(plugin, BRACKET_COMBOS_CACHE_FILENAME);
	if (!path) return;
	try {
		await plugin.app.vault.adapter.write(path, JSON.stringify({ version: COMBOS_FILE_VERSION, decks: [...plugin.bracketCombos] }));
	} catch {
		// Kept in memory for this session.
	}
}

// One request at a time, with a pause before the next.
function askSpellbook(plugin: MTGCollectionPlugin, deck: BracketDeck, signature: string): Promise<SpellbookCombo[] | null> {
	const run = plugin.spellbookQueue.then(async () => {
		if (Date.now() < plugin.spellbookPausedUntil) return null;
		const answer = await fetchSpellbookCombos(deck);
		if (!answer) return null;
		if ("retryAfterMs" in answer) {
			plugin.spellbookPausedUntil = Date.now() + answer.retryAfterMs;
			return null;
		}
		const combos = answer.combos.filter((combo) => comboFloor(combo) !== null);
		await keepCombos(plugin, signature, combos);
		return combos;
	});
	plugin.spellbookQueue = run
		.catch(() => null)
		.then(() => new Promise<void>((done) => window.setTimeout(done, plugin.spellbookGapMs)));
	return run;
}

// null = Commander Spellbook could not be asked and nothing is kept for these cards.
export async function getDeckCombos(this: MTGCollectionPlugin, deck: BracketDeck): Promise<SpellbookCombo[] | null> {
	const signature = deckSignature(deck);
	await loadStoredCombos(this);
	const held = this.bracketCombos.get(signature);
	if (held && Date.now() - held.fetchedAt < BRACKET_COMBOS_TTL_MS) return held.combos;
	let running = this.bracketCombosInFlight.get(signature);
	if (!running) {
		running = askSpellbook(this, deck, signature).finally(() => this.bracketCombosInFlight.delete(signature));
		this.bracketCombosInFlight.set(signature, running);
	}
	// An answer that cannot be renewed is still better than none.
	return (await running) ?? held?.combos ?? null;
}

// null = the lists of cards could not be read (never fetched, and no connection): no floor can be told.
export async function getBracketReport(this: MTGCollectionPlugin, cards: readonly DeckCard[]): Promise<BracketReport | null> {
	const deck = bracketDeck(cards);
	const [lists, combos] = await Promise.all([this.getBracketLists(), this.getDeckCombos(deck)]);
	if (!lists) return null;
	const dates = this.bracketLists?.dates;
	// A list never read has no copy to be old: it only leaves its note out.
	const outdated = LIST_KEYS.flatMap((list) =>
		dates && lists[list] && Date.now() - dates[list] >= BRACKET_LISTS_OUTDATED_MS ? [{ list, since: dates[list] }] : []
	);
	return { ...computeBracket(deck, lists, combos), outdated };
}

/* -------------------------------------------------------------------------- */
/* The bracket on a deck's tile and header */
/* -------------------------------------------------------------------------- */

// The cards a bracket would be read from, or null when the deck has none: another format, or an empty mainboard.
function commanderCards(deck: Deck): BracketDeck | null {
	if (deck.format !== "commander") return null;
	const played = bracketDeck(deck.cards);
	return played.commanders.length + played.main.length > 0 ? played : null;
}

// The deck is back to what is already shown (a card added, then taken out), or holds nothing to read: the list waiting
// for the pause no longer exists, and is not sent.
function dropWaitingJob(plugin: MTGCollectionPlugin, deckId: string, signature: string | null, floor: BracketFloor | null): void {
	const job = plugin.bracketJobs.get(deckId);
	if (!job || job.started || job.signature === signature) return;
	if (job.timer !== null) window.clearTimeout(job.timer);
	plugin.bracketJobs.delete(deckId);
	job.resolve(floor);
}

// Cheap, called at every draw: what is known now, and whether loadDeckBracket has something to add.
export function peekDeckBracket(this: MTGCollectionPlugin, deck: Deck): { floor: BracketFloor | null; pending: boolean } {
	const played = commanderCards(deck);
	if (!played) {
		// Seen empty: what is added to it from here is being typed in, and waits for a pause.
		if (deck.format === "commander") this.bracketAsked.add(deck.id);
		dropWaitingJob(this, deck.id, null, null);
		return { floor: null, pending: false };
	}
	const shown = this.shownBrackets.get(deck.id);
	const floor = shown?.floor ?? null;
	const signature = deckSignature(played);
	if (!shown || shown.signature !== signature) return { floor, pending: true };
	dropWaitingJob(this, deck.id, signature, floor);
	if (shown.retryAt === null) return { floor, pending: false };
	// Read without the combos: due again later, or as soon as they have been had (by the Deck stats window).
	return { floor, pending: Date.now() >= shown.retryAt || (floor !== null && this.bracketCombos.has(signature)) };
}

async function runJob(plugin: MTGCollectionPlugin, deckId: string, job: BracketJob): Promise<void> {
	job.started = true;
	const [lists, combos] = await Promise.all([plugin.getBracketLists(), plugin.getDeckCombos(job.deck)]);
	// Without the combos, the floor of the cards alone is still a true floor.
	const floor = lists ? computeBracket(job.deck, lists, combos).floor : null;
	// A newer list of the same deck is being worked on: its answer is the one to keep.
	if (plugin.bracketJobs.get(deckId) === job) {
		const retryAt = lists && combos ? null : Date.now() + BRACKET_LISTS_PAUSE_MS;
		plugin.shownBrackets.set(deckId, { signature: job.signature, floor, retryAt });
		plugin.bracketJobs.delete(deckId);
	}
	job.resolve(floor);
}

// The floor of the deck as it is now. While it waits for a deck to stop changing, every caller gets the last state's.
export function loadDeckBracket(this: MTGCollectionPlugin, deck: Deck): Promise<BracketFloor | null> {
	const played = commanderCards(deck);
	if (!played) return Promise.resolve(null);
	const signature = deckSignature(played);
	let job = this.bracketJobs.get(deck.id);
	if (job && job.signature === signature) return job.promise;
	if (!job || job.started) {
		let resolve: BracketJob["resolve"] = () => {};
		const promise = new Promise<BracketFloor | null>((done) => (resolve = done));
		job = { signature, deck: played, timer: null, started: false, promise, resolve };
		this.bracketJobs.set(deck.id, job);
	} else if (job.timer !== null) {
		window.clearTimeout(job.timer);
	}
	job.signature = signature;
	job.deck = played;
	// At once the first time; then once the deck has stopped changing, unless its answer is already held.
	const wait = this.bracketAsked.has(deck.id) && !this.bracketCombos.has(signature) ? BRACKET_SETTLE_MS : 0;
	this.bracketAsked.add(deck.id);
	const next = job;
	next.timer = window.setTimeout(() => {
		void runJob(this, deck.id, next).catch(() => {
			if (this.bracketJobs.get(deck.id) === next) this.bracketJobs.delete(deck.id);
			next.resolve(null);
		});
	}, wait);
	return next.promise;
}

export function stopBracketLookups(this: MTGCollectionPlugin): void {
	for (const job of this.bracketJobs.values()) if (job.timer !== null) window.clearTimeout(job.timer);
	this.bracketJobs.clear();
}
