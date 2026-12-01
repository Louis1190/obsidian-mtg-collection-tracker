import { Platform } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
// NAMED export (not `import type MTGCollectionView from`, unlike plugin.ts) — see "Phase 5b" in CLAUDE.md:
// the wrong syntax makes `this` degrade to `any` and floods tsc with unrelated errors.
import type { MTGCollectionView } from "../view";
import { VIEW_TYPE_MTG_COLLECTION } from "../core/data-model";

export const HIDE_BARS_CLASS = "mtg-hide-obsidian-bars";

// Set on `contentEl` (never on <body>: so it cannot outlive the view) on phone as long as the keyboard is
// on screen, for a field of the view or of a window over it — see styles.css, which hides the navigation
// pill then. A class left behind leaves the user with no way to navigate.
export const KEYBOARD_OPEN_CLASS = "mtg-keyboard-open";

// Fired on `window` by the phone app when the on-screen keyboard comes and goes. Obsidian drives its own
// bottom bar with the same two.
declare global {
	interface WindowEventMap {
		keyboardWillShow: Event;
		keyboardWillHide: Event;
	}
}

// A tablet: a field KEEPS the focus when its keyboard is put away, so a redraw that gave the focus to the new field brought the keyboard back. With a
// hardware keyboard that is iPadOS's small floating bar, and Obsidian takes its height off the whole app: a black band at the bottom (measured on an
// iPad, 2026-12-01). So the view is told, as on a phone. But only a keyboard that had COME counts as put away: with a hardware keyboard iPadOS also
// says "will hide" (height 0) right after a field takes the focus, with nothing shown before, and such a field must keep the focus through redraws.
// A field that takes the focus starts afresh.
function watchTabletKeyboard(view: MTGCollectionView) {
	let came = false;
	view.registerDomEvent(window, "keyboardWillShow", () => {
		came = true;
		view.keyboardPutAway = false;
	});
	view.registerDomEvent(window, "keyboardWillHide", () => {
		if (came) view.keyboardPutAway = true;
		came = false;
	});
	view.registerDomEvent(view.contentEl.ownerDocument, "focusin", () => {
		view.keyboardPutAway = false;
	});
}

// Wires up the bars ↔ active leaf sync, and what the view is told about the keyboard. Called once from onOpen. The bars are a phone's only (tablet
// and desktop: no floating bars).
export function setupMobileBars(this: MTGCollectionView) {
	if (Platform.isTablet) watchTabletKeyboard(this);
	if (!Platform.isPhone) return;

	this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => this.syncMobileBars(leaf)));
	// Whatever happens to the view (tab closed, plugin disabled), the bars must come back.
	this.register(() => activeDocument.body.removeClass(HIDE_BARS_CLASS));
	// A view restored at startup opens before the workspace knows which leaf is active: we resync once it is
	// ready (the direct call below covers the hot opening).
	this.app.workspace.onLayoutReady(() => this.syncMobileBars());
	this.syncMobileBars();

	// Virtual keyboard: Android already resizes the view (the content moves up a first time), but the
	// bottom reservations (floating navigation pill, system-gesture safety margin) stayed applied above
	// the keyboard, which nevertheless covers them — hence a big black gap (2026-10-01). Obsidian's
	// `--keyboard-height` doesn't move reliably here (0px measured in the emulator). `focusout` is
	// deferred by a tick so as not to flicker when focus passes from one field to another.
	//
	// The keyboard counts as open when a text field has focus AND the keyboard has not been put away since.
	// The field may be in a window ("Add cards", "New list"): the keyboard covers the bottom all the same.
	// Two rules keep the class from staying behind (2026-11-28, the pill gone after scanning cards):
	// - the focus events are the DOCUMENT's, not the view's. Heard on the view only, the focus leaving one
	//   of its buttons for the search field of a window set the class, and nothing heard that field let go.
	//   Only the window handing the focus back to the button removed it, which it cannot do once the screen
	//   has been redrawn meanwhile (a sync on the way back from the camera, a price refresh).
	// - Android's back gesture closes the keyboard and leaves the field focused: hence the phone's own
	//   keyboard events.
	const doc = this.contentEl.ownerDocument;
	const syncKeyboard = () =>
		this.contentEl.toggleClass(KEYBOARD_OPEN_CLASS, !this.keyboardPutAway && opensKeyboard(doc.activeElement));
	const keyboardMoved = (putAway: boolean) => {
		this.keyboardPutAway = putAway;
		syncKeyboard();
	};
	this.registerDomEvent(doc, "focusin", syncKeyboard);
	this.registerDomEvent(doc, "focusout", () => window.setTimeout(syncKeyboard, 0));
	this.registerDomEvent(window, "keyboardWillShow", () => keyboardMoved(false));
	this.registerDomEvent(window, "keyboardWillHide", () => keyboardMoved(true));
}

// The input types that take the focus without bringing up a keyboard.
const NO_KEYBOARD_INPUT_TYPES: ReadonlySet<string> = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

function opensKeyboard(el: Element | null): boolean {
	// A textarea's `type` is "textarea", so it passes.
	return !!el && el.matches("input, textarea") && !NO_KEYBOARD_INPUT_TYPES.has((el as HTMLInputElement).type);
}

// `leaf` = the leaf that became active (event); `undefined` = direct call (also used by setting-tab.ts
// right after changing the setting, to resync without waiting for a change of leaf — see its own
// comment).
export function syncMobileBars(this: MTGCollectionView, leaf?: WorkspaceLeaf | null) {
	if (!Platform.isPhone) return;

	// Phone only (guard above), and a phone has no popout windows: the one <body> there is the app's.
	const current = leaf === undefined ? this.app.workspace.getMostRecentLeaf() : leaf;
	if (current === this.leaf) {
		activeDocument.body.toggleClass(HIDE_BARS_CLASS, this.plugin.settings.hideObsidianMobileBars);
	} else if (current?.view.getViewType() !== VIEW_TYPE_MTG_COLLECTION) {
		// Another view is active: the bars come back, whatever the setting — it only applies inside
		// this plugin.
		activeDocument.body.removeClass(HIDE_BARS_CLASS);
	}
	// Otherwise ANOTHER view of the plugin became active (two plugin tabs): it is up to it to decide —
	// touching it here would depend on the order in which the two listeners fire.
}
