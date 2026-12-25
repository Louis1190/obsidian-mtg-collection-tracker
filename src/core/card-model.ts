import { currentPictureUrl } from "./scryfall-images";
import { DECK_FUNCTION_CATEGORIES } from "./deck-function";
import type { DeckCardCategory } from "./data-model";

/* -------------------------------------------------------------------------- */
/*  Types                                                                      */
/* -------------------------------------------------------------------------- */


// Physical state of the copy, replaces the old "foil" boolean. "proxy" is
// not a Scryfall finish — it is an unofficial copy owned by the user,
// excluded from the value calculation (see cardValue). "surged" (Surge Foil,
// a treatment specific to Kaldheim) has — unlike etched — no dedicated
// Scryfall price field (`prices.usd_etched`/`eur_etched` exist, the "surge"
// equivalent doesn't exist in their API): each surge foil printing is its
// own card object at Scryfall (foil finish only for that precise printing),
// so its price is already found in the usual foil fields — no separate
// fields needed, see getRawCardPrice further down.
export type Finish = "regular" | "foiled" | "etched" | "surged" | "proxy";

export const FINISH_OPTIONS: { value: Finish; label: string }[] = [
	{ value: "regular", label: "Regular" },
	{ value: "foiled", label: "Foiled" },
	{ value: "etched", label: "Etched" },
	{ value: "surged", label: "Surge Foil" },
	{ value: "proxy", label: "Proxy" },
];

export function getFinishLabel(finish: Finish): string {
	return FINISH_OPTIONS.find((f) => f.value === finish)?.label ?? "Regular";
}

// True for the finishes that have a shiny/textured look on the image
// ("foil" overlay on the thumbnail) — Regular and Proxy have none.
export function finishHasFoilLook(finish: Finish): boolean {
	return finish === "foiled" || finish === "etched" || finish === "surged";
}

// Recognizes both the CSV "Finish" column (values
// Regular/Foiled/Etched/Surge Foil/Proxy) and the old "Foil"/"foil/etched"
// column (values like "foil", "etched", "true", "1", or empty) — a CSV
// exported by an earlier version of the plugin must remain importable as
// is.
export function parseFinishValue(raw: string | undefined): Finish {
	const v = (raw ?? "").trim().toLowerCase();
	if (v === "etched") return "etched";
	if (v === "surged" || v === "surge" || v === "surge foil") return "surged";
	if (v === "proxy") return "proxy";
	if (v === "foiled" || v === "foil" || v === "true" || v === "yes" || v === "1") return "foiled";
	return "regular";
}

// Grading/custom price — My Collection only (a wantlist card isn't owned
// yet, so not graded yet; a DeckCard doesn't have a finish either, same
// asymmetry already established). Deliberately minimal scale (company + a
// single 1-10 grade, no sub-grades/certificate number) — PSA/BGS/CGC all use
// a 1-10 scale in 0.5 steps over most of the range (checked via
// comics.ha.com/tutorial/tcg-card-grading.s).
export type GradingCompany = "PSA" | "BGS" | "CGC" | "Other";

export const GRADING_COMPANY_OPTIONS: { value: GradingCompany; label: string }[] = [
	{ value: "PSA", label: "PSA" },
	{ value: "BGS", label: "BGS" },
	{ value: "CGC", label: "CGC" },
	{ value: "Other", label: "Other" },
];

export interface GradingTerm {
	grade: number | undefined;
	label: string;
	name: string;
}

export const GRADING_TERMS: Record<"PSA" | "BGS" | "CGC", GradingTerm[]> = {
	PSA: [
		{ grade: 10, label: "GEM MT", name: "Gem Mint" },
		{ grade: 9, label: "MINT", name: "Mint" },
		{ grade: 8, label: "NM-MT", name: "Near Mint / Mint" },
		{ grade: 7, label: "MT", name: "Near Mint" },
		{ grade: 6, label: "EX-MT", name: "Excellent / Mint" },
		{ grade: 5, label: "EX", name: "Excellent" },
		{ grade: 4, label: "VG-EX", name: "Very Good / Excellent" },
		{ grade: 3, label: "VG", name: "Very Good" },
		{ grade: 2, label: "GOOD", name: "Good" },
		{ grade: 1.5, label: "FR", name: "Fair" },
		{ grade: 1, label: "PR", name: "Poor" },
		{ grade: undefined, label: "A", name: "Authentic" },
		{ grade: undefined, label: "AA", name: "Authentic Altered" },
	],
	BGS: [
		{ grade: 10, label: "PRST-BL", name: "Pristine 10 - Black Label" },
		{ grade: 10, label: "PRST", name: "Pristine 10" },
		{ grade: 9.5, label: "GEM MT", name: "Gem Mint" },
		{ grade: 9, label: "MT", name: "Mint" },
		{ grade: 8, label: "NM-MT", name: "Near Mint / Mint" },
		{ grade: 7, label: "NM", name: "Near Mint" },
		{ grade: 6, label: "EX-MT", name: "Excellent / Mint" },
		{ grade: 5, label: "EX", name: "Excellent" },
		{ grade: 4, label: "VG-EX", name: "Very Good / Excellent" },
		{ grade: 3, label: "VG", name: "Very Good" },
		{ grade: 2, label: "GOOD", name: "Good" },
		{ grade: 1, label: "PR", name: "Poor" },
	],
	CGC: [
		{ grade: 10, label: "PRST", name: "Pristine" },
		{ grade: 10, label: "GEM MT", name: "Gem Mint" },
		{ grade: 9.5, label: "MT+", name: "Mint+" },
		{ grade: 9, label: "MT", name: "Mint" },
		{ grade: 8.5, label: "NM-MT+", name: "Near Mint / Mint+" },
		{ grade: 8, label: "NM-MT", name: "Near Mint / Mint" },
		{ grade: 7.5, label: "NM+", name: "Near Mint+" },
		{ grade: 7, label: "NM", name: "Near Mint" },
		{ grade: 6.5, label: "EX-NM+", name: "Excellent / Near Mint+" },
		{ grade: 6, label: "EX-NM", name: "Excellent / Near Mint" },
		{ grade: 5.5, label: "EX+", name: "Excellent+" },
		{ grade: 5, label: "EX", name: "Excellent" },
		{ grade: 4.5, label: "VG-EX+", name: "Very Good / Excellent+" },
		{ grade: 4, label: "VG-EX", name: "Very Good / Excellent" },
		{ grade: 3.5, label: "VG+", name: "Very Good+" },
		{ grade: 3, label: "VG", name: "Very Good" },
		{ grade: 2.5, label: "GOOD+", name: "Good+" },
		{ grade: 2, label: "GOOD", name: "Good" },
		{ grade: 1.5, label: "FR", name: "Fair" },
		{ grade: 1, label: "PR", name: "Poor" },
	],
};

export interface CollectionCard {
	id: string;
	scryfallId: string;
	name: string;
	setCode: string;
	setName: string;
	collectorNumber: string;
	rarity: string;
	manaCost: string;
	manaValue: number;
	typeLine: string;
	artist: string;
	colors: string[];
	keywords: string[];
	releasedAt: string;
	imageUrl: string;
	artCropUrl: string;
	priceUsd: string;
	priceUsdFoil: string;
	priceEur: string;
	priceEurFoil: string;
	priceUsdEtched: string;
	priceEurEtched: string;
	count: number;
	finish: Finish;
	language: string;
	condition: string;
	listId: string;
	dateAdded: number;
	dateModified: number;
	gradingCompany?: GradingCompany;
	gradingGrade?: number; // 1-10, in steps of 0.5
	// Official abbreviation (e.g. "GEM MT") chosen from GRADING_TERMS, stored
	// separately from gradingGrade because BGS/CGC each have two different
	// labels at grade 10 — the grade alone isn't enough to tell them apart.
	// undefined if the grade was typed by hand without going through the
	// labels dropdown.
	gradingLabel?: string;
	customPrice?: string; // free note, never used in price calculations
	// Border/frame ("border:" filter, card-search.ts) — unlike gradingCompany/etc.
	// above, optional not because the value can legitimately be missing, but because
	// this data is IMMUTABLE (a printed card never changes border) and was added to
	// an already mature data model: an entry created before this feature simply
	// doesn't have these fields in memory until
	// MTGCollectionPlugin.backfillBorderData() has caught them up once — see its own
	// comment (plugin.ts) for why a simple one-off catch-up is enough here, unlike
	// the TTL cache for legalities. Populated directly from
	// ScryfallCard.border_color/frame/frame_effects at each site that builds an
	// entry from a Scryfall response (addCardToCollection, importCsv,
	// changeCollectionCardPrinting, etc.).
	borderColor?: string;
	frame?: string;
	frameEffects?: string[];
	// Rules text ("oracle:" filter, card-search.ts) — same reason for being
	// optional as borderColor/frame/frameEffects above (immutable data, added
	// to an already mature model, caught up once by
	// MTGCollectionPlugin.backfillOracleTextData()). Combines both faces for a
	// double-faced card (see buildCardTextInfo, scryfall.ts).
	oracleText?: string;
}

// What sets one copy apart from the others of its printing beyond finish, language and condition: its grade and its custom
// price. Two rows join only when this is the same, else one of them loses it or hands it to copies that never had it.
// A company alone says nothing: the grading window records one even when nothing else was entered (see GradingModal).
export type CopyMark = Pick<CollectionCard, "gradingCompany" | "gradingGrade" | "gradingLabel" | "customPrice">;

export function copyMarkKey(card: CopyMark): string {
	const graded = card.gradingGrade != null || !!card.gradingLabel;
	return JSON.stringify([
		graded ? [card.gradingCompany ?? "", card.gradingGrade ?? null, card.gradingLabel ?? ""] : null,
		card.customPrice ?? "",
	]);
}

// The key of an ordinary copy: what "Add cards", a decklist and an acquired wanted card bring.
export const NO_COPY_MARK = copyMarkKey({});

// The mark of a copy, to put on the row that receives it.
export function copyMarkOf({ gradingCompany, gradingGrade, gradingLabel, customPrice }: CopyMark): CopyMark {
	return { gradingCompany, gradingGrade, gradingLabel, customPrice };
}

// Same shape as CollectionCard, without condition/language: a wanted card isn't
// owned yet, so its physical state makes no sense here. finish and price remain
// useful (one may specifically want a foil version, and the price helps assess
// the cost of acquisition).
export interface WantlistCard {
	id: string;
	scryfallId: string;
	name: string;
	setCode: string;
	setName: string;
	collectorNumber: string;
	rarity: string;
	manaCost: string;
	manaValue: number;
	typeLine: string;
	artist: string;
	colors: string[];
	keywords: string[];
	releasedAt: string;
	imageUrl: string;
	artCropUrl: string;
	priceUsd: string;
	priceUsdFoil: string;
	priceEur: string;
	priceEurFoil: string;
	priceUsdEtched: string;
	priceEurEtched: string;
	count: number;
	finish: Finish;
	listId: string;
	dateAdded: number;
	dateModified: number;
	// See the equivalent comment on CollectionCard above.
	borderColor?: string;
	frame?: string;
	frameEffects?: string[];
	oracleText?: string;
}

export interface LanguageOption {
	code: string;
	label: string;
	flag: string;
}

// Official Magic: The Gathering print languages. "flag" is an ISO 3166-1
// alpha-2 country code, a key into FLAG_SVGS below. No "None" entry here
// (tried once, reverted on explicit request): a card with no language
// chosen no longer appears as a selectable choice in the pickers, only as a
// visual fallback — see getLanguage/createLanguageIcon
// (ui/option-icons.ts).
export const LANGUAGES: LanguageOption[] = [
	{ code: "en", label: "English", flag: "us" },
	{ code: "es", label: "Spanish", flag: "es" },
	{ code: "fr", label: "French", flag: "fr" },
	{ code: "de", label: "German", flag: "de" },
	{ code: "it", label: "Italian", flag: "it" },
	{ code: "pt", label: "Portuguese", flag: "pt" },
	{ code: "ja", label: "Japanese", flag: "jp" },
	{ code: "ko", label: "Korean", flag: "kr" },
	{ code: "ru", label: "Russian", flag: "ru" },
	{ code: "zhs", label: "Chinese (Simplified)", flag: "cn" },
	{ code: "zht", label: "Chinese (Traditional)", flag: "tw" },
];

// Virtual object returned for an empty/unrecognized code — never a member of
// LANGUAGES (so never iterated in a picker), just a description for text
// display (e.g. the "Language" box of the Graded/Custom Price panel) and for
// supplying flag: "" to createLanguageIcon (ui/option-icons.ts).
const UNSET_LANGUAGE: LanguageOption = { code: "", label: "None", flag: "" };

export function getLanguage(code: string): LanguageOption {
	return LANGUAGES.find((l) => l.code === code) ?? UNSET_LANGUAGE;
}

// Builds the list of languages offerable in a card picker: the languages
// confirmed available for this printing (availableCodes, already filtered by
// plugin.getAvailableLanguages), or the full list if Scryfall reported none.
// Small DRY helper for the 3 pickers that need it (list row, Card view tile,
// detail panel) rather than logic duplicated three times.
export function languagePickerOptions(availableCodes: string[]): LanguageOption[] {
	const available = LANGUAGES.filter((l) => availableCodes.includes(l.code));
	return available.length > 0 ? available : LANGUAGES;
}

export interface ConditionOption {
	value: string;
	label: string;
	glyph: string;
	color: string;
}

export const CONDITIONS: ConditionOption[] = [
	{ value: "MT", label: "Mint", glyph: "MT", color: "#4ba0b5" },
	{ value: "NM", label: "Near Mint", glyph: "NM", color: "#5fad60" },
	{ value: "EX", label: "Excellent", glyph: "EX", color: "#838934" },
	{ value: "GD", label: "Good", glyph: "GD", color: "#f5c344" },
	{ value: "LP", label: "Light Played", glyph: "LP", color: "#ee9144" },
	{ value: "PL", label: "Played", glyph: "PL", color: "#d66f76" },
	{ value: "PO", label: "Poor", glyph: "PO", color: "#cb444a" },
];

// Virtual object returned for an empty/unrecognized value — never a member
// of CONDITIONS (so never iterated in a picker), same role as UNSET_LANGUAGE
// above: describes the state for text display (e.g. the chip search, which
// already treats "none" as its own condition keyword — see card-search.ts)
// and for supplying glyph "–" to the old badge rendering still used by that
// search chip.
const UNSET_CONDITION: ConditionOption = { value: "", label: "None", glyph: "–", color: "var(--text-faint)" };

export function getCondition(value: string): ConditionOption {
	return CONDITIONS.find((c) => c.value === value) ?? UNSET_CONDITION;
}

// Readers for the CSV cells that name a language, a condition or a custom price, as OTHER tools write them. The plugin's own
// export writes codes ("fr", "NM"); other tools write words ("French", "Near Mint", "Damaged") and "-" for a custom price nobody
// set. Read as is, a language word matched no code (the language was dropped), a condition word was stored unchanged (a value
// no badge, filter or merge understands) and the "-" became a note on every card, which also opened the grading block of each
// card's window. A cell that cannot be understood is empty, never kept as typed.
function normalizeWords(raw: string | undefined): string {
	return (raw ?? "").toLowerCase().replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
}

// The two ways of writing the Chinese scripts that are not the label of LANGUAGES ("Chinese (Traditional)").
const LANGUAGE_ALIASES: Record<string, string> = {
	"simplified chinese": "zhs",
	"traditional chinese": "zht",
};

// A language code ("fr", "ZHT") or its English name ("French", "Chinese Traditional", "Chinese (Traditional)") -> the plugin's
// code; "" for an empty cell or a language the plugin has no entry for.
export function parseLanguageValue(raw: string | undefined): string {
	const v = normalizeWords(raw);
	if (v === "") return "";
	const known = LANGUAGES.find((l) => l.code === v || normalizeWords(l.label) === v);
	return known?.code ?? LANGUAGE_ALIASES[v] ?? "";
}

// Spellings of a condition that are not the code or the label of CONDITIONS. "Damaged" is the old 5-tier scale's lowest tier,
// which the plugin itself moves to "PO" when it loads old data (migrateDamagedCondition): the same answer here.
const CONDITION_ALIASES: Record<string, string> = {
	"lightly played": "LP",
	damaged: "PO",
	dmg: "PO",
};

// A condition code ("nm", "LP") or label ("Near Mint", "Light Played") -> the code of CONDITIONS; "" for an empty cell or a
// condition the scale has no tier for.
export function parseConditionValue(raw: string | undefined): string {
	const v = normalizeWords(raw);
	if (v === "") return "";
	const known = CONDITIONS.find((c) => c.value.toLowerCase() === v || normalizeWords(c.label) === v);
	return known?.value ?? CONDITION_ALIASES[v] ?? "";
}

// The custom price is a free note, so anything typed stays; only a cell holding nothing but dashes ("-", "–", "—") is the
// placeholder of a tool that has no value to write, and is empty.
export function parseCustomPriceValue(raw: string | undefined): string {
	const v = (raw ?? "").trim();
	return /^[-\u2013\u2014\u2212]+$/.test(v) ? "" : v;
}

// The three things a deck's CSV says of a card besides the card itself. Same rule as above: one of the plugin's values or
// nothing (undefined: the importer then takes its default, mainboard, automatic function, owned).
const DECK_BOARDS: readonly DeckCardCategory[] = ["mainboard", "sideboard", "maybeboard"];
export function parseDeckBoardValue(raw: string | undefined): DeckCardCategory | undefined {
	const v = (raw ?? "").trim().toLowerCase();
	return DECK_BOARDS.find((board) => board === v);
}

export function parseDeckFunctionValue(raw: string | undefined): string | undefined {
	const v = (raw ?? "").trim().toLowerCase();
	return DECK_FUNCTION_CATEGORIES.find((label) => label.toLowerCase() === v);
}

export function parseOwnedValue(raw: string | undefined): boolean | undefined {
	const v = (raw ?? "").trim().toLowerCase();
	if (v === "yes" || v === "true" || v === "1") return true;
	if (v === "no" || v === "false" || v === "0") return false;
	return undefined;
}

// The day a card was entered in another tool ("Creation Date" in the export of another collection app: "2026-05-27T23:59:57", no time zone = this device's own),
// as a timestamp for `dateAdded`, so a card that was entered months ago does not show as added today. Only ISO-style dates are
// read (a "05/06/2026" cannot be told from the 5th of June or the 6th of May, so it is not guessed), the time of day is optional,
// and what cannot be a real entry date is ignored (undefined: the importer then uses the moment of the import): a date before
// Magic existed, and one in the future, which is clamped to `now` instead (a clock that is a little behind is not an error).
const EARLIEST_DATE_ADDED = new Date(1993, 0, 1).getTime();
const ISO_DATE_PATTERN =
	/^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d):?[0-5]\d)?)?$/;
export function parseDateAddedValue(raw: string | undefined, now: number): number | undefined {
	const v = (raw ?? "").trim();
	if (!ISO_DATE_PATTERN.test(v)) return undefined;
	// A day without a time is that day here: Date.parse alone takes it for midnight UTC, the evening before in the Americas.
	const t = Date.parse(v.length === 10 ? `${v}T00:00:00` : v.replace(" ", "T"));
	if (Number.isNaN(t) || t < EARLIEST_DATE_ADDED) return undefined;
	return Math.min(t, now);
}

// Which printing a line of an imported file takes among Scryfall's answers, newest first: the newest one a person can
// HOLD. A set shown before it is out, or a printing that exists online only, is passed over (it has no price; on
// 2026-12-13 "20 Forest" took a set of April 2027). Among those, the card of the very name written comes first: a
// reversible printing ("Island // Island") also answers to "Island". When nothing can be held yet (a card of a set to
// come, asked by its set), Scryfall's answer is taken as before. `today` is this device's day, "2026-12-13".
export function pickImportedPrinting<C extends { name: string; released_at?: string; digital?: boolean }>(
	cards: readonly C[],
	name: string,
	today: string
): C | undefined {
	const wanted = name.toLowerCase();
	const named = (c: C) => c.name.toLowerCase() === wanted;
	const held = (c: C) => !c.digital && !((c.released_at ?? "") > today);
	return cards.find((c) => named(c) && held(c)) ?? cards.find(held) ?? cards.find(named) ?? cards[0];
}

// The other direction, for the plugin's own CSV exports: this device's local time with no zone, as parseDateAddedValue
// reads it, so the day written in the file is the day the plugin shows. To the second. "" for a row with no usable date
// (toISOString would throw on one and fail the whole export).
export function formatDateAddedValue(timestamp: number | undefined): string {
	const d = new Date(timestamp || NaN);
	if (Number.isNaN(d.getTime())) return "";
	const two = (n: number) => String(n).padStart(2, "0");
	return (
		`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` +
		`T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
	);
}

// Limited Edition Alpha (1993) had visibly more rounded corners than the
// rest of the Magic printings — reproduced via a dedicated CSS class
// wherever a card image is displayed.
export function isAlphaSet(setCode: string): boolean {
	return setCode.toLowerCase() === "lea";
}

// The address to SHOW for a card's saved artwork ("" when it has none). The saved one may be of a format Scryfall retired
// (core/scryfall-images.ts): `artCropUrl` is never put on screen or fetched without going through here
// (__tests__/saved-artwork-address.test.ts).
export function artworkUrl(card: { artCropUrl?: string }): string {
	return currentPictureUrl(card.artCropUrl ?? "");
}

// What makes two copies show the same picture: its address without the version stamp at the end, whatever format it was
// saved in. "" for a card with no picture.
export function pictureKey(card: { artCropUrl?: string; imageUrl?: string }): string {
	return (artworkUrl(card) || card.imageUrl || "").split("?")[0];
}

// True when the card carries the artwork ALONE: `artCropUrl` is filled and is not the
// whole-card scan (data from before `migrateArtCropUrls` copies `imageUrl` into it, and a
// printing Scryfall has no art crop for falls back to the scan). The phone detail window
// only switches to its artwork header when this holds; otherwise it keeps the classic
// full-card layout rather than cropping a scan blindly.
export function hasDistinctArtCrop(card: { artCropUrl?: string; imageUrl?: string }): boolean {
	return !!card.artCropUrl && card.artCropUrl !== card.imageUrl;
}

export const CARD_COPYRIGHT_LINE = "™ & © Wizards of the Coast";

// "" when the artist is unknown (a card saved before the artist was stored and not enriched yet): the copyright line alone is shown.
export function formatArtistCredit(artist: string | undefined): string {
	const name = (artist ?? "").trim();
	return name ? `Illustrated by ${name}` : "";
}

// The same rule where an artwork stands for a list, a deck or an alert (ui/cover-credit.ts): the name alone on the
// picture, after a brush icon, and one copyright line for all the pictures of the screen.
export function formatCoverCredit(artist: string | undefined): string {
	return (artist ?? "").trim();
}

export const COVER_COPYRIGHT_LINE = `Card art ${CARD_COPYRIGHT_LINE}`;

// A Scryfall id is a UUID. One other value among the 75 of a request makes Scryfall refuse them all, so nothing else is
// ever sent, and an imported cell holding something else ("N/A", another app's row number) is no id: the card is then
// looked up by its name.
const SCRYFALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isScryfallId(value: string): boolean {
	return SCRYFALL_ID.test(value);
}
export function parseScryfallIdValue(raw: string | undefined): string {
	const v = (raw ?? "").trim();
	// Lower case, as Scryfall writes it: what it answers is matched against this.
	return isScryfallId(v) ? v.toLowerCase() : "";
}
