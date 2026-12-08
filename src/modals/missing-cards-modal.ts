import { App, Modal, Notice, setIcon } from "obsidian";
import type MTGCollectionPlugin from "../plugin";
import { getImageUrl, type ScryfallCard } from "../api/scryfall";
import type { CollectionList, LinkedSet } from "../core/data-model";
import { CURRENCY_LABELS, formatMoney, groupByWantlist } from "../core/price";
import {
	arrangeMissing,
	describeMissingGroup,
	missingArrangement,
	missingReport,
	MISSING_GROUP_BY_OPTIONS,
	MISSING_SORT_BY_OPTIONS,
	type MissingArrangement,
	type MissingCard,
	type MissingGroup,
	type MissingReport,
} from "../core/set-missing";
import { applyModalOpenAnimation, closeModalAnimated, addModalCloseButton } from "../ui/modal-animation";
import { openPickerMenu } from "../ui/picker-menu";
import { SelectListModal } from "./add-cards-modal";
import { formatCount } from "../core/number-format";

/* -------------------------------------------------------------------------- */
/*  The cards a list linked to a set still misses                             */
/* -------------------------------------------------------------------------- */
// The cards in the order of their numbers (or grouped and sorted like the cards of a list), with what they cost and a way to send one or all of them to a
// wantlist. The counting is core/set-missing.ts; the card list of the set comes from plugin/set-cards.ts. Only a collector number that the set
// itself prints can be missing: nothing is added to the list here.

// Tiles drawn at once; the next ones follow as the end comes near (a set counted with its variants can miss hundreds of cards).
const TILES_PER_BATCH = 120;

export class MissingCardsModal extends Modal {
	private plugin: MTGCollectionPlugin;
	private listId: string;
	private onClosed: () => void;
	private bodyEl!: HTMLElement;
	// The cards of the set once read, and the code they belong to.
	private cards: ScryfallCard[] | null = null;
	private cardsCode = "";
	private isShown = false;
	private observer: IntersectionObserver | null = null;
	// How many tiles are drawn: kept when the view is drawn again after an action, so that it does not jump back.
	private drawnCount = TILES_PER_BATCH;

	constructor(app: App, plugin: MTGCollectionPlugin, listId: string, onClosed: () => void) {
		super(app);
		this.plugin = plugin;
		this.listId = listId;
		this.onClosed = onClosed;
	}

	onOpen() {
		applyModalOpenAnimation(this);
		addModalCloseButton(this);
		this.modalEl.addClass("mtg-missing-modal");
		this.contentEl.addClass("mtg-missing");
		this.isShown = true;
		this.bodyEl = this.contentEl.createDiv({ cls: "mtg-missing-body" });
		void this.load();
	}

	close() {
		closeModalAnimated(this, () => super.close());
	}

	onClose() {
		this.isShown = false;
		this.observer?.disconnect();
		this.observer = null;
		this.contentEl.empty();
		this.onClosed();
	}

	// The list and its link as they are now: both can change while the window is open (another device, the settings of the list).
	private linkedList(): { list: CollectionList; set: LinkedSet } | null {
		const list = this.plugin.settings.lists.find((l) => l.id === this.listId);
		return list?.linkedSet && !list.isInbox ? { list, set: list.linkedSet } : null;
	}

	private drawTitle(parent: HTMLElement, set: LinkedSet) {
		parent.createEl("h2", { text: "Missing cards", cls: "mtg-missing-title" });
		parent.createDiv({ cls: "mtg-missing-set", text: `${set.name} (${set.code.toUpperCase()})` });
	}

	private showMessage(text: string, retry?: () => void) {
		this.observer?.disconnect();
		this.bodyEl.empty();
		const linked = this.linkedList();
		if (linked) this.drawTitle(this.bodyEl, linked.set);
		this.bodyEl.createEl("p", { cls: "mtg-status", text });
		if (retry) {
			const button = this.bodyEl.createEl("button", { text: "Try again", cls: "mtg-search-add-btn mtg-missing-retry" });
			button.addEventListener("click", retry);
		}
	}

	private async load() {
		const linked = this.linkedList();
		if (!linked) {
			this.showMessage("This list is no longer linked to a set.");
			return;
		}
		const { code } = linked.set;
		this.showMessage("Loading the cards of the set…");
		const progressEl = this.bodyEl.querySelector<HTMLElement>(".mtg-status");
		// The sizes tell where the base set ends; asked here too in case the list view has not had them yet.
		this.plugin.ensureSetSizes();
		const [cards] = await Promise.all([
			this.plugin.getSetCards(code, (loaded, total) => progressEl?.setText(`Loading the cards of the set… ${formatCount(loaded)} of ${formatCount(total)}`)),
			this.plugin.setSizesInFlight ?? Promise.resolve(),
		]);
		if (!this.isShown) return;
		if (!cards) {
			this.showMessage("The cards of this set could not be loaded. Check your connection.", () => void this.load());
			return;
		}
		if (cards.length === 0) {
			this.showMessage("Scryfall lists no card for this set.");
			return;
		}
		this.cards = cards;
		this.cardsCode = code;
		this.draw();
	}

	private report(set: LinkedSet): MissingReport {
		const { settings } = this.plugin;
		return missingReport({
			setCards: this.cards ?? [],
			code: set.code,
			size: this.plugin.setSizes?.sets.get(set.code),
			includeVariants: !!set.includeVariants,
			listId: this.listId,
			collection: settings.collection,
			lists: settings.lists,
			wantlist: settings.wantlist,
			currency: settings.priceCurrency,
		});
	}

	private draw() {
		const linked = this.linkedList();
		if (!linked || linked.set.code !== this.cardsCode) {
			// Unlinked, or linked to another set since the cards were read.
			void this.load();
			return;
		}
		const scrollTop = this.bodyEl.scrollTop;
		const contentScrollTop = this.contentEl.scrollTop;
		this.observer?.disconnect();
		this.bodyEl.empty();

		const { set } = linked;
		const report = this.report(set);
		const currency = this.plugin.settings.priceCurrency;

		const head = this.bodyEl.createDiv({ cls: "mtg-missing-head" });
		this.drawTitle(head, set);
		const goalName = report.wholeSet ? "the whole set" : "the base set";
		head.createDiv({
			cls: "mtg-missing-count",
			text: `${formatCount(report.owned)} of ${formatCount(report.goal)} cards of ${goalName} in this list · ${formatCount(report.missing.length)} missing`,
		});
		// A set can have no base size yet (the sizes could not be read): say that the whole set is counted for that reason.
		if (!this.plugin.setSizes) {
			head.createDiv({ cls: "mtg-missing-note", text: "The set sizes could not be loaded, so every card of the set is counted." });
		}
		if (report.missing.length > 0) {
			const unpriced = report.unpriced > 0 ? ` · ${formatCount(report.unpriced)} without a price` : "";
			const cost = head.createDiv({
				cls: "mtg-missing-cost",
				text: `Cost to complete: ${formatMoney(report.cost, currency)}${unpriced}`,
			});
			const how = `Scryfall prices in ${CURRENCY_LABELS[currency].name}, one regular copy of each card (another finish when there is no regular one).`;
			cost.setAttribute("title", how);
			head.createDiv({ cls: "mtg-missing-note", text: how });
		}

		const controls = head.createDiv({ cls: "mtg-missing-controls" });
		if (report.hasVariants) {
			const label = controls.createEl("label", { cls: "mtg-missing-variants" });
			const box = label.createEl("input", { type: "checkbox" });
			box.checked = !!set.includeVariants;
			label.createSpan({ text: "Count the variants too" });
			label.setAttribute("title", "Showcase, extended art, borderless and every other card past the base set. Kept for this list.");
			box.addEventListener("change", () => {
				this.plugin.setListIncludeVariants(this.listId, box.checked);
				this.drawnCount = TILES_PER_BATCH;
				this.plugin.refreshOpenViews();
				this.draw();
			});
		}
		if (report.missing.length > 0) {
			const sendAll = controls.createEl("button", { text: "Add all to a wantlist", cls: "mtg-search-add-btn mtg-missing-send-all" });
			sendAll.addEventListener("click", () => this.pickWantlist(report.missing.map((m) => m.card)));
		}

		if (report.missing.length === 0) {
			this.bodyEl.createDiv({ cls: "mtg-missing-complete", text: `This list holds every card of ${goalName}.` });
			return;
		}
		const { settings } = this.plugin;
		const arrangement = missingArrangement({
			groupBy: settings.missingGroupBy,
			sortBy: settings.missingSortBy,
			groupReverse: settings.missingGroupReverse,
			sortReverse: settings.missingSortReverse,
		});
		this.drawArrangeBar(head, arrangement);
		this.drawGroups(arrangeMissing(report.missing, arrangement), report.missing.length);
		this.bodyEl.scrollTop = scrollTop;
		this.contentEl.scrollTop = contentScrollTop;
	}

	// "Group by" and "Sort by" as above the cards of a list (view/group-sort-bar.ts), with this window's own choices, kept on this device.
	private drawArrangeBar(parent: HTMLElement, how: MissingArrangement) {
		const { settings } = this.plugin;
		const bar = parent.createDiv({ cls: "mtg-groupsort-row mtg-missing-arrange" });
		this.drawChoice(bar, {
			label: "Group by ",
			icon: "circle-dot",
			options: MISSING_GROUP_BY_OPTIONS,
			value: how.groupBy,
			pick: (value) => (settings.missingGroupBy = value),
			reverseTitle: "Reverse group order",
			reversed: how.groupReverse,
			reverse: () => (settings.missingGroupReverse = !how.groupReverse),
		});
		this.drawChoice(bar, {
			label: "Sort by ",
			icon: "list-filter",
			options: MISSING_SORT_BY_OPTIONS,
			value: how.sortBy,
			pick: (value) => (settings.missingSortBy = value),
			reverseTitle: "Reverse sort order",
			reversed: how.sortReverse,
			reverse: () => (settings.missingSortReverse = !how.sortReverse),
		});
	}

	// One pill and its reverse button.
	private drawChoice<T extends string>(
		bar: HTMLElement,
		choice: {
			label: string;
			icon: string;
			options: { value: T; label: string }[];
			value: T;
			pick: (value: T) => void;
			reverseTitle: string;
			reversed: boolean;
			reverse: () => void;
		}
	) {
		const apply = (change: () => void) => {
			change();
			void this.plugin.saveSettings();
			this.drawnCount = TILES_PER_BATCH;
			this.draw();
		};
		const cluster = bar.createDiv({ cls: "mtg-groupsort-cluster" });
		const button = cluster.createDiv({ cls: "mtg-groupsort-btn" });
		setIcon(button.createSpan({ cls: "mtg-groupsort-icon" }), choice.icon);
		button.createSpan({ text: choice.label });
		button.createSpan({ cls: "mtg-groupsort-value", text: choice.options.find((o) => o.value === choice.value)?.label ?? "" });
		button.addEventListener("click", (evt) => {
			evt.stopPropagation();
			openPickerMenu(
				button,
				choice.options.map((option) => ({
					render: (el) => el.createSpan({ text: option.label }),
					onSelect: () => apply(() => choice.pick(option.value)),
				})),
				{ keepInWindow: true }
			);
		});
		const reverseButton = cluster.createDiv({ cls: "mtg-groupsort-reverse-btn" });
		setIcon(reverseButton, "arrow-up-down");
		reverseButton.setAttribute("title", choice.reverseTitle);
		reverseButton.toggleClass("is-active", choice.reversed);
		reverseButton.addEventListener("click", () => apply(choice.reverse));
	}

	// The tiles, under a header per group when the cards are grouped, drawn in batches as the end comes near.
	private drawGroups(groups: MissingGroup[], total: number) {
		const listEl = this.bodyEl.createDiv({ cls: "mtg-missing-list" });
		const wantlistNames = new Map(this.plugin.settings.wantlists.map((w) => [w.id, w.name]));
		const currency = this.plugin.settings.priceCurrency;
		let drawn = 0;
		let groupIndex = 0;
		let cardIndex = 0;
		let grid: HTMLElement | null = null;
		const drawUpTo = (count: number) => {
			while (drawn < count && groupIndex < groups.length) {
				const group = groups[groupIndex];
				if (!grid) {
					if (group.label !== "") {
						const header = listEl.createDiv({ cls: "mtg-missing-group-header" });
						header.createDiv({ cls: "mtg-missing-group-label", text: group.label });
						header.createDiv({ cls: "mtg-missing-group-meta", text: describeMissingGroup(group, currency) });
					}
					grid = listEl.createDiv({ cls: "mtg-missing-grid" });
				}
				this.drawTile(grid, group.cards[cardIndex], wantlistNames);
				drawn++;
				cardIndex++;
				if (cardIndex >= group.cards.length) {
					groupIndex++;
					cardIndex = 0;
					grid = null;
				}
			}
		};
		drawUpTo(this.drawnCount);
		if (drawn >= total) return;

		const sentinel = this.bodyEl.createDiv({ cls: "mtg-load-more-sentinel" });
		this.observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting)) return;
				this.drawnCount += TILES_PER_BATCH;
				drawUpTo(this.drawnCount);
				if (drawn >= total) {
					this.observer?.disconnect();
					sentinel.remove();
				} else {
					// An observer only speaks when the state changes: watched again in case the end is still in view.
					this.observer?.unobserve(sentinel);
					this.observer?.observe(sentinel);
				}
			},
			// The window's content is the scroller: the margin only reaches ahead of it when it is named as the root.
			{ root: this.contentEl, rootMargin: "600px" }
		);
		this.observer.observe(sentinel);
	}

	private drawTile(grid: HTMLElement, missing: MissingCard, wantlistNames: Map<string, string>) {
		const { card } = missing;
		const tile = grid.createDiv({ cls: "mtg-missing-tile" });
		const picture = tile.createDiv({ cls: "mtg-missing-picture" });
		const url = getImageUrl(card);
		if (url) picture.createEl("img", { attr: { src: url, alt: card.name, loading: "lazy" } });

		tile.createDiv({ cls: "mtg-missing-name", text: `#${missing.slot} ${card.name}`, attr: { title: card.name } });
		// The "+" sits under the picture, beside the price: on the card it covered the mana cost.
		const foot = tile.createDiv({ cls: "mtg-missing-foot" });
		const price = missing.price === null ? "—" : formatMoney(missing.price, this.plugin.settings.priceCurrency);
		foot.createDiv({ cls: "mtg-missing-price", text: price });
		const want = foot.createEl("button", { cls: "mtg-missing-want" });
		setIcon(want, "plus");
		want.setAttribute("title", "Add to a wantlist");
		want.setAttribute("aria-label", `Add ${card.name} to a wantlist`);
		want.addEventListener("click", () => this.pickWantlist([card]));
		if (missing.heldIn.length > 0) {
			const text = `You have it in ${missing.heldIn.join(", ")}`;
			tile.createDiv({ cls: "mtg-missing-flag is-held", text, attr: { title: text } });
		}
		const wantedIn = missing.wantedIn.map((id) => wantlistNames.get(id)).filter((name): name is string => name !== undefined);
		if (wantedIn.length > 0) {
			const text = `On wantlist ${wantedIn.join(", ")}`;
			tile.createDiv({ cls: "mtg-missing-flag is-wanted", text, attr: { title: text } });
		}
	}

	private pickWantlist(cards: ScryfallCard[]) {
		const { settings } = this.plugin;
		// The Inbox first, as everywhere a wantlist is chosen; the others by name.
		const summaries = groupByWantlist(settings.wantlists, settings.wantlist, settings.priceCurrency);
		const isInbox = (id: string) => !!settings.wantlists.find((w) => w.id === id)?.isInbox;
		summaries.sort((a, b) => Number(isInbox(b.id)) - Number(isInbox(a.id)));
		const single = cards.length === 1;
		new SelectListModal(
			this.app,
			this.plugin,
			summaries,
			single ? cards[0].name : `${formatCount(cards.length)} missing cards`,
			"wantlist",
			(wantlistId) => this.send(cards, wantlistId),
			!single
		).open();
	}

	private send(cards: ScryfallCard[], wantlistId: string) {
		const name = this.plugin.settings.wantlists.find((w) => w.id === wantlistId)?.name ?? "the wantlist";
		const { added, alreadyThere } = this.plugin.addMissingCardsToWantlist(cards, wantlistId);
		if (cards.length === 1) {
			new Notice(added ? `Added "${cards[0].name}" to ${name}.` : `"${cards[0].name}" is already on ${name}.`);
		} else {
			const already = alreadyThere > 0 ? ` ${formatCount(alreadyThere)} already there.` : "";
			new Notice(`Added ${formatCount(added)} card${added === 1 ? "" : "s"} to ${name}.${already}`);
		}
		if (this.isShown) this.draw();
	}
}
