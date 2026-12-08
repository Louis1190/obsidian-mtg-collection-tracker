import { App, Modal, setIcon } from "obsidian";
import type MTGCollectionPlugin from "../plugin";
import type { MTGCollectionView } from "../view";
import {
	Deck,
	DeckCard,
	isDeckCardOwned,
	getDeckCardCategory,
	getDeckCardFinish,
	getDeckCardCondition,
	getDeckCardLanguage,
	getDeckCardFunction,
	DECK_BOARD_TABS,
} from "../core/data-model";
import { detectDeckCardFunction, DECK_FUNCTION_CATEGORIES } from "../core/deck-function";

// Options of the "Category" picker — DECK_BOARD_TABS (data-model.ts, "board
// tabs" above a deck's card list) rather than a list duplicated here: the
// two represent exactly the same concept (the 3 real values of
// DeckCardCategory), Commander is no longer part of it since 2026-09-07
// (see DeckCardCategory, data-model.ts — it is now a Function, chosen via
// the "Function" box right next to it).
import { ChangePrintingModal } from "./change-printing-modal";
import { CopyCardModal } from "./copy-card-modal";
import { GradingModal } from "./grading-modal";
import {
	BackgroundCrossfader,
	setupCardTilt,
	setupPanelScrollFade,
	cardbaseFinishOf,
	setupDoubleFacedFlip,
	setupSplitCardRotation,
	usesArtHeader,
	moveNavHeaderBelowArt,
	ensureCloseButton,
	holdPreviousBanner,
	arrangePanelForArt,
	renderArtCredit,
} from "../ui/card-detail-fx";
import { applyCardWindowLayout, watchCardWindowLayout, markCardWithTwoNames } from "../ui/card-window-layout";
import {
	artworkUrl,
	isAlphaSet,
	CONDITIONS,
	getCondition,
	getLanguage,
	languagePickerOptions,
	FINISH_OPTIONS,
	getFinishLabel,
	finishHasFoilLook,
} from "../core/card-model";
import { languageTooltip } from "../core/foreign-print";
import { NEIGHBOR_IMAGE_WINDOW } from "../plugin/neighbor-prefetch";
import { openPickerMenu } from "../ui/picker-menu";
import { addFullCardButton, resolveFullCardUrl } from "../ui/full-card-view";
import { createConditionIcon, createLanguageIcon, createFlagImg } from "../ui/option-icons";
import { applySvgColor, getRarityColor } from "../api/scryfall";
import { formatCardPrice, toDeckPricedCard } from "../core/price";
import { applyModalOpenAnimation, closeModalAnimated } from "../ui/modal-animation";
import { setSvgMarkup } from "../ui/svg-markup";
import {
	DetailBoxHost,
	LegalFormatsState,
	renderCardDescriptionBox,
	renderPriceHistoryBox,
	renderLegalFormatsBox,
	renderStorePricesBox,
	renderCopiesInListsBox,
	renderCardNavHeader,
	updateCardImage,
	updateCardNavName,
	CopyTile,
	type DetailDrawRefs,
} from "./shared-detail-boxes";

/* -------------------------------------------------------------------------- */
/* Deck card detail modal — same Finish/Language/Condition trio + */
/* Graded/Custom Price as CardDetailModal (My Decks/My Collection */
/* harmonization, 2026-08-25, explicitly requested). The "Deck" box opens */
/* CopyCardModal in "move" mode, and a dedicated "Copy card to…" box opens it */
/* in "copy" mode (same day, same harmonization) — CopyCardModal now accepts */
/* "deck" as a 3rd sourceKind, in addition to "collection"/"wantlist". Now */
/* also has its own "Copies in Lists" (2026-09-08, cross-section — see */
/* renderCopiesInListsBox further down; the carousel rendering is common to */
/* the three windows, shared-detail-boxes.ts) */
/* -------------------------------------------------------------------------- */

export class DeckCardDetailModal extends Modal {
	private plugin: MTGCollectionPlugin;
	private view: MTGCollectionView;
	private deck: Deck;
	private card: DeckCard;
	private confirmingDelete = false;
	private navCards: DeckCard[];
	private navAnimating = false;
	private bg = new BackgroundCrossfader();
	private stopWatchingLayout: (() => void) | null = null;
	// See CardDetailModal.copiesActiveTileMetaEl — same fix, same reason
	// (2026-09-08: this window now also has a "Copies in Lists" block, see
	// renderCopiesInListsBox further down).
	private copiesActiveTileMetaEl: HTMLElement | null = null;
	// See CardDetailModal.prefetchTimeout — same debounce, same reason.
	private prefetchTimeout: number | null = null;
	// Same idea for the rules text of the neighbouring cards (scheduleTextPrefetch): its own timer, since it must not wait
	// for the price history box (a proxy card has none) and starts from draw().
	private textPrefetchTimeout: number | null = null;
	private stopWatchingNames: (() => void) | undefined;
	// See CardDetailModal.flipped — same reasoning (3D "flip" button), reset
	// at the 2 places where this.card is reassigned further down.
	private flipped = false;
	// See CardDetailModal.splitRotated — same reasoning ("rotation" button of
	// split cards, async default), reset at the same 2 places.
	private splitRotated: boolean | null = null;
	// See CardDetailModal.legalFormatsShownFor — same mechanism (avoids
	// replaying the reveal fade on a redraw of the same already-resolved card)
	// and, as there, never reset on prev/next navigation: seeing an
	// already-resolved card again replays the fade once more, an accepted
	// trade-off rather than tracking every visited card.
	private legalFormatsState: LegalFormatsState = { shownFor: null };
	// See CardDetailModal.gradingExpanded/gradingJustOpened — same reasoning
	// identically (My Decks/My Collection harmonization, 2026-08-25),
	// recomputed at the same 2 places where this.card changes reference
	// further down (constructor + the 2 prev/next arrows). Still no 3rd point
	// as on the Collection/Wantlist side: "Copies in Lists" now exists here
	// too (2026-09-08), but systematically closes this window on click rather
	// than reassigning this.card in place (see renderCopiesInListsBox —
	// DeckCardDetailModal doesn't have the equivalent of navAnchorId to keep
	// "Card X of Y" consistent if this.card diverged from navCards), so there
	// is never an in-place reassignment to cover here.
	private gradingExpanded: boolean;
	private gradingJustOpened = false;

	constructor(
		app: App,
		plugin: MTGCollectionPlugin,
		view: MTGCollectionView,
		deck: Deck,
		card: DeckCard,
		navCards: DeckCard[] = []
	) {
		super(app);
		this.plugin = plugin;
		this.view = view;
		this.deck = deck;
		this.card = card;
		this.navCards = navCards;
		this.gradingExpanded = !!(card.gradingGrade != null || card.gradingLabel || card.customPrice);
	}

	onOpen() {
		this.modalEl.addClass("mtg-card-detail-modal-frame");
		// Hides Obsidian's native cross (class shared by all of the plugin's
		// modals that have their own custom cross — see modal-animation.ts): this
		// button itself lives in contentEl, rebuilt on every draw() (see below),
		// so NOT added via addModalCloseButton here — only this hiding class is
		// needed in onOpen().
		this.modalEl.addClass("mtg-modal-hides-native-close");
		// Opening fade + zoom, shared by all of the plugin's modals — see
		// modal-animation.ts.
		applyModalOpenAnimation(this);
		// A tablet turned while the window is open takes the other layout; the backdrop is of another kind in each (card-window-layout.ts).
		this.stopWatchingLayout = watchCardWindowLayout(this.modalEl, () => {
			this.bg.clear();
			this.draw();
		});
		// A printed name that arrives while the window is open (a language just chosen whose name was not known yet).
		this.stopWatchingNames = this.plugin.onPrintedNamesLearned(() => this.refreshNavName());
		this.draw();
	}

	// The card name under the arrows and the picture follow the copy's language and the "Card names" / "Card images" settings
	// without reopening the window.
	private refreshNavName() {
		updateCardNavName(this.contentEl, this.plugin.cardDisplayName(this.card));
		updateCardImage(this.contentEl, this.plugin.cardDisplayImage(this.card));
	}

	close() {
		closeModalAnimated(this, () => super.close());
	}

	private renderNavHeader(contentEl: HTMLElement) {
		renderCardNavHeader(contentEl, {
			cards: this.navCards,
			currentIndex: this.navCards.findIndex((c) => c.scryfallId === this.card.scryfallId),
			name: this.plugin.cardDisplayName(this.card),
			isAnimating: () => this.navAnimating,
			setAnimating: (animating) => {
				this.navAnimating = animating;
			},
			goTo: (card) => {
				this.card = card;
				this.gradingExpanded = !!(
					this.card.gradingGrade != null ||
					this.card.gradingLabel ||
					this.card.customPrice
				);
				this.flipped = false;
				this.splitRotated = null;
				this.draw();
			},
		});
	}

	draw() {
		const { contentEl } = this;
		// Full screen or floating, for the stylesheet (card-window-layout.ts).
		applyCardWindowLayout(this.modalEl);
		// We preserve the background layer (see BackgroundCrossfader): only a
		// selective clearing (not contentEl.empty()) allows the cross-fade between
		// two illustrations during previous/next navigation.
		this.bg.clearSiblingsIn(contentEl);
		contentEl.addClass("mtg-card-detail-modal");
		contentEl.addClass("mtg-card-detail-modal-fixed-height");
		// Phone: full-screen window, artwork alone as a banner — see CardDetailModal.
		const artMode = usesArtHeader(this.card);
		contentEl.toggleClass("mtg-card-detail-art-mode", artMode);

		ensureCloseButton(contentEl, () => this.close());

		// Blurred background: the artwork alone (art crop), not the whole card.
		if (this.card.artCropUrl) {
			this.bg.update(contentEl, artworkUrl(this.card));
		} else {
			this.bg.clear();
		}

		if (this.confirmingDelete) {
			this.drawDeleteConfirmation(contentEl);
			return;
		}

		this.renderNavHeader(contentEl);

		const layout = contentEl.createDiv({ cls: "mtg-card-detail-layout" });

		const isAlpha = isAlphaSet(this.card.setCode);
		const imageColumn = layout.createDiv({ cls: "mtg-card-detail-image-column" });
		markCardWithTwoNames(imageColumn, this.card.name);

		// The elements and values the pieces of draw() share (see DetailDrawRefs): only filled in by the piece that creates them.
		const refs: DetailDrawRefs = {
			condGlyphImageEl: null,
			condBtnImageEl: null,
			langFlagImageEl: null,
			langBtnImageEl: null,
			condValuePanelEl: null,
			langValuePanelEl: null,
			gradingWrapperEl: null,
			artCredit: null,
		};

		if (this.card.imageUrl) this.drawImageIcons(imageColumn, contentEl, artMode, isAlpha, refs);

		const viewport = imageColumn.createDiv({ cls: "mtg-card-detail-nav-viewport" });
		const imageWrap = viewport.createDiv({
			cls: isAlpha ? "mtg-card-detail-image-wrap mtg-card-detail-image-wrap-alpha" : "mtg-card-detail-image-wrap",
		});
		if (this.card.imageUrl) this.drawCardImage(imageColumn, imageWrap, contentEl, artMode, refs);

		const panel = layout.createDiv({ cls: "mtg-card-detail-panel" });
		if (artMode) moveNavHeaderBelowArt(contentEl, panel);
		// Last child of the layout, so it ends the scroll (Scryfall: artist + copyright next to an artwork shown alone).
		refs.artCredit = artMode ? renderArtCredit(layout, this.card.artist) : null;

		this.drawHeaderRow(panel);
		const { copyBox, gradingToggleBox } = this.drawAttributeRow(panel, refs);
		if (this.gradingExpanded) this.drawGradingBlock(panel, refs);
		const deckBoxRow = this.drawDeckBox(panel);
		this.drawBoardAndFunctionRow(panel);

		this.renderCopiesInListsBox(panel);
		this.renderLegalFormatsBox(panel);
		this.renderStorePricesBox(panel);
		this.renderPriceHistoryBox(panel);
		this.renderCardDescriptionBox(panel);
		if (artMode) arrangePanelForArt(panel, deckBoxRow, [copyBox, gradingToggleBox], refs.gradingWrapperEl);
		this.scheduleTextPrefetch();

		setupPanelScrollFade(panel);
	}

	// The "Remove this card?" screen: replaces the whole window until the user answers (the caller returns right after).
	private drawDeleteConfirmation(contentEl: HTMLElement) {
		const confirmWrap = contentEl.createDiv({ cls: "mtg-card-detail-confirm-wrap" });
		confirmWrap.createEl("h2", { text: "Remove this card?" });
		confirmWrap.createEl("p", {
			text: `Remove ${this.card.count}x "${this.card.name}" from "${this.deck.name}"? This cannot be undone.`,
			cls: "mtg-status",
		});
		const row = confirmWrap.createDiv({ cls: "mtg-svg-btn-row" });
		const yesBtn = row.createEl("button", {
			text: "Yes, remove",
			cls: "mtg-remove-btn",
		});
		yesBtn.addEventListener("click", () => {
			this.plugin.removeDeckCard(this.deck.id, this.card.scryfallId);
			this.close();
			this.view.render();
		});
		const noBtn = row.createEl("button", { text: "No, cancel" });
		noBtn.addEventListener("click", () => {
			this.confirmingDelete = false;
			this.draw();
		});
	}

	// Condition/language displayed in two places (icons above the image + panel boxes in the collapsible section) — see CardDetailModal for the full
	// reasoning, identical here. My Decks/My Collection harmonization, 2026-08-25: DeckCard now carries condition/language (see data-model.ts), found
	// here via deck.id + scryfallId (setDeckCardCondition/setDeckCardLanguage) rather than an id of its own, like changeDeckCardCount. The references
	// the pieces share (`refs`, see DetailDrawRefs) are only filled in if the corresponding element was actually created.
	private conditionPickerItems(refs: DetailDrawRefs) {
		return CONDITIONS.map((c) => ({
			render: (el: HTMLElement) => {
				createConditionIcon(el, c.value, "mtg-picker-condition-glyph");
				el.createSpan({ text: c.label });
			},
			onSelect: () => this.applyCondition(refs, c.value),
		}));
	}

	private applyCondition(refs: DetailDrawRefs, value: string) {
		this.plugin.setDeckCardCondition(this.deck.id, this.card.scryfallId, value);
		this.card.condition = value;
		if (refs.condBtnImageEl && refs.condGlyphImageEl) {
			refs.condGlyphImageEl.remove();
			refs.condGlyphImageEl = createConditionIcon(
				refs.condBtnImageEl,
				value,
				"mtg-card-detail-image-icon-glyph"
			);
			refs.condBtnImageEl.setAttribute("title", getCondition(value).label);
		}
		if (refs.condValuePanelEl) {
			refs.condValuePanelEl.setText(getCondition(value).label);
		}
		this.view.render();
	}

	private openLanguagePickerFrom(
		refs: DetailDrawRefs,
		anchor: HTMLElement,
		menuOptions?: { matchAnchorWidth?: boolean; menuClass?: string }
	) {
		void this.plugin
			.getAvailableLanguages(this.card.setCode, this.card.collectorNumber)
			.then((availableCodes) => {
				const options = languagePickerOptions(availableCodes);
				openPickerMenu(
					anchor,
					options.map((l) => ({
						render: (el: HTMLElement) => {
							createFlagImg(el, l.flag, "mtg-flag-img mtg-flag-img-inline");
							el.createSpan({ text: l.label });
						},
						onSelect: () => this.applyLanguage(refs, l.code),
					})),
					menuOptions
				);
			});
	}

	private applyLanguage(refs: DetailDrawRefs, code: string) {
		this.plugin.setDeckCardLanguage(this.deck.id, this.card.scryfallId, code);
		this.card.language = code;
		this.refreshNavName();
		const lang = getLanguage(code);
		if (refs.langBtnImageEl && refs.langFlagImageEl) {
			refs.langFlagImageEl.remove();
			refs.langFlagImageEl = createLanguageIcon(
				refs.langBtnImageEl,
				code,
				"mtg-card-detail-image-icon-flag",
				"mtg-card-detail-image-icon-glyph"
			);
			refs.langBtnImageEl.setAttribute("title", languageTooltip(code));
		}
		if (refs.langValuePanelEl) {
			refs.langValuePanelEl.setText(lang.label);
		}
		this.view.render();
	}

	// Condition/language above the image (the first two square buttons of the stack; a third one, the whole card, on a phone).
	private drawImageIcons(
		imageColumn: HTMLElement,
		contentEl: HTMLElement,
		artMode: boolean,
		isAlpha: boolean,
		refs: DetailDrawRefs
	) {
		const imageIcons = imageColumn.createDiv({ cls: "mtg-card-detail-image-icons" });

		const condBtn = imageIcons.createDiv({ cls: "mtg-card-detail-image-icon-btn" });
		refs.condGlyphImageEl = createConditionIcon(
			condBtn,
			getDeckCardCondition(this.card),
			"mtg-card-detail-image-icon-glyph"
		);
		condBtn.setAttribute("title", getCondition(getDeckCardCondition(this.card)).label);
		condBtn.addEventListener("click", (evt) => {
			evt.stopPropagation();
			openPickerMenu(condBtn, this.conditionPickerItems(refs));
		});
		refs.condBtnImageEl = condBtn;

		const langBtn = imageIcons.createDiv({ cls: "mtg-card-detail-image-icon-btn" });
		refs.langFlagImageEl = createLanguageIcon(
			langBtn,
			getDeckCardLanguage(this.card),
			"mtg-card-detail-image-icon-flag",
			"mtg-card-detail-image-icon-glyph"
		);
		langBtn.setAttribute("title", languageTooltip(getDeckCardLanguage(this.card)));
		langBtn.addEventListener("click", (evt) => {
			evt.stopPropagation();
			this.openLanguagePickerFrom(refs, langBtn);
		});
		refs.langBtnImageEl = langBtn;

		// Phone art mode shows the artwork alone: a third square button, under these two, shows the whole card.
		if (artMode) {
			addFullCardButton(imageIcons, contentEl, () =>
				resolveFullCardUrl(
					(id) => this.plugin.getCardFaceImages(id),
					this.card.scryfallId,
					this.flipped,
					this.plugin.cardDisplayImage(this.card)
				),
				{ alpha: isAlpha }
			);
		}
	}

	// The card's picture (or the artwork alone in art mode) with its tilt, foil layers, flip / rotate buttons and the "Wanted" ribbon.
	private drawCardImage(
		imageColumn: HTMLElement,
		imageWrap: HTMLElement,
		contentEl: HTMLElement,
		artMode: boolean,
		refs: DetailDrawRefs
	) {
		const finish = getDeckCardFinish(this.card);
		const tilt = imageWrap.createDiv({ cls: "mtg-card-detail-tilt" });
		const bannerImg = tilt.createEl("img", {
			cls: "mtg-card-detail-image",
			attr: { src: artMode ? artworkUrl(this.card) : this.plugin.cardDisplayImage(this.card) },
		});
		if (artMode) holdPreviousBanner(contentEl, tilt, bannerImg, artworkUrl(this.card));
		// Foil/holo color layers — see CardDetailModal for the full reasoning,
		// identical here since DeckCard carries a finish (harmonization
		// 2026-08-25).
		if (finishHasFoilLook(finish)) {
			tilt.createDiv({
				cls: finish === "etched" ? "mtg-foil-overlay-etched" : "mtg-foil-overlay mtg-foil-overlay-large",
			});
			tilt.createDiv({
				cls:
					finish === "surged"
						? "mtg-card-detail-holo-shine-surge"
						: finish === "etched"
							? "mtg-card-detail-holo-shine-etched"
							: "mtg-card-detail-holo-shine",
			});
			tilt.createDiv({ cls: "mtg-card-detail-holo-sweep" });
		}
		setupCardTilt(imageWrap, tilt);

		// 3D "flip" button — see CardDetailModal for the full reasoning (same
		// shared function, same staleness guard). Only needs scryfallId, hence
		// available here like for Price History/Card Text (and, since 2026-09-02,
		// the TCGplayer Store Prices column — DeckCard now carries its own cached
		// Scryfall price, see renderStorePricesBox further down).
		const flipRequestedId = this.card.scryfallId;
		void this.plugin.getCardFaceImages(flipRequestedId).then((images) => {
			if (!images || this.card.scryfallId !== flipRequestedId) return;
			// Art mode flips to the back face's artwork; no art for it = no button.
			const backUrl = artMode ? images.backArt : images.back;
			if (!backUrl) return;
			refs.artCredit?.setBackArtist(images.backArtist);
			refs.artCredit?.showFace(this.flipped);
			setupDoubleFacedFlip(imageColumn, tilt, backUrl, this.flipped, (flipped) => {
				this.flipped = flipped;
				refs.artCredit?.showFace(flipped);
			});
		});

		// "Rotation" button — see CardDetailModal for the full reasoning. Only
		// needs scryfallId, available here like for Price History/Card Text/the
		// flip above.
		const splitRequestedId = this.card.scryfallId;
		void this.plugin.getSplitCardInfo(splitRequestedId).then((info) => {
			// No text to turn 90° to read on the artwork: no rotation button in art mode.
			if (!info || artMode || this.card.scryfallId !== splitRequestedId) return;
			// Always portrait by default — see CardDetailModal.
			if (this.splitRotated === null) this.splitRotated = false;
			setupSplitCardRotation(imageColumn, tilt, this.splitRotated, (rotated) => {
				this.splitRotated = rotated;
			});
		});
		// Ribbon outside `tilt` (not a child): stays flat, pinned to the corner of
		// the wrap, rather than pivoting with the card in 3D.
		if (!isDeckCardOwned(this.card)) {
			imageWrap.createDiv({ cls: "mtg-thumb-wanted-ribbon", text: "Wanted" });
		}
	}

	// Set box ("View all versions") and the trash button.
	private drawHeaderRow(panel: HTMLElement) {
		const headerRow = panel.createDiv({ cls: "mtg-card-detail-header-row" });
		// Same clickable box → ChangePrintingModal as
		// CardDetailModal/WantlistCardDetailModal (mtg-card-detail-set-box-clickable, "View
		// all versions") — only existed here in its non-clickable form until now (DeckCard
		// has no id field of its own, see "Data model notes" in CLAUDE.md, which blocked
		// direct reuse of changeCollectionCardPrinting/changeWantlistCardPrinting);
		// changeDeckCardPrinting (plugin.ts) finds the row by scryfallId + category
		// instead, see its own comment.
		const setBox = headerRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-set-box mtg-card-detail-set-box-clickable",
		});
		setBox.setAttribute("title", "View all versions");
		const setBadge = setBox.createDiv({ cls: "mtg-card-detail-set-badge" });
		void this.plugin.getSetIconSvg(this.card.setCode).then((svg) => {
			if (!svg) return;
			setSvgMarkup(setBadge, svg);
			const svgEl = setBadge.querySelector("svg");
			if (svgEl) {
				svgEl.setAttribute("width", "20");
				svgEl.setAttribute("height", "20");
			}
			applySvgColor(setBadge, getRarityColor(this.card.rarity));
		});
		setBox.createDiv({ cls: "mtg-card-detail-set-box-name", text: this.card.setName });
		setBox.createDiv({ cls: "mtg-card-detail-set-box-versions", text: "View all versions" });
		setBox.createDiv({
			cls: "mtg-card-detail-set-box-code",
			text: `${this.card.setCode.toUpperCase()} #${this.card.collectorNumber}`,
		});
		setBox.addEventListener("click", () => {
			new ChangePrintingModal(
				this.app,
				this.plugin,
				{ name: this.card.name, scryfallId: this.card.scryfallId },
				() => {
					this.view.render();
					this.draw();
				},
				"deck",
				{ deckId: this.deck.id, category: getDeckCardCategory(this.card) }
			).open();
		});

		const deleteBtn = headerRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-icon-box mtg-delete-icon-btn",
		});
		setIcon(deleteBtn, "trash-2");
		deleteBtn.setAttribute("title", "Remove from deck");
		deleteBtn.addEventListener("click", () => {
			this.confirmingDelete = true;
			this.draw();
		});
	}

	// Quantity stepper, finish, copy-to and the grading toggle. Returns the two boxes the phone's art mode moves (arrangePanelForArt).
	private drawAttributeRow(panel: HTMLElement, refs: DetailDrawRefs) {
		const attrRow = panel.createDiv({
			cls: "mtg-card-detail-box-row mtg-card-detail-attr-row mtg-card-detail-attr-row-with-grading",
		});
		const qtyBox = attrRow.createDiv({ cls: "mtg-card-detail-box mtg-card-detail-qty-box" });
		qtyBox.createDiv({ cls: "mtg-card-detail-qty-label", text: "Quantity" });
		const stepper = qtyBox.createDiv({ cls: "mtg-stepper mtg-stepper-horizontal" });
		const controls = stepper.createDiv({ cls: "mtg-stepper-controls" });
		const downBtn = controls.createDiv({ cls: "mtg-stepper-btn" });
		setIcon(downBtn, "minus");
		downBtn.toggleClass("is-disabled", this.card.count <= 1);
		const valueEl = controls.createDiv({
			cls: "mtg-stepper-value",
			text: String(this.card.count),
		});
		const upBtn = controls.createDiv({ cls: "mtg-stepper-btn" });
		setIcon(upBtn, "plus");
		// See CardDetailModal.copiesActiveTileMetaEl — same targeted fix, since
		// this window also has "Copies in Lists" (2026-09-08): without it,
		// changing the quantity would leave the active tile of this carousel
		// displayed with the old number.
		const refreshCopiesActiveTile = () => {
			if (this.copiesActiveTileMetaEl) {
				this.copiesActiveTileMetaEl.setText(
					`${this.card.count}x · ${formatCardPrice(
						toDeckPricedCard(this.card),
						this.plugin.settings.priceCurrency
					)}`
				);
			}
		};
		upBtn.addEventListener("click", () => {
			this.plugin.changeDeckCardCount(this.deck.id, this.card.scryfallId, 1, () => {
				valueEl.setText(String(this.card.count));
				refreshCopiesActiveTile();
				this.view.render();
				downBtn.toggleClass("is-disabled", this.card.count <= 1);
			});
		});
		downBtn.addEventListener("click", () => {
			this.plugin.changeDeckCardCount(this.deck.id, this.card.scryfallId, -1, () => {
				valueEl.setText(String(this.card.count));
				refreshCopiesActiveTile();
				this.view.render();
				downBtn.toggleClass("is-disabled", this.card.count <= 1);
			});
		});

		// Finish — same box/picker as CardDetailModal, harmonization 2026-08-25.
		// No "Copy card to…" box here (unlike Collection): see the comment on
		// "Deck" further down, a deck has no notion of copying/moving a card.
		const finishBox = attrRow.createDiv({ cls: "mtg-card-detail-box mtg-card-detail-finish-box" });
		finishBox.setAttribute("title", "Change finish");
		finishBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Finish" });
		const finishValueRow = finishBox.createDiv({ cls: "mtg-card-detail-finish-value-row" });
		finishValueRow.createSpan();
		finishValueRow.createSpan({
			cls: "mtg-card-detail-finish-value",
			text: getFinishLabel(getDeckCardFinish(this.card)),
		});
		setIcon(finishValueRow.createSpan({ cls: "mtg-card-detail-finish-caret" }), "chevron-down");
		finishBox.addEventListener("click", (evt) => {
			evt.stopPropagation();
			openPickerMenu(
				finishBox,
				FINISH_OPTIONS.map((f) => ({
					render: (el: HTMLElement) => el.createSpan({ text: f.label }),
					onSelect: () => {
						this.plugin.setDeckCardFinish(this.deck.id, this.card.scryfallId, f.value);
						this.card.finish = f.value;
						this.view.render();
						this.draw();
					},
				})),
				{ matchAnchorWidth: true, menuClass: "mtg-finish-picker-menu" }
			);
		});

		// "Copy card to…" — same box/icon as CardDetailModal, requested explicitly
		// the same day as "Deck" opening "Move card" below (harmonization
		// 2026-08-25). "copy" mode (CopyCardModal's default, not specified here as
		// in CardDetailModal): unlike the click on "Deck" further down, the card
		// stays in this deck after the copy — this.draw() behind
		// this.view.render() has nothing specific to this block to refresh (no
		// "Copies in Lists" on the Deck side), but follows the same convention as
		// CardDetailModal for consistency.
		const copyBox = attrRow.createDiv({ cls: "mtg-card-detail-box mtg-card-detail-icon-box" });
		setIcon(copyBox, "copy");
		copyBox.setAttribute("title", "Copy card to…");
		copyBox.addEventListener("click", () => {
			new CopyCardModal(
				this.app,
				this.plugin,
				[this.card],
				"deck",
				() => {
					this.view.render();
					this.draw();
				},
				"copy",
				{ deckId: this.deck.id }
			).open();
		});

		// Graded/Custom Price toggle (+ Condition/Language in the collapsible
		// section below) — see CardDetailModal.draw for the full reasoning,
		// identical here.
		const gradingToggleBox = attrRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-icon-box",
		});
		setIcon(gradingToggleBox, this.gradingExpanded ? "chevron-up" : "chevron-down");
		gradingToggleBox.setAttribute("title", "Grading & custom price");
		gradingToggleBox.addEventListener("click", () => {
			if (this.gradingExpanded) {
				this.gradingExpanded = false;
				setIcon(gradingToggleBox, "chevron-down");
				if (refs.gradingWrapperEl) {
					const currentHeight = refs.gradingWrapperEl.getBoundingClientRect().height;
					refs.gradingWrapperEl.style.height = `${currentHeight}px`;
					void refs.gradingWrapperEl.offsetHeight;
					refs.gradingWrapperEl.removeClass("is-expanded");
					// No more inline height: the base class has height:0 (styles.css), the transition starts from
					// the pixel value set just above.
					refs.gradingWrapperEl.style.removeProperty("height");
					window.setTimeout(() => {
						if (!this.gradingExpanded) this.draw();
					}, 300);
				} else {
					this.draw();
				}
			} else {
				this.gradingExpanded = true;
				this.gradingJustOpened = true;
				setIcon(gradingToggleBox, "chevron-up");
				this.draw();
			}
		});

		return { copyBox, gradingToggleBox };
	}

	// The collapsible grading block (condition / language / graded / custom price), drawn only when gradingExpanded.
	private drawGradingBlock(panel: HTMLElement, refs: DetailDrawRefs) {
		const gradingWrapper = panel.createDiv({ cls: "mtg-card-detail-grading-wrapper" });
		refs.gradingWrapperEl = gradingWrapper;
		const gradingContent = gradingWrapper.createDiv({ cls: "mtg-card-detail-grading-content" });

		this.drawConditionLanguageRow(gradingContent, refs);

		this.drawGradingRow(gradingContent);

		this.animateGradingBlock(gradingWrapper);
	}

	// Condition and language boxes of the grading block (the same two values as the icons above the image, see applyCondition).
	private drawConditionLanguageRow(gradingContent: HTMLElement, refs: DetailDrawRefs) {
		const conditionLanguageRow = gradingContent.createDiv({ cls: "mtg-card-detail-box-row" });

		const condBox = conditionLanguageRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-finish-box",
		});
		condBox.setAttribute("title", "Change condition");
		condBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Condition" });
		const condValueRow = condBox.createDiv({ cls: "mtg-card-detail-finish-value-row" });
		condValueRow.createSpan();
		refs.condValuePanelEl = condValueRow.createSpan({
			cls: "mtg-card-detail-finish-value",
			text: getCondition(getDeckCardCondition(this.card)).label,
		});
		setIcon(condValueRow.createSpan({ cls: "mtg-card-detail-finish-caret" }), "chevron-down");
		condBox.addEventListener("click", (evt) => {
			evt.stopPropagation();
			openPickerMenu(condBox, this.conditionPickerItems(refs), {
				matchAnchorWidth: true,
				menuClass: "mtg-finish-picker-menu",
			});
		});

		const langBox = conditionLanguageRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-finish-box",
		});
		langBox.setAttribute("title", "Change language");
		langBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Language" });
		const langValueRow = langBox.createDiv({ cls: "mtg-card-detail-finish-value-row" });
		langValueRow.createSpan();
		refs.langValuePanelEl = langValueRow.createSpan({
			cls: "mtg-card-detail-finish-value",
			text: getLanguage(getDeckCardLanguage(this.card)).label,
		});
		setIcon(langValueRow.createSpan({ cls: "mtg-card-detail-finish-caret" }), "chevron-down");
		langBox.addEventListener("click", (evt) => {
			evt.stopPropagation();
			this.openLanguagePickerFrom(refs, langBox, { matchAnchorWidth: true, menuClass: "mtg-finish-picker-menu" });
		});
	}

	// Graded box (opens GradingModal) and the custom price input.
	private drawGradingRow(gradingContent: HTMLElement) {
		const gradingRow = gradingContent.createDiv({ cls: "mtg-card-detail-box-row" });

		const gradedBox = gradingRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-finish-box",
		});
		gradedBox.setAttribute("title", "Set grading");
		gradedBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Graded" });
		const gradedValueRow = gradedBox.createDiv({
			cls: "mtg-card-detail-finish-value-row mtg-card-detail-finish-value-row-no-caret",
		});
		gradedValueRow.createSpan({
			cls: "mtg-card-detail-finish-value",
			text:
				this.card.gradingGrade != null || this.card.gradingLabel
					? `${this.card.gradingCompany ?? ""} ${this.card.gradingGrade ?? ""} ${
							this.card.gradingLabel ?? ""
					  }`
							.replace(/\s+/g, " ")
							.trim()
					: "Not graded",
		});
		gradedBox.addEventListener("click", () => {
			new GradingModal(
				this.app,
				this.plugin,
				this.card,
				() => {
					this.view.render();
					this.draw();
				},
				"deck",
				{ deckId: this.deck.id, scryfallId: this.card.scryfallId }
			).open();
		});

		const customPriceBox = gradingRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-finish-box mtg-card-detail-customprice-box",
		});
		customPriceBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Custom price" });
		const priceInput = customPriceBox.createEl("input", {
			cls: "mtg-card-detail-customprice-input",
			type: "text",
		});
		priceInput.value = this.card.customPrice ?? "";
		priceInput.setAttribute("placeholder", "For example, $45");
		const commitCustomPrice = () => {
			this.plugin.setDeckCardCustomPrice(this.deck.id, this.card.scryfallId, priceInput.value);
		};
		priceInput.addEventListener("blur", commitCustomPrice);
		priceInput.addEventListener("keydown", (evt) => {
			if (evt.key === "Enter") priceInput.blur();
		});
	}

	// First opening: the block starts collapsed and expands one frame later, so the CSS transition has a state change to animate; a redraw while
	// it is already open jumps to the final state.
	private animateGradingBlock(gradingWrapper: HTMLElement) {
		if (this.gradingJustOpened) {
			this.gradingJustOpened = false;
			const targetHeight = gradingWrapper.scrollHeight;
			window.requestAnimationFrame(() => {
				gradingWrapper.addClass("is-expanded");
				gradingWrapper.style.height = `${targetHeight}px`;
			});
			window.setTimeout(() => {
				// "auto" is that of .is-expanded (see card-detail-modal.ts).
				gradingWrapper.style.removeProperty("height");
			}, 300);
		} else {
			gradingWrapper.addClass("is-expanded");
		}
	}

	// The "Deck" box: which deck the card is in, and the shortcut to move it.
	private drawDeckBox(panel: HTMLElement): HTMLElement {
		// Same clickable "List"/"Wantlist" box → CopyCardModal ("move" mode) as
		// CardDetailModal/WantlistCardDetailModal — only existed here in its
		// non-clickable form until now ("a deck has no notion of moving this
		// card", CopyCardModal only took CollectionCard/WantlistCard as a source);
		// explicitly requested on 2026-08-25, immediately after the
		// Finish/Condition/Language/Grading harmonization —
		// copyDeckCardToList/copyDeckCardToDeck/copyDeckCardToWantlist (plugin.ts)
		// find the row by scryfallId + category rather than by an id of their own,
		// see their comment.
		const deckBoxRow = panel.createDiv({ cls: "mtg-card-detail-box-row" });
		const deckBox = deckBoxRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-list-box mtg-card-detail-set-box-clickable",
		});
		deckBox.setAttribute("title", "Move card to another deck…");
		deckBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Deck" });
		deckBox.createDiv({ cls: "mtg-card-detail-list-box-value", text: this.deck.name });
		deckBox.addEventListener("click", () => {
			new CopyCardModal(
				this.app,
				this.plugin,
				[this.card],
				"deck",
				() => {
					this.close();
					this.view.render();
				},
				"move",
				{ deckId: this.deck.id }
			).open();
		});
		return deckBoxRow;
	}

	// The "Board" and "Function" pickers, on one row right after "Deck" (each choice redraws the window).
	private drawBoardAndFunctionRow(panel: HTMLElement) {
		// "Board"/"Function" — right after "Deck", not in the collapsible
		// Condition/Language/Graded drawer (2026-09-02, explicitly requested with
		// a screenshot in support, after a first version where "Function" lived in
		// the Condition/Language row). This picker (DeckCardCategory —
		// Mainboard/Sideboard/Maybeboard, see DECK_BOARD_TABS/"board tabs"/Stacks
		// view) is a structural attribute of the card's place IN this deck, not a
		// secondary physical-condition detail like Condition/Language/Graded — so
		// it deserves its own row, at the same level as "Deck" rather than buried
		// in the drawer. Function moved here for the same reason (grouped with
		// this picker rather than with Condition/Language).
		// Commander is NO LONGER one of this picker's options since 2026-09-07
		// (explicitly requested: "Commander is a Function") — it is now designated
		// from the "Function" box right next to it.
		// Displayed label "Board" rather than "Category" since 2026-09-08
		// (explicitly requested, "it will be clearer") — internal variables/CSS
		// kept as is (categoryBox/categoryFunctionRow, DeckCardCategory), only the
		// visible text changes.
		const categoryFunctionRow = panel.createDiv({ cls: "mtg-card-detail-box-row" });

		const categoryBox = categoryFunctionRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-finish-box",
		});
		categoryBox.setAttribute("title", "Change board");
		categoryBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Board" });
		const categoryValueRow = categoryBox.createDiv({ cls: "mtg-card-detail-finish-value-row" });
		categoryValueRow.createSpan();
		categoryValueRow.createSpan({
			cls: "mtg-card-detail-finish-value",
			text: DECK_BOARD_TABS.find((t) => t.value === getDeckCardCategory(this.card))?.label ?? "Mainboard",
		});
		setIcon(categoryValueRow.createSpan({ cls: "mtg-card-detail-finish-caret" }), "chevron-down");
		categoryBox.addEventListener("click", (evt) => {
			evt.stopPropagation();
			const items = DECK_BOARD_TABS.map((tab) => ({
				render: (el: HTMLElement) => el.createSpan({ text: tab.label }),
				onSelect: () => {
					this.plugin.setDeckCardCategory(this.deck.id, this.card.scryfallId, tab.value);
					this.card.category = tab.value;
					this.view.render();
					this.draw();
				},
			}));
			openPickerMenu(categoryBox, items, { matchAnchorWidth: true, menuClass: "mtg-finish-picker-menu" });
		});

		// "Function" (2026-09-02, see "Group by Function"/Stacks view) — same
		// box/picker as Category above. The picker always offers "Auto (…)" at the
		// top to go back to automatic detection — never a separate "no function"
		// state.
		const funcBox = categoryFunctionRow.createDiv({
			cls: "mtg-card-detail-box mtg-card-detail-finish-box",
		});
		funcBox.setAttribute("title", "Change function");
		funcBox.createDiv({ cls: "mtg-card-detail-finish-label", text: "Function" });
		const funcValueRow = funcBox.createDiv({ cls: "mtg-card-detail-finish-value-row" });
		funcValueRow.createSpan();
		funcValueRow.createSpan({
			cls: "mtg-card-detail-finish-value",
			text: getDeckCardFunction(this.card),
		});
		setIcon(funcValueRow.createSpan({ cls: "mtg-card-detail-finish-caret" }), "chevron-down");
		funcBox.addEventListener("click", (evt) => {
			evt.stopPropagation();
			const detected = detectDeckCardFunction(this.card) ?? getDeckCardFunction(this.card);
			const items = [
				{
					render: (el: HTMLElement) => el.createSpan({ text: `Auto (${detected})` }),
					onSelect: () => {
						this.plugin.setDeckCardFunction(this.deck.id, this.card.scryfallId, undefined);
						this.card.deckFunctionOverride = undefined;
						this.view.render();
						this.draw();
					},
				},
				...DECK_FUNCTION_CATEGORIES.map((label) => ({
					render: (el: HTMLElement) => el.createSpan({ text: label }),
					onSelect: () => {
						this.plugin.setDeckCardFunction(this.deck.id, this.card.scryfallId, label);
						this.card.deckFunctionOverride = label;
						this.view.render();
						this.draw();
					},
				})),
			];
			openPickerMenu(funcBox, items, { matchAnchorWidth: true, menuClass: "mtg-finish-picker-menu" });
		});
	}

	// Same principle as CardDetailModal.renderCopiesInListsBox — cross-section
	// (2026-09-08, explicitly requested): My Collection, My Decks (including
	// THIS deck, excluding the active card by reference since DeckCard has no
	// id of its own) and My Wantlists. Unlike
	// CardDetailModal/WantlistCardDetailModal, NO tile reassigns this.card in
	// place here, not even another deck card with the same name (even in THIS
	// deck): this window has no equivalent of navAnchorId to keep "Card X of
	// Y" consistent if this.card diverged from navCards (see the comment on
	// gradingExpanded further up) — simpler and safer to always close this
	// window and open the right one instead, including for another DeckCard.
	private renderCopiesInListsBox(panel: HTMLElement) {
		const others: CopyTile[] = [];

		this.plugin.settings.collection
			.filter((c) => c.name === this.card.name)
			.forEach((c) => {
				others.push({
					kind: "collection",
					sourceName: this.plugin.settings.lists.find((l) => l.id === c.listId)?.name ?? "",
					imageUrl: c.imageUrl,
					finish: c.finish,
					count: c.count,
					priceText: formatCardPrice(c, this.plugin.settings.priceCurrency),
					onClick: () => {
						this.close();
						this.view.openCollectionCardDetailById(c.id);
					},
				});
			});

		this.plugin.settings.decks.forEach((deck) => {
			deck.cards
				.filter((c) => c.name === this.card.name && c !== this.card)
				.forEach((c) => {
					others.push({
						kind: "deck",
						sourceName: deck.name,
						imageUrl: c.imageUrl,
						finish: getDeckCardFinish(c),
						count: c.count,
						priceText: formatCardPrice(toDeckPricedCard(c), this.plugin.settings.priceCurrency),
						wanted: !isDeckCardOwned(c),
						onClick: () => {
							this.close();
							this.view.openDeckCardDetailById(deck.id, c.scryfallId);
						},
					});
				});
		});

		this.plugin.settings.wantlist
			.filter((c) => c.name === this.card.name)
			.forEach((c) => {
				others.push({
					kind: "wantlist",
					sourceName: this.plugin.settings.wantlists.find((w) => w.id === c.listId)?.name ?? "",
					imageUrl: c.imageUrl,
					finish: c.finish,
					count: c.count,
					priceText: formatCardPrice(c, this.plugin.settings.priceCurrency),
					onClick: () => {
						this.close();
						this.view.openWantlistCardDetailById(c.id);
					},
				});
			});

		renderCopiesInListsBox(
			panel,
			{
				kind: "deck",
				sourceName: this.deck.name,
				imageUrl: this.card.imageUrl,
				finish: getDeckCardFinish(this.card),
				count: this.card.count,
				priceText: formatCardPrice(toDeckPricedCard(this.card), this.plugin.settings.priceCurrency),
				wanted: !isDeckCardOwned(this.card),
			},
			others,
			(meta) => {
				this.copiesActiveTileMetaEl = meta;
			}
		);
	}

	// The boxes below are common to the three detail windows (see shared-detail-boxes.ts): these
	// methods only give them what is specific to THIS section.
	private detailHost(): DetailBoxHost {
		return { plugin: this.plugin, currentScryfallId: () => this.card.scryfallId };
	}

	private renderLegalFormatsBox(panel: HTMLElement) {
		renderLegalFormatsBox(this.detailHost(), panel, this.card, this.legalFormatsState, this.deck.format);
	}

	private renderStorePricesBox(panel: HTMLElement) {
		renderStorePricesBox(this.detailHost(), panel, {
			scryfallId: this.card.scryfallId,
			name: this.card.name,
			finish: getDeckCardFinish(this.card),
			pricedCard: toDeckPricedCard(this.card),
			setCode: this.card.setCode,
			collectorNumber: this.card.collectorNumber,
		});
	}

	private renderPriceHistoryBox(panel: HTMLElement) {
		renderPriceHistoryBox(
			this.detailHost(),
			panel,
			{ scryfallId: this.card.scryfallId, finish: getDeckCardFinish(this.card), pricedCard: toDeckPricedCard(this.card) },
			() => this.schedulePrefetchNeighbors()
		);
	}

	private renderCardDescriptionBox(panel: HTMLElement) {
		renderCardDescriptionBox(this.detailHost(), panel, this.card);
	}

	// See CardDetailModal.schedulePrefetchNeighbors — same logic, but
	// centerIndex is computed by scryfallId (like renderNavHeader above,
	// DeckCard has neither an id of its own nor a navAnchorId) — same Proxy
	// (null) exclusion as CardDetailModal since the 2026-08-25 harmonization.
	private schedulePrefetchNeighbors() {
		if (this.prefetchTimeout != null) window.clearTimeout(this.prefetchTimeout);
		const centerIndex = this.navCards.findIndex((c) => c.scryfallId === this.card.scryfallId);
		if (centerIndex === -1 || this.navCards.length < 2) return;
		this.prefetchTimeout = window.setTimeout(() => {
			const items = this.navCards.map((c) => {
				const finish = getDeckCardFinish(c);
				return finish === "proxy" ? null : { scryfallId: c.scryfallId, finish: cardbaseFinishOf(toDeckPricedCard({ ...c, finish })) };
			});
			void this.plugin.prefetchCardbaseNeighbors(items, centerIndex);
		}, 500);
	}

	// Fetches ahead what the cards on each side will need (prefetchCardTextNeighbors: ONE grouped Scryfall request for at most 10 ids,
	// paced by the gate; prefetchNeighborImages: their pictures) so the window is already answered when previous/next is tapped. Waits 400 ms on a
	// card before asking: tapping through a row of cards restarts the timer and only the card the user stops on triggers a request.
	private scheduleTextPrefetch() {
		if (this.textPrefetchTimeout != null) window.clearTimeout(this.textPrefetchTimeout);
		const centerIndex = this.navCards.findIndex((c) => c.scryfallId === this.card.scryfallId);
		if (centerIndex === -1 || this.navCards.length < 2) return;
		this.textPrefetchTimeout = window.setTimeout(() => {
			void this.plugin.prefetchCardTextNeighbors(
				this.navCards.map((c) => c.scryfallId),
				centerIndex
			);
			// The pictures too (artwork, the card's own image and a couple of its copies): see prefetchNeighborImages.
			this.plugin.prefetchNeighborImages(
				// The displayed picture (printed or English) only for the cards that are fetched: asking for it queues a lookup
				// of the print, which must not happen for the whole navigation list.
				this.navCards.map((c, i) => ({
					name: c.name,
					artCropUrl: c.artCropUrl,
					imageUrl: Math.abs(i - centerIndex) <= NEIGHBOR_IMAGE_WINDOW ? this.plugin.cardDisplayImage(c) : c.imageUrl,
				})),
				centerIndex
			);
		}, 400);
	}

	onClose() {
		this.stopWatchingLayout?.();
		this.stopWatchingNames?.();
		if (this.textPrefetchTimeout != null) window.clearTimeout(this.textPrefetchTimeout);
		this.contentEl.empty();
	}
}
