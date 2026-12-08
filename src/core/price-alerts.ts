import { FINISH_OPTIONS, type Finish } from "./card-model";
import { cardValue, formatMoney, getCardPriceNumber, type PriceCurrency, type PricedCard } from "./price";

/* -------------------------------------------------------------------------- */
/* Price alerts (2026-12-03): a target price on a card, set once; the person is told when the price gets there.

    One alert per PRINTING and FINISH, not per row: three copies of a card spread over three lists share one, and moving or
    copying a card changes nothing. Two directions: "above" for a card of My Collection (it rose to the price one would
    sell at), "below" for a wanted card (it dropped to the price one would pay).

    An alert is only looked at while a card of its section holds that printing and finish; otherwise it sleeps (a card
    sold, say). It is never deleted for that: an absence is not a deletion in this plugin (a card can be missing for a
    moment between two files of a sync). Two things the person DOES move or end it: changing the printing or finish of a
    card takes its alert along (movedPriceAlerts), and acquiring a wanted card ends the wanted card's alert.

    A target is told once, then again only after the price has moved back away from it (REARM_PERCENT) and returned.

    Synchronised like any other entity of `data.json` (settings-merge.ts, COLLECTIONS.priceAlerts). What a device has
    already announced is NOT synchronised: each device tells for itself, so a notice shown on a computer nobody was looking
    at does not silence the phone.

    A second kind of entry sets a target on the TOTAL of one list ("above": worth that much) or of one wantlist ("below":
    costs that little). Same storage, same synchronisation, same re-arm. One thing differs: a total also moves when cards
    are added or removed, so a list is told only when PRICES take it to the target (listTotalMove, crossedByPrices).

    Bound: one entry (about 170 bytes) per target typed by hand; clearing the field removes it.

    Pure and free of Obsidian: the plugin half is plugin/price-alerts.ts. */
/* -------------------------------------------------------------------------- */

export type PriceAlertDirection = "above" | "below";

export interface PriceAlert {
	/** `priceAlertId(direction, scryfallId, finish)`: two devices that set the same one meet on ONE entity. */
	id: string;
	scryfallId: string;
	finish: Finish;
	direction: PriceAlertDirection;
	/** In `currency`, at most two decimals. */
	target: number;
	/** The display currency when the target was typed; it does not follow a later change of that setting. */
	currency: PriceCurrency;
	/** The newest write wins when two devices changed the same alert. */
	dateModified: number;
}

/** A target on the total of a list ("above") or of a wantlist ("below"), kept with the card alerts. */
export interface ListPriceAlert {
	/** `listAlertId(direction, listId)`. */
	id: string;
	listId: string;
	direction: PriceAlertDirection;
	target: number;
	currency: PriceCurrency;
	dateModified: number;
	// Never there: they tell the two kinds apart, and let code that reads one field of a stored entry stay typed.
	scryfallId?: undefined;
	finish?: undefined;
}

export type StoredPriceAlert = PriceAlert | ListPriceAlert;

/** What an alert needs from a card: its printing, and what its displayed price is made of. */
export type AlertCard = PricedCard & { scryfallId: string };

export type PriceAlertState = "reached" | "waiting" | "no-price";

export interface ReachedPriceAlert<R> {
	alert: PriceAlert;
	/** One row holding the printing, for its name, its picture and the window to open. */
	row: R;
	/** The price now, in the alert's currency. */
	price: number;
	/** Copies held in the section, over all its rows. */
	copies: number;
}

// Far above any card: only there so that a mistyped or corrupted number is not kept.
const MAX_TARGET = 10_000_000;

export function priceAlertId(direction: PriceAlertDirection, scryfallId: string, finish: Finish): string {
	return `${direction}:${scryfallId}:${finish}`;
}

export function listAlertId(direction: PriceAlertDirection, listId: string): string {
	return `list:${direction}:${listId}`;
}

function hasTarget(a: { direction?: unknown; target?: unknown; currency?: unknown }): boolean {
	return (
		(a.direction === "above" || a.direction === "below") &&
		typeof a.target === "number" &&
		a.target > 0 &&
		a.target < MAX_TARGET &&
		(a.currency === "usd" || a.currency === "eur")
	);
}

function isPriceAlert(value: unknown): value is PriceAlert {
	if (value === null || typeof value !== "object") return false;
	const a = value as Partial<PriceAlert>;
	return (
		hasTarget(a) &&
		typeof a.scryfallId === "string" &&
		FINISH_OPTIONS.some((f) => f.value === a.finish) &&
		a.id === priceAlertId(a.direction as PriceAlertDirection, a.scryfallId, a.finish as Finish)
	);
}

function isListAlert(value: unknown): value is ListPriceAlert {
	if (value === null || typeof value !== "object") return false;
	const a = value as Partial<ListPriceAlert>;
	return hasTarget(a) && typeof a.listId === "string" && a.id === listAlertId(a.direction as PriceAlertDirection, a.listId);
}

/** The well-formed CARD alerts of what is stored. The others are ignored, never removed: a newer version may have written them. */
export function readPriceAlerts(stored: unknown): PriceAlert[] {
	return Array.isArray(stored) ? stored.filter(isPriceAlert) : [];
}

/** The well-formed alerts on the total of a list or wantlist. */
export function readListAlerts(stored: unknown): ListPriceAlert[] {
	return Array.isArray(stored) ? stored.filter(isListAlert) : [];
}

/** The stored array with the entry `id` replaced, added, or removed (`alert` null). Every other entry stays as it is. */
export function withPriceAlert(stored: unknown, id: string, alert: StoredPriceAlert | null): StoredPriceAlert[] {
	const entries = (Array.isArray(stored) ? stored : []) as StoredPriceAlert[];
	const kept = entries.filter((e) => (e as Partial<StoredPriceAlert> | null)?.id !== id);
	if (alert) kept.push(alert);
	return kept;
}

/** What a row's alert hangs on. */
export interface WatchedPrinting {
	scryfallId: string;
	finish: Finish;
}

/**
 * What becomes of the alerts when rows of one section were given another printing or finish (`changes`: what each had, and
 * the row as it is now): an alert goes with its card, same target, when no row of `rows` (the section after the change)
 * holds the old one any more. It stays where it is when the new one already has an alert (never overwritten), or when the
 * card became a proxy, which is never valued.
 */
export function movedPriceAlerts<R extends WatchedPrinting>(
	stored: unknown,
	direction: PriceAlertDirection,
	changes: readonly { from: WatchedPrinting; row: R }[],
	rows: readonly WatchedPrinting[],
	now: number
): { from: string; alert: PriceAlert; row: R }[] {
	const alerts = new Map(readPriceAlerts(stored).map((a) => [a.id, a]));
	if (alerts.size === 0) return [];
	const idOf = (p: WatchedPrinting) => priceAlertId(direction, p.scryfallId, p.finish);
	const held = new Set(rows.map(idOf));
	const moves: { from: string; alert: PriceAlert; row: R }[] = [];
	for (const { from, row } of changes) {
		const oldId = idOf(from);
		const newId = idOf(row);
		const alert = alerts.get(oldId);
		if (!alert || row.finish === "proxy" || held.has(oldId) || alerts.has(newId)) continue;
		const moved: PriceAlert = { ...alert, id: newId, scryfallId: row.scryfallId, finish: row.finish, dateModified: now };
		alerts.delete(oldId);
		alerts.set(newId, moved);
		moves.push({ from: oldId, alert: moved, row });
	}
	return moves;
}

/**
 * What the person typed, as a price: "25", "25.5", "25,50", "€1,250.00", "1 250,50". Null when it is not a positive price.
 * A comma followed by exactly three digits separates thousands ("1,250"); any other lone comma is the decimal mark.
 */
export function parseTargetPrice(text: string): number | null {
	let s = text.replace(/[€$\s]/g, ""); // `\s` takes the non-breaking and thin spaces of other locales too
	const comma = s.lastIndexOf(",");
	const dot = s.lastIndexOf(".");
	if (comma >= 0 && dot >= 0) {
		// Both marks: the later one is the decimal mark.
		const decimal = comma > dot ? "," : ".";
		s = s.split(decimal === "," ? "." : ",").join("").replace(decimal, ".");
	} else if (comma >= 0) {
		s = /^[1-9]\d{0,2}(,\d{3})+$/.test(s) ? s.split(",").join("") : s.replace(",", ".");
	}
	if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
	const n = Math.round(Number(s) * 100) / 100;
	return n > 0 && n < MAX_TARGET ? n : null;
}

const cents = (n: number): number => Math.round(n * 100);

const isThere = (direction: PriceAlertDirection, value: number, target: number): boolean =>
	direction === "above" ? cents(value) >= cents(target) : cents(value) <= cents(target);

// Where an amount stands against a target. Nothing priced (0) is no amount: an empty wantlist has not "dropped" to it.
function stateOf(alert: { direction: PriceAlertDirection; target: number }, value: number): PriceAlertState {
	if (!(cents(value) > 0)) return "no-price";
	return isThere(alert.direction, value, alert.target) ? "reached" : "waiting";
}

/** Where a card stands against an alert, at its displayed price (finish applied) in the alert's currency. */
export function priceAlertState(alert: PriceAlert, card: PricedCard): PriceAlertState {
	return stateOf(alert, getCardPriceNumber(card, alert.currency));
}

/** The line under the field: what the field does, or where the card stands against the target typed in it. */
export function priceAlertNote(
	direction: PriceAlertDirection,
	alert: PriceAlert | undefined,
	card: PricedCard,
	refreshOff: boolean
): string {
	if (!alert) {
		// Nothing would ever be told by itself: said before the person counts on it.
		if (refreshOff) return "Automatic price refresh is off";
		return direction === "above" ? "Tells you when the price rises to it" : "Tells you when the price drops to it";
	}
	const state = priceAlertState(alert, card);
	if (state === "no-price") return "No price for this card yet";
	const now = formatMoney(getCardPriceNumber(card, alert.currency), alert.currency);
	if (state === "reached") return `Reached · now ${now}`;
	return refreshOff ? `Now ${now} · automatic refresh is off` : `Waiting · now ${now}`;
}

// The alerts whose printing and finish a card of their section holds, each with one row to read the price from.
function heldPriceAlerts<C extends AlertCard, W extends AlertCard>(
	alerts: readonly PriceAlert[],
	collection: readonly C[],
	wantlist: readonly W[]
): { alert: PriceAlert; row: C | W; copies: number }[] {
	if (alerts.length === 0) return [];
	const byId = new Map(alerts.map((a) => [a.id, a]));
	const held = new Map<string, { alert: PriceAlert; row: C | W; copies: number }>();
	const collect = (rows: readonly (C | W)[], direction: PriceAlertDirection) => {
		for (const row of rows) {
			const id = priceAlertId(direction, row.scryfallId, row.finish);
			const alert = byId.get(id);
			if (!alert) continue;
			const entry = held.get(id);
			if (!entry) held.set(id, { alert, row, copies: row.count });
			else {
				entry.copies += row.count;
				// A row that has no price yet (added offline) must not hide the price another one holds.
				if (!(getCardPriceNumber(entry.row, alert.currency) > 0)) entry.row = row;
			}
		}
	};
	collect(collection, "above");
	collect(wantlist, "below");
	return [...held.values()];
}

/** The alerts whose price is there now, for a printing still held in their section: collection ones first, dearest first. */
export function reachedPriceAlerts<C extends AlertCard, W extends AlertCard>(
	alerts: readonly PriceAlert[],
	collection: readonly C[],
	wantlist: readonly W[]
): ReachedPriceAlert<C | W>[] {
	const out: ReachedPriceAlert<C | W>[] = [];
	for (const { alert, row, copies } of heldPriceAlerts<C, W>(alerts, collection, wantlist)) {
		if (priceAlertState(alert, row) !== "reached") continue;
		out.push({ alert, row, copies, price: getCardPriceNumber(row, alert.currency) });
	}
	return out.sort(
		(a, b) =>
			(a.alert.direction === b.alert.direction ? 0 : a.alert.direction === "above" ? -1 : 1) ||
			b.price - a.price ||
			a.alert.id.localeCompare(b.alert.id)
	);
}

export interface PriceAlertOverview<R> {
	reached: ReachedPriceAlert<R>[];
	/** Held, not there: the nearest to its target first, cards without a price (`price` 0) last. */
	waiting: ReachedPriceAlert<R>[];
	/** No card of their section holds that printing and finish. */
	dormant: PriceAlert[];
}

/** Every alert, by where it stands. */
export function priceAlertOverview<C extends AlertCard, W extends AlertCard>(
	alerts: readonly PriceAlert[],
	collection: readonly C[],
	wantlist: readonly W[]
): PriceAlertOverview<C | W> {
	const held = heldPriceAlerts<C, W>(alerts, collection, wantlist);
	const heldIds = new Set(held.map((h) => h.alert.id));
	// How close a waiting price is to its target, 1 being there; -1 without a price.
	const closeness = ({ alert, price }: ReachedPriceAlert<C | W>): number => {
		if (!(price > 0)) return -1;
		return alert.direction === "above" ? price / alert.target : alert.target / price;
	};
	const waiting = held
		.filter(({ alert, row }) => priceAlertState(alert, row) !== "reached")
		.map(({ alert, row, copies }) => ({ alert, row, copies, price: getCardPriceNumber(row, alert.currency) }))
		.sort((a, b) => closeness(b) - closeness(a) || a.alert.id.localeCompare(b.alert.id));
	return {
		reached: reachedPriceAlerts<C, W>(alerts, collection, wantlist),
		waiting,
		dormant: alerts.filter((a) => !heldIds.has(a.id)).sort((a, b) => a.id.localeCompare(b.id)),
	};
}

/** What names a printing on screen, for an alert whose card is no longer held where the alert looks. */
export interface CardIdentity {
	name: string;
	setCode: string;
	collectorNumber: string;
	rarity: string;
	imageUrl: string;
}

/** The first row of `rowGroups` with that printing: a wanted card since acquired, a copy since moved to a deck... */
export function findCardIdentity(
	scryfallId: string,
	rowGroups: readonly (readonly (CardIdentity & { scryfallId: string })[])[]
): CardIdentity | undefined {
	for (const rows of rowGroups) {
		const row = rows.find((r) => r.scryfallId === scryfallId);
		if (row) {
			const { name, setCode, collectorNumber, rarity, imageUrl } = row;
			return { name, setCode, collectorNumber, rarity, imageUrl };
		}
	}
	return undefined;
}

// How far the price has to move back from a target, once told, before the same target may be told again. With no margin, a
// price that hovers around its target is told over and over (measured on four months of price history).
const REARM_PERCENT = 10;

// Whether an amount is far enough back from the target for it to be told again.
function isBack(direction: PriceAlertDirection, value: number, target: number): boolean {
	const amount = cents(value);
	if (!(amount > 0)) return false;
	// Whole numbers on both sides: exactly 10 % counts.
	return direction === "above"
		? amount * 100 <= cents(target) * (100 - REARM_PERCENT)
		: amount * 100 >= cents(target) * (100 + REARM_PERCENT);
}

/**
 * The alerts whose price has moved back far enough from the target to be told again: 10 % under it for "above", 10 % over it
 * for "below". Only a price says so: a card without one, or one no longer held, changes nothing.
 */
export function rearmedPriceAlertIds<C extends AlertCard, W extends AlertCard>(
	alerts: readonly PriceAlert[],
	collection: readonly C[],
	wantlist: readonly W[]
): Set<string> {
	const ids = new Set<string>();
	for (const { alert, row } of heldPriceAlerts<C, W>(alerts, collection, wantlist)) {
		if (isBack(alert.direction, getCardPriceNumber(row, alert.currency), alert.target)) ids.add(alert.id);
	}
	return ids;
}

/* ---------------------------------------------------------------------------- */
/* Alerts on the total of a list or wantlist */
/* ---------------------------------------------------------------------------- */

/** The total of some rows in a currency: the figure the header of an open list shows. */
export function rowsTotal(rows: readonly PricedCard[], currency: PriceCurrency): number {
	return rows.reduce((sum, row) => sum + cardValue(row, currency), 0);
}

/** What a price refresh did to a total, the cards held being the same at both ends. */
export interface ListTotalMove {
	before: number;
	after: number;
}

/**
 * `rows`: each row's unit price just before and just after the refresh. A card that gained or lost its price counts the
 * same at both ends: data arriving or going missing is not a price moving.
 */
export function listTotalMove(rows: readonly { before: number; after: number; count: number }[]): ListTotalMove {
	let before = 0;
	let after = 0;
	for (const row of rows) {
		before += row.count * (row.before || row.after);
		after += row.count * (row.after || row.before);
	}
	return { before, after };
}

/** Whether that movement of prices is what took the total to the target. */
export function crossedByPrices(alert: ListPriceAlert, move: ListTotalMove): boolean {
	return stateOf(alert, move.after) === "reached" && cents(move.before) > 0 && !isThere(alert.direction, move.before, alert.target);
}

export interface ListAlertEntry {
	alert: ListPriceAlert;
	/** Undefined when the list or wantlist no longer exists. */
	name: string | undefined;
	/** The total now, in the alert's currency; 0 when nothing in it has a price. */
	total: number;
	/** Copies held in it. */
	copies: number;
}

export interface ListAlertOverview {
	reached: ListAlertEntry[];
	/** Not there: the nearest to its target first, those without any price last. */
	waiting: ListAlertEntry[];
	/** Their list or wantlist is gone. */
	dormant: ListAlertEntry[];
}

type ListRow = PricedCard & { listId: string };
type NamedList = { id: string; name: string };

/** Every list alert, by where it stands: collection lists before wantlists. */
export function listAlertOverview(
	alerts: readonly ListPriceAlert[],
	lists: readonly NamedList[],
	collection: readonly ListRow[],
	wantlists: readonly NamedList[],
	wantlist: readonly ListRow[]
): ListAlertOverview {
	const overview: ListAlertOverview = { reached: [], waiting: [], dormant: [] };
	for (const alert of alerts) {
		const own = alert.direction === "above";
		const entity = (own ? lists : wantlists).find((l) => l.id === alert.listId);
		const rows = entity ? (own ? collection : wantlist).filter((r) => r.listId === alert.listId) : [];
		const entry: ListAlertEntry = {
			alert,
			name: entity?.name,
			total: rowsTotal(rows, alert.currency),
			copies: rows.reduce((sum, r) => sum + r.count, 0),
		};
		if (!entity) overview.dormant.push(entry);
		else if (stateOf(alert, entry.total) === "reached") overview.reached.push(entry);
		else overview.waiting.push(entry);
	}
	// How close a waiting total is to its target, 1 being there; -1 without a price.
	const closeness = ({ alert, total }: ListAlertEntry): number => {
		if (!(total > 0)) return -1;
		return alert.direction === "above" ? total / alert.target : alert.target / total;
	};
	const bySection = (a: ListAlertEntry, b: ListAlertEntry): number =>
		a.alert.direction === b.alert.direction ? 0 : a.alert.direction === "above" ? -1 : 1;
	const byId = (a: ListAlertEntry, b: ListAlertEntry): number => a.alert.id.localeCompare(b.alert.id);
	overview.reached.sort((a, b) => bySection(a, b) || b.total - a.total || byId(a, b));
	overview.waiting.sort((a, b) => closeness(b) - closeness(a) || byId(a, b));
	overview.dormant.sort(byId);
	return overview;
}

/** The list alerts far enough back from their target, before the refresh or now, to be told again. */
export function rearmedListAlertIds(
	entries: readonly ListAlertEntry[],
	moves: ReadonlyMap<string, ListTotalMove> | undefined
): Set<string> {
	const ids = new Set<string>();
	for (const { alert, total } of entries) {
		const before = moves?.get(alert.id)?.before ?? 0;
		if (isBack(alert.direction, total, alert.target) || isBack(alert.direction, before, alert.target)) ids.add(alert.id);
	}
	return ids;
}

export const listAlertState = (alert: ListPriceAlert, total: number): PriceAlertState => stateOf(alert, total);

/** The line under the field of a settings window. `unpriced`: copies of the list that have no price to count. */
export function listAlertNote(
	alert: ListPriceAlert | undefined,
	total: number,
	currency: PriceCurrency,
	unpriced: number,
	refreshOff: boolean
): string {
	const without = unpriced > 0 ? ` · ${unpriced} without a price` : "";
	const now = total > 0 ? `now ${formatMoney(total, alert?.currency ?? currency)}${without}` : "";
	if (!alert) {
		if (refreshOff) return "Automatic price refresh is off";
		return now ? `Total ${now}` : "Nothing in it has a price yet";
	}
	const state = stateOf(alert, total);
	if (state === "no-price") return "Nothing in it has a price yet";
	if (state === "reached") return `Reached · ${now}`;
	return refreshOff ? `Total ${now} · automatic refresh is off` : `Waiting · ${now}`;
}

type Announceable = Pick<PriceAlert, "id" | "currency" | "target">;

/** What a device remembers having announced: a target changed since is announced again. */
export const alertSignature = (alert: Announceable): string => `${alert.currency}:${alert.target}`;

/**
 * Which reached alerts this device has not told yet, and what it must remember afterwards. A target told stays quiet until
 * its price has moved back (`rearmed`, from rearmedPriceAlertIds) or the target changed. Entries of alerts that no longer
 * exist are dropped.
 */
export function planAnnouncements<E extends { alert: Announceable }>(
	alerts: readonly Announceable[],
	reached: readonly E[],
	told: Readonly<Record<string, string>>,
	rearmed: ReadonlySet<string>
): { fresh: E[]; told: Record<string, string> } {
	const next: Record<string, string> = {};
	for (const alert of alerts) {
		if (told[alert.id] === alertSignature(alert) && !rearmed.has(alert.id)) next[alert.id] = told[alert.id];
	}
	const fresh = reached.filter((r) => next[r.alert.id] === undefined);
	for (const r of fresh) next[r.alert.id] = alertSignature(r.alert);
	return { fresh, told: next };
}

export interface AnnouncedAlert {
	/** The card's name, or the list's. */
	name: string;
	direction: PriceAlertDirection;
	price: number;
	target: number;
	currency: PriceCurrency;
	/** The total of a list ("above") or of a wantlist ("below"), not the price of one card. */
	list?: boolean;
}

const MESSAGE_NAMES = 3;

const announcedName = (a: AnnouncedAlert): string =>
	a.list ? `${a.direction === "above" ? "list" : "wantlist"} “${a.name}”` : a.name;

/** Under the name, in the notice that shows a list's picture: where its total is, against its target. */
export function listNoticeLine(a: AnnouncedAlert): string {
	const verb = a.direction === "above" ? "Worth" : "Costs";
	const bound = a.direction === "above" ? "or more" : "or less";
	return `${verb} ${formatMoney(a.price, a.currency)} · target ${formatMoney(a.target, a.currency)} ${bound}`;
}

/** The text of the notice: one target in full, several by name. */
export function priceAlertMessage(alerts: readonly AnnouncedAlert[]): string {
	if (alerts.length === 1) {
		const a = alerts[0];
		const bound = a.direction === "above" ? "or more" : "or less";
		const verb = !a.list ? "is at" : a.direction === "above" ? "is worth" : "costs";
		return `Price alert: ${announcedName(a)} ${verb} ${formatMoney(a.price, a.currency)} (your target: ${formatMoney(a.target, a.currency)} ${bound}).`;
	}
	const names = alerts.slice(0, MESSAGE_NAMES).map(announcedName).join(", ");
	const more = alerts.length > MESSAGE_NAMES ? ` and ${alerts.length - MESSAGE_NAMES} more` : "";
	const what = alerts.some((a) => a.list) ? "targets reached" : "cards reached their target price";
	return `Price alerts: ${alerts.length} ${what}: ${names}${more}. See Home.`;
}
