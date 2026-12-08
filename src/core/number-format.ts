// Thousands separators for the figures the interface shows: "6,778 cards", "$3,588.39". One separator, a comma, for
// both currencies: the interface is in English, and the price chart already writes its figures that way.
// For DISPLAY only: a file (CSV, decklist) and the text of an input keep the bare digits.

/** `value` is a decimal already written ("3588.39", "-12"); anything else comes back as it is. */
export function groupThousands(value: string): string {
	const match = /^(-?)(\d+)(\.\d*)?$/.exec(value);
	if (!match) return value;
	const [, sign, whole, decimals = ""] = match;
	return `${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${decimals}`;
}

/** A number of cards, printings, lists and the like. */
export function formatCount(count: number): string {
	return groupThousands(String(count));
}
