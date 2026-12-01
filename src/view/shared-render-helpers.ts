import { setIcon } from "obsidian";
import { goesWithTokens, topCountTitle } from "../core/card-sorting";
import { formatCountTitle } from "../core/count-title";
import type { PriceCurrency } from "../core/price";
import { describePriceTrend, formatPriceTrend, type PriceTrend, type PriceTrendCard } from "../core/price-trend";
import {
	renderLoadingDots,
} from "../ui/card-detail-fx";
import type { App } from "obsidian";
import type MTGCollectionPlugin from "../plugin";
import type { MTGCollectionView } from "../view";

export function openPluginSettings(this: MTGCollectionView) {
	// Obsidian internal API (not officially typed) to directly open this
	// plugin's settings tab.
	const app = this.app as App & { setting?: { open?: () => void; openTabById?: (id: string) => void } };
	app.setting?.open?.();
	app.setting?.openTabById?.(this.plugin.manifest.id);
}


// The way back from an open list/deck/wantlist to its gallery: a round arrow button at the top of the header banner.
// No text is drawn: `label` is the button's accessible name, which Obsidian also shows as a tooltip.
export function renderBackButton(container: HTMLElement, label: string, onClick: () => void): void {
	const backBtn = container.createEl("button", { cls: "mtg-back-btn", attr: { "aria-label": label } });
	setIcon(backBtn, "arrow-left");
	backBtn.addEventListener("click", onClick);
}

// Filter field rebuilt on every render (necessary to be placed just above the
// Group by/Sort by bar), but which keeps focus and cursor position from one
// keystroke to the next.
// "Cards: …" title at the head of the scroll area of an open
// list/deck/wantlist: "Cards: 95 cards" at rest, "Cards: 14 of 95 cards match"
// as soon as a filter is typed — same title (same class) as
// "Lists"/"Decks"/"Wantlists" above the galleries (see formatCountTitle), in
// place of the "x of y cards match" line that used to be displayed under the
// search bar. In the scroll area and not in the sticky header: it must not
// make the fixed part of the view taller (see "Open UI/UX follow-ups",
// CLAUDE.md).
//
// Count of COPIES (sum of `count`), not of unique entries, like the "N cards"
// of the view header and of the group headers ("38 unique · 95 cards"). A
// 60-card deck must display "Cards: 60 cards", not its number of distinct
// entries. Unlike the view header, which counts all the view holds, this title
// leaves out the tokens' block (below), so the two can differ.
//
// `legalityPending`: a "legal:" token is active but at least one card of the
// open list doesn't have its legality in the cache yet (see
// MTGCollectionPlugin.bulkFetchLegalities, triggered from renderListDetail):
// without this indicator, the count displayed during loading would just seem
// "wrong" (legal cards not yet resolved counted as not legal), rather than
// legibly "in progress".
//
// Tokens and the like are not counted here: they are the last block of the view, under a title of their own
// (renderTokensCountTitle). For a view that holds nothing else, see topCountTitle.
type CountedCard = { count: number; typeLine: string; setName: string };

function createCountTitle(
	parent: HTMLElement,
	noun: "card" | "token",
	cards: CountedCard[],
	matchedCards: CountedCard[],
	filtering: boolean
): HTMLElement {
	const sumCount = (list: CountedCard[]) => list.reduce((s, c) => s + c.count, 0);
	return parent.createDiv({
		cls: "mtg-list-grid-section-title",
		text: formatCountTitle(noun, sumCount(matchedCards), sumCount(cards), filtering),
	});
}

export function renderCardsCountTitle(
	parent: HTMLElement,
	cards: CountedCard[],
	matchedCards: CountedCard[],
	filtering: boolean,
	legalityPending = false
) {
	const { noun, counts } = topCountTitle(cards);
	const titleEl = createCountTitle(parent, noun, cards.filter(counts), matchedCards.filter(counts), filtering);
	if (legalityPending) {
		const loadingWrap = titleEl.createSpan({ cls: "mtg-filter-legality-loading" });
		loadingWrap.createSpan({ text: "Fetching legality data" });
		renderLoadingDots(loadingWrap.createSpan({ cls: "mtg-filter-legality-loading-dots" }));
	}
}

// "Tokens: …" title, above the last block of an open list, deck board or wantlist that holds cards too
// (groupAndSortWithTokensLast). `cards` and `matchedCards` are those of the whole view: only that block's are counted.
export function renderTokensCountTitle(parent: HTMLElement, cards: CountedCard[], matchedCards: CountedCard[], filtering: boolean) {
	createCountTitle(parent, "token", cards.filter(goesWithTokens), matchedCards.filter(goesWithTokens), filtering).addClass("mtg-tokens-title");
}

// The two lines under the name of an open list, deck or wantlist, in the order of their tiles: what it holds, then what
// it is worth. The caller adds to either one (the set count after the counts, the 7-day change after the value).
export function renderDetailStats(titleInfo: HTMLElement, counts: string, value: string): { countsLine: HTMLElement; valueLine: HTMLElement } {
	const stats = titleInfo.createDiv({ cls: "mtg-detail-title-stats" });
	return {
		countsLine: stats.createDiv({ text: counts }),
		valueLine: stats.createDiv({ cls: "mtg-detail-title-value", text: value }),
	};
}

/**
 * The 7-day price change next to the total of a list or deck, on its tile and in its header (core/price-trend.ts). While the price summary is read, an unseen stand-in
 * holds its place: without it, what is around would move when the figure came, by a few pixels where it fits beside the total (its pill is taller than the text),
 * by a whole line on a narrow tile, where it starts one of its own. With nothing to show, it stays empty and takes no room. What arrives after the view was
 * redrawn fills an element that is no longer on screen: the new draw asked for its own.
 */
export function renderPriceTrend(plugin: MTGCollectionPlugin, container: HTMLElement, cards: readonly PriceTrendCard[], currency: PriceCurrency): void {
	const el = container.createSpan({ cls: "mtg-price-trend" });
	// The arrow is an empty element shaped by styles.css, not a character (see .mtg-price-trend-arrow).
	const write = (trend: PriceTrend) => {
		el.empty();
		if (trend.direction !== "flat") el.createSpan({ cls: "mtg-price-trend-arrow" });
		el.createSpan({ text: formatPriceTrend(trend) });
	};
	const fill = (trend: PriceTrend | null) => {
		el.removeClass("is-loading");
		if (!trend) {
			el.empty();
			return;
		}
		el.addClass(`is-${trend.direction}`);
		write(trend);
		el.setAttribute("title", describePriceTrend(trend, currency));
	};
	const known = plugin.peekPriceTrend(cards, currency);
	if (known !== undefined) {
		fill(known);
		return;
	}
	el.addClass("is-loading");
	// The width of an ordinary figure.
	write({ percent: 1, direction: "up", countedCopies: 0, pricedCopies: 0 });
	void plugin.loadPriceTrend(cards, currency).then(fill);
}

// Row of column headings in Table mode. Thanks to the natural flow of the
// CSS grid, these cells simply occupy the first N columns of the grid,
// before the card rows continue the flow.

export function renderTableHeader(this: MTGCollectionView, list: HTMLElement, columns: string[]) {
	columns.forEach((label) => {
		const cell = list.createDiv({ cls: "mtg-table-header-cell", text: label });
		// "QTY" centered, "Price" right-aligned (explicitly requested, the only
		// two headings concerned originally) — see
		// .mtg-table-header-cell-qty/-price, styles.css. "Legality" (Deck column
		// only) follows the same centered treatment as QTY.
		if (label === "Qty") cell.addClass("mtg-table-header-cell-qty");
		if (label === "Price") cell.addClass("mtg-table-header-cell-price");
		if (label === "Legality") cell.addClass("mtg-table-header-cell-legality");
	});
}

export function isDetailViewOpen(this: MTGCollectionView): boolean {
	return (
		(this.activeSection === "collection" && !!this.openListId) ||
		(this.activeSection === "decks" && !!this.openDeckId) ||
		(this.activeSection === "wantlists" && !!this.openWantlistId)
	);
}

// The element that ACTUALLY scrolls at the moment — this.mainEl for the
// overview grid, .mtg-detail-scroll-area (see styles.css) once a
// list/deck/wantlist is open, since the latter then takes charge of
// scrolling alone (this.mainEl never overflows in this mode). Resolved on
// each call rather than cached: this area is rebuilt on every render(),
// unlike this.mainEl.

export function getActiveScrollEl(this: MTGCollectionView): HTMLElement {
	if (this.isDetailViewOpen()) {
		const scrollArea = this.bodyEl.querySelector<HTMLElement>(".mtg-detail-scroll-area");
		if (scrollArea) return scrollArea;
	}
	return this.mainEl;
}

// Logic already used by the listener set once on this.mainEl in onOpen()
// ("Back to top" button + hiding the card name preview) — taken up here to
// be freshly attached to .mtg-detail-scroll-area each time it is rebuilt
// (see renderListDetail/renderDeckDetail/renderWantlistDetail): this
// element is NOT persistent like this.mainEl, so no "a single listener for
// the whole lifetime of the view" is possible here — a new listener on
// every render() rather than an explicit removal of the old one, which
// leaves anyway with the detached node (garbage collected with it, no
// leak).

export function handleScrollAreaScroll(this: MTGCollectionView, scrollEl: HTMLElement) {
	this.backToTopBtn.toggleClass("is-visible", scrollEl.scrollTop > 400);
	this.hideCardNamePreview();
}

// Resynchronizes the icon/active state of one of the 3 persistent "Select"
// buttons of the grid
// (listGallerySelectBtn/deckGallerySelectBtn/wantlistGallerySelectBtn) —
// unlike selectModeBtn (card selection, rebuilt from scratch on every
// render() since it lives in the stickyHeader of an open list), these 3
// buttons are persistent elements (like newListBtn) never recreated, so
// their icon must be updated explicitly here rather than reapplied by an
// initial createDiv/setIcon that would only replay once.

export function syncGallerySelectBtn(this: MTGCollectionView, btn: HTMLElement, active: boolean, label: string) {
	btn.toggleClass("is-active", active);
	setIcon(btn, active ? "x" : "square-mouse-pointer");
	btn.setAttribute("title", active ? "Exit select mode" : label);
}

// Placed at the end of the list as long as there are cards not yet
// rendered (see sliceGroupsForRender): as soon as it approaches the bottom
// of the visible area, we enlarge the render limit and trigger a full
// render() again, which then includes this extra batch. root:
// list.parentElement (and not the viewport nor this.mainEl) — since
// .mtg-detail-scroll-area (see styles.css), it is THIS area, the direct
// parent of list, that actually scrolls here, not this.mainEl; rootMargin
// triggers the loading a little before the sentinel is visible, to avoid
// any perceptible jolt during scrolling. The preservation of scrollTop
// after onLoadMore() (triggers a render()) no longer needs to be redone
// here by hand — render() now takes care of it itself, generically, for
// any caller (see its own comment on preservedScrollTop).

export function renderLoadMoreSentinel(this: MTGCollectionView, list: HTMLElement, onLoadMore: () => void) {
	const sentinel = list.createDiv({ cls: "mtg-load-more-sentinel" });
	const root = list.parentElement ?? this.mainEl;
	const observer = new IntersectionObserver(
		(entries) => {
			if (entries[0].isIntersecting) {
				observer.disconnect();
				onLoadMore();
			}
		},
		{ root, rootMargin: "600px" }
	);
	// list (and hence sentinel) is built off-DOM at this precise moment —
	// render() assembles everything in a detached clone before swapping it in
	// at once with the old content (see render()). Observing a still-detached
	// node doesn't reliably capture its intersection once attached: some
	// engines then never recompute the sentinel's state again, and "Loading
	// more…" stays displayed indefinitely with nothing loading. We therefore
	// defer the observe() call to the next tick, once the swap is finished and
	// sentinel is really in the document.
	window.setTimeout(() => observer.observe(sentinel), 0);
}


