import { CollectionCard, WantlistCard, Finish, GradingCompany, CopyMark } from "./card-model";
import { GroupByOption, SortByOption, CardViewMode, primaryType } from "./card-sorting";
import { detectDeckCardFunction } from "./deck-function";
import type { PriceCurrency } from "./price";
import type { ValuePoint } from "./value-history";
import type { StoredPriceAlert } from "./price-alerts";
import type { CardImageMode, CardNameMode } from "./printed-name";
import type { CardbaseMoverPeriod, CardbaseVendor } from "../api/cardbase";

// Pictogram displayed to the left of a list's name (ListSettingsModal,
// "Icon") — either a mana symbol (value = a letter W/U/B/R/G/C, see
// MTGCollectionPlugin.getManaSymbolSvg), or the symbol of a specific set
// (value = its code, see MTGCollectionPlugin.getSetIconSvg). Only one at a
// time: no array of multiple colors for this first version, deliberately
// proportioned to what was asked for.
export interface ListIcon {
	kind: "mana" | "set";
	value: string;
}

// The set a list is about (see core/set-link.ts). The name is kept with the code so that it can be shown without
// Scryfall's set list, which may not be loaded (offline, or its cache expired).
export interface LinkedSet {
	code: string;
	name: string;
	// The list counts every card of the set (extended art, showcase…) and not its base set alone. Absent = the base set.
	includeVariants?: boolean;
}

export interface CollectionList {
	id: string;
	name: string;
	dateCreated?: number;
	// System list "Inbox" (see MTGCollectionPlugin.ensureInboxList) — exactly
	// one, guaranteed present after any settings load (normal load AND backup
	// restore, see runSettingsMigrations). Pinned at the top of the "My
	// Collection" grid (renderListGrid), default destination of the "+ Add
	// cards" flow from "All Cards" (see
	// AddCardsModalOptions.listGallery.defaultListId), and protected against
	// renaming/deletion (see
	// ListSettingsModal/MTGCollectionPlugin.deleteList/renameList/bulkDeleteLists/mergeLists)
	// — no other list must ever carry this flag (healInboxes removes the extra one a sync
	// merge can bring in, see there).
	isInbox?: boolean;
	// Cover image chosen manually (ListSettingsModal, "Cover image") — the
	// id of a CollectionCard of THIS list. Absent by default (automatic choice,
	// see pickCover/groupByList in price.ts, core/). Once the targeted card has
	// been deleted/moved, another one showing coverPicture stands in; with none,
	// the choice is silently ignored — see findCoverCard/resolveCover.
	coverCardId?: string;
	// The picture of that card (`pictureKey`, card-model.ts), kept so that another copy showing it can stand in once the
	// chosen one is removed or moved. Written with coverCardId; absent on a cover chosen before it existed.
	coverPicture?: string;
	// See ListIcon above. Absent by default (no pictogram).
	listIcon?: ListIcon;
	// The set this list collects, chosen when it is created or in its settings. Absent by default. It limits nothing:
	// cards of other sets can be in the list. "Add cards" opened from the list starts on this set. Never on Inbox.
	linkedSet?: LinkedSet;
}

export interface Wantlist {
	id: string;
	name: string;
	dateCreated?: number;
	// System wantlist "Inbox" (see ensureInboxWantlistIn / INBOX_WANTLIST_ID) — the
	// mirror of CollectionList.isInbox, same behavior: exactly one, always present
	// after any settings load, pinned in the "My Wantlists" gallery next to "All
	// wanted", default destination of the gallery-level "Add cards" flow, and
	// protected against renaming/deletion/merging (renameWantlist/deleteWantlist/
	// bulkDeleteWantlists/mergeWantlists). No other wantlist must carry this flag.
	isInbox?: boolean;
	// Same field/same reasoning as CollectionList.coverCardId above, on the
	// wantlist side (WantlistSettingsModal, "Cover image") — the id of
	// a WantlistCard of THIS wantlist. See resolveCover/groupByWantlist
	// (price.ts).
	coverCardId?: string;
	// Same as CollectionList.coverPicture above.
	coverPicture?: string;
	// See ListIcon above. Same field/same reasoning as
	// CollectionList.listIcon, on the wantlist side (WantlistSettingsModal,
	// "Icon").
	listIcon?: ListIcon;
}

export type DeckCardCategory = "mainboard" | "sideboard" | "maybeboard";

// "auto" = whatever Obsidian is set to (the plugin's behaviour until the setting existed); the two others force the plugin's views and windows.
export type ColorSchemeSetting = "auto" | "light" | "dark";
// A ready-made set of colours for the plugin's views and windows, on top of the scheme ("default" = none: Obsidian's own palette). The list of themes is
// COLOR_THEMES in src/ui/color-scheme.ts; the CSS of each one is a block of styles.css.
export type ColorThemeSetting = "default" | "grimoire" | "midnight" | "emerald" | "crimson" | "graphite" | "amethyst";

export interface DeckCard {
	scryfallId: string;
	name: string;
	setCode: string;
	setName: string;
	collectorNumber: string;
	imageUrl: string;
	artCropUrl: string;
	manaCost: string;
	manaValue: number;
	typeLine: string;
	rarity: string;
	artist: string;
	colors: string[];
	keywords: string[];
	count: number;
	dateAdded: number;
	dateModified: number;
	// Absent on entries created before this feature: treated as "owned"
	// everywhere this field is read (see isDeckCardOwned), so as to change
	// nothing visually for existing decks.
	owned?: boolean;
	// See the comment on CollectionCard (types.ts) for the full reasoning — same
	// fields, same reason for being optional (immutable data added after the fact,
	// caught up once by MTGCollectionPlugin.backfillBorderData).
	borderColor?: string;
	frame?: string;
	frameEffects?: string[];
	// Same reasoning, caught up by backfillOracleTextData() (see
	// CollectionCard.oracleText, types.ts).
	oracleText?: string;
	// Absent = "mainboard" (see getDeckCardCategory) — by far the most common
	// case (any entry created before this feature, and any entry added by a
	// path other than decklist import, see the comment on DeckCardCategory),
	// no point persisting it for nothing on thousands of existing entries.
	category?: DeckCardCategory;
	// "Function" (2026-09-02, see "Group by Function"/Stacks view, view.ts) —
	// manual correction of an erroneous/missing automatic detection
	// (detectDeckCardFunction, core/deck-function.ts), not a
	// free-form/multi-tag system (scoping explicitly confirmed): a single
	// value, which always wins over automatic detection when present. Absent =
	// "let automatic detection decide" (by far the most common case), not "no
	// function". Since 2026-09-07, also carries "Commander" (see
	// isDeckCommander above) — a purely manual designation, never an
	// auto-detected fallback, unlike any other possible value here.
	deckFunctionOverride?: string;
	// Harmonization of the My Decks detail panel with My Collection (2026-08-25,
	// explicitly requested) — same 4 "physical state" fields as CollectionCard
	// (see its own comment, types.ts), BUT optional here for the same reason as
	// owned?/borderColor?/etc. above: an already mature data model with thousands
	// of existing entries, not because the value can legitimately be missing once
	// chosen. Absent = "Regular"/none (see
	// getDeckCardFinish/getDeckCardCondition/getDeckCardLanguage) — the same
	// fallback that My Collection (and, since, My Wantlists) themselves have once
	// their own Finish/Language/Condition selector was removed from the "Add
	// cards" flow (add-cards-modal.ts): a new deck card (search, CSV/decklist
	// import) takes this fallback by default, to be refined afterwards from
	// DeckCardDetailModal like any other card.
	// addCollectionCardToDeck/addWantlistCardToDeck (plugin.ts), on the other
	// hand, carry over the source card's actual value when it has one — copying
	// an already-tracked copy to a deck must not make it lose its own
	// finish/condition/language.
	finish?: Finish;
	language?: string;
	condition?: string;
	gradingCompany?: GradingCompany;
	gradingGrade?: number;
	gradingLabel?: string;
	customPrice?: string;
	// Cached Scryfall price (2026-09-02) — same 6 fields as
	// CollectionCard/WantlistCard (see their own comment, types.ts), same two
	// reasons for being optional here: (1) already mature data model, caught
	// up once for existing decks by
	// MTGCollectionPlugin.backfillDeckCardPrices(); (2) UNLIKE
	// borderColor/frame/oracleText above (immutable, a single catch-up is
	// enough forever), a price goes stale — these 6 fields are therefore also
	// kept up to date continuously by MTGCollectionPlugin.refreshAllPrices(),
	// which now includes decks just like the collection/wantlist. `undefined`
	// = "never caught up yet" (see toDeckPricedCard, core/price.ts, for the ""
	// fallback used at display time); once caught up, an empty string is a
	// definitive result (Scryfall simply has no known price for this
	// printing), not a failure. Populated directly at creation by the same
	// sites as borderColor/frame/frameEffects/oracleText (addCardToDeck,
	// importDecklistToDeck, importDeckCsv, changeDeckCardPrinting);
	// addCollectionCardToDeck/addWantlistCardToDeck carry over the price
	// already known for the source card (see DeckSourceCard below) rather than
	// reinventing it.
	priceUsd?: string;
	priceUsdFoil?: string;
	priceEur?: string;
	priceEurFoil?: string;
	priceUsdEtched?: string;
	priceEurEtched?: string;
}

export function isDeckCardOwned(card: DeckCard): boolean {
	return card.owned !== false;
}

export function getDeckCardCategory(card: DeckCard): DeckCardCategory {
	return card.category ?? "mainboard";
}

// "Board" tabs displayed above a deck's card list (renderDeckBoardTabs,
// view.ts) — replaces the old "Category" grouping (removed from
// DECK_GROUP_BY_OPTIONS, card-sorting.ts, on explicit request). Simple alias
// of DeckCardCategory (same 3 values) rather than a duplicated type of its
// own — the two coincide exactly since Commander became a Function rather
// than a 4th category (see DeckCardCategory above); kept as a distinct alias
// (not just "DeckCardCategory" everywhere) for semantic clarity at each use
// site: "which tab" (UI) vs "this card's actual board" (data).
export type DeckBoardTab = DeckCardCategory;

export const DECK_BOARD_TABS: { value: DeckBoardTab; label: string }[] = [
	{ value: "mainboard", label: "Mainboard" },
	{ value: "sideboard", label: "Sideboard" },
	{ value: "maybeboard", label: "Maybeboard" },
];

// A tab corresponds to exactly one category — no more merging to do here
// since Commander is no longer a DeckCardCategory value at all (see its own
// comment): a Commander card is already, by construction, categorized
// "mainboard" like any other card of the main deck.
export function deckBoardTabMatches(card: DeckCard, tab: DeckBoardTab): boolean {
	return getDeckCardCategory(card) === tab;
}

// Resolved "Function" of a deck card (Ramp/Removal/Draw/etc., see "Group
// by Function"/Stacks view) — the manual correction (deckFunctionOverride)
// always wins, otherwise automatic detection (detectDeckCardFunction,
// core/deck-function.ts), otherwise the card type itself (primaryType,
// card-sorting.ts) as the last fallback, so that a card always shows a
// value rather than nothing. card-sorting.ts's
// groupLabelFor/groupSortValue reimplement this same chain inline rather
// than calling this function (they operate on a generic SortableCard, not
// a specific DeckCard) — this small duplication stays in the spirit of the
// other small "fallback getters" already established in this file
// (getDeckCardFinish/etc.).
export function getDeckCardFunction(card: DeckCard): string {
	return card.deckFunctionOverride || detectDeckCardFunction(card) || primaryType(card.typeLine);
}

export function isDeckCommander(card: DeckCard): boolean {
	return getDeckCardFunction(card) === "Commander";
}

// See the comment on DeckCard.finish/language/condition above for the full
// reasoning — same "Regular"/none fallback that CollectionCard had by default
// before the Finish/Language/Condition trio was removed from the "Add cards"
// flow (add-cards-modal.ts).
export function getDeckCardFinish(card: DeckCard): Finish {
	return card.finish ?? "regular";
}

export function getDeckCardCondition(card: DeckCard): string {
	return card.condition ?? "";
}

export function getDeckCardLanguage(card: DeckCard): string {
	return card.language ?? "";
}

// Subset of fields needed to add a card to a deck: both CollectionCard (My
// Collection) and WantlistCard (My Wantlists) satisfy it, no need to
// duplicate addCollectionCardToDeck/addWantlistCardToDeck for each source
// card shape.
export interface DeckSourceCard extends CopyMark {
	scryfallId: string;
	name: string;
	setCode: string;
	setName: string;
	collectorNumber: string;
	imageUrl: string;
	artCropUrl: string;
	manaCost: string;
	manaValue: number;
	typeLine: string;
	rarity: string;
	artist: string;
	colors: string[];
	keywords: string[];
	// How many copies the source row holds: every one of them goes into the deck (a list's "Copy/Move to a deck"
	// used to add 1 whatever the row held, so a 128-card list became 90 cards).
	count: number;
	borderColor?: string;
	frame?: string;
	frameEffects?: string[];
	oracleText?: string;
	// See DeckCard.finish/language/condition above — carried over as is onto
	// the new deck row by addCollectionCardToDeck/addWantlistCardToDeck when
	// the source card has them (CollectionCard has all three, WantlistCard
	// only has finish): unlike borderColor/frame/oracleText, which are
	// intrinsic facts of the printing, these are attributes of the physical
	// COPY being copied — losing them along the way would be a real
	// regression, not a simplification.
	finish?: Finish;
	condition?: string;
	language?: string;
	// See DeckCard.priceUsd/etc. above — carried over as is rather than caught
	// up later by backfillDeckCardPrices(): CollectionCard/WantlistCard
	// already have this price cached synchronously (unlike a freshly resolved
	// ScryfallCard), copying the copy should not leave the deck card with a
	// "not yet known" price when we already know it.
	priceUsd?: string;
	priceUsdFoil?: string;
	priceEur?: string;
	priceEurFoil?: string;
	priceUsdEtched?: string;
	priceEurEtched?: string;
}

export interface Deck {
	id: string;
	name: string;
	cards: DeckCard[];
	dateCreated?: number;
	// LEGALITY_SEARCH_FORMATS key (card-search.ts, e.g. "commander") rather
	// than a union type here — data-model.ts imports nothing from
	// card-search.ts, to avoid any risk of circular dependency between these
	// two core/ files; view.ts/plugin.ts resolve the displayed label by
	// looking this key up in LEGALITY_SEARCH_FORMATS. Absent = no format
	// chosen (decks created before this feature, or created without a selected
	// format) — enables neither the format display nor the per-card legality
	// badge (see deckLegalityBadge, card-search.ts).
	format?: string;
	// "Cover image"/"Icon" (DeckSettingsModal, harmonized with
	// ListSettingsModal — see CollectionList.coverCardId/listIcon above for
	// the full reasoning, transposed as is). coverCardId identifies a DeckCard
	// by scryfallId rather than by id: DeckCard has no id field of its own
	// (see above), unlike CollectionCard. No coverPicture here: the id names a
	// printing, which changeDeckCardPrinting follows.
	coverCardId?: string;
	deckIcon?: ListIcon;
	// The bracket (1 to 5) its owner says a Commander deck is, set in DeckSettingsModal. Absent = "Automatic": the tile and
	// header show the lowest bracket the cards allow (core/bracket.ts). Read only through readDeclaredBracket, which
	// refuses anything else: the value may come from another device, or from a newer version.
	declaredBracket?: number;
}

// Search filter saved from "Add cards" ("Save filter" button, see
// add-cards-modal.ts) — a snapshot of the chip bar at the moment of saving:
// `tokens` are the raw tokens of chipTokens (already compatible as is with
// buildScryfallQueryFromChips/cardMatchesTokens, no transformation needed to
// re-apply them), `sortOverride` the active Scryfall sort if any (see
// AddCardsModal.sortOverride). Persisted as an ordinary setting (see
// saveSettings) — unlike plugin.ts's Scryfall caches, a combination of
// filters never becomes "stale", so no TTL here.
export interface SavedSearchFilter {
	id: string;
	label: string;
	tokens: string[];
	sortOverride: { order: string; dir: "asc" | "desc" } | null;
}

// Numeric summary of the content of a backup file (see
// MTGCollectionPlugin.exportBackup/parseBackupFile/restoreBackup) —
// deliberately a light subset (counters + the export date), not the data
// itself, displayed by RestoreBackupConfirmModal before confirming a
// restore (destructive: replaces the whole current
// collection/decks/wantlists).
export interface BackupSummary {
	cards: number;
	lists: number;
	decks: number;
	wantlistItems: number;
	wantlists: number;
	exportedAt: number | null;
}

export interface MTGCollectionSettings {
	collection: CollectionCard[];
	lists: CollectionList[];
	decks: Deck[];
	wantlist: WantlistCard[];
	wantlists: Wantlist[];
	customIconSvg: string;
	customIconColor: string;
	navCollapsed: boolean;
	hideObsidianMobileBars: boolean;
	// Adding a card from a photo (src/recognition/, src/recognition/ui/card-scan.ts) — beta, ON by default (2026-11-18). Per device (DEVICE_LOCAL_KEYS): the
	// engine runs on the device that takes the photo and holds ~80 MB while it works, so turning it on for the phone must not turn it on elsewhere.
	cardRecognitionEnabled: boolean;
	// The look of the plugin's own views and windows on THIS device (DEVICE_LOCAL_KEYS): Obsidian's, or Light / Dark forced. src/ui/color-scheme.ts.
	colorScheme: ColorSchemeSetting;
	// The named colour theme of those views and windows on THIS device (DEVICE_LOCAL_KEYS). src/ui/color-scheme.ts.
	colorTheme: ColorThemeSetting;
	accentColor: string;
	suggestionCountThreshold: number;
	priceRefreshIntervalHours: number;
	// The latest price refresh made by ANY device (synchronised, the newest wins). Nothing decides when to refresh from it:
	// a device never receives the prices that go with it. Read to date the first point of the value history, and by versions
	// from before `lastDevicePriceRefresh`.
	lastPriceRefresh: number;
	// When THIS device last refreshed its own prices (DEVICE_LOCAL_KEYS): what the automatic refresh, the cooldown of
	// "Refresh prices now" and the date shown in the settings go by. 0 = never.
	lastDevicePriceRefresh: number;
	priceCurrency: PriceCurrency;
	// Which name a copy in another language shows in the lists, rows and detail title: "english" (the default;
	// exports always write the English name) or the name printed on the copy (core/printed-name.ts).
	cardNameMode: CardNameMode;
	// Same for the picture of a copy in another language: the English print's (default) or the one printed in its language
	// when Scryfall has a real scan of it (core/printed-name.ts, printedImageFromBody).
	cardImageMode: CardImageMode;
	cardbaseApiKey: string;
	// Automatic backups (2026-09-02, see
	// MTGCollectionPlugin.maybeAutoBackup/runAutoBackup) — same
	// interval/timestamp scheme as priceRefreshIntervalHours/lastPriceRefresh
	// just above (0 = disabled, otherwise a number of hours). autoBackupFolder
	// is a folder path INSIDE the vault itself (not the plugin's private
	// folder — see runAutoBackup): these files must stay
	// visible/movable/syncable like any other vault file. autoBackupKeepCount
	// bounds how many automatic backups are kept before the oldest ones are
	// moved to the trash (never files that don't carry the "auto-" prefix, see
	// AUTO_BACKUP_FILE_PREFIX — a manual backup dropped in the same folder is
	// never affected).
	autoBackupIntervalHours: number;
	// The latest automatic backup made by ANY device (synchronised, the newest wins). Nothing decides when to back up
	// from it: the file it speaks of may never reach this vault. Read by versions from before `lastDeviceAutoBackup`.
	lastAutoBackup: number;
	// When THIS device last wrote an automatic backup (DEVICE_LOCAL_KEYS), next to what its backup folder holds
	// (lastBackupHere, plugin/backup.ts). 0 = never.
	lastDeviceAutoBackup: number;
	autoBackupFolder: string;
	autoBackupKeepCount: number;
	listGridSortBy: "name" | "dateCreated" | "cardCount" | "price";
	listGridSortReverse: boolean;
	deckGridSortBy: "name" | "dateCreated" | "cardCount";
	deckGridSortReverse: boolean;
	wantlistGridSortBy: "name" | "dateCreated" | "cardCount" | "price";
	wantlistGridSortReverse: boolean;
	collectionGroupBy: GroupByOption;
	collectionSortBy: SortByOption;
	collectionSortReverse: boolean;
	collectionGroupReverse: boolean;
	collectionViewMode: CardViewMode;
	deckGroupBy: GroupByOption;
	deckSortBy: SortByOption;
	deckSortReverse: boolean;
	deckGroupReverse: boolean;
	deckViewMode: CardViewMode;
	// Active "board" tab (see DeckBoardTab above) — global like
	// deckGroupBy/deckViewMode, not specific to a given deck: same convention
	// as the rest of My Decks' display state.
	deckActiveBoard: DeckBoardTab;
	wantlistGroupBy: GroupByOption;
	wantlistSortBy: SortByOption;
	wantlistSortReverse: boolean;
	wantlistGroupReverse: boolean;
	wantlistViewMode: CardViewMode;
	// The "missing cards" window of a list linked to a set (core/set-missing.ts says which options it offers).
	missingGroupBy: GroupByOption;
	missingSortBy: SortByOption;
	missingSortReverse: boolean;
	missingGroupReverse: boolean;
	savedSearchFilters: SavedSearchFilter[];
	// Home's "Market Trends" block (2026-09-23): chosen period and vendor,
	// remembered from one session to the next — before, everything restarted
	// at "24h / all vendors" on every Home re-render (see
	// renderHomeMarketTrends). homeMoversVendor is "" for "all vendors": an
	// `undefined` would not survive the JSON serialization of data.json. An
	// older data.json doesn't have these fields: loadSettings/restoreBackup
	// fill them in via DEFAULT_SETTINGS, and the rendering ignores in any case
	// a value that is no longer a known period/vendor (hand-edited file, or a
	// vendor removed in a future version).
	homeMoversPeriod: CardbaseMoverPeriod;
	homeMoversVendor: CardbaseVendor | "";
	// Deletions to propagate between devices (see core/settings-merge.ts):
	// collection → entity key → deletion date. Absent as long as nothing has
	// been deleted; deliberately NOT in DEFAULT_SETTINGS (an object shared by
	// reference among all instances would be mutated by mistake).
	syncTombstones?: Record<string, Record<string, number>>;
	// What the collection was worth on each day prices were refreshed (core/value-history.ts), synchronised between devices
	// like the cards (settings-merge.ts, COLLECTIONS.valueHistory). Like syncTombstones, NOT in DEFAULT_SETTINGS: an array
	// shared by reference among all instances would be mutated by mistake; it is created by the first point recorded
	// (plugin/value-history.ts) and every reader goes through `readValuePoints`, which accepts anything.
	valueHistory?: ValuePoint[];
	// The target prices the person set on cards and on the totals of lists (core/price-alerts.ts), synchronised like the cards
	// (settings-merge.ts, COLLECTIONS.priceAlerts). NOT in DEFAULT_SETTINGS either, for the same reason; read through
	// `readPriceAlerts`, and NEVER `delete` it to clear it, leave `[]` (a missing collection invents no deletion).
	priceAlerts?: StoredPriceAlert[];
	// Optional synchronization through a private GitHub repository
	// (src/plugin/github-sync.ts), in addition to Syncthing. Specific to each device
	// (core/device-settings.ts): the access token, for its part, is NEVER in these settings
	// (Obsidian's secret storage).
	githubSyncEnabled: boolean;
	githubRepo: string; // "owner/name"
	githubBranch: string;
	githubPath: string; // folder of the repository that contains data.json
	// API address, empty = api.github.com. Not in the interface: serves GitHub Enterprise and tests
	// against a fake server (tools/android/mock-github.mjs).
	githubApiBase: string;
	// Vault folder that contains the data file ("" = the plugin's folder, original behavior).
	// Specific to the device: it has to be known BEFORE the data can be read (see settings-sync.ts,
	// readSettingsFromDisk), and it must be the same on all the devices the user syncs with each
	// other.
	dataFolder: string;
}

export const DEFAULT_SETTINGS: MTGCollectionSettings = {
	collection: [],
	lists: [],
	decks: [],
	wantlist: [],
	wantlists: [],
	customIconSvg: "",
	customIconColor: "",
	navCollapsed: false,
	hideObsidianMobileBars: true,
	cardRecognitionEnabled: true,
	colorScheme: "auto",
	colorTheme: "default",
	accentColor: "",
	suggestionCountThreshold: 5000,
	priceRefreshIntervalHours: 24,
	lastPriceRefresh: 0,
	lastDevicePriceRefresh: 0,
	priceCurrency: "usd",
	cardNameMode: "english",
	cardImageMode: "english",
	cardbaseApiKey: "",
	autoBackupIntervalHours: 168,
	lastAutoBackup: 0,
	lastDeviceAutoBackup: 0,
	autoBackupFolder: "MTG Backups",
	autoBackupKeepCount: 7,
	listGridSortBy: "name",
	listGridSortReverse: false,
	deckGridSortBy: "name",
	deckGridSortReverse: false,
	wantlistGridSortBy: "name",
	wantlistGridSortReverse: false,
	collectionGroupBy: "none",
	collectionSortBy: "name",
	collectionSortReverse: false,
	collectionGroupReverse: false,
	collectionViewMode: "list",
	deckGroupBy: "none",
	deckSortBy: "name",
	deckSortReverse: false,
	deckGroupReverse: false,
	deckViewMode: "list",
	deckActiveBoard: "mainboard",
	wantlistGroupBy: "none",
	wantlistSortBy: "name",
	wantlistSortReverse: false,
	wantlistGroupReverse: false,
	wantlistViewMode: "list",
	missingGroupBy: "none",
	missingSortBy: "collectorNumber",
	missingSortReverse: false,
	missingGroupReverse: false,
	savedSearchFilters: [],
	homeMoversPeriod: "1d",
	homeMoversVendor: "",
	githubSyncEnabled: false,
	githubRepo: "",
	githubBranch: "main",
	githubPath: "mtg-collection",
	githubApiBase: "",
	dataFolder: "",
};

export function genId(): string {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export const VIEW_TYPE_MTG_COLLECTION = "mtg-collection-view";
export const ALL_CARDS_ID = "__all_cards__";
export const ALL_WANTED_ID = "__all_wanted__";

// Fixed id of the wantlist Inbox — NOT genId(), unlike the collection's Inbox.
// Every device creates its Inbox on its own at startup (ensureInboxWantlistIn runs
// before the first sync), so with a random id two synced devices would each invent
// one and the merge, which never deduces a deletion from an absence, would keep
// both: two "Inbox" wantlists, one of them unprotected. With the same id on every
// device the merge sees ONE entity. File-name safe on purpose (shard
// `wantlist-<id>.json.gz`, see github-shards.ts).
export const INBOX_WANTLIST_ID = "inbox";

// Guarantees that exactly one wantlist carries `isInbox` (called by
// MTGCollectionPlugin.ensureInboxWantlist, hence at every load and after a backup
// restore, whose file may predate the Inbox). Returns whether it created it.
// unshift: purely cosmetic, the raw array's head; the real pinning is the gallery's.
export function ensureInboxWantlistIn(wantlists: Wantlist[], now = Date.now()): boolean {
	if (wantlists.some((w) => w.isInbox)) return false;
	// Never two entities with the same id: a wantlist already holding the id (an
	// Inbox whose flag a hand edit dropped) is flagged instead of duplicated.
	const sameId = wantlists.find((w) => w.id === INBOX_WANTLIST_ID);
	if (sameId) {
		sameId.isInbox = true;
		return true;
	}
	wantlists.unshift({ id: INBOX_WANTLIST_ID, name: "Inbox", dateCreated: now, isInbox: true });
	return true;
}

export interface InboxHealResult {
	/** Ids of the extra Inbox lists that were removed. */
	dropped: string[];
	/** Number of cards that were given a new `listId`. */
	moved: number;
}

// The collection's Inbox has a RANDOM id (ensureInboxList, genId), unlike the wantlist's, so two devices that
// each created theirs before their first sync end up with two flagged lists once the merge has brought them
// together (it never deduces a deletion from an absence): the second one shows as an ordinary, unprotected list
// named "Inbox". The id of existing data cannot be changed, hence this heal step, run after every merge and at
// every load:
//  - keeps ONE Inbox: the oldest `dateCreated` (a list with none predates that field, so it is the oldest), ties
//    by id — the choice only depends on the data, so every device picks the same one and they never fight over it;
//  - gives the cards of the others to it (`dateModified` moves forward so the move beats the stale copy another
//    device may still hold) and drops the extra lists;
//  - also adopts a card whose list no longer exists AND has a deletion record (`syncTombstones.lists`): the
//    tombstone of a dropped Inbox reaches a device that has added cards to it meanwhile (a device not yet
//    updated, or one that never synced), the merge then removes the list but not those cards, which would
//    be left pointing at nothing. A list that was never deleted is not concerned (nothing is "adopted" from
//    data that was already inconsistent before).
// Does nothing when there is no Inbox (ensureInboxList creates it) or a single one with no orphan.
// Idempotent. Mutates `lists`/`collection` in place; the caller records the tombstones of `dropped`.
export function healInboxes(
	settings: Pick<MTGCollectionSettings, "lists" | "collection" | "syncTombstones">,
	now = Date.now()
): InboxHealResult {
	const { lists, collection } = settings;
	const result: InboxHealResult = { dropped: [], moved: 0 };
	const inboxes = lists.filter((l) => l.isInbox);
	if (inboxes.length === 0) return result;

	const keeper = inboxes.reduce((best, l) => {
		const a = l.dateCreated ?? 0;
		const b = best.dateCreated ?? 0;
		return a < b || (a === b && l.id < best.id) ? l : best;
	});
	const extra = new Set<string>();
	for (const l of inboxes) {
		if (l === keeper) continue;
		lists.splice(lists.indexOf(l), 1);
		// Two flagged lists sharing one id (a hand edit): the survivor still carries it, so it is neither
		// reported as dropped (its tombstone would delete the keeper) nor a source of moved cards.
		if (l.id === keeper.id) continue;
		result.dropped.push(l.id);
		extra.add(l.id);
	}

	const existing = new Set(lists.map((l) => l.id));
	const deletedLists = settings.syncTombstones?.lists;
	for (const c of collection) {
		if (c.listId === keeper.id) continue;
		const ofDroppedInbox = extra.has(c.listId);
		const orphanOfDeletedList = !existing.has(c.listId) && deletedLists?.[c.listId] !== undefined;
		if (!ofDroppedInbox && !orphanOfDeletedList) continue;
		c.listId = keeper.id;
		c.dateModified = Math.max(now, (c.dateModified || 0) + 1);
		result.moved++;
	}
	return result;
}
