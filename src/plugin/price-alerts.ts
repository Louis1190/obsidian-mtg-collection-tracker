import { Notice } from "obsidian";
import type { CollectionCard, Finish, WantlistCard } from "../core/card-model";
import {
	alertSignature,
	crossedByPrices,
	listAlertId,
	listAlertOverview,
	listNoticeLine,
	listTotalMove,
	movedPriceAlerts,
	planAnnouncements,
	priceAlertId,
	priceAlertMessage,
	priceAlertOverview,
	priceAlertState,
	reachedPriceAlerts,
	readListAlerts,
	readPriceAlerts,
	rearmedListAlertIds,
	rearmedPriceAlertIds,
	rowsTotal,
	withPriceAlert,
	type AlertCard,
	type AnnouncedAlert,
	type ListAlertEntry,
	type ListAlertOverview,
	type ListPriceAlert,
	type ListTotalMove,
	type PriceAlert,
	type PriceAlertDirection,
	type PriceAlertOverview,
	type ReachedPriceAlert,
	type WatchedPrinting,
} from "../core/price-alerts";
import { getCardPriceNumber, resolveCover, type Cover, type PriceCurrency } from "../core/price";
import type MTGCollectionPlugin from "../plugin";
import { decorateListAlertNotice } from "../ui/price-alert-cover";

/* -------------------------------------------------------------------------- */
/* Price alerts (MTGCollectionPlugin, this-parameter functions wired in plugin.ts). The data and the rules are
   core/price-alerts.ts. Nothing here asks the network for anything: an alert is looked at with the prices the cards
   already carry, so it is only as fresh as the last price refresh, and only while Obsidian runs. */
/* -------------------------------------------------------------------------- */

// What THIS device has already announced (alert id → alertSignature): Obsidian's per-device storage, never data.json.
export const ANNOUNCED_STORAGE_KEY = "mtg-collection-tracker:price-alerts-announced";

type Announced = Record<string, string>;

function readAnnounced(plugin: MTGCollectionPlugin): Announced {
	try {
		const stored: unknown = plugin.app.loadLocalStorage(ANNOUNCED_STORAGE_KEY);
		if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return {};
		return Object.fromEntries(Object.entries(stored).filter((e): e is [string, string] => typeof e[1] === "string"));
	} catch {
		return {};
	}
}

function writeAnnounced(plugin: MTGCollectionPlugin, before: Announced, after: Announced): void {
	const keys = Object.keys(after);
	if (keys.length === Object.keys(before).length && keys.every((k) => before[k] === after[k])) return;
	try {
		plugin.app.saveLocalStorage(ANNOUNCED_STORAGE_KEY, keys.length > 0 ? after : null);
	} catch (e) {
		console.warn("MTG Collection Tracker: could not remember the price alerts already announced.", e);
	}
}

export function getPriceAlert(
	this: MTGCollectionPlugin,
	card: { scryfallId: string; finish: Finish },
	direction: PriceAlertDirection
): PriceAlert | undefined {
	const id = priceAlertId(direction, card.scryfallId, card.finish);
	return readPriceAlerts(this.settings.priceAlerts).find((a) => a.id === id);
}

// `target` null removes the alert. A new alert is kept in the display currency of the moment; changing the amount of an
// existing one keeps its currency (the window shows it next to the field). Returns whether anything changed.
export function setPriceAlert(
	this: MTGCollectionPlugin,
	card: AlertCard,
	direction: PriceAlertDirection,
	target: number | null
): boolean {
	const existing = this.getPriceAlert(card, direction);
	if (target === null ? !existing : existing?.target === target) return false;

	const id = priceAlertId(direction, card.scryfallId, card.finish);
	const alert: PriceAlert | null =
		target === null
			? null
			: {
					id,
					scryfallId: card.scryfallId,
					finish: card.finish,
					direction,
					target,
					currency: existing?.currency ?? this.settings.priceCurrency,
					dateModified: Date.now(),
			  };
	this.settings.priceAlerts = withPriceAlert(this.settings.priceAlerts, id, alert);

	// A target the price has already passed is seen right there, in the window: no notice has to follow. Any other change
	// forgets what was announced, so that the next time the price gets there is told.
	const before = readAnnounced(this);
	const after = { ...before };
	delete after[id];
	if (alert && priceAlertState(alert, card) === "reached") after[id] = alertSignature(alert);
	writeAnnounced(this, before, after);

	void this.saveSettings();
	return true;
}

export function currentPriceAlerts(this: MTGCollectionPlugin): ReachedPriceAlert<CollectionCard | WantlistCard>[] {
	return reachedPriceAlerts<CollectionCard, WantlistCard>(
		readPriceAlerts(this.settings.priceAlerts),
		this.settings.collection,
		this.settings.wantlist
	);
}

// Every alert, for the list that shows them all (Home).
export function priceAlertsOverview(this: MTGCollectionPlugin): PriceAlertOverview<CollectionCard | WantlistCard> {
	return priceAlertOverview<CollectionCard, WantlistCard>(
		readPriceAlerts(this.settings.priceAlerts),
		this.settings.collection,
		this.settings.wantlist
	);
}

// The stored list without the alert, and without what this device remembers of it. The caller saves.
function dropPriceAlert(plugin: MTGCollectionPlugin, id: string): void {
	plugin.settings.priceAlerts = withPriceAlert(plugin.settings.priceAlerts, id, null);
	const before = readAnnounced(plugin);
	const after = { ...before };
	delete after[id];
	writeAnnounced(plugin, before, after);
}

// Removes one alert from the list: its card may be long gone, so nothing of a card is needed here.
export function removePriceAlert(this: MTGCollectionPlugin, id: string): void {
	dropPriceAlert(this, id);
	void this.saveSettings();
}

// Rows of one section were given another printing or finish: their alerts go with them (core: movedPriceAlerts). Called
// by the change itself, once the rows are as they will stay; the caller saves.
export function followPriceAlerts(
	this: MTGCollectionPlugin,
	direction: PriceAlertDirection,
	changes: readonly { from: WatchedPrinting; row: AlertCard }[]
): void {
	const rows = direction === "above" ? this.settings.collection : this.settings.wantlist;
	const moves = movedPriceAlerts(this.settings.priceAlerts, direction, changes, rows, Date.now());
	if (moves.length === 0) return;
	const before = readAnnounced(this);
	const after = { ...before };
	for (const { from, alert, row } of moves) {
		this.settings.priceAlerts = withPriceAlert(withPriceAlert(this.settings.priceAlerts, from, null), alert.id, alert);
		delete after[from];
		delete after[alert.id];
		// Already there with the new printing: the person is making the change, as when a target is typed.
		if (priceAlertState(alert, row) === "reached") after[alert.id] = alertSignature(alert);
	}
	writeAnnounced(this, before, after);
}

// A wanted card was acquired: its alert has done its job, unless another wanted row still asks for that printing and
// finish. Called once the row has left the wantlist; the caller saves.
export function dropAcquiredPriceAlert(this: MTGCollectionPlugin, acquired: WatchedPrinting): void {
	const id = priceAlertId("below", acquired.scryfallId, acquired.finish);
	if (!readPriceAlerts(this.settings.priceAlerts).some((a) => a.id === id)) return;
	if (this.settings.wantlist.some((r) => r.scryfallId === acquired.scryfallId && r.finish === acquired.finish)) return;
	dropPriceAlert(this, id);
}

/* ---------------------------------------------------------------------------- */
/* Alerts on the total of a list ("above") or of a wantlist ("below") */
/* ---------------------------------------------------------------------------- */

function listOfAlert(plugin: MTGCollectionPlugin, direction: PriceAlertDirection, listId: string) {
	return (direction === "above" ? plugin.settings.lists : plugin.settings.wantlists).find((l) => l.id === listId);
}

function rowsOfList(plugin: MTGCollectionPlugin, direction: PriceAlertDirection, listId: string): (CollectionCard | WantlistCard)[] {
	const rows: (CollectionCard | WantlistCard)[] = direction === "above" ? plugin.settings.collection : plugin.settings.wantlist;
	return rows.filter((r) => r.listId === listId);
}

// The picture of the list's tile: the cover chosen in its settings, else that of its priciest card, with its artist.
export function listAlertCover(this: MTGCollectionPlugin, listId: string, direction: PriceAlertDirection): Cover {
	const list = listOfAlert(this, direction, listId);
	return resolveCover(rowsOfList(this, direction, listId), this.settings.priceCurrency, list?.coverCardId, list?.coverPicture);
}

export function getListAlert(
	this: MTGCollectionPlugin,
	listId: string,
	direction: PriceAlertDirection
): ListPriceAlert | undefined {
	const id = listAlertId(direction, listId);
	return readListAlerts(this.settings.priceAlerts).find((a) => a.id === id);
}

// What the settings window says about the list: its total in a currency, and the copies that count for nothing in it
// because they have no price (proxies are never valued, so they are not reported as missing one).
export function listAlertFigures(
	this: MTGCollectionPlugin,
	listId: string,
	direction: PriceAlertDirection,
	currency: PriceCurrency
): { total: number; unpriced: number } {
	const rows = rowsOfList(this, direction, listId);
	const unpriced = rows
		.filter((r) => r.finish !== "proxy" && !(getCardPriceNumber(r, currency) > 0))
		.reduce((sum, r) => sum + r.count, 0);
	return { total: rowsTotal(rows, currency), unpriced };
}

// `target` null removes the alert. The same rules as setPriceAlert: the currency of an existing alert is kept, and a
// target the total has already passed is not announced. A list that no longer exists gets nothing (a settings window
// closing after its list was deleted still saves its field).
export function setListAlert(
	this: MTGCollectionPlugin,
	listId: string,
	direction: PriceAlertDirection,
	target: number | null
): boolean {
	const existing = this.getListAlert(listId, direction);
	if (target === null ? !existing : existing?.target === target) return false;
	if (!listOfAlert(this, direction, listId)) return false;

	const id = listAlertId(direction, listId);
	const alert: ListPriceAlert | null =
		target === null
			? null
			: { id, listId, direction, target, currency: existing?.currency ?? this.settings.priceCurrency, dateModified: Date.now() };
	this.settings.priceAlerts = withPriceAlert(this.settings.priceAlerts, id, alert);

	const before = readAnnounced(this);
	const after = { ...before };
	delete after[id];
	if (alert && this.listAlertsOverview().reached.some((e) => e.alert.id === id)) after[id] = alertSignature(alert);
	writeAnnounced(this, before, after);

	void this.saveSettings();
	return true;
}

export function listAlertsOverview(this: MTGCollectionPlugin): ListAlertOverview {
	const { priceAlerts, lists, collection, wantlists, wantlist } = this.settings;
	return listAlertOverview(readListAlerts(priceAlerts), lists, collection, wantlists, wantlist);
}

// The person deleted or merged away these lists: their alerts have nothing left to watch. The caller saves.
export function dropListAlerts(this: MTGCollectionPlugin, direction: PriceAlertDirection, listIds: readonly string[]): void {
	for (const listId of listIds) {
		if (this.getListAlert(listId, direction)) dropPriceAlert(this, listAlertId(direction, listId));
	}
}

// Called just before a price refresh writes the new prices; the function it returns, just after. What it measures is
// what prices alone did to each watched total: nothing else can change between the two calls.
export function watchListTotals(this: MTGCollectionPlugin): () => Map<string, ListTotalMove> {
	const watched = readListAlerts(this.settings.priceAlerts).map((alert) => ({
		alert,
		rows: rowsOfList(this, alert.direction, alert.listId).map((row) => ({
			row,
			before: getCardPriceNumber(row, alert.currency),
		})),
	}));
	return () =>
		new Map(
			watched.map(({ alert, rows }) => [
				alert.id,
				listTotalMove(
					rows.map(({ row, before }) => ({ before, after: getCardPriceNumber(row, alert.currency), count: row.count }))
				),
			])
		);
}

// One notice for what this device has not announced yet, kept on screen until it is clicked: the person set the target to
// be told, and may not be looking when the daily refresh runs. Called after every price refresh and once at each start,
// which is also when a price seen far enough back from its target lets that target be told again.
// `listMoves` (watchListTotals) comes with a refresh only: without it no list is announced, since its total may be there
// because cards were added or removed.
export function announcePriceAlerts(this: MTGCollectionPlugin, listMoves?: ReadonlyMap<string, ListTotalMove>): void {
	const alerts = readPriceAlerts(this.settings.priceAlerts);
	const listAlerts = readListAlerts(this.settings.priceAlerts);
	const lists = this.listAlertsOverview();
	const before = readAnnounced(this);
	const rearmed = rearmedPriceAlertIds(alerts, this.settings.collection, this.settings.wantlist);
	for (const id of rearmedListAlertIds([...lists.reached, ...lists.waiting], listMoves)) rearmed.add(id);
	const crossed = lists.reached.filter(({ alert }) => {
		const move = listMoves?.get(alert.id);
		return !!move && crossedByPrices(alert, move);
	});
	const reached: (ListAlertEntry | ReachedPriceAlert<CollectionCard | WantlistCard>)[] = [
		...crossed,
		...this.currentPriceAlerts(),
	];
	const { fresh, told } = planAnnouncements([...listAlerts, ...alerts], reached, before, rearmed);
	writeAnnounced(this, before, told);
	if (fresh.length === 0) return;
	const announced = fresh.map((entry): AnnouncedAlert => {
		const { alert } = entry;
		const about = { direction: alert.direction, target: alert.target, currency: alert.currency };
		if (!("row" in entry)) return { ...about, name: entry.name ?? "", price: entry.total, list: true };
		// A collection copy goes by the name its rows show; a wanted card is always shown in English.
		const name = alert.direction === "above" ? this.cardDisplayName(entry.row) : entry.row.name;
		return { ...about, name, price: entry.price };
	});
	const notice = new Notice(priceAlertMessage(announced), 0);
	// One list alone is shown with its picture; a card, or several targets at once, stay a sentence.
	const [only] = fresh;
	if (fresh.length === 1 && !("row" in only)) {
		const cover = this.listAlertCover(only.alert.listId, only.alert.direction);
		decorateListAlertNotice(notice, { name: announced[0].name, line: listNoticeLine(announced[0]), cover });
	}
}
