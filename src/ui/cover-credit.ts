import { setIcon } from "obsidian";
import { COVER_COPYRIGHT_LINE, formatCoverCredit } from "../core/card-model";

/* -------------------------------------------------------------------------- */
/* Scryfall's image rules (scryfall.com/docs/api): an art_crop shown alone must come with the artist's name and the
   copyright in the same interface. Where a card's artwork stands for a list, a deck or an alert, the name goes with
   the picture and the copyright is written once under the pictures. The card detail window prints its own two lines;
   the blurred banners and backdrops are decoration (docs/obsidian-compliance.md). */
/* -------------------------------------------------------------------------- */

// Carried by whatever shows an artwork, so that the copyright line follows it even when the artist is unknown.
export const COVER_ART_CLASS = "mtg-has-cover-art";

// The brush that says the name after it is the artist's.
export function addArtistIcon(parent: HTMLElement): void {
	setIcon(parent.createSpan({ cls: "mtg-cover-credit-icon" }), "brush");
}

// The name of the artist, on or under the picture. Nothing for a card whose artist is not stored.
export function addCoverCredit(parent: HTMLElement, artist: string | undefined): void {
	const name = formatCoverCredit(artist);
	if (!name) return;
	const credit = parent.createSpan({ cls: "mtg-cover-credit" });
	addArtistIcon(credit);
	credit.createSpan({ text: name });
}

// The line under the name on a tile of a destination or merge picker: what it holds, and the artist at the other end.
export function renderPickerMeta(parent: HTMLElement, meta: string, cover: { image: string; artist: string } | undefined): void {
	const foot = parent.createDiv({ cls: "mtg-copy-card-gallery-foot" });
	foot.createDiv({ cls: "mtg-copy-card-gallery-meta", text: meta });
	if (cover?.image) addCoverCredit(foot, cover.artist);
}

export function addCoverCopyright(parent: HTMLElement): HTMLElement {
	return parent.createDiv({ cls: "mtg-cover-copyright", text: COVER_COPYRIGHT_LINE });
}

// The copyright line at the end of `parent`, only when `pictures` shows at least one artwork.
export function addCoverCopyrightIfShown(parent: HTMLElement, pictures: HTMLElement): void {
	if (pictures.querySelector(`.${COVER_ART_CLASS}`)) addCoverCopyright(parent);
}
