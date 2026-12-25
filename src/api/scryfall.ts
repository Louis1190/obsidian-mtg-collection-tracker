import { requestUrl, RequestUrlParam, RequestUrlResponse } from "obsidian";
import {
	hasLangClause,
	inAnyLanguage,
	isForeignPrint,
	printKey,
	shouldSearchAnyLanguageFirst,
	shouldTryAnyLanguage,
	withPrintLanguage,
} from "../core/foreign-print";
import { pictureUrls, savedPictureUris, type ScryfallImageUris } from "../core/scryfall-images";
import { isScryfallId } from "../core/card-model";

/* -------------------------------------------------------------------------- */
/*  Scryfall API helpers                                                      */
/* -------------------------------------------------------------------------- */

// Summary of a set as returned by /sets (full list), used for
// autocompleting the "Set" field in the add-card search.
export interface ScryfallSetSummary {
	code: string;
	name: string;
	set_type: string;
	released_at?: string;
	icon_svg_uri?: string;
	// The set this one is attached to (tokens, promos, art cards, Commander decks…), see core/set-link.ts.
	parent_set_code?: string;
	digital: boolean;
}

export interface ScryfallCard {
	id: string;
	/** the id of the card itself, the same on every printing; counts the different cards of a search (core/results-count.ts) */
	oracle_id?: string;
	name: string;
	set: string;
	set_name: string;
	collector_number: string;
	rarity: string;
	mana_cost?: string;
	cmc?: number;
	type_line: string;
	oracle_text?: string;
	power?: string;
	toughness?: string;
	loyalty?: string;
	artist?: string;
	colors?: string[];
	keywords?: string[];
	released_at?: string;
	// True for a printing that exists online only (Arena, Magic Online).
	digital?: boolean;
	// "split" covers Fire // Ice as well as Never // Return (the Aftermath
	// mechanic, merged by Scryfall under this same layout — see
	// getSplitCardInfo further down); "transform"/"modal_dfc"/etc. for real
	// double-faced cards — see getDoubleFacedImages, which does not depend on
	// this field (falls back to the presence/absence of image_uris at the
	// root, more reliable, see its own comment).
	layout?: string;
	/** the id of the illustration (the same on every printing that reuses the artwork); what the image fingerprint looks a card up by */
	illustration_id?: string;
	// Read through pictureUrls (core/scryfall-images.ts): the names Scryfall sends changed in 2026.
	image_uris?: ScryfallImageUris;
	card_faces?: {
		name?: string;
		mana_cost?: string;
		type_line?: string;
		oracle_text?: string;
		power?: string;
		toughness?: string;
		loyalty?: string;
		// Each face of a double-faced card names its own illustrator (the two sides can differ).
		artist?: string;
		// A double-faced card has its colors here, not at the root.
		colors?: string[];
		/** on a double-faced card Scryfall gives the illustration to each face, not to the card */
		illustration_id?: string;
		image_uris?: ScryfallImageUris;
	}[];
	prices?: {
		usd?: string;
		usd_foil?: string;
		usd_etched?: string;
		eur?: string;
		eur_foil?: string;
		eur_etched?: string;
	};
	legalities?: Record<string, string>;
	purchase_uris?: { tcgplayer?: string };
	// Border/frame ("border:" filter, card-search.ts) — always present at the
	// root level, including for a double-faced card (unlike
	// oracle_text/power/toughness, see buildCardTextInfo further down), so no
	// face-combining logic is needed here. Confirmed live on /cards/search on
	// 2026-08-16: border_color ∈ {black, white, silver, gold, yellow,
	// borderless} (gold exists on the API side but there is no known card
	// today); frame_effects can carry several values at once (e.g.
	// ["legendary", "showcase"]) — only "extendedart"/"showcase" interest us,
	// see BORDER_SEARCH_OPTIONS (card-search.ts); the "retro" frame is neither
	// of those, it is frame === "1997".
	border_color?: string;
	frame?: string;
	frame_effects?: string[];
	// Language of THIS print ("en", "fr", "ja", "zhs"…) and the name as printed on
	// it. Scryfall sends them on every card; `name` stays the English one even on
	// a foreign print, and a foreign print has no prices. After
	// resolveEnglishPrints, a card that came from a foreign hit is the ENGLISH
	// print carrying the hit's `lang`/`printed_name` (see core/foreign-print.ts).
	lang?: string;
	printed_name?: string;
	// The ways this printing exists ("nonfoil", "foil", "etched") and where ("paper", "arena", "mtgo"). Scryfall sends both on every card; they
	// are not stored on the copies of the collection.
	finishes?: string[];
	games?: string[];
}

// Subset of ScryfallCard consumed by
// MTGCollectionPlugin.getScryfallImmutableSnapshot (plugin.ts): originally
// (2026-08-18) the fields shared by
// buildCardTextInfo/getDoubleFacedImages/getSplitCardInfo +
// purchase_uris.tcgplayer — exactly what opening a card detail needs to
// derive for "Card Text"/the Flip button/the Rotate button/the TCGplayer
// link, in a single Scryfall round trip per card instead of the 4 independent
// requests that these 4 features were still making, until then, for the same
// id. Widened twice since (2026-09-23, see the fields themselves below) for
// CardPreviewModal (Home's Market Trends, card-preview-modal.ts):
// set/set_name/collector_number/rarity/mana_cost/type_line, just as immutable
// per scryfallId as oracle_text/image_uris (a given printing never changes
// set/number/rarity/cost/type). Still deliberately WITHOUT
// `prices`/`legalities`/`name`/etc. — an object cached indefinitely (see
// SCRYFALL_IMMUTABLE_CACHE_FILENAME, never a TTL) must structurally not be
// re-readable as a fresh price/legality source by mistake; those two go stale
// (daily price, legality re-checked within 7 days) whereas nothing in this
// Pick ever changes once the printing is out (textual errata aside). A full
// ScryfallCard object still structurally satisfies this narrower (Pick) type,
// so buildCardTextInfo/getDoubleFacedImages/getSplitCardInfo remain callable
// unchanged everywhere else (CSV import, add search...) where a full
// ScryfallCard is already available.
export type ScryfallImmutableSnapshot = Pick<
	ScryfallCard,
	| "oracle_text"
	| "power"
	| "toughness"
	| "loyalty"
	| "card_faces"
	| "purchase_uris"
	| "image_uris"
	| "layout"
	| "keywords"
	| "set"
	| "set_name"
	| "collector_number"
	| "rarity"
	// mana_cost/type_line : root-level only (a multi-face card's own
	// per-face values already come through card_faces[] above, which
	// CardTextInfo.faces/CardTextFace already carry — see buildCardTextInfo
	// below) — needed by CardPreviewModal, the first
	// consumer of this type with no CollectionCard/DeckCard/WantlistCard of
	// its own already caching these (see CardTextInfo's own comment for why
	// every earlier consumer never needed them here).
	| "mana_cost"
	| "type_line"
>;

// What is kept of `image_uris` / `purchase_uris` in a snapshot: the three pictures the plugin shows (savedPictureUris,
// core/scryfall-images.ts) and the TCGplayer link. Scryfall sends many more picture sizes and three shops, and the unused
// ones were 58 % + 22 % of the 5.4 MB `scryfall-immutable-cache.json` on a real collection (2026-11-22): the file is read
// whole into memory at every start and rewritten whole after each new entry. A new reader of another picture or shop adds
// it HERE, or it would silently get `undefined` from an entry cached before.
const SNAPSHOT_PURCHASE_KEYS = ["tcgplayer"] as const;

// The saved form of a card's or a face's pictures, which also turns the retired addresses of an entry cached earlier into
// their replacements. The same object when it is already in that form; anything that is not a plain object comes back as
// it came.
function keptPictures(value: ScryfallImageUris | undefined): ScryfallImageUris | undefined {
	if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) return value;
	const saved = savedPictureUris(value) as Record<string, unknown>;
	const own = Object.keys(value);
	const unchanged = own.length === Object.keys(saved).length && own.every((k) => saved[k] === (value as Record<string, unknown>)[k]);
	return unchanged ? value : saved;
}

// The same object when it already holds nothing else (so a caller can tell "nothing to do" by reference), a new
// one with only the kept keys otherwise. Anything that is not a plain object is returned as it came: a validator
// decides what is acceptable, not this function.
function keepOnly<T extends object>(value: T | undefined, keys: readonly string[]): T | undefined {
	if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) return value;
	const own = Object.keys(value);
	if (own.every((k) => keys.includes(k))) return value;
	const out: Record<string, unknown> = {};
	for (const k of keys) {
		const v = (value as Record<string, unknown>)[k];
		if (v !== undefined) out[k] = v;
	}
	return out as T;
}

/**
 * The snapshot with its pictures and shop links cut down to what the plugin reads (see SNAPSHOT_IMAGE_KEYS), on the root
 * and on every face of a multi-face card. Idempotent, never changes its argument, and returns the argument itself when
 * there is nothing to cut.
 */
export function slimImmutableSnapshot<T extends ScryfallImmutableSnapshot>(snapshot: T): T {
	if (snapshot === null || typeof snapshot !== "object") return snapshot;
	const imageUris = keptPictures(snapshot.image_uris);
	const purchaseUris = keepOnly(snapshot.purchase_uris, SNAPSHOT_PURCHASE_KEYS);
	let faces = snapshot.card_faces;
	if (Array.isArray(faces)) {
		let changed = false;
		const next = faces.map((face) => {
			if (face === null || typeof face !== "object") return face;
			const uris = keptPictures(face.image_uris);
			if (uris === face.image_uris) return face;
			changed = true;
			return { ...face, image_uris: uris };
		});
		if (changed) faces = next;
	}
	if (imageUris === snapshot.image_uris && purchaseUris === snapshot.purchase_uris && faces === snapshot.card_faces) return snapshot;
	const out = { ...snapshot };
	if (imageUris !== snapshot.image_uris) out.image_uris = imageUris;
	if (purchaseUris !== snapshot.purchase_uris) out.purchase_uris = purchaseUris;
	if (faces !== snapshot.card_faces) out.card_faces = faces;
	return out;
}

// A single face of a multi-faced card (split, adventure, flip, transform,
// modal_dfc, meld...), for the "Card Text" display of the detail panel
// (CardDetailModal.renderCardDescriptionBox, renderCardDescriptionFaces in
// card-detail-fx.ts) — see CardTextInfo.faces below for the full
// reasoning.
export interface CardTextFace {
	name: string;
	manaCost?: string;
	typeLine?: string;
	oracleText: string;
	power?: string;
	toughness?: string;
	loyalty?: string;
}

// Rules text + stats ("Card Text" block of the detail panel, see
// CardDetailModal.renderCardDescriptionBox) — name/cost/type are already
// cached on CollectionCard/DeckCard/WantlistCard (see "Files" in CLAUDE.md),
// so no need to bring them up again here; only
// oracle_text/power/toughness/loyalty had never been stored anywhere in this
// plugin before this block.
export interface CardTextInfo {
	oracleText: string;
	power?: string;
	toughness?: string;
	loyalty?: string;
	// Non-undefined ONLY for a multi-faced card (see buildCardTextInfo below)
	// — per-actual-face detail (each with its own name/cost/type/text/stats),
	// rather than the merged version above. Added following explicit feedback
	// (Fire // Ice displayed its two mana costs end to end and "Instant //
	// Instant" as the combined type, judged unreadable) —
	// renderCardDescriptionBox prefers this field whenever it is present, to
	// display each face in its own section separated by a discreet line rather
	// than a textual "//". oracleText/power/toughness/loyalty above remain the
	// merged version, unchanged, for any code that doesn't need this
	// separation.
	faces?: CardTextFace[];
}

// Double-faced cards (transform/modal/split...): Scryfall returns neither
// oracle_text nor power/toughness/loyalty at the root level for these cards
// (unlike type_line, always a combination of both faces even at the root
// level) — each face's text lives in card_faces[]. The merged version
// (oracleText/power/toughness/loyalty) deliberately stays simple rather than
// a full front/back layout (the original fallback, before `faces` existed):
// it concatenates each face's text (preceded by its own name to stay
// readable), and takes the stats of the first face that has any — a
// creature/planeswalker DFC almost never has both faces with different stats
// at the same time, so this choice already covers the vast majority of real
// cases. `faces` (added afterwards) also exposes the per-face detail as is,
// without merging — name/cost/type specific to EACH face, no "//" nor mana
// costs end to end, for a display that truly separates "Fire" from "Ice" (or
// the front from the back of a real double-faced card) rather than combining
// them in a single block.
export function buildCardTextInfo(card: ScryfallImmutableSnapshot): CardTextInfo {
	if (card.oracle_text !== undefined || !card.card_faces || card.card_faces.length === 0) {
		return {
			oracleText: card.oracle_text ?? "",
			power: card.power,
			toughness: card.toughness,
			loyalty: card.loyalty,
		};
	}
	const oracleText = card.card_faces
		.map((face) => {
			if (!face.oracle_text) return null;
			return face.name ? `${face.name}\n${face.oracle_text}` : face.oracle_text;
		})
		.filter((text): text is string => !!text)
		.join("\n\n// \n\n");
	const faceWithStats = card.card_faces.find(
		(face) => face.power !== undefined || face.toughness !== undefined || face.loyalty !== undefined
	);
	const faces: CardTextFace[] = card.card_faces.map((face) => ({
		name: face.name ?? "",
		manaCost: face.mana_cost,
		typeLine: face.type_line,
		oracleText: face.oracle_text ?? "",
		power: face.power,
		toughness: face.toughness,
		loyalty: face.loyalty,
	}));
	return {
		oracleText,
		power: faceWithStats?.power,
		toughness: faceWithStats?.toughness,
		loyalty: faceWithStats?.loyalty,
		faces,
	};
}

// Front/back images of a REAL physical double-faced card (transform,
// modal_dfc, reversible_card, double_faced_token — two illustrations
// printed on the two sides of a single card), for the 3D "flip" button
// under the image in the 3 detail modals. NOT to be confused with the
// split/adventure/flip/meld layouts, which also have a non-empty
// card_faces[] but only one actually printed visual (the "faces" there
// describe textual components of a single physical card, e.g. Fire // Ice
// or Brazen Borrower/Petty Theft) — checked live on /cards/named on
// 2026-08-16 for the 6 layouts concerned: a real double-faced card NEVER
// has image_uris at the root level (only on each of its 2 card_faces),
// whereas split/adventure/flip/meld ALWAYS have image_uris at the root
// (and, for split/adventure/flip, card_faces WITHOUT their own image_uris).
// It is this signal — root without an image, the first two faces with one —
// that reliably distinguishes "there is a real back to reveal" from the
// rest, without needing the `layout` field itself.
export interface DoubleFacedImages {
	front: string;
	back: string;
	// Artwork alone of the back face (art_crop), for the phone detail window that
	// shows the illustration instead of the whole card. Absent when Scryfall has none.
	backArt?: string;
	// Illustrator of the back face: Scryfall asks for the artist next to an artwork shown alone,
	// and the two sides of a card can have different ones.
	backArtist?: string;
}

export function getDoubleFacedImages(card: ScryfallImmutableSnapshot): DoubleFacedImages | null {
	if (pictureUrls(card.image_uris).full) return null;
	const faces = card.card_faces;
	if (!faces || faces.length < 2) return null;
	const front = pictureUrls(faces[0].image_uris).full;
	const backPictures = pictureUrls(faces[1].image_uris);
	const back = backPictures.full;
	if (!front || !back) return null;
	return { front, back, backArt: backPictures.art, backArtist: faces[1].artist };
}

// "Split" cards (Fire // Ice, Dusk // Dawn...), including the Aftermath
// mechanic (Never // Return) — merged by Scryfall under this same "split"
// layout, there is no longer a separate "aftermath" layout (checked live on
// /cards/named on 2026-08-17, for both sub-cases). Unlike the real
// double-faced cards above, there is only ONE printed visual here whose text
// is rotated 90° in the frame — so it is the DISPLAY that must be rotated,
// not a second visual to reveal (see setupSplitCardRotation,
// card-detail-fx.ts).
// The two sub-cases behave differently once rotated, hence the need to tell
// them apart rather than treat every "split" layout the same: on a classic
// split, both halves are printed rotated in the SAME direction (confirmed by
// comparing the real images of Fire // Ice) — a single 90° rotation therefore
// makes BOTH of them readable at the same time. On an Aftermath split, ONLY
// the second half is rotated (the first stays readable in portrait — it is
// the one normally cast from hand, before the second becomes castable from
// the graveyard): no single rotation makes both readable at once, so there is
// no universally correct default orientation for this sub-case —
// setupSplitCardRotation therefore starts from portrait for this one (first
// half already readable without manipulation), manual rotation only.
// Detected via keywords ∋ "Aftermath" rather than a card name or a text
// heuristic — confirmed live: present at the card's root level (keywords:
// ["Aftermath"]), absent from the faces themselves.
export interface SplitCardInfo {
	isAftermath: boolean;
}

export function getSplitCardInfo(card: ScryfallImmutableSnapshot): SplitCardInfo | null {
	if (card.layout !== "split") return null;
	return { isAftermath: !!card.keywords?.includes("Aftermath") };
}

export const SCRYFALL_HEADERS = {
	"User-Agent": "ObsidianMTGCollectionTracker/1.0 (+https://github.com/Louis1190/obsidian-mtg-collection-tracker)",
	Accept: "application/json;q=0.9,*/*;q=0.8",
};

export class ScryfallError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

let scryfallGateChain: Promise<void> = Promise.resolve();
// <10 requests/second with a real margin (≈9 req/s max), not just right at
// the limit documented by Scryfall.
const SCRYFALL_MIN_GAP_MS = 110;

function reserveScryfallSlot(): Promise<void> {
	const slot = scryfallGateChain.then(() => sleep(SCRYFALL_MIN_GAP_MS));
	scryfallGateChain = slot;
	return slot;
}

// The few endpoints Scryfall limits HARD to 2 requests per second (500 ms) — /cards/search, /cards/named, /cards/random and
// /cards/collection; every other method is 10/second (https://scryfall.com/docs/api/rate-limits, read 2026-10-19). The 110 ms gate above
// was calibrated on the older "50-100 ms between requests" advice, which let a run of /cards/collection batches (price refresh, legality
// warm-up, imports, the neighbour prefetch of the detail window) go out about every 230 ms: more than twice the allowed rate. Those
// endpoints now ALSO wait their own 550 ms spacing (a margin over 500, like 110 over 100). Unlike the gate above this one is timestamp
// based, not a chain of sleeps: a request that finds the line idle goes out at once instead of paying the 550 ms every time. The limit
// is per IP address, so the plugin's own spacing is the only thing it can do; after a 429 Scryfall limits access for 30 seconds.
const SCRYFALL_STRICT_GAP_MS = 550;
const SCRYFALL_STRICT_ENDPOINTS = ["/cards/search", "/cards/named", "/cards/random", "/cards/collection"];
let scryfallStrictNextAt = 0;

export function isScryfallStrictEndpoint(url: string): boolean {
	const path = url.replace(/^https?:\/\/[^/]+/i, "");
	return SCRYFALL_STRICT_ENDPOINTS.some((endpoint) => path === endpoint || path.startsWith(`${endpoint}?`) || path.startsWith(`${endpoint}/`));
}

// For tests only: the spacing is module state, and a test that runs on a fake clock would leave it in the (real) future.
export function resetScryfallStrictGateForTests(): void {
	scryfallStrictNextAt = 0;
}

// performance.now(), not Date.now(): a monotonic clock. A device clock set back by an automatic time sync would otherwise leave the next
// slot far in the future and every Scryfall request of the session waiting for it.
function reserveStrictScryfallSlot(): Promise<void> {
	const now = performance.now();
	const at = Math.max(now, scryfallStrictNextAt);
	scryfallStrictNextAt = at + SCRYFALL_STRICT_GAP_MS;
	return at > now ? sleep(at - now) : Promise.resolve();
}

export async function requestScryfall(params: RequestUrlParam): Promise<RequestUrlResponse> {
	await reserveScryfallSlot();
	if (isScryfallStrictEndpoint(params.url)) await reserveStrictScryfallSlot();
	const res = await requestUrl({ ...params, throw: false });
	if (res.status === 429) {
		const header = res.headers?.["retry-after"] ?? res.headers?.["Retry-After"];
		const seconds = header ? Number(header) : NaN;
		// Valid Retry-After (seconds, capped at 5s so as never to freeze the UI
		// for too long), otherwise a reasonable fallback — Scryfall does not
		// always send this header despite its own documentation.
		const waitMs = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, 5000) : 2000;
		await sleep(waitMs);
	}
	return res;
}

// Result of a paginated search — `hasMore` reflects the raw `has_more` of
// the Scryfall response (a page holds up to 175 cards; beyond that, a broad
// search has more to offer), `totalCards` its `total_cards` (total number of
// search results, all pages combined — not just `cards.length`, which only
// counts THIS page). Used by searchScryfall and fetchLatestPaperPrintings
// below, both paginated the same way through an optional `page` parameter —
// a single shared result type rather than one per function, since the call
// site (AddCardsModal, "Load more") treats both interchangeably.
export interface ScryfallPagedResult {
	cards: ScryfallCard[];
	hasMore: boolean;
	totalCards: number;
	// Present (true) only when the cards come from a search made in every language
	// (see SearchLanguageMode): the caller hands "any" back for the next pages so
	// that "Load more" asks the same question.
	searchedAnyLanguage?: boolean;
}

// Which languages a name search looks in:
//  - "english": Scryfall's default, English prints only (CSV and decklist
//    imports, which resolve names exported by other tools);
//  - "english-then-any": English first, and when that finds nothing for a query
//    that contains a name, once more in every language (`lang:any`), so that
//    typing "Blâme de pierre" or "闪电击" finds the card (the add-cards search);
//    a name with an accent or a non-Latin letter goes to every language at once;
//  - "any": every language straight away (the next pages of a search that had to
//    be widened).
export type SearchLanguageMode = "english" | "english-then-any" | "any";

// JSON body of Scryfall's search and error responses (`res.json` is `any`: we type it here, once).
interface ScryfallListBody {
	data?: ScryfallCard[];
	has_more?: boolean;
	total_cards?: number;
}
interface ScryfallErrorBody {
	details?: string;
}

// order/dir: same values as the `order` parameter of the Scryfall API (e.g.
// "usd" to sort by price). Used by the "Price up"/"Price down" suggestions
// of AddCardsModal (add-cards-modal.ts) — when provided, takes precedence
// over the automatic choice (sort by set if a "set:" filter is active,
// otherwise by release date) rather than adding to it: a sort explicitly
// chosen by the user must win over the default heuristic.
// `page` (1-indexed, like the Scryfall API itself) serves the "Load more"
// of AddCardsModal — a broad search can exceed the 175 results that a
// single Scryfall page returns; never passed by the 2 CSV import call sites
// in plugin.ts, which only ever want the first result of a name lookup, so
// it implicitly stays at 1 (default) for them.
// `languageMode` — see SearchLanguageMode. Whatever the mode, a hit that is a
// foreign print (a `lang:fr` chip, or the widened search) comes back folded onto
// its English print, see resolveEnglishPrints.
export async function searchScryfall(
	name: string,
	setCode: string,
	collectorNumber: string,
	chipQuery = "",
	sortOverride?: { order: string; dir: "asc" | "desc" },
	page = 1,
	languageMode: SearchLanguageMode = "english"
): Promise<ScryfallPagedResult> {
	// If a collector number AND a set are provided, we can query the
	// "cards/{set}/{number}" endpoint directly, exact and fast — a set+number
	// already identifies a single printing, so any other active chips are
	// redundant in that case anyway.
	// No pagination possible here (at most one card) — page is ignored on this
	// branch.
	if (setCode && collectorNumber) {
		const res = await requestScryfall({
			url: `https://api.scryfall.com/cards/${encodeURIComponent(
				setCode.toLowerCase()
			)}/${encodeURIComponent(collectorNumber)}`,
			headers: SCRYFALL_HEADERS,
			throw: false,
		});
		if (res.status === 200) {
			return { cards: [res.json as ScryfallCard], hasMore: false, totalCards: 1 };
		}
		if (res.status !== 404) {
			throw new ScryfallError(
				res.status,
				(res.json as ScryfallErrorBody | undefined)?.details ?? `Scryfall returned HTTP ${res.status}`
			);
		}
		// 404 on this exact endpoint -> we fall back to the classic search
	}

	const parts: string[] = [];
	if (name) parts.push(name);
	if (setCode) parts.push(`set:${setCode}`);
	if (collectorNumber) parts.push(`cn:${collectorNumber}`);
	if (chipQuery) parts.push(chipQuery);

	if (parts.length === 0) return { cards: [], hasMore: false, totalCards: 0 };

	const fullQuery = parts.join(" ");
	// When a set filter is active, sorting by set+number ascending (the set's
	// first card first) is more useful than the default release-date sort —
	// all cards of the same set share the same date anyway.
	const hasSetFilter = /\b(set|s):\S+/i.test(fullQuery);
	const orderParams = sortOverride
		? `order=${sortOverride.order}&dir=${sortOverride.dir}`
		: hasSetFilter
		? "order=set&dir=asc"
		: "order=released";

	const pageParam = page > 1 ? `&page=${page}` : "";
	const fetchPage = async (q: string): Promise<ScryfallPagedResult> => {
		const res = await requestScryfall({
			url: `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&${orderParams}&unique=prints${pageParam}`,
			headers: SCRYFALL_HEADERS,
			throw: false,
		});
		if (res.status === 404) return { cards: [], hasMore: false, totalCards: 0 }; // no card found, normal Scryfall response
		if (res.status !== 200) {
			throw new ScryfallError(
				res.status,
				(res.json as ScryfallErrorBody | undefined)?.details ?? `Scryfall returned HTTP ${res.status}`
			);
		}
		const data = res.json as ScryfallListBody;
		const found = data.data ?? [];
		return {
			cards: found,
			hasMore: !!data.has_more,
			totalCards: typeof data.total_cards === "number" ? data.total_cards : found.length,
		};
	};

	// A query that already names a language is left exactly as the user wrote it. A name with an accent or a
	// non-Latin letter cannot be an English name: every language straight away, one request instead of two.
	let result: ScryfallPagedResult;
	let searchedAnyLanguage = false;
	const anyLanguageNow =
		languageMode === "any" ||
		(languageMode === "english-then-any" && page === 1 && shouldSearchAnyLanguageFirst(fullQuery));
	if (anyLanguageNow && !hasLangClause(fullQuery)) {
		result = await fetchPage(inAnyLanguage(fullQuery));
		searchedAnyLanguage = true;
	} else {
		result = await fetchPage(fullQuery);
		if (
			result.cards.length === 0 &&
			languageMode === "english-then-any" &&
			page === 1 &&
			shouldTryAnyLanguage(fullQuery)
		) {
			result = await fetchPage(inAnyLanguage(fullQuery));
			searchedAnyLanguage = true;
		}
	}
	const resolved = await resolveEnglishPrints(result.cards);
	if (!searchedAnyLanguage) return { ...result, cards: resolved };
	// Every language includes the English prints (and the foreign copies of a card whose ENGLISH name matches, e.g. a
	// typed "Lim-Dûl"): the English prints come first, as the English-only search would have given them.
	const cards = [...resolved.filter((card) => !isForeignPrint(card)), ...resolved.filter(isForeignPrint)];
	return { ...result, cards, searchedAnyLanguage };
}

// Foreign prints already looked up this session: printing key → its English
// print, or null once Scryfall has confirmed there is none. Only confirmed
// answers are kept (a failed request is not cached), and the prices of a kept
// card are those of the moment, which is all a search result needs: the daily
// refresh keeps the stored copies current.
const ENGLISH_PRINT_CACHE_MAX = 500;
const englishPrintCache = new Map<string, ScryfallCard | null>();

export function clearEnglishPrintCacheForTests() {
	englishPrintCache.clear();
}

function rememberEnglishPrint(key: string, card: ScryfallCard | null) {
	if (englishPrintCache.size >= ENGLISH_PRINT_CACHE_MAX) {
		const oldest = englishPrintCache.keys().next();
		if (!oldest.done) englishPrintCache.delete(oldest.value);
	}
	englishPrintCache.set(key, card);
}

// Replaces every foreign print among `cards` by the English print of the same set
// and collector number (id, name, picture, rules text and, above all, prices),
// keeping the hit's `lang` and `printed_name` so the language of the copy can be
// recorded. One /cards/collection request per 75 printings, through the shared
// pacing in requestScryfall. Anything that cannot be resolved (a request that
// fails, a printing that exists in a single foreign language) stays as it came:
// the search never fails because of this step. Two hits that end up as the same
// card in the same language collapse to one.
export async function resolveEnglishPrints(cards: ScryfallCard[]): Promise<ScryfallCard[]> {
	const foreign = cards.filter(isForeignPrint);
	if (foreign.length === 0) return cards;

	const wanted = new Map<string, { set: string; collector_number: string }>();
	for (const card of foreign) {
		const key = printKey(card);
		if (!englishPrintCache.has(key) && !wanted.has(key)) {
			wanted.set(key, { set: card.set, collector_number: card.collector_number });
		}
	}
	for (const part of chunk(Array.from(wanted.entries()), 75)) {
		let res: RequestUrlResponse;
		try {
			res = await requestScryfall({
				url: "https://api.scryfall.com/cards/collection",
				method: "POST",
				headers: { ...SCRYFALL_HEADERS, "Content-Type": "application/json" },
				body: JSON.stringify({ identifiers: part.map(([, id]) => id) }),
				throw: false,
			});
		} catch {
			break;
		}
		if (res.status !== 200) break;
		const body = res.json as {
			data?: ScryfallCard[];
			not_found?: { set?: string; collector_number?: string }[];
		};
		for (const card of body.data ?? []) rememberEnglishPrint(printKey(card), card);
		for (const missing of body.not_found ?? []) {
			if (missing.set && missing.collector_number) {
				rememberEnglishPrint(printKey({ set: missing.set, collector_number: missing.collector_number }), null);
			}
		}
	}

	const seen = new Set<string>();
	const out: ScryfallCard[] = [];
	for (const card of cards) {
		const resolved = isForeignPrint(card) ? withPrintLanguage(card, englishPrintCache.get(printKey(card))) : card;
		const identity = `${resolved.id}|${resolved.lang ?? ""}`;
		if (seen.has(identity)) continue;
		seen.add(identity);
		out.push(resolved);
	}
	return out;
}

// The most recently released cards, paper version only (the plugin only
// handles physical cards). Serves as the default content when the search
// opens, before the user types anything — avoids an empty results area that
// would suddenly grow once the first search is launched. `page` — see
// searchScryfall above, same reasoning/mechanism.
export async function fetchLatestPaperPrintings(
	sortOverride?: { order: string; dir: "asc" | "desc" },
	page = 1
): Promise<ScryfallPagedResult> {
	const order = sortOverride?.order ?? "released";
	const dir = sortOverride?.dir ?? "desc";
	const query = encodeURIComponent("game:paper");
	const pageParam = page > 1 ? `&page=${page}` : "";
	const res = await requestScryfall({
		url: `https://api.scryfall.com/cards/search?q=${query}&order=${order}&dir=${dir}&unique=prints${pageParam}`,
		headers: SCRYFALL_HEADERS,
		throw: false,
	});
	if (res.status !== 200) return { cards: [], hasMore: false, totalCards: 0 };
	const body = res.json as ScryfallListBody;
	const cards = body.data ?? [];
	return {
		cards,
		hasMore: !!body.has_more,
		totalCards: typeof body.total_cards === "number" ? body.total_cards : cards.length,
	};
}

// The names of every card a search finds, all its pages or nothing: a partial list would read as "the deck has none of
// these". null = not answered, and so is "no card at all" (a Tagger tag that was renamed answers that way).
export async function fetchScryfallCardNames(query: string): Promise<string[] | null> {
	const names: string[] = [];
	let url: string | null = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}`;
	try {
		while (url) {
			const res: RequestUrlResponse = await requestScryfall({ url, headers: SCRYFALL_HEADERS, throw: false });
			if (res.status !== 200) return null;
			const body = res.json as ScryfallListBody & { next_page?: string };
			for (const card of body.data ?? []) names.push(card.name);
			// Never follow a page address that leaves Scryfall.
			url = body.has_more && body.next_page?.startsWith("https://api.scryfall.com/") ? body.next_page : null;
		}
	} catch {
		return null;
	}
	return names.length > 0 ? names : null;
}

export function getImageUrl(card: Pick<ScryfallCard, "image_uris" | "card_faces">): string {
	const own = pictureUrls(card.image_uris);
	return own.full ?? pictureUrls(card.card_faces?.[0]?.image_uris).full ?? own.thumb ?? "";
}

// Just the card's artwork, without the frame or text: much better suited
// to a background image (list tile) than a scan of the whole card.
export function getArtCropUrl(card: Pick<ScryfallCard, "image_uris" | "card_faces">): string {
	return pictureUrls(card.image_uris).art ?? pictureUrls(card.card_faces?.[0]?.image_uris).art ?? getImageUrl(card);
}

// Color of the set symbol according to rarity, as on real cards:
// gold for rare, silver for uncommon, white for common.
export const RARITY_COLORS: Record<string, string> = {
	mythic: "#d9662b",
	rare: "#d4af37",
	uncommon: "#9fb4c7",
	common: "#ffffff",
	special: "#9fb4c7",
	bonus: "#d4af37",
};

export function getRarityColor(rarity: string): string {
	return RARITY_COLORS[rarity?.toLowerCase()] ?? "#ffffff";
}

// Far past the largest set (The List: 33 pages of 175 in November 2026): more pages than this is not a set.
const SET_CARDS_MAX_PAGES = 60;

// Every printing of one set, in the order of the collector numbers (a search for `e:<code>` already includes the cards of token, art and
// promo sets). All the pages or nothing: part of a set would make cards read as missing from it that are not even listed. Null on any
// failure, an empty list when Scryfall knows no card for the code. `onPage` is told how far the pages have got.
export async function fetchSetCards(
	code: string,
	onPage?: (loaded: number, total: number) => void
): Promise<ScryfallCard[] | null> {
	if (!/^[a-z0-9]{2,8}$/.test(code)) return null;
	const query = encodeURIComponent(`e:${code}`);
	const cards: ScryfallCard[] = [];
	for (let page = 1; page <= SET_CARDS_MAX_PAGES; page++) {
		let res: RequestUrlResponse;
		try {
			res = await requestScryfall({
				url: `https://api.scryfall.com/cards/search?q=${query}&order=set&dir=asc&unique=prints${page > 1 ? `&page=${page}` : ""}`,
				headers: SCRYFALL_HEADERS,
				throw: false,
			});
		} catch {
			return null;
		}
		if (res.status === 404 && page === 1) return [];
		if (res.status !== 200) return null;
		const body = res.json as ScryfallListBody;
		if (!Array.isArray(body.data)) return null;
		cards.push(...body.data);
		onPage?.(cards.length, typeof body.total_cards === "number" ? body.total_cards : cards.length);
		if (!body.has_more) return cards;
	}
	return null;
}

// All existing printings of a card, by exact name (`!"Name"`), used to
// offer a set change on a card already in the collection (the physical
// card may belong to a different set than the one recorded by mistake, or
// we simply want to change it).
export async function searchAllPrintings(name: string): Promise<ScryfallCard[]> {
	const query = encodeURIComponent(`!"${name}" unique:prints`);
	const res = await requestScryfall({
		url: `https://api.scryfall.com/cards/search?q=${query}&order=released&dir=desc`,
		headers: SCRYFALL_HEADERS,
		throw: false,
	});
	if (res.status !== 200) return [];
	return (res.json as ScryfallListBody).data ?? [];
}

// Applies a color to an SVG already inserted in the DOM, directly on each
// shape (path/circle/rect/polygon/g) rather than relying on `currentColor`,
// which can fail depending on the source SVG's internal structure (e.g.
// fill defined on a parent <g> rather than on each <path>).
export function applySvgColor(container: HTMLElement, color: string) {
	container.style.color = color;
	container
		.querySelectorAll("path, circle, rect, polygon, ellipse, g")
		.forEach((el) => {
			(el as HTMLElement).style.fill = color;
		});
}

export function chunk<T>(arr: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
	return out;
}

// Kinds of set judged "accessory" rather than the main product — a
// Scryfall set symbol is very often shared between the expansion itself
// and its own tokens/promos/art series (checked live on /sets: 987
// non-digital sets, only 337 distinct symbols). Used by dedupeSetsByIcon
// below to keep only the most "main" entry per symbol, rather than listing
// every variant separately for a visually identical icon
// (ListSettingsModal, "Icon", "Set Symbol" grid).
const SET_TYPE_DEPRIORITIZED = new Set(["token", "memorabilia", "promo", "minigame"]);

// sets.icon_svg_uri serves as the grouping key; a set with no known icon
// (no real case found at the time of writing, but the API doesn't
// explicitly guarantee it) falls back to its own code, never merged with
// another. Input order preserved within each group: the winning entry is
// the first "non-accessory" one encountered, or otherwise the very first
// one.
export function dedupeSetsByIcon(sets: ScryfallSetSummary[]): ScryfallSetSummary[] {
	const byIcon = new Map<string, ScryfallSetSummary>();
	sets.forEach((s) => {
		const key = s.icon_svg_uri ?? `code:${s.code}`;
		const existing = byIcon.get(key);
		if (!existing) {
			byIcon.set(key, s);
			return;
		}
		if (SET_TYPE_DEPRIORITIZED.has(existing.set_type) && !SET_TYPE_DEPRIORITIZED.has(s.set_type)) {
			byIcon.set(key, s);
		}
	});
	return Array.from(byIcon.values());
}

// High-level grouping of the "Set Symbol" grid (ListSettingsModal, "Choose
// icon") — requested on the model of the Keyrune reference page
// (https://keyrune.andrewgioia.com/icons.html, 16 categories), but derived
// from Scryfall's set_type field rather than copied as is: Keyrune maintains
// its own list by hand, set by set, which would break the 100% automatic
// update already in place here (a new set lands in the right group by itself
// through its set_type, without any code needing to change). 9 groups rather
// than Keyrune's 16 — several of its categories (e.g. "Global Series",
// "Guild Kits") don't exist as a distinct set_type and could therefore only
// be derived by hand. The 22 set_type values actually observed on /sets
// (checked live) are all covered below.
const SET_TYPE_GROUPS: { label: string; types: string[] }[] = [
	{ label: "Core sets", types: ["core"] },
	{ label: "Expansion sets", types: ["expansion"] },
	{ label: "Commander & multiplayer", types: ["commander", "planechase", "archenemy", "vanguard", "arsenal"] },
	{
		label: "Draft innovations & masters",
		types: ["masters", "draft_innovation", "duel_deck", "from_the_vault", "premium_deck", "spellbook"],
	},
	{ label: "Starter & box sets", types: ["starter", "box"] },
	{ label: "Masterpiece series", types: ["masterpiece"] },
	{ label: "Promos & tokens", types: ["promo", "token", "memorabilia"] },
	{ label: "Minigames & other", types: ["minigame", "eternal"] },
	{ label: "Un-Sets", types: ["funny"] },
];

// Explicit fallback for a set_type not covered above (a new category
// Scryfall might introduce after this file was written) — displayed in its
// own "Other" group rather than silently excluded from the grid.
export function getSetGroupLabel(setType: string): string {
	const found = SET_TYPE_GROUPS.find((g) => g.types.includes(setType));
	return found ? found.label : "Other";
}

// Display order of the groups in the grid — "Other" always last, for the
// same fallback as above.
export const SET_GROUP_ORDER: string[] = [...SET_TYPE_GROUPS.map((g) => g.label), "Other"];

// There is no SVG cleanup function here on purpose (a regex one, `sanitizeSvg`, was removed): every SVG that reaches
// the DOM — Scryfall's set/symbol icons, the ribbon's customizable icon (customIconSvg, free input), logos, charts —
// goes through setSvgMarkup (ui/svg-markup.ts), which parses it in an inert document and REBUILDS it from an
// allow-list of elements and attributes. That is the one barrier; a regex layer in front of it added nothing the
// allow-list does not already do (measured on the real icon cache: it changed none of 692 icons, and the rendered
// DOM was identical with and without it) and CodeQL kept flagging it as incomplete (the loop of 1.0.561 did not
// satisfy it). A new place that shows an SVG calls setSvgMarkup; src/__tests__/no-html-injection.test.ts fails on
// any innerHTML-style assignment.

// Minimal "RFC 4180" CSV parser: handles quoted fields containing commas, line
// breaks and escaped quotes (""). Needed because the exports of other collection apps contain
// multi-line rules text.
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let inQuotes = false;
	let i = 0;
	const len = text.length;

	while (i < len) {
		const ch = text[i];
		if (inQuotes) {
			if (ch === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i += 2;
				} else {
					inQuotes = false;
					i++;
				}
			} else {
				field += ch;
				i++;
			}
		} else if (ch === '"') {
			inQuotes = true;
			i++;
		} else if (ch === ",") {
			row.push(field);
			field = "";
			i++;
		} else if (ch === "\r") {
			i++;
		} else if (ch === "\n") {
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
			i++;
		} else {
			field += ch;
			i++;
		}
	}
	if (field.length > 0 || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}

// Escapes a field for CSV export (downloadListCsv/downloadWantlistCsv,
// view.ts): doubles internal quotes (RFC 4180, symmetric with parseCsv above)
// AND protects against CSV formula injection (CWE-1236) — a field whose FIRST
// character is =, +, -, @, tab or CR is interpreted as a formula by
// Excel/LibreOffice/Google Sheets on opening, not as text. Most of the
// columns exported here come from Scryfall (never a risk), but "Custom
// Price"/"Grading Label" are freely typed text — an apostrophe prefix (the
// standard OWASP/GitHub convention for this problem) neutralizes the formula
// while staying invisible when displayed in a spreadsheet. Every TEXT column of
// an export goes through it, not only the typed ones: any stored text can come
// from a file the plugin did not write. A field a card lacks is an empty cell.
const CSV_FORMULA_TRIGGER = /^[=+\-@\t\r]/;
export function toCsvField(value: string | undefined): string {
	const escaped = String(value ?? "").replace(/"/g, '""');
	const defanged = CSV_FORMULA_TRIGGER.test(escaped) ? `'${escaped}` : escaped;
	return `"${defanged}"`;
}

// Fetches up-to-date data (image, price) for a batch of Scryfall identifiers
// in a minimum number of requests, via the /cards/collection endpoint (75 max
// per call).
export function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function fetchScryfallCollection(
	ids: string[],
	onProgress?: (msg: string) => void,
	// Called after EACH batch of 75 with only the cards of that batch — added
	// for MTGCollectionPlugin.bulkFetchLegalities (see that file), whose
	// reported bug ("legality only shows once the whole fetch is done") came
	// exactly from here: without this callback, a caller that derives one
	// Promise per id from the single Promise returned by this function sees
	// ALL its ids resolved only at the very last batch, even those whose data
	// arrived in the first — on a collection of ~10k cards (134 batches,
	// ~120ms pause between each), that can mean several tens of seconds of
	// waiting for nothing. Optional and with no effect on the other existing
	// callers (refreshAllPrices, getCardLegalities…), which don't pass it.
	onChunkResolved?: (chunkResults: Map<string, ScryfallCard>) => void
): Promise<Map<string, ScryfallCard>> {
	const map = new Map<string, ScryfallCard>();
	const chunks = chunk(ids, 75);
	const ask = (batch: string[]) =>
		requestScryfall({
			url: "https://api.scryfall.com/cards/collection",
			method: "POST",
			headers: { ...SCRYFALL_HEADERS, "Content-Type": "application/json" },
			body: JSON.stringify({
				identifiers: batch.map((id) => ({ id })),
			}),
			throw: false,
		});
	for (let i = 0; i < chunks.length; i++) {
		onProgress?.(`Fetching card data… batch ${i + 1}/${chunks.length}`);
		let res = await ask(chunks[i]);
		// One id that is not a UUID makes Scryfall refuse the whole batch, and an older import may have kept one: ask
		// again without it, so that the other cards still get their picture and their price.
		if (res.status === 400) {
			const usable = chunks[i].filter(isScryfallId);
			if (usable.length > 0 && usable.length < chunks[i].length) res = await ask(usable);
		}
		const chunkMap = new Map<string, ScryfallCard>();
		if (res.status === 200) {
			const data = res.json as { data: ScryfallCard[] };
			data.data.forEach((c) => {
				map.set(c.id, c);
				chunkMap.set(c.id, c);
			});
		}
		onChunkResolved?.(chunkMap);
		// Small pause between batches: good practice requested by Scryfall
		// (50-100ms minimum between requests), with no noticeable effect since all
		// of this runs in the background.
		if (i < chunks.length - 1) await sleep(120);
	}
	return map;
}

// The cards of some ENGLISH names, in one /cards/collection request (a name identifier answers with the card's default printing, in English). The map is
// keyed by the lower-cased name that was asked for, so a caller can find each answer again; a name Scryfall does not know is simply absent. Used by the card
// recognition (recognition/ui/card-scan.ts) to show the cards a photo may be. Never throws: a request that fails answers an empty map and the caller says so.
export async function fetchCardsByName(names: string[]): Promise<Map<string, ScryfallCard>> {
	const map = new Map<string, ScryfallCard>();
	const wanted = Array.from(new Set(names.filter((n) => n.trim() !== ""))).slice(0, 75);
	if (wanted.length === 0) return map;
	let res: RequestUrlResponse;
	try {
		res = await requestScryfall({
			url: "https://api.scryfall.com/cards/collection",
			method: "POST",
			headers: { ...SCRYFALL_HEADERS, "Content-Type": "application/json" },
			body: JSON.stringify({ identifiers: wanted.map((name) => ({ name })) }),
			throw: false,
		});
	} catch {
		return map;
	}
	if (res.status !== 200) return map;
	const cards = (res.json as { data?: ScryfallCard[] }).data ?? [];
	// an answer carries the card's real name ("Fire // Ice"); a name asked for that is one face of it ("Fire") is found by that face
	const lowered = wanted.map((n) => n.toLowerCase());
	for (const card of cards) {
		const full = card.name.toLowerCase();
		const faces = full.split(" // ");
		for (const asked of lowered) {
			if (asked === full || faces.includes(asked)) map.set(asked, card);
		}
	}
	return map;
}

/** How many cards a page of /cards/search holds. */
export const SEARCH_PAGE_SIZE = 175;

// ALL the English printings of some English card names, newest first: ONE /cards/search request (unique=prints), the first page only (175). With `sets` (set codes), only the printings of those
// sets: what the card recognition asks when a name has more printings than a page and the person's search is about a set. The name says which card,
// not which edition: /cards/collection by name answers a default printing that was the wrong one for 6 of 14 cards on the first real phone test, so the card recognition
// ranks these printings by what is printed on the card (recognition/printing-rank.ts). Never throws: a request that fails answers an empty list.
export async function fetchPrintingsOfNames(names: string[], sets: readonly string[] = []): Promise<ScryfallCard[]> {
	const wanted = Array.from(new Set(names.map((n) => n.replace(/"/g, "").trim()).filter((n) => n !== ""))).slice(0, 5);
	if (wanted.length === 0) return [];
	const codes = sets.filter((s) => /^[a-z0-9]{2,8}$/.test(s)).slice(0, 5);
	// sets asked for, none of them a set code: nothing, never every set
	if (sets.length > 0 && codes.length === 0) return [];
	const named = wanted.length === 1 ? `!"${wanted[0]}"` : `(${wanted.map((n) => `!"${n}"`).join(" or ")})`;
	const q = codes.length === 0 ? named : `${named} (${codes.map((s) => `e:${s}`).join(" or ")})`;
	let res: RequestUrlResponse;
	try {
		res = await requestScryfall({
			url: `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=prints&order=released&dir=desc`,
			headers: SCRYFALL_HEADERS,
			throw: false,
		});
	} catch {
		return [];
	}
	if (res.status !== 200) return [];
	return (res.json as { data?: ScryfallCard[] }).data ?? [];
}

// ALL the paper printings that carry one of these illustrations (the ids of Scryfall's `illustration_id`), newest first: ONE /cards/search request, the first page only (175), at most
// three illustrations. What the image fingerprint (recognition/fingerprint/) finds is an illustration, and a card in the hand is one of the printings that reuse it. Never throws: a request that
// fails, or an id that is not an id, answers an empty list.
export async function fetchPrintingsOfIllustrations(illustrationIds: string[]): Promise<ScryfallCard[]> {
	const wanted = Array.from(new Set(illustrationIds.filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)))).slice(0, 3);
	if (wanted.length === 0) return [];
	const q = `${wanted.length === 1 ? `illustration_id:${wanted[0]}` : `(${wanted.map((id) => `illustration_id:${id}`).join(" or ")})`} game:paper`;
	let res: RequestUrlResponse;
	try {
		res = await requestScryfall({
			url: `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=prints&order=released&dir=desc`,
			headers: SCRYFALL_HEADERS,
			throw: false,
		});
	} catch {
		return [];
	}
	if (res.status !== 200) return [];
	return (res.json as { data?: ScryfallCard[] }).data ?? [];
}

// The printing with this set code and collector number (English), or null: what a card's own printed "SPM 82" points at. Never throws.
export async function fetchPrintingBySetAndNumber(set: string, collectorNumber: string): Promise<ScryfallCard | null> {
	if (!/^[A-Za-z0-9]{2,6}$/.test(set) || !/^[0-9A-Za-z★]{1,7}$/.test(collectorNumber)) return null;
	let res: RequestUrlResponse;
	try {
		res = await requestScryfall({
			url: `https://api.scryfall.com/cards/${encodeURIComponent(set.toLowerCase())}/${encodeURIComponent(collectorNumber)}`,
			headers: SCRYFALL_HEADERS,
			throw: false,
		});
	} catch {
		return null;
	}
	return res.status === 200 ? (res.json as ScryfallCard) : null;
}

/**
 * Most pages (175 cards each) of a set's card list that are read. A bigger set (a promo bucket, Secret Lair, The List) holds so many names that
 * looking the title up among them narrows nothing, and costs a request per page: it is not listed at all.
 */
export const SET_NAMES_MAX_PAGES = 4;

// The answers of fetchSetCardNames, for the session: a set's card list does not change within one (a set still being spoiled gains cards over weeks).
// A promise is kept so that two scans of the same set share one request; only a settled answer (the set exists, or it does not) stays, a failure is asked again.
const setNamesCache = new Map<string, Promise<string[] | null | undefined>>();

// For tests only.
export function resetSetNamesCacheForTests(): void {
	setNamesCache.clear();
}

async function readSetCardNames(code: string): Promise<string[] | null | undefined> {
	const names = new Set<string>();
	for (let page = 1; page <= SET_NAMES_MAX_PAGES; page++) {
		let res: RequestUrlResponse;
		try {
			res = await requestScryfall({
				url: `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`e:${code}`)}&unique=cards&order=set&page=${page}`,
				headers: SCRYFALL_HEADERS,
				throw: false,
			});
		} catch {
			return undefined;
		}
		if (res.status === 404) return null; // not a set code (Scryfall answers a search with no result by a 404)
		if (res.status !== 200) return undefined;
		let body: { data?: { name?: unknown }[]; has_more?: unknown };
		try {
			body = res.json as typeof body; // the getter parses the text and throws on a body that is not JSON
		} catch {
			return undefined;
		}
		for (const card of body?.data ?? []) if (typeof card?.name === "string" && card.name !== "") names.add(card.name);
		if (body?.has_more !== true) return names.size > 0 ? Array.from(names) : null;
	}
	return null; // more pages than are worth reading
}

/**
 * The English names of the cards of a set, in set order (one search per 175 cards, session-cached), for reading a title among them: the set code printed at the bottom of a
 * modern card names the set, and a few hundred names narrow the search far more than the 35 000 of the whole game. null: the code is not a set, the set is too big
 * (SET_NAMES_MAX_PAGES), or Scryfall could not be asked. Never throws.
 */
export function fetchSetCardNames(set: string): Promise<string[] | null> {
	const code = set.toLowerCase();
	if (!/^[a-z0-9]{3,6}$/.test(code)) return Promise.resolve(null);
	let known = setNamesCache.get(code);
	if (!known) {
		const asked = readSetCardNames(code);
		known = asked;
		setNamesCache.set(code, asked);
		void asked.then((names) => {
			if (names === undefined && setNamesCache.get(code) === asked) setNamesCache.delete(code);
		});
	}
	return known.then((names) => names ?? null);
}
