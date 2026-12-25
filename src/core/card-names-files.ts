// The files the card recognition keeps its downloaded list of card names in (recognition/fingerprint/lazy-database.ts), named here because the plugin's housekeeping needs them too
// (plugin/cache-hygiene.ts) and may not import the recognition. NOT prefixed like the base of fingerprints' files: a version of the plugin from before the list removes the `fp-` files it does
// not know, and would take these from a folder two devices share.
export const NAMES_FILE = "card-names.tsv.gz";
/** The note saying what the list is (its day, its hash), written after it: a half-done download is then not read. */
export const NAMES_NOTE = "card-names.json";
