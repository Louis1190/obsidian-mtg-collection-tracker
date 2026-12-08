import { setIcon } from "obsidian";
import type MTGCollectionPlugin from "../plugin";
import { CURRENCY_LABELS, formatMoney } from "../core/price";
import { parseTargetPrice, priceAlertNote, priceAlertState, type AlertCard, type PriceAlertDirection } from "../core/price-alerts";
import { keepFieldFocusOnPress } from "./keep-field-focus";
import { closeOpenPickerMenu } from "./picker-menu";

/* -------------------------------------------------------------------------- */
/* The price alert bell of a card window (core/price-alerts.ts), "above" in the collection window and "below" in the wantlist one.
   It sits in the row of square buttons by the picture; a click opens a small panel with the target price of this printing and
   finish, and the bell is filled while a target is set. */
/* -------------------------------------------------------------------------- */

export interface PriceAlertBell {
	/** Saves what is typed and closes the panel, if open. The window calls it before it redraws or closes. */
	close(): void;
}

// The panel is a child of the window, not a menu on <body>: a window keeps the focus on its own fields, and a redraw takes it away.
// Saved on blur, on Enter and when the panel closes. NOTHING here redraws the window: the panel and the bell update themselves.
export function addPriceAlertBell(
	plugin: MTGCollectionPlugin,
	row: HTMLElement,
	card: AlertCard,
	direction: PriceAlertDirection,
	onChanged: () => void
): PriceAlertBell {
	// Copied here: a save that comes while the window is already moving to another card still writes the right one.
	const shown: AlertCard = { ...card };
	const bell = row.createDiv({ cls: "mtg-card-detail-image-icon-btn mtg-price-alert-bell" });
	setIcon(bell, "bell");

	const paint = () => {
		const alert = plugin.getPriceAlert(shown, direction);
		bell.toggleClass("is-active", !!alert);
		bell.setAttribute("title", alert ? `Price alert at ${formatMoney(alert.target, alert.currency)}` : "Set a price alert");
	};
	paint();

	let closePanel: (() => void) | null = null;

	const open = () => {
		const doc = row.ownerDocument;
		const panel = row.createDiv({ cls: "mtg-price-alert-pop" });
		// A phone's window paints the card name above the stack of buttons: the open panel must pass over it.
		row.addClass("is-alert-open");
		// Beside the stack of a phone's window, at the bell's height (styles.css).
		panel.setCssProps({ "--mtg-alert-pop-top": `${bell.offsetTop}px` });
		const label = panel.createDiv({ cls: "mtg-card-detail-finish-label" });
		const input = panel.createEl("input", {
			cls: "mtg-card-detail-customprice-input mtg-price-alert-input",
			type: "text",
			attr: { inputmode: "decimal", placeholder: "Target price", "aria-label": "Alert me at" },
		});
		const note = panel.createDiv({ cls: "mtg-price-alert-note" });
		const remove = panel.createEl("button", { cls: "mtg-price-alert-remove", text: "Remove" });

		const show = () => {
			const alert = plugin.getPriceAlert(shown, direction);
			label.setText(`Alert me at (${CURRENCY_LABELS[alert?.currency ?? plugin.settings.priceCurrency].symbol})`);
			input.value = alert ? alert.target.toFixed(2) : "";
			note.setText(priceAlertNote(direction, alert, shown, plugin.settings.priceRefreshIntervalHours <= 0));
			note.toggleClass("is-reached", !!alert && priceAlertState(alert, shown) === "reached");
			remove.toggleClass("mtg-hidden", !alert);
		};

		// False when what is typed is not a price: it stays in the field, to be corrected.
		const save = (): boolean => {
			const typed = input.value.trim();
			const target = typed ? parseTargetPrice(typed) : null;
			if (typed && target === null) {
				note.setText("Enter a price, like 25.50");
				note.removeClass("is-reached");
				return false;
			}
			// Left as it was: nothing is written.
			if (plugin.setPriceAlert(shown, direction, target)) {
				show();
				paint();
				onChanged();
			}
			return true;
		};

		const onOutsideClick = (evt: Event) => {
			const target = evt.target as Node;
			if (!panel.contains(target) && !bell.contains(target)) closePanel?.();
		};

		closePanel = () => {
			closePanel = null;
			doc.removeEventListener("click", onOutsideClick, true);
			save();
			// A field removed while it has the focus sends no focusout on WebKit, and the app would believe the keyboard is still up.
			input.blur();
			panel.remove();
			row.removeClass("is-alert-open");
		};

		// A press beside the field keeps the focus (and the keyboard) in it.
		panel.addEventListener("mousedown", (evt) => {
			if (evt.target !== input) evt.preventDefault();
		});
		input.addEventListener("blur", save);
		input.addEventListener("keydown", (evt) => {
			if (evt.key === "Enter" && save()) closePanel?.();
		});
		remove.addEventListener("click", () => {
			input.value = "";
			closePanel?.();
		});
		// Capture: a button elsewhere that stops its click must not leave the panel open.
		doc.addEventListener("click", onOutsideClick, true);

		show();
		// In the tap itself, or a phone shows no keyboard.
		input.focus();
		input.select();
	};

	// The click closes (and saves) by itself: the press must not take the focus first.
	keepFieldFocusOnPress(bell);
	bell.addEventListener("click", (evt) => {
		evt.stopPropagation();
		if (closePanel) {
			closePanel();
			return;
		}
		// A Condition / Language menu left open would sit over the panel: the click above never reaches it.
		closeOpenPickerMenu();
		open();
	});

	return { close: () => closePanel?.() };
}
