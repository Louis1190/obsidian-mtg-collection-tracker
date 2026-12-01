
// How far a finger travels before the touch is a drag and no longer a tap that shakes a little.
export const KEYBOARD_DISMISS_SLOP_PX = 10;

export function dismissKeyboardOnDrag(area: HTMLElement): void {
	let start: { x: number; y: number } | null = null;
	let dragged = false;

	area.addEventListener(
		"touchstart",
		(evt) => {
			start = null;
			dragged = false;
			// Read at each touch, like the swipe between cards: Obsidian flips `is-phone` live with the window size.
			if (!activeDocument.body.classList.contains("is-phone") || evt.touches.length !== 1) return;
			start = { x: evt.touches[0].clientX, y: evt.touches[0].clientY };
		},
		{ passive: true }
	);
	area.addEventListener(
		"touchmove",
		(evt) => {
			if (!start || evt.touches.length !== 1) return;
			const touch = evt.touches[0];
			if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) >= KEYBOARD_DISMISS_SLOP_PX) dragged = true;
		},
		{ passive: true }
	);
	// Nothing to reset here: every touch begins with a touchstart, which does.
	const release = () => {
		if (!dragged) return;
		const focused = area.ownerDocument.activeElement;
		if (focused?.matches("input, textarea")) (focused as HTMLElement).blur();
	};
	area.addEventListener("touchend", release, { passive: true });
	// The system can take a touch over before the finger lifts: the cards were dragged all the same.
	area.addEventListener("touchcancel", release, { passive: true });
}
