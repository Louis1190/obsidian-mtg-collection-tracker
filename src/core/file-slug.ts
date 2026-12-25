/* The name of a list, deck or wantlist as part of an exported file's name. Pure. */

// Counted in characters, not bytes: 60 of them stay under the 255 bytes of a file name in any alphabet.
const MAX_LENGTH = 60;

/**
 * Lower case, the letters and digits of every alphabet kept, anything else turned into one dash. `fallback` when nothing
 * is left (a name made of symbols only).
 */
export function fileSlug(name: string, fallback: string): string {
	const words = name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-");
	const slug = Array.from(words).slice(0, MAX_LENGTH).join("").replace(/^-+|-+$/g, "");
	return slug || fallback;
}
