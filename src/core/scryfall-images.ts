/* -------------------------------------------------------------------------- */
/*  Scryfall's picture formats                                                */
/* -------------------------------------------------------------------------- */

// Scryfall is replacing its JPEG pictures with WebP ones (announced 2026-10-14, scryfall.com/blog/category/api). After
// 2027-01-01 the `small`, `large`, `border_crop` and `art_crop` pictures are gone, and a card object calls the full JPEG
// `jpeg` instead of `normal` (the same file at the same address, which stays).
//
//   what the plugin shows    was         is
//   the whole card           normal      jpeg    (`grid` is the WebP of the same size)
//   the thumbnail            small       thumb
//   the artwork alone        art_crop    art
//
// Two things follow. A card object is read through `pictureUrls`, never `image_uris.normal` by hand. And an address
// SAVED before the change (a card's `artCropUrl` in data.json, a cached card) is turned into its replacement by
// `currentPictureUrl` where it is read: the saved data is not rewritten, so nothing about it travels through the sync,
// and an old backup or a device still on an older version needs nothing.
//
// No imports on purpose: the data model, the price helpers and the API layer all use this.

export interface ScryfallImageUris {
	jpeg?: string;
	grid?: string;
	thumb?: string;
	art?: string;
	/** The former names: Scryfall sends them until 2027-01-01, and cards the plugin saved are kept under them. */
	normal?: string;
	small?: string;
	art_crop?: string;
}

const REPLACEMENTS: Record<string, string> = { small: "thumb", large: "display", border_crop: "crop", art_crop: "art" };

// Only Scryfall's own picture server, and only the four retired folders: `normal` stays, and anything else is not ours.
const RETIRED_ADDRESS = /^https:\/\/cards\.scryfall\.io\/(small|large|border_crop|art_crop)\/([^?#]+)\.jpg(?=$|[?#])/;

/** The address that replaces a retired one (same picture, the same version stamp); any other address as it came. */
export function currentPictureUrl(url: string): string {
	return url.replace(
		RETIRED_ADDRESS,
		(_whole, format: string, path: string) => `https://cards.scryfall.io/${REPLACEMENTS[format]}/${path}.webp`
	);
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

export interface PictureUrls {
	/** The whole card. */
	full?: string;
	thumb?: string;
	/** The artwork alone. */
	art?: string;
}

/**
 * The three pictures the plugin shows, from the `image_uris` of a card or of one of its faces: as Scryfall sends it today,
 * as it will send it after 2027-01-01, or as the plugin saved it earlier.
 */
export function pictureUrls(uris: ScryfallImageUris | undefined): PictureUrls {
	if (!uris || typeof uris !== "object") return {};
	const former = (value: unknown): string | undefined => {
		const url = text(value);
		return url === undefined ? undefined : currentPictureUrl(url);
	};
	return {
		full: text(uris.jpeg) ?? text(uris.normal) ?? text(uris.grid),
		thumb: text(uris.thumb) ?? former(uris.small),
		art: text(uris.art) ?? former(uris.art_crop),
	};
}

/**
 * The same three under the names the plugin SAVES them with, which stay the former ones: a plugin folder is often shared
 * between devices, and an older version reading the cache another device wrote must still find its pictures. A picture
 * the card does not have gets no key.
 */
export function savedPictureUris(uris: ScryfallImageUris): ScryfallImageUris {
	const { full, thumb, art } = pictureUrls(uris);
	const saved: ScryfallImageUris = {};
	if (full !== undefined) saved.normal = full;
	if (thumb !== undefined) saved.small = thumb;
	if (art !== undefined) saved.art_crop = art;
	return saved;
}
