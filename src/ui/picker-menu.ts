import { applyAppearance } from "./color-scheme";
// Small lightweight context menu, anchored under the clicked element, with
// no visible button around the trigger (language flag, condition stars...).
// Anchor of the currently open picker (if any): makes it possible to detect
// a re-click on the same trigger to close rather than reopen an identical
// menu, without which clicking twice on the same icon (language, condition,
// sort...) gave the impression that nothing happened.
let openPickerAnchorEl: HTMLElement | null = null;
// Cleanup (scroll/resize/click listeners, see below) of the currently open
// picker, if any — stored at module level rather than in a closure local
// to a single call, so that a FOLLOWING call of openPickerMenu (opening a
// different menu while a first one is still open) can remove the old one's
// listeners before removing it from the DOM, rather than letting them
// accumulate silently.
let openPickerCleanup: (() => void) | null = null;

// Closes the open picker menu, if any. A menu lives on <body> (position: fixed), outside the window that owns its trigger, so it does not leave
// with that window: the phone's swipe between cards calls this (a swipe is not a click, so the outside-click closing never sees it).
export function closeOpenPickerMenu(): void {
	if (openPickerCleanup) openPickerCleanup();
}

export function openPickerMenu(
	anchor: HTMLElement,
	items: { render: (el: HTMLElement) => void; onSelect: () => void }[],
	options?: {
		matchAnchorWidth?: boolean;
		menuClass?: string;
		// For a long menu whose every row must be reachable: when it does not fit under its trigger it moves up instead of running
		// past the bottom of the window, and it scrolls only in a window smaller than itself (.mtg-picker-menu-in-window, styles.css).
		keepInWindow?: boolean;
	}
) {
	const reopeningSameAnchor = openPickerAnchorEl === anchor;
	if (openPickerCleanup) openPickerCleanup();
	// The menu lives in the window of its TRIGGER, not in the main window: a view dragged into a popout window has its own document and its
	// own viewport, and the `position: fixed` coordinates below come from the trigger's getBoundingClientRect, i.e. from that window. The
	// observer and the listeners follow it (a scroll or a click in the popout never reaches the main window's `window`/`document`).
	const doc = anchor.ownerDocument;
	const win = doc.defaultView ?? window;
	doc.querySelectorAll(".mtg-picker-menu").forEach((el) => el.remove());
	openPickerAnchorEl = null;
	openPickerCleanup = null;
	if (reopeningSameAnchor) return;
	openPickerAnchorEl = anchor;

	const menu = doc.body.createDiv({ cls: "mtg-picker-menu" });
	applyAppearance(menu);
	if (options?.menuClass) menu.addClass(options.menuClass);
	if (options?.keepInWindow) menu.addClass("mtg-picker-menu-in-window");
	if (options?.matchAnchorWidth) menu.addClass("is-match-anchor-width");

	// .mtg-picker-menu is position:fixed (to escape the overflow:hidden of any
	// parent, e.g. .mtg-main) — its top/left coordinates, computed via
	// getBoundingClientRect (relative to the viewport), therefore stay valid
	// as long as nothing moves, but NOT when the element that actually scrolls
	// (never the window/the document itself — see "Floating Back to Top
	// button" in the architecture notes) scrolls: .mtg-main for the overview
	// grid, .mtg-detail-scroll-area once a list/deck/wantlist is open (since
	// 2026-09-07, see its own comment in styles.css) — scrolling inside moves
	// the icon under the menu without the menu, fixed relative to the screen,
	// following it (reported bug: the picker stayed frozen on screen instead
	// of staying "attached" to the icon/button that opened it). Recomputing
	// top/left on every scroll fixes this. A scroll event does NOT bubble up
	// to an ancestor: window must therefore listen in the CAPTURE phase (3rd
	// argument `true`) to intercept the scroll of ANY descendant container —
	// which covers the two elements above (and any other future one) without
	// any change needed here.
	const reposition = () => {
		const r = anchor.getBoundingClientRect();
		if (options?.keepInWindow) {
			// The stylesheet picks the position from these two, because only CSS reads the safe areas of a phone's screen. The height is
			// the FULL one (scrollHeight plus the borders), whatever limits the menu for now, so recomputing it while the menu itself is
			// being scrolled moves nothing. No inline `top` here: it would beat the stylesheet.
			menu.setCssProps({
				"--mtg-menu-below": `${r.bottom + 4}px`,
				"--mtg-menu-height": `${menu.scrollHeight + menu.offsetHeight - menu.clientHeight}px`,
			});
		} else {
			menu.style.top = `${r.bottom + 4}px`;
		}
		menu.style.left = `${r.left}px`;
		if (options?.matchAnchorWidth) menu.style.width = `${r.width}px`;
	};

	const watcher = new win.MutationObserver(() => {
		if (!anchor.isConnected) cleanup();
	});
	if (anchor.isConnected) watcher.observe(doc.body, { childList: true, subtree: true });

	const cleanup = () => {
		watcher.disconnect();
		menu.remove();
		win.removeEventListener("scroll", reposition, true);
		win.removeEventListener("resize", reposition);
		doc.removeEventListener("click", closeOnOutsideClick);
		openPickerAnchorEl = null;
		openPickerCleanup = null;
	};
	openPickerCleanup = cleanup;

	items.forEach((item) => {
		const el = menu.createDiv({ cls: "mtg-picker-item" });
		item.render(el);
		el.addEventListener("click", (evt) => {
			evt.stopPropagation();
			item.onSelect();
			cleanup();
		});
	});
	// Only now: the height of a menu is known once its rows are in it.
	reposition();

	const closeOnOutsideClick = (evt: MouseEvent) => {
		if (!menu.contains(evt.target as Node)) cleanup();
	};
	win.addEventListener("scroll", reposition, true);
	win.addEventListener("resize", reposition);
	window.setTimeout(() => doc.addEventListener("click", closeOnOutsideClick), 0);
}
