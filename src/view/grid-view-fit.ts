import type { MTGCollectionView } from "../view";

export const GRID_VIEW_MIN_WIDTH = 850;

// Put on the view's root while there is no room. The stylesheet does the rest: a chosen grid is laid out as the list (the two build the same rows), its button is
// hidden and the List button is drawn as the active one. The CHOICE is not touched, so the grid comes back by itself with the room (the iPad turned back to
// landscape, the side menu closed), without anything being redrawn.
export const NO_GRID_VIEW_CLASS = "mtg-no-grid-view";

export function watchGridViewRoom(this: MTGCollectionView) {
	const observer = new ResizeObserver((entries) => {
		const width = entries[entries.length - 1].contentRect.width;
		// 0 = not laid out (the view sits in a hidden tab): what was last measured stays.
		if (width > 0) this.containerEl.classList.toggle(NO_GRID_VIEW_CLASS, width < GRID_VIEW_MIN_WIDTH);
	});
	observer.observe(this.mainEl);
	this.register(() => observer.disconnect());
}
