import { fetchSetCards, type ScryfallCard } from "../api/scryfall";
import type { LinkedSet } from "../core/data-model";
import { parseExternalJson } from "../core/safe-json";
import { isOutlineSettled, isPaperCard, outlineOfCards, releaseDayOfCards, slimSetCard } from "../core/set-missing";
import type MTGCollectionPlugin from "../plugin";

/* -------------------------------------------------------------------------- */
/*  The cards of a set                                                        */
/* -------------------------------------------------------------------------- */
// The card list of a set is asked from Scryfall when its missing cards are looked at (and, in the background, for a list that counts the variants).
// The cards themselves stay in memory for the session, a few sets at most. What is kept on the device is the OUTLINE of each set: its collector
// numbers, which make the progress of a list count exactly what the missing-cards view counts. Nothing here is ever shown as an error on its own.

export const SET_OUTLINES_CACHE_FILENAME = "set-outlines-cache.json";
// Cards in memory: read again after half a day (their prices move), and only the last few sets are kept.
const SET_CARDS_TTL_MS = 12 * 60 * 60 * 1000;
const SET_CARDS_KEPT_SETS = 4;
const SET_CARDS_KEPT_CARDS = 12000;
// An outline is read again after a month (a set can gain a card after its release), after a day while the set is not out yet.
const OUTLINE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const UNSETTLED_TTL_MS = 24 * 60 * 60 * 1000;
// After a failure in the background: that set is not asked again for this long (monotonic clock).
const OUTLINE_RETRY_MS = 30 * 60 * 1000;
// Far more slots than a set has.
const MAX_SLOTS = 20000;

export interface SetOutline {
	readAt: number;
	releaseDay: string;
	slots: string[];
}

export interface SetCardsRequest {
	promise: Promise<ScryfallCard[] | null>;
	onPage: Set<(loaded: number, total: number) => void>;
}

export function setOutlinesCacheFilePath(this: MTGCollectionPlugin): string | null {
	return this.manifest.dir ? `${this.manifest.dir}/${SET_OUTLINES_CACHE_FILENAME}` : null;
}

// At startup, from the disk only. A missing or damaged file, or a damaged entry, is simply not used.
export async function loadPersistedSetOutlines(this: MTGCollectionPlugin): Promise<void> {
	const path = this.setOutlinesCacheFilePath();
	if (!path) return;
	try {
		if (!(await this.app.vault.adapter.exists(path))) return;
		const file = parseExternalJson(await this.app.vault.adapter.read(path)) as { v?: unknown; sets?: unknown } | null;
		if (file?.v !== 1 || typeof file.sets !== "object" || file.sets === null) return;
		for (const [code, value] of Object.entries(file.sets as Record<string, unknown>)) {
			const entry = value as { readAt?: unknown; releaseDay?: unknown; slots?: unknown } | null;
			if (typeof entry?.readAt !== "number" || typeof entry.releaseDay !== "string" || typeof entry.slots !== "string") continue;
			const slots = entry.slots.split(" ").filter((s) => s !== "");
			if (slots.length === 0 || slots.length > MAX_SLOTS) continue;
			this.setOutlines.set(code, { readAt: entry.readAt, releaseDay: entry.releaseDay, slots });
		}
	} catch {
		// Silent by design: read again when the set is looked at.
	}
}

// Only the sets a list is linked to are kept, so the file cannot grow past what the person collects.
async function persistSetOutlines(plugin: MTGCollectionPlugin): Promise<void> {
	const linked = new Set(plugin.settings.lists.map((l) => l.linkedSet?.code));
	for (const code of [...plugin.setOutlines.keys()]) if (!linked.has(code)) plugin.setOutlines.delete(code);
	const path = plugin.setOutlinesCacheFilePath();
	if (!path) return;
	const sets = Object.fromEntries(
		[...plugin.setOutlines].map(([code, o]) => [code, { readAt: o.readAt, releaseDay: o.releaseDay, slots: o.slots.join(" ") }])
	);
	try {
		await plugin.app.vault.adapter.write(path, JSON.stringify({ v: 1, sets }));
	} catch {
		// Kept in memory for this session.
	}
}

// The collector numbers of a set, once its card list has been read after the set came out (before that the list may be partial).
export function getSetOutline(this: MTGCollectionPlugin, code: string): string[] | undefined {
	const outline = this.setOutlines.get(code);
	return outline && isOutlineSettled(outline.releaseDay, outline.readAt) ? outline.slots : undefined;
}

// The paper cards of a set, in the order of the collector numbers; null when they cannot be had (offline, Scryfall refusing). Two callers at the
// same time share one download. `onPage` follows the pages of a download.
export function getSetCards(
	this: MTGCollectionPlugin,
	code: string,
	onPage?: (loaded: number, total: number) => void
): Promise<ScryfallCard[] | null> {
	const cached = this.setCardsCache.get(code);
	const age = cached ? Date.now() - cached.readAt : -1;
	// A negative age (the device's clock was set back) counts as old.
	if (cached && age >= 0 && age < SET_CARDS_TTL_MS) return Promise.resolve(cached.cards);

	const running = this.setCardsInFlight.get(code);
	if (running) {
		if (onPage) running.onPage.add(onPage);
		return running.promise;
	}
	const followers = new Set<(loaded: number, total: number) => void>(onPage ? [onPage] : []);
	const promise = this.downloadSetCards(code, (loaded, total) => followers.forEach((f) => f(loaded, total))).finally(() => {
		this.setCardsInFlight.delete(code);
	});
	this.setCardsInFlight.set(code, { promise, onPage: followers });
	return promise;
}

export async function downloadSetCards(
	this: MTGCollectionPlugin,
	code: string,
	onPage: (loaded: number, total: number) => void
): Promise<ScryfallCard[] | null> {
	const all = await fetchSetCards(code, onPage);
	if (!all) return null;
	const cards = all.filter(isPaperCard).map(slimSetCard);
	const readAt = Date.now();

	this.setCardsCache.delete(code);
	this.setCardsCache.set(code, { readAt, cards });
	const held = () => [...this.setCardsCache.values()].reduce((sum, entry) => sum + entry.cards.length, 0);
	// Oldest first; the set just read always stays.
	for (const other of [...this.setCardsCache.keys()]) {
		if (this.setCardsCache.size <= SET_CARDS_KEPT_SETS && held() <= SET_CARDS_KEPT_CARDS) break;
		if (other !== code) this.setCardsCache.delete(other);
	}

	if (cards.length > 0) {
		const before = JSON.stringify(this.getSetOutline(code) ?? null);
		this.setOutlines.set(code, { readAt, releaseDay: releaseDayOfCards(cards), slots: outlineOfCards(cards) });
		await persistSetOutlines(this);
		// The progress written on the tiles and headers may change.
		if (JSON.stringify(this.getSetOutline(code) ?? null) !== before) this.refreshOpenViews();
	}
	return cards;
}

// At unload: no further download starts in the background (the one under way finishes its current page).
export function stopSetCardLookups(this: MTGCollectionPlugin): void {
	this.setCardLookupsStopped = true;
}

// Called when linked lists are drawn. Asks for the sizes (plugin/set-sizes.ts), and in the background, one set after the other, for the card list
// a progress cannot do without (a list that counts the variants) or that has grown old.
export function ensureSetProgress(this: MTGCollectionPlugin, linkedSets: readonly LinkedSet[]): void {
	if (linkedSets.length === 0) return;
	this.ensureSetSizes();
	for (const { code, includeVariants } of linkedSets) {
		const outline = this.setOutlines.get(code);
		if (!outline && !includeVariants) continue;
		if (outline) {
			const age = Date.now() - outline.readAt;
			const ttl = isOutlineSettled(outline.releaseDay, outline.readAt) ? OUTLINE_TTL_MS : UNSETTLED_TTL_MS;
			if (age >= 0 && age < ttl) continue;
		}
		if (this.setOutlinePending.has(code) || performance.now() < (this.setOutlineRetryAt.get(code) ?? 0)) continue;
		this.setOutlinePending.add(code);
		// One at a time: twenty lists must not queue twenty downloads in front of the person's own search.
		this.setOutlineQueue = this.setOutlineQueue.then(async () => {
			const cards = this.setCardLookupsStopped ? null : await this.getSetCards(code).catch(() => null);
			if (!cards || cards.length === 0) this.setOutlineRetryAt.set(code, performance.now() + OUTLINE_RETRY_MS);
			this.setOutlinePending.delete(code);
		});
	}
}
