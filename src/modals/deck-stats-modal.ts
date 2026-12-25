import { App, Modal } from "obsidian";
import type { Deck } from "../core/data-model";
import type MTGCollectionPlugin from "../plugin";
import {
	cardsInDeckStatsScope,
	computeColorBreakdown,
	computeManaCurve,
	computeOwnershipBreakdown,
	computeTypeBreakdown,
	ownedPercent,
} from "../core/deck-stats";
import { readDeclaredBracket } from "../core/bracket";
import { renderBracketSection } from "../ui/bracket-box";
import { renderColorPieChart, renderManaCurveChart, renderTypeBarChart } from "../ui/deck-stats-fx";
import { applyModalOpenAnimation, closeModalAnimated, addModalCloseButton } from "../ui/modal-animation";

/* -------------------------------------------------------------------------- */
/* "Deck Stats" (2026-09-02) — mana curve/colors/types of ONE open deck. A */
/* modal, not a display mode: a first attempt as a 5th button of the */
/* list/grid/table/card cluster (see CardViewMode, git history) was */
/* explicitly asked to be returned to this form — same */
/* cardsInDeckStatsScope/computeManaCurve/computeColorBreakdown/computeTypeBreakdown */
/* trio (core/deck-stats.ts) and same chart drawing (ui/deck-stats-fx.ts), */
/* both already pure/tested and therefore reused here as is — only the way to */
/* display them changed. No state that changes after opening (unlike the */
/* "Market Trends" block of the Home dashboard, which has period/vendor tabs */
/* — home-render.ts): everything is built only once in onOpen(), no separate */
/* draw() to call again. Only the bracket of a Commander deck fills in later, */
/* when its sources have answered (ui/bracket-box.ts). */
/* -------------------------------------------------------------------------- */

export class DeckStatsModal extends Modal {
	private plugin: MTGCollectionPlugin;
	private deck: Deck;

	constructor(app: App, plugin: MTGCollectionPlugin, deck: Deck) {
		super(app);
		this.plugin = plugin;
		this.deck = deck;
	}

	onOpen() {
		applyModalOpenAnimation(this);
		addModalCloseButton(this);
		this.contentEl.addClass("mtg-deck-stats-modal");

		this.contentEl.createEl("h2", { text: `${this.deck.name} — Stats`, cls: "mtg-deck-stats-modal-title" });

		const scoped = cardsInDeckStatsScope(this.deck.cards);
		if (scoped.length === 0) {
			this.contentEl.createEl("p", {
				cls: "mtg-status",
				// A deck may hold rows and still have nothing to count: only tokens, or only a sideboard.
				text:
					this.deck.cards.length === 0
						? 'This deck is empty. Use "+ Add cards" to see statistics.'
						: "No statistics yet: the mainboard has no cards (tokens are not counted).",
			});
			return;
		}

		const container = this.contentEl.createDiv({ cls: "mtg-deck-stats" });
		// Brackets are defined for Commander only, not for its cousins (Duel, Pauper Commander, PreDH).
		if (this.deck.format === "commander") {
			renderBracketSection(
				container.createDiv({ cls: "mtg-deck-stats-section" }),
				() => this.plugin.getBracketReport(this.deck.cards),
				readDeclaredBracket(this.deck.declaredBracket)
			);
		}
		renderManaCurveChart(container.createDiv({ cls: "mtg-deck-stats-section" }), computeManaCurve(scoped));
		renderColorPieChart(container.createDiv({ cls: "mtg-deck-stats-section" }), computeColorBreakdown(scoped));
		renderTypeBarChart(container.createDiv({ cls: "mtg-deck-stats-section" }), computeTypeBreakdown(scoped));
		// Same scope as the charts above (the mainboard). "Wanted" is the ribbon the deck's rows already carry.
		renderColorPieChart(container.createDiv({ cls: "mtg-deck-stats-section" }), computeOwnershipBreakdown(scoped), true, {
			title: "Owned cards",
			ariaLabel: "Owned and wanted cards",
			centre: { value: `${ownedPercent(scoped)}%`, unit: "owned" },
		});
	}

	close() {
		closeModalAnimated(this, () => super.close());
	}

	onClose() {
		this.contentEl.empty();
	}
}
