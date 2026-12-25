import type { BracketDeck, SpellbookCombo } from "../core/bracket";
import { parseExternalJsonObject } from "../core/safe-json";
import { within } from "./price-summary";
import { requestUrlOrNull } from "./safe-request";

/* -------------------------------------------------------------------------- */
/* Commander Spellbook: the combos of a deck */
/* -------------------------------------------------------------------------- */
// The community combo database (https://commanderspellbook.com). No account, no key. What their API description asks
// (backend.commanderspellbook.com/schema): sparse requests, a named User-Agent, 429 honoured, credit and a link back.
// What is sent: the names and counts of the deck's mainboard cards and its commanders, nothing else.

export const SPELLBOOK_SITE_URL = "https://commanderspellbook.com/";
const ESTIMATE_URL = "https://backend.commanderspellbook.com/estimate-bracket";
const HEADERS = {
	// Same identifier + contact as the other data sources (price-history.ts, scryfall.ts).
	"User-Agent": "ObsidianMTGCollectionTracker/1.0 (+https://github.com/Louis1190/obsidian-mtg-collection-tracker)",
	Accept: "application/json",
};
// requestUrl has no time limit of its own.
export const SPELLBOOK_TIMEOUT_MS = 15 * 1000;
const DEFAULT_RETRY_MS = 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;
// Their own limits on a request.
const MAX_MAIN = 600;
const MAX_COMMANDERS = 12;

export type SpellbookAnswer =
	| { combos: SpellbookCombo[] }
	// "Too many requests": how long to leave them alone.
	| { retryAfterMs: number };

function asRecord(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

function namesIn(list: unknown, holder: "card" | "feature"): string[] {
	return asArray(list)
		.map((item) => asRecord(asRecord(item)[holder]).name)
		.filter((name): name is string => typeof name === "string" && name !== "");
}

// What is read of each combo besides its cards.
const FLAGS = [
	"definitelyTwoCard",
	"arguablyTwoCard",
	"relevant",
	"borderlineRelevant",
	"massLandDenial",
	"extraTurn",
	"lock",
	"skipTurns",
	"controlAllOpponents",
	"controlSomeOpponents",
] as const;

// One combo of the answer, or null when it is not what this plugin reads: taken as "no", a field renamed on their side
// would drop every combo without a sign.
function parseCombo(raw: unknown): SpellbookCombo | null {
	const entry = asRecord(raw);
	const variant = asRecord(entry.combo);
	const cards = namesIn(variant.uses, "card");
	if (cards.length === 0 || typeof entry.speed !== "number" || FLAGS.some((name) => typeof entry[name] !== "boolean")) return null;
	const flag = (name: (typeof FLAGS)[number]) => entry[name] === true;
	return {
		cards,
		results: namesIn(variant.produces, "feature"),
		definitelyTwoCard: flag("definitelyTwoCard"),
		arguablyTwoCard: flag("arguablyTwoCard"),
		relevant: flag("relevant"),
		borderlineRelevant: flag("borderlineRelevant"),
		massLandDenial: flag("massLandDenial"),
		extraTurn: flag("extraTurn"),
		lock: flag("lock"),
		skipTurns: flag("skipTurns"),
		controlAllOpponents: flag("controlAllOpponents"),
		controlSomeOpponents: flag("controlSomeOpponents"),
		speed: entry.speed,
	};
}

// The combos in the text of an answer, or null when it is not one, or one of them cannot be read.
export function parseSpellbookCombos(text: string): SpellbookCombo[] | null {
	const body = parseExternalJsonObject(text);
	if (!body || !Array.isArray(body.combos)) return null;
	const combos = body.combos.map(parseCombo);
	return combos.every((combo): combo is SpellbookCombo => combo !== null) ? combos : null;
}

// null = not answered (offline, refused, unreadable): never an exception.
export async function fetchSpellbookCombos(deck: BracketDeck): Promise<SpellbookAnswer | null> {
	const rows = (entries: BracketDeck["main"], max: number) =>
		entries.slice(0, max).map((e) => ({ card: e.name, quantity: e.count }));
	// With no commander designated, they are told it is unknown rather than absent: a combo that needs one is kept.
	const url = deck.commanders.length > 0 ? ESTIMATE_URL : `${ESTIMATE_URL}?unknown_commanders=true`;
	const res = await within(
		requestUrlOrNull({
			url,
			method: "POST",
			headers: { ...HEADERS, "Content-Type": "application/json" },
			body: JSON.stringify({ commanders: rows(deck.commanders, MAX_COMMANDERS), main: rows(deck.main, MAX_MAIN) }),
		}),
		SPELLBOOK_TIMEOUT_MS
	);
	if (!res) return null;
	if (res.status === 429) {
		const seconds = Number(res.headers?.["retry-after"] ?? res.headers?.["Retry-After"]);
		const wait = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_MS;
		return { retryAfterMs: Math.min(wait, MAX_RETRY_MS) };
	}
	if (res.status !== 200) return null;
	const combos = parseSpellbookCombos(res.text);
	return combos ? { combos } : null;
}
