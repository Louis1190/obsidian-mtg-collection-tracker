import { fetchSetSizes } from "../api/price-history";
import type { CollectionCard } from "../core/card-model";
import type { LinkedSet } from "../core/data-model";
import { parseSetSizes, setProgress, type SetProgress } from "../core/set-progress";
import type MTGCollectionPlugin from "../plugin";

/* -------------------------------------------------------------------------- */
/*  The size of every set: the progress of a list linked to a set             */
/* -------------------------------------------------------------------------- */
// The sizes come from sets.json, next to our price files (api/price-history.ts), and are only asked for when a linked list is shown: a person who
// links no list sends no request. A copy is kept in the plugin's folder, so the progress shows at once and offline; it is read again after a day.
// Nothing here is ever shown as an error: without sizes, no progress is drawn.

export const SET_SIZES_CACHE_FILENAME = "set-sizes-cache.json";
const SET_SIZES_TTL_MS = 24 * 60 * 60 * 1000;
// After a failed download: not asked again for this long (the monotonic clock, which a change of the device's time cannot move).
const SET_SIZES_RETRY_MS = 30 * 60 * 1000;

export function setSizesCacheFilePath(this: MTGCollectionPlugin): string | null {
	return this.manifest.dir ? `${this.manifest.dir}/${SET_SIZES_CACHE_FILENAME}` : null;
}

// At startup, from the disk only: no request. A missing or damaged file is simply not used.
export async function loadPersistedSetSizes(this: MTGCollectionPlugin): Promise<void> {
	const path = this.setSizesCacheFilePath();
	if (!path) return;
	try {
		if (!(await this.app.vault.adapter.exists(path))) return;
		const parsed = JSON.parse(await this.app.vault.adapter.read(path)) as { fetchedAt?: unknown; file?: unknown } | null;
		const sizes = parseSetSizes(parsed?.file);
		if (!sizes || typeof parsed?.fetchedAt !== "number") return;
		this.setSizes = sizes;
		this.setSizesFetchedAt = parsed.fetchedAt;
	} catch {
		// Silent by design: asked again when a linked list is shown.
	}
}

// Called when a linked list is drawn. Does nothing while the sizes are less than a day old, a request is under way or one has just failed.
// When new sizes change what can be shown, the open views are redrawn (drawing them calls this again, which then does nothing).
export function ensureSetSizes(this: MTGCollectionPlugin): void {
	if (this.priceHistoryBaseUrl === "") return;
	const age = Date.now() - this.setSizesFetchedAt;
	// A date in the future (the device's clock was set back) counts as old.
	if (this.setSizes && age >= 0 && age < SET_SIZES_TTL_MS) return;
	if (this.setSizesInFlight || performance.now() < this.setSizesRetryAt) return;
	this.setSizesInFlight = this.refreshSetSizes().finally(() => {
		this.setSizesInFlight = null;
	});
}

export async function refreshSetSizes(this: MTGCollectionPlugin): Promise<void> {
	const got = await fetchSetSizes(await this.getPriceHistoryBase());
	if (!got) {
		this.setSizesRetryAt = performance.now() + SET_SIZES_RETRY_MS;
		return;
	}
	const before = JSON.stringify([...(this.setSizes?.sets ?? [])]);
	this.setSizes = got.sizes;
	this.setSizesFetchedAt = Date.now();
	const path = this.setSizesCacheFilePath();
	if (path) {
		try {
			await this.app.vault.adapter.write(path, JSON.stringify({ fetchedAt: this.setSizesFetchedAt, file: got.file }));
		} catch {
			// Kept in memory for this session; downloaded again at the next one.
		}
	}
	if (JSON.stringify([...got.sizes.sets]) !== before) this.refreshOpenViews();
}

// The progress of the cards of a list towards the set it is linked to, or null while it cannot be told: no size (the sizes are not read yet, or
// do not have the set, like the token sets, which MTGJSON keeps inside their parent set) and no card list. Once the card list of the set has been
// read (plugin/set-cards.ts), the count is exactly the one of the missing-cards view.
export function getSetProgress(this: MTGCollectionPlugin, linkedSet: LinkedSet, cards: readonly CollectionCard[]): SetProgress | null {
	const code = linkedSet.code.toLowerCase();
	return setProgress(cards, code, this.setSizes?.sets.get(code), {
		includeVariants: linkedSet.includeVariants,
		outline: this.getSetOutline(code),
	});
}
