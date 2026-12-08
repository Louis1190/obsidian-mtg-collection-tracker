// Which of the two layouts the three card detail windows take: the phone's (the window fills the screen, the card's artwork as a banner, swipe between cards) or
// the computer's (a floating window, the card beside its details). Everything of the phone's layout reads THIS, never `is-phone` on its own.

export const TABLET_FULL_SCREEN_BELOW = 1100;

// On the window's own element (modalEl): what the stylesheet reads. Set by applyCardWindowLayout at every draw().
export const CARD_WINDOW_FULL_SCREEN_CLASS = "mtg-card-full-screen";

// A card with two faces or two halves ("Front // Back") may get a "Show back" / "Rotate to read" button under its picture, added only once its faces are
// known. Its name says it at once: a window that is not very tall keeps the room from the start (styles.css), so the card doesn't shrink as the button arrives.
export function markCardWithTwoNames(imageColumn: HTMLElement, cardName: string): void {
	imageColumn.classList.toggle("mtg-card-detail-image-column-two-names", cardName.includes(" // "));
}

// The window the person is in: `activeDocument`'s own (a popout window has another width than the main one).
function currentWindow(): Window {
	return activeDocument.defaultView ?? window;
}

// Read each time, never kept: Obsidian flips `is-phone` and `is-tablet` live with the window size, and a tablet turns.
export function usesFullScreenCardWindow(): boolean {
	const classes = activeDocument.body.classList;
	if (classes.contains("is-phone")) return true;
	return classes.contains("is-tablet") && currentWindow().innerWidth < TABLET_FULL_SCREEN_BELOW;
}

export function applyCardWindowLayout(modalEl: HTMLElement): void {
	modalEl.classList.toggle(CARD_WINDOW_FULL_SCREEN_CLASS, usesFullScreenCardWindow());
}

// The layout is decided when a window is drawn. If it stops being the right one while the window is open (a tablet turned), `onChange` must draw it again.
// A field being typed in loses the focus FIRST: the custom price is saved on blur, and the redraw takes the field away (WebKit sends no blur for a removed
// element). Returns what stops the watching: call it when the window closes.
export function watchCardWindowLayout(modalEl: HTMLElement, onChange: () => void): () => void {
	const win = currentWindow();
	let fullScreen = usesFullScreenCardWindow();
	const check = () => {
		const now = usesFullScreenCardWindow();
		if (now === fullScreen) return;
		fullScreen = now;
		const focused = modalEl.ownerDocument.activeElement as HTMLElement | null;
		if (focused && modalEl.contains(focused)) focused.blur();
		onChange();
	};
	win.addEventListener("resize", check);
	return () => win.removeEventListener("resize", check);
}
