import { App, Modal, Notice, setIcon } from "obsidian";
import type MTGCollectionPlugin from "../plugin";
import type { MTGCollectionView } from "../view";
import type { CardbaseMover } from "../api/cardbase";
import { CARDBASE_VENDOR_LABELS, CARDBASE_FINISH_LABELS } from "../api/cardbase";
import {
	applySvgColor,
	fetchScryfallCollection,
	getArtCropUrl,
	getImageUrl,
	getRarityColor,
	type ScryfallCard,
	type ScryfallImmutableSnapshot,
} from "../api/scryfall";
import { artworkUrl, finishHasFoilLook, isAlphaSet, type Finish } from "../core/card-model";
import { cardManaCost } from "../core/card-faces";
import { getDeckCardFinish, isDeckCardOwned } from "../core/data-model";
import { formatCardPrice, formatMoney, groupByWantlist, toDeckPricedCard, type PricedCard } from "../core/price";
import { groupThousands } from "../core/number-format";
import {
	BackgroundCrossfader,
	arrangePanelForArt,
	ensureCloseButton,
	moveNavHeaderBelowArt,
	renderArtCredit,
	renderLoadingDots,
	setupCardTilt,
	setupDoubleFacedFlip,
	setupPanelScrollFade,
	setupSplitCardRotation,
	usesArtHeader,
	type ArtCredit,
} from "../ui/card-detail-fx";
import { applyCardWindowLayout, markCardWithTwoNames, watchCardWindowLayout } from "../ui/card-window-layout";
import { addFullCardButton, resolveFullCardUrl } from "../ui/full-card-view";
import { applyModalOpenAnimation, closeModalAnimated } from "../ui/modal-animation";
import { setSvgMarkup } from "../ui/svg-markup";
import { SelectListModal } from "./add-cards-modal";
import {
	renderCardDescriptionBox,
	renderCardNavHeader,
	renderCopiesInListsBox,
	renderLegalFormatsBox,
	renderPriceHistoryBox,
	renderStorePricesBox,
	type CopyTile,
	type DetailBoxHost,
	type LegalFormatsState,
} from "./shared-detail-boxes";

/* -------------------------------------------------------------------------- */
/*  The window of a market mover that is not in the collection. It looks like  */
/*  the card detail windows (same frame, same boxes), but there is no row of   */
/*  the collection behind it: nothing about a copy is edited here, and a       */
/*  CollectionCard is never faked to open the real window (its controls would  */
/*  write a stray entry). The one action is "Add to wantlist".                 */
/* -------------------------------------------------------------------------- */

// The finish a mover's price is about.
function moverFinish(mover: CardbaseMover): Finish {
	return mover.finish === "foil" ? "foiled" : mover.finish === "etched" ? "etched" : "regular";
}

// What the price boxes read. Before Scryfall answers there is no price, only the finish.
function pricedCardOf(card: ScryfallCard | null, finish: Finish): PricedCard {
	return {
		finish,
		priceUsd: card?.prices?.usd ?? "",
		priceUsdFoil: card?.prices?.usd_foil ?? "",
		priceEur: card?.prices?.eur ?? "",
		priceEurFoil: card?.prices?.eur_foil ?? "",
		priceUsdEtched: card?.prices?.usd_etched ?? "",
		priceEurEtched: card?.prices?.eur_etched ?? "",
		count: 1,
	};
}

export class CardPreviewModal extends Modal {
	private plugin: MTGCollectionPlugin;
	private view: MTGCollectionView;
	private mover: CardbaseMover;
	// What Home already holds of the card: enough to draw the window at once. No price and no artist.
	private snapshot: ScryfallImmutableSnapshot | undefined;
	// The whole card, asked from Scryfall when the window opens: its prices, its artist, and what a wantlist row is made of.
	private card: ScryfallCard | null = null;
	private cardRequest: Promise<ScryfallCard | null> | null = null;
	private closed = false;
	private bg = new BackgroundCrossfader();
	private stopWatchingLayout: (() => void) | null = null;
	private legalFormatsState: LegalFormatsState = { shownFor: null };
	private flipped = false;
	private splitRotated = false;
	// The places of the last draw() that are filled later.
	private artCredit: ArtCredit | null = null;
	private storeWait: HTMLElement | null = null;
	private copiesRow: HTMLElement | null = null;
	private rowBeforeCopies: HTMLElement | null = null;

	constructor(
		app: App,
		plugin: MTGCollectionPlugin,
		view: MTGCollectionView,
		mover: CardbaseMover,
		snapshot: ScryfallImmutableSnapshot | undefined
	) {
		super(app);
		this.plugin = plugin;
		this.view = view;
		this.mover = mover;
		this.snapshot = snapshot;
	}

	onOpen() {
		this.modalEl.addClass("mtg-card-detail-modal-frame");
		// The close button is the card windows' own, inside the content (see CardDetailModal).
		this.modalEl.addClass("mtg-modal-hides-native-close");
		applyModalOpenAnimation(this);
		this.stopWatchingLayout = watchCardWindowLayout(this.modalEl, () => {
			this.bg.clear();
			this.draw();
		});
		// Asked before the first drawing, which holds a place for the store prices only while the answer is on its way.
		const loading = this.loadCard();
		this.draw();
		void loading.then(() => this.showLoadedCard());
	}

	close() {
		closeModalAnimated(this, () => super.close());
	}

	onClose() {
		this.closed = true;
		this.stopWatchingLayout?.();
		this.contentEl.empty();
	}

	// One request at a time, and asked again after a failure (the "Add to wantlist" button).
	private loadCard(): Promise<ScryfallCard | null> {
		if (this.card) return Promise.resolve(this.card);
		const id = this.mover.scryfallId;
		this.cardRequest ??= fetchScryfallCollection([id])
			.then((cards) => cards.get(id) ?? null)
			.catch(() => null)
			.then((card) => {
				this.card = card;
				this.cardRequest = null;
				return card;
			});
		return this.cardRequest;
	}

	private showLoadedCard() {
		if (this.closed) return;
		const card = this.card;
		if (!card) {
			// Offline or refused: the window keeps what it has, without the store prices.
			this.storeWait?.remove();
			this.storeWait = null;
			return;
		}
		// Without a snapshot the first drawing had nothing but the name.
		if (!this.snapshot) {
			this.draw();
			return;
		}
		this.artCredit?.setFrontArtist(card.artist);
		const panel = this.storeWait?.parentElement;
		if (!this.storeWait || !panel) return;
		this.renderStorePrices(panel, card);
		this.storeWait.replaceWith(panel.lastElementChild!);
		this.storeWait = null;
	}

	private draw() {
		const { contentEl, mover } = this;
		const shown = this.card ?? this.snapshot;
		applyCardWindowLayout(this.modalEl);
		this.bg.clearSiblingsIn(contentEl);
		contentEl.addClass("mtg-card-detail-modal");
		contentEl.addClass("mtg-card-detail-modal-fixed-height");
		contentEl.addClass("mtg-card-preview-modal");
		const imageUrl = shown ? getImageUrl(shown) : "";
		const artCropUrl = shown ? getArtCropUrl(shown) : "";
		// Phone: full-screen window, artwork alone as a banner (see CardDetailModal).
		const artMode = usesArtHeader({ imageUrl, artCropUrl });
		contentEl.toggleClass("mtg-card-detail-art-mode", artMode);

		ensureCloseButton(contentEl, () => this.close());
		if (artCropUrl) this.bg.update(contentEl, artworkUrl({ artCropUrl }));
		else this.bg.clear();

		// The name alone: the arrows stay hidden, there is nothing to walk through.
		renderCardNavHeader(contentEl, {
			cards: [mover],
			currentIndex: -1,
			name: mover.name,
			isAnimating: () => false,
			setAnimating: () => {},
			goTo: () => {},
		});

		const layout = contentEl.createDiv({ cls: "mtg-card-detail-layout" });
		const imageColumn = layout.createDiv({ cls: "mtg-card-detail-image-column" });
		markCardWithTwoNames(imageColumn, mover.name);
		if (imageUrl) this.drawCardImage(contentEl, imageColumn, imageUrl, artCropUrl, artMode, isAlphaSet(shown?.set ?? ""));

		const panel = layout.createDiv({ cls: "mtg-card-detail-panel" });
		if (artMode) moveNavHeaderBelowArt(contentEl, panel);
		this.artCredit = artMode ? renderArtCredit(layout, this.card?.artist) : null;

		const setRow = this.drawSetRow(panel, shown);
		this.drawAddButton(panel);
		this.rowBeforeCopies = this.drawPriceMove(panel);
		const { scryfallId } = mover;
		this.copiesRow = null;
		this.drawCopies();
		this.storeWait = null;
		if (this.card) this.renderStorePrices(panel, this.card);
		else if (this.cardRequest) this.storeWait = this.drawStoreWait(panel);
		renderPriceHistoryBox(
			this.detailHost(),
			panel,
			{ scryfallId, finish: moverFinish(mover), pricedCard: pricedCardOf(this.card, moverFinish(mover)) },
			() => {}
		);
		// Under the prices, unlike a card window: the 23 formats are tall, and the prices are why this window was opened.
		renderLegalFormatsBox(this.detailHost(), panel, { scryfallId }, this.legalFormatsState);
		renderCardDescriptionBox(this.detailHost(), panel, {
			scryfallId,
			typeLine: shown?.type_line ?? "",
			manaCost: shown ? (cardManaCost(shown) ?? "") : "",
		});
		if (artMode) arrangePanelForArt(panel, setRow, [], null);
		setupPanelScrollFade(panel);
	}

	private drawCardImage(
		contentEl: HTMLElement,
		imageColumn: HTMLElement,
		imageUrl: string,
		artCropUrl: string,
		artMode: boolean,
		isAlpha: boolean
	) {
		const { scryfallId } = this.mover;
		const finish = moverFinish(this.mover);
		// Above the picture, as in the card windows: the whole card, when the phone shows the artwork alone.
		if (artMode) {
			const imageIcons = imageColumn.createDiv({ cls: "mtg-card-detail-image-icons" });
			addFullCardButton(
				imageIcons,
				contentEl,
				() => resolveFullCardUrl((id) => this.plugin.getCardFaceImages(id), scryfallId, this.flipped, imageUrl),
				{ alpha: isAlpha }
			);
		}
		const viewport = imageColumn.createDiv({ cls: "mtg-card-detail-nav-viewport" });
		const imageWrap = viewport.createDiv({
			cls: isAlpha ? "mtg-card-detail-image-wrap mtg-card-detail-image-wrap-alpha" : "mtg-card-detail-image-wrap",
		});
		const tilt = imageWrap.createDiv({ cls: "mtg-card-detail-tilt" });
		tilt.createEl("img", {
			cls: "mtg-card-detail-image",
			attr: { src: artMode ? artworkUrl({ artCropUrl }) : imageUrl },
		});
		if (finishHasFoilLook(finish)) {
			const etched = finish === "etched";
			tilt.createDiv({ cls: etched ? "mtg-foil-overlay-etched" : "mtg-foil-overlay mtg-foil-overlay-large" });
			tilt.createDiv({ cls: etched ? "mtg-card-detail-holo-shine-etched" : "mtg-card-detail-holo-shine" });
			tilt.createDiv({ cls: "mtg-card-detail-holo-sweep" });
		}
		setupCardTilt(imageWrap, tilt);

		void this.plugin.getCardFaceImages(scryfallId).then((images) => {
			// Art mode flips to the back face's artwork; no art for it = no button.
			const backUrl = artMode ? images?.backArt : images?.back;
			if (!images || !backUrl || !tilt.isConnected) return;
			this.artCredit?.setBackArtist(images.backArtist);
			this.artCredit?.showFace(this.flipped);
			setupDoubleFacedFlip(imageColumn, tilt, backUrl, this.flipped, (flipped) => {
				this.flipped = flipped;
				this.artCredit?.showFace(flipped);
			});
		});
		void this.plugin.getSplitCardInfo(scryfallId).then((info) => {
			// No text to turn 90° to read on the artwork: no rotation button in art mode.
			if (!info || artMode || !tilt.isConnected) return;
			setupSplitCardRotation(imageColumn, tilt, this.splitRotated, (rotated) => {
				this.splitRotated = rotated;
			});
		});
	}

	// Set, symbol and collector number. Nothing to choose here, unlike a row's "View all versions".
	private drawSetRow(panel: HTMLElement, shown: ScryfallCard | ScryfallImmutableSnapshot | null | undefined): HTMLElement {
		const row = panel.createDiv({ cls: "mtg-card-detail-header-row" });
		const setBox = row.createDiv({ cls: "mtg-card-detail-box mtg-card-detail-set-box mtg-card-detail-set-box-one-line" });
		const setBadge = setBox.createDiv({ cls: "mtg-card-detail-set-badge" });
		if (!shown) return row;
		const { set, rarity } = shown;
		void this.plugin.getSetIconSvg(set).then((svg) => {
			if (!svg) return;
			setSvgMarkup(setBadge, svg);
			const svgEl = setBadge.querySelector("svg");
			if (svgEl) {
				svgEl.setAttribute("width", "20");
				svgEl.setAttribute("height", "20");
			}
			applySvgColor(setBadge, getRarityColor(rarity));
		});
		setBox.createDiv({ cls: "mtg-card-detail-set-box-name", text: shown.set_name });
		setBox.createDiv({
			cls: "mtg-card-detail-set-box-code",
			text: `${set.toUpperCase()} #${shown.collector_number}`,
		});
		return row;
	}

	private drawAddButton(panel: HTMLElement) {
		const actions = panel.createDiv({ cls: "mtg-card-detail-actions" });
		const button = actions.createEl("button", { text: "Add to wantlist", cls: "mtg-search-add-btn" });
		button.addEventListener("click", () => void this.addToWantlist(button));
	}

	private async addToWantlist(button: HTMLButtonElement) {
		button.disabled = true;
		const card = await this.loadCard();
		button.disabled = false;
		if (this.closed) return;
		if (!card) {
			new Notice("Couldn't reach Scryfall. Check your connection and try again.");
			return;
		}
		const { settings } = this.plugin;
		// The Inbox first, as everywhere a wantlist is chosen.
		const summaries = groupByWantlist(settings.wantlists, settings.wantlist, settings.priceCurrency);
		const isInbox = (id: string) => !!settings.wantlists.find((w) => w.id === id)?.isInbox;
		summaries.sort((a, b) => Number(isInbox(b.id)) - Number(isInbox(a.id)));
		new SelectListModal(this.app, this.plugin, summaries, card.name, "wantlist", (wantlistId) => {
			const name = this.plugin.settings.wantlists.find((w) => w.id === wantlistId)?.name ?? "the wantlist";
			this.plugin.addCardToWantlist(card, wantlistId, { finish: moverFinish(this.mover) });
			new Notice(`Added "${card.name}" to ${name}.`);
			this.view.render();
			if (!this.closed) this.drawCopies();
		}).open();
	}

	// The price move that brought the person here.
	private drawPriceMove(panel: HTMLElement): HTMLElement {
		const { mover } = this;
		const row = panel.createDiv({ cls: "mtg-card-detail-box-row" });
		const box = row.createDiv({ cls: "mtg-card-detail-box mtg-card-preview-price-box" });
		box.createDiv({ cls: "mtg-card-detail-finish-label", text: "Market trends" });
		// Title, then content, as in the boxes around it.
		const body = box.createDiv();
		body.createDiv({
			cls: "mtg-card-preview-price-meta",
			text: `${CARDBASE_VENDOR_LABELS[mover.vendor]} · ${CARDBASE_FINISH_LABELS[mover.finish] ?? mover.finish}`,
		});

		// In the market's own currency, as measured.
		const currency = mover.currency.toLowerCase() === "eur" ? "eur" : "usd";
		const priceRow = body.createDiv({ cls: "mtg-card-preview-price-row" });
		priceRow.createSpan({
			cls: "mtg-card-preview-price-amounts",
			text: `${formatMoney(mover.priceFrom, currency)} → ${formatMoney(mover.priceTo, currency)}`,
		});
		const up = mover.changePct >= 0;
		const change = priceRow.createDiv({ cls: `mtg-home-trends-row-change ${up ? "is-up" : "is-down"}` });
		setIcon(change.createSpan({ cls: "mtg-home-trends-row-change-icon" }), up ? "arrow-up" : "arrow-down");
		change.createSpan({ text: `${mover.changePct > 0 ? "+" : ""}${groupThousands(mover.changePct.toFixed(1))}%` });
		return row;
	}

	// Stands where the store prices go until the card's own price is known.
	private drawStoreWait(panel: HTMLElement): HTMLElement {
		const row = panel.createDiv({ cls: "mtg-card-detail-box-row" });
		const box = row.createDiv({ cls: "mtg-card-detail-box mtg-store-prices-box mtg-card-preview-store-wait" });
		box.createDiv({ cls: "mtg-card-detail-finish-label", text: "Store prices" });
		renderLoadingDots(box.createDiv({ cls: "mtg-card-preview-store-wait-body" }));
		return row;
	}

	private renderStorePrices(panel: HTMLElement, card: ScryfallCard) {
		const finish = moverFinish(this.mover);
		renderStorePricesBox(this.detailHost(), panel, {
			scryfallId: this.mover.scryfallId,
			name: card.name,
			finish,
			pricedCard: pricedCardOf(card, finish),
			setCode: card.set,
			collectorNumber: card.collector_number,
		});
	}

	// Where the same card (by name) already is, in the three sections. No box when it is nowhere.
	private drawCopies() {
		const panel = this.rowBeforeCopies?.parentElement;
		if (!panel || !this.rowBeforeCopies) return;
		this.copiesRow?.remove();
		this.copiesRow = null;
		const tiles = this.copyTiles();
		if (tiles.length === 0) return;
		renderCopiesInListsBox(panel, null, tiles, () => {});
		this.copiesRow = panel.lastElementChild as HTMLElement;
		this.rowBeforeCopies.after(this.copiesRow);
	}

	private copyTiles(): CopyTile[] {
		const { settings } = this.plugin;
		const { name } = this.mover;
		const open = (show: () => void) => () => {
			this.close();
			show();
		};
		const tiles: CopyTile[] = [];
		settings.collection
			.filter((c) => c.name === name)
			.forEach((c) => {
				tiles.push({
					kind: "collection",
					sourceName: settings.lists.find((l) => l.id === c.listId)?.name ?? "",
					imageUrl: c.imageUrl,
					finish: c.finish,
					count: c.count,
					priceText: formatCardPrice(c, settings.priceCurrency),
					onClick: open(() => this.view.openCollectionCardDetailById(c.id)),
				});
			});
		settings.decks.forEach((deck) => {
			deck.cards
				.filter((c) => c.name === name)
				.forEach((c) => {
					tiles.push({
						kind: "deck",
						sourceName: deck.name,
						imageUrl: c.imageUrl,
						finish: getDeckCardFinish(c),
						count: c.count,
						priceText: formatCardPrice(toDeckPricedCard(c), settings.priceCurrency),
						wanted: !isDeckCardOwned(c),
						onClick: open(() => this.view.openDeckCardDetailById(deck.id, c.scryfallId)),
					});
				});
		});
		settings.wantlist
			.filter((c) => c.name === name)
			.forEach((c) => {
				tiles.push({
					kind: "wantlist",
					sourceName: settings.wantlists.find((w) => w.id === c.listId)?.name ?? "",
					imageUrl: c.imageUrl,
					finish: c.finish,
					count: c.count,
					priceText: formatCardPrice(c, settings.priceCurrency),
					onClick: open(() => this.view.openWantlistCardDetailById(c.id)),
				});
			});
		return tiles;
	}

	private detailHost(): DetailBoxHost {
		return { plugin: this.plugin, currentScryfallId: () => this.mover.scryfallId };
	}
}
