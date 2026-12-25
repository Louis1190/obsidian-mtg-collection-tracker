import { setIcon } from "obsidian";
import { applySvgColor } from "../api/scryfall";
import { CardGroup, CardViewMode, GROUP_LABEL_HEX } from "../core/card-sorting";
import { formatCount } from "../core/number-format";
import type MTGCollectionPlugin from "../plugin";
import { setupPanelScrollFade } from "../ui/card-detail-fx";
import { createLanguageIcon } from "../ui/option-icons";
import { setSvgMarkup } from "../ui/svg-markup";
import type { MTGCollectionView } from "../view";
import { renderBackButton } from "./shared-render-helpers";

/* -------------------------------------------------------------------------- */
/*  The pieces the three open views (a list, a deck, a wantlist) write alike: the banner and its title, the row of
    tools under it, the scrolling area, the group headers and their rows. What differs between the three is handed
    in by renderListDetail, renderDeckDetail and renderWantlistDetail. */
/* -------------------------------------------------------------------------- */

/**
 * The banner of an open view: the back button and the title in ONE container, with the cover's picture behind both at
 * once when there is one (the same source as the grid tile). Returns where the title and its figures go.
 */
export function renderDetailBanner(
	stickyHeader: HTMLElement,
	cover: string,
	backLabel: string,
	onBack: () => void
): HTMLElement {
	const headerBanner = stickyHeader.createDiv({ cls: "mtg-detail-header-banner" });
	if (cover) {
		const bannerBg = headerBanner.createDiv({ cls: "mtg-detail-banner-bg" });
		bannerBg.style.backgroundImage = `url("${cover}")`;
		headerBanner.createDiv({ cls: "mtg-detail-banner-scrim" });
		// The title and its stats sit on the dark scrim: `.mtg-scheme-light` has to know there is one (styles.css, `.has-cover`).
		headerBanner.addClass("has-cover");
	}
	renderBackButton(headerBanner, backLabel, onBack);
	const titleRow = headerBanner.createDiv({ cls: "mtg-deck-title-row" });
	return titleRow.createDiv({ cls: "mtg-title-info" });
}

/** What opens from the title and from the "..." button: the settings window of the list, deck or wantlist. */
export interface DetailSettings {
	label: string;
	open: () => void;
}

/**
 * The name of what is open. A click on it opens its settings (renaming is done in that window); "All cards" and
 * "All wanted" have none, and their title is not clickable.
 */
export function renderDetailTitle(titleInfo: HTMLElement, name: string, settings: DetailSettings | null): void {
	if (!settings) {
		titleInfo.createEl("h3", { cls: "mtg-detail-title", text: name });
		return;
	}
	const nameRow = titleInfo.createDiv({ cls: "mtg-detail-title-row" });
	nameRow.createEl("h3", { cls: "mtg-detail-title", text: name });
	nameRow.setAttribute("title", settings.label);
	nameRow.addEventListener("click", settings.open);
}

/**
 * Everything under the title lives in ONE element, `toolsEl`: on a phone attachDetailTools (see view/detail-tools.ts)
 * moves it to the top of the scrolling area, where it collapses while reading. Its first row holds the search bar
 * (`filterRow`, which takes the remaining space) with the buttons on its right (`actionsRow`), "+ Add cards" first: they
 * used to sit on the title's row, and were moved here to gain height (explicitly requested).
 */
export function renderDetailToolbar(stickyHeader: HTMLElement, onAdd: () => void) {
	const toolsEl = stickyHeader.createDiv({ cls: "mtg-detail-tools" });
	const searchActionsRow = toolsEl.createDiv({ cls: "mtg-detail-search-actions-row" });
	const filterRow = searchActionsRow.createDiv({ cls: "mtg-collection-toolbar mtg-inline-filter-row" });
	const actionsRow = searchActionsRow.createDiv({ cls: "mtg-detail-search-actions" });

	const addBtn = actionsRow.createEl("button", {
		text: "+ Add cards",
		cls: "mtg-search-add-btn",
	});
	addBtn.addEventListener("click", onAdd);
	return { toolsEl, filterRow, actionsRow };
}

/** One of the square buttons beside the search bar. */
export function renderToolButton(
	actionsRow: HTMLElement,
	icon: string,
	title: string,
	onClick: () => void,
	extraCls = ""
): HTMLElement {
	const btn = actionsRow.createDiv({
		cls: `mtg-tile-menu-btn mtg-tile-menu-btn-large${extraCls ? ` ${extraCls}` : ""}`,
	});
	setIcon(btn, icon);
	btn.setAttribute("title", title);
	btn.addEventListener("click", onClick);
	return btn;
}

export function renderSelectModeButton(actionsRow: HTMLElement, selecting: boolean, onToggle: () => void): void {
	renderToolButton(
		actionsRow,
		selecting ? "x" : "square-mouse-pointer",
		selecting ? "Exit select mode" : "Select cards",
		onToggle,
		selecting ? "is-active" : ""
	);
}

/**
 * .mtg-detail-scroll-area (see styles.css): it is THIS element that scrolls in an open view, not view.mainEl (see
 * isDetailViewOpen/getActiveScrollEl/handleScrollAreaScroll, view/shared-render-helpers.ts), so its scrollbar starts
 * just under the sticky header. It is rebuilt at every render(), and listened to anew each time.
 */
export function createDetailScrollArea(
	view: MTGCollectionView,
	toolsEl: HTMLElement,
	stickyHeader: HTMLElement,
	selecting: boolean
): HTMLElement {
	const scrollArea = view.bodyEl.createDiv({ cls: "mtg-detail-scroll-area" });
	scrollArea.addEventListener("scroll", () => view.handleScrollAreaScroll(scrollArea));
	// Top/bottom fade (see setupPanelScrollFade, card-detail-fx.ts, also used by the card detail windows): without it,
	// a row scrolling under stickyHeader disappears abruptly at its lower border rather than fading out. The mask
	// reveals the flat background of this area, the same as the header's just above (the cover picture does not come
	// down this far), so the join stays clean without a background colour to declare here.
	setupPanelScrollFade(scrollArea);
	// Phone only: the rows under the title (search, Group by, board tabs...) go to the top of this area and collapse
	// while reading.
	view.attachDetailTools(toolsEl, stickyHeader, scrollArea, selecting);
	return scrollArea;
}

// What a group header draws in its middle: symbols, a flag or a clock, with the group's name where they need it.
function renderGroupName<T>(plugin: MTGCollectionPlugin, centerEl: HTMLElement, cardGroup: CardGroup<T>): void {
	if (cardGroup.colorKeys) {
		// Grouping by color: the symbols replace the name (e.g. "Blue", "Red/Green"), larger and centered.
		const iconsEl = centerEl.createSpan({ cls: "mtg-group-header-icons" });
		cardGroup.colorKeys.forEach((letter) => {
			const iconEl = iconsEl.createSpan({ cls: "mtg-group-header-icon" });
			void plugin.getManaSymbolSvg(letter).then((svg) => {
				if (!svg) return;
				setSvgMarkup(iconEl, svg);
				const svgEl = iconEl.querySelector("svg");
				if (svgEl) {
					svgEl.setAttribute("width", "34");
					svgEl.setAttribute("height", "34");
				}
			});
		});
	} else if (cardGroup.manaValueKey !== undefined) {
		// Grouping by mana value: the generic Scryfall symbol (gray circle with the number) replaces the text
		// "Mana Value N".
		const iconEl = centerEl.createSpan({ cls: "mtg-group-header-icon" });
		const labelEl = centerEl.createSpan({ cls: "mtg-group-header-label" });
		void plugin.getManaSymbolSvg(String(Math.round(cardGroup.manaValueKey))).then((svg) => {
			if (!svg) {
				// Falls back to the text if Scryfall doesn't have this precise symbol (e.g. very large values).
				labelEl.setText(cardGroup.label);
				return;
			}
			setSvgMarkup(iconEl, svg);
			const svgEl = iconEl.querySelector("svg");
			if (svgEl) {
				svgEl.setAttribute("width", "34");
				svgEl.setAttribute("height", "34");
			}
		});
	} else if (cardGroup.languageKey) {
		// Grouping by language: its flag just before its name.
		createLanguageIcon(centerEl.createSpan({ cls: "mtg-group-header-icon" }), cardGroup.languageKey);
		centerEl.createSpan({ cls: "mtg-group-header-label", text: cardGroup.label });
	} else if (cardGroup.setCodeKey) {
		// Grouping by set: the set's official symbol, in white, just before its name.
		const iconEl = centerEl.createSpan({ cls: "mtg-group-header-icon" });
		centerEl.createSpan({ cls: "mtg-group-header-label", text: cardGroup.label });
		void plugin.getSetIconSvg(cardGroup.setCodeKey).then((svg) => {
			if (!svg) return;
			setSvgMarkup(iconEl, svg);
			applySvgColor(iconEl, "#ffffff");
			const svgEl = iconEl.querySelector("svg");
			if (svgEl) {
				svgEl.setAttribute("width", "22");
				svgEl.setAttribute("height", "22");
			}
		});
	} else if (cardGroup.isRecentlyAdded) {
		// No network fetch here (unlike the mana and set symbols): a Lucide icon Obsidian already has.
		const iconEl = centerEl.createSpan({ cls: "mtg-group-header-icon" });
		setIcon(iconEl, "clock");
		centerEl.createSpan({ cls: "mtg-group-header-label", text: cardGroup.label });
	} else {
		centerEl.createSpan({ cls: "mtg-group-header-label", text: cardGroup.label });
	}
}

/**
 * The header of one group: its "select all" box, its name, how many cards it holds, and the click that folds it.
 * `groupCards` is the WHOLE group, not only the part pagination has drawn (see sliceGroupsForRender): the count and the
 * box must be right for all of it. `rows` is filled by renderGroupRows afterwards and read at click time, like
 * `viewMode`.
 */
export function renderGroupHeader<T extends { count: number }>(
	view: MTGCollectionView,
	list: HTMLElement,
	cardGroup: CardGroup<T>,
	o: {
		groupCards: T[];
		tintByColor: boolean;
		isCollapsed: boolean;
		collapsedGroups: Set<string>;
		selected: Set<string>;
		idOf: (card: T) => string;
		enterSelectMode: () => void;
		rows: HTMLElement[];
		viewMode: () => CardViewMode;
	}
): void {
	const headerEl = list.createDiv({ cls: "mtg-group-header" });
	if (o.isCollapsed) headerEl.addClass("is-group-collapsed");
	if (o.tintByColor) {
		const hex =
			GROUP_LABEL_HEX[cardGroup.label] ??
			(cardGroup.label.includes("/") ? GROUP_LABEL_HEX.Multicolor : undefined);
		if (hex) {
			headerEl.addClass("mtg-group-header-colored");
			headerEl.style.setProperty("--mtg-group-color", hex);
		}
	}

	// Real checkbox: empty by default, checked in the accent color once ALL the cards of the group are selected (none
	// or only some: empty). A click selects all of this group, or deselects all.
	const allSelected = o.groupCards.length > 0 && o.groupCards.every((c) => o.selected.has(o.idOf(c)));
	const selectGroupBtn = headerEl.createDiv({ cls: "mtg-group-header-select-btn" });
	if (allSelected) selectGroupBtn.addClass("is-checked");
	setIcon(selectGroupBtn, allSelected ? "square-check" : "square");
	selectGroupBtn.setAttribute(
		"title",
		allSelected ? "Deselect all cards in this group" : "Select all cards in this group"
	);
	selectGroupBtn.addEventListener("click", (evt) => {
		evt.stopPropagation();
		o.enterSelectMode();
		if (allSelected) {
			o.groupCards.forEach((c) => o.selected.delete(o.idOf(c)));
		} else {
			o.groupCards.forEach((c) => o.selected.add(o.idOf(c)));
		}
		view.render();
	});

	renderGroupName(view.plugin, headerEl.createDiv({ cls: "mtg-group-header-center" }), cardGroup);

	const rightEl = headerEl.createDiv({ cls: "mtg-group-header-right" });
	const totalQty = o.groupCards.reduce((s, c) => s + c.count, 0);
	rightEl.createSpan({
		cls: "mtg-group-header-count",
		text: `${formatCount(o.groupCards.length)} unique · ${formatCount(totalQty)} ${totalQty === 1 ? "card" : "cards"}`,
	});
	const chevronEl = rightEl.createDiv({ cls: "mtg-group-header-chevron" });
	setIcon(chevronEl, "chevron-down");

	headerEl.addEventListener("click", (evt) => {
		if ((evt.target as HTMLElement).closest(".mtg-group-header-select-btn")) return;
		const nowCollapsed = !o.collapsedGroups.has(cardGroup.label);
		if (nowCollapsed) o.collapsedGroups.add(cardGroup.label);
		else o.collapsedGroups.delete(cardGroup.label);
		headerEl.toggleClass("is-group-collapsed", nowCollapsed);
		view.toggleGroupRows(list, headerEl, o.rows, nowCollapsed, o.viewMode());
	});
}

/**
 * The rows (or tiles, in Card view) of one group. A row already built for the same card and the same signature is moved
 * here instead of being built again. `keyOf` must give the pinned "Recently added" copy of a card a key of its own: the
 * card is drawn twice, and one DOM node can only be in one place.
 */
export function renderGroupRows<T>(
	list: HTMLElement,
	cardGroup: CardGroup<T>,
	o: {
		rows: HTMLElement[];
		isCollapsed: boolean;
		viewMode: () => CardViewMode;
		isSelected: (card: T) => boolean;
		cache: Map<string, { signature: string; el: HTMLElement }>;
		keyOf: (card: T, group: CardGroup<T>) => string;
		signature: (card: T, isSelected: boolean) => string;
		row: (card: T, isSelected: boolean) => HTMLElement;
		tile: (card: T, isSelected: boolean) => HTMLElement;
	}
): void {
	cardGroup.cards.forEach((card) => {
		const rowOuter = list.createDiv({ cls: "mtg-card-row-outer" });
		o.rows.push(rowOuter);
		if (o.isCollapsed) {
			rowOuter.addClass("mtg-hidden");
			if (o.viewMode() !== "table") rowOuter.addClass("mtg-row-collapsed");
		}

		const isSelected = o.isSelected(card);
		const signature = o.signature(card, isSelected);
		const cacheKey = o.keyOf(card, cardGroup);
		const cached = o.cache.get(cacheKey);
		const el =
			cached && cached.signature === signature
				? cached.el
				: o.viewMode() === "card"
				  ? o.tile(card, isSelected)
				  : o.row(card, isSelected);
		if (!cached || cached.signature !== signature) {
			o.cache.set(cacheKey, { signature, el });
		}
		rowOuter.appendChild(el);
	});
}

/**
 * Forgets the cached rows that no group holds any more (filtered out, removed): without this, a session with many
 * filters would make the cache grow without bound. `keyOf` is the one renderGroupRows was given.
 */
export function pruneRowCache<T>(
	cache: Map<string, unknown>,
	cardGroups: CardGroup<T>[],
	keyOf: (card: T, group: CardGroup<T>) => string
): void {
	const live = new Set(cardGroups.flatMap((g) => g.cards.map((c) => keyOf(c, g))));
	for (const key of cache.keys()) {
		if (!live.has(key)) cache.delete(key);
	}
}
