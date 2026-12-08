import { CURRENCY_LABELS } from "../core/price";
import { listAlertNote, listAlertState, parseTargetPrice, type PriceAlertDirection } from "../core/price-alerts";
import type MTGCollectionPlugin from "../plugin";
import { keepFieldFocusOnPress } from "../ui/keep-field-focus";
import { addSectionTitle } from "./entity-settings-controls";

/* -------------------------------------------------------------------------- */
/* The "Price alert" section of a list's or a wantlist's settings window: a target on its TOTAL (core/price-alerts.ts),
   "above" for a list of the collection, "below" for a wantlist. Saved on blur and on Enter, like the bell of a card
   window; nothing here redraws the window. */
/* -------------------------------------------------------------------------- */

export interface ListAlertField {
	/** Saves what is typed. The window calls it before it redraws or closes: a removed field sends no blur on WebKit. */
	save(): void;
}

export function renderListAlertField(
	contentEl: HTMLElement,
	plugin: MTGCollectionPlugin,
	listId: string,
	direction: PriceAlertDirection
): ListAlertField {
	addSectionTitle(contentEl, "Price alert");
	const field = contentEl.createDiv({ cls: "mtg-search-field mtg-list-alert-field" });
	const label = field.createEl("label");
	const line = field.createDiv({ cls: "mtg-list-alert-line" });
	const input = line.createEl("input", {
		type: "text",
		cls: "mtg-list-alert-input",
		attr: { inputmode: "decimal", placeholder: "Target total", "aria-label": "Price alert target" },
	});
	const remove = line.createEl("button", { cls: "mtg-list-alert-remove", text: "Remove" });
	const note = field.createDiv({ cls: "mtg-price-alert-note" });

	const show = () => {
		const alert = plugin.getListAlert(listId, direction);
		const currency = alert?.currency ?? plugin.settings.priceCurrency;
		const symbol = CURRENCY_LABELS[currency].symbol;
		label.setText(
			direction === "above"
				? `Alert me when this list is worth at least (${symbol})`
				: `Alert me when this wantlist costs at most (${symbol})`
		);
		input.value = alert ? alert.target.toFixed(2) : "";
		const { total, unpriced } = plugin.listAlertFigures(listId, direction, currency);
		note.setText(listAlertNote(alert, total, currency, unpriced, plugin.settings.priceRefreshIntervalHours <= 0));
		note.toggleClass("is-reached", !!alert && listAlertState(alert, total) === "reached");
		remove.toggleClass("mtg-hidden", !alert);
	};

	// What is typed and is not a price stays in the field, to be corrected, and changes nothing.
	const save = () => {
		const typed = input.value.trim();
		const target = typed ? parseTargetPrice(typed) : null;
		if (typed && target === null) {
			note.setText("Enter a price, like 25.50");
			note.removeClass("is-reached");
			return;
		}
		if (plugin.setListAlert(listId, direction, target)) show();
	};

	input.addEventListener("blur", save);
	input.addEventListener("keydown", (evt) => {
		if (evt.key === "Enter") input.blur();
	});
	keepFieldFocusOnPress(remove);
	remove.addEventListener("click", () => {
		input.value = "";
		save();
		input.blur();
	});

	show();
	// Obsidian focuses the first field of a window by itself once it is open, which would bring up a phone's keyboard
	// (see renderNameField): this one is the first of the Inbox's window.
	window.setTimeout(() => input.blur(), 0);
	return { save };
}
