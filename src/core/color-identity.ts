// Color identity as a commander deck sees it ("what may I put in a deck led by a blue-green commander?").
// Pure and import-free on purpose: card-search.ts builds the "id:" chip, its suggestions and its sentence from this.
//
// A value is the canonical code of a set of colors: its letters in WUBRG order, lower case ("ug" for blue-green), or "c"
// for colorless. The chip "id:ug" asks Scryfall for `id<=ug`: the cards whose identity FITS INSIDE blue-green, so the
// mono-blue, the mono-green and the colorless ones too, which is what a commander of those colors may play.

const WUBRG = ["w", "u", "b", "r", "g"] as const;

const COLOR_WORDS: Record<string, string> = { w: "white", u: "blue", b: "black", r: "red", g: "green" };

// The name each combination goes by. Guilds, shards and wedges are proper nouns; the others have no common name worth typing.
const IDENTITY_NAMES: Record<string, string> = {
	c: "Colorless",
	w: "Mono-white",
	u: "Mono-blue",
	b: "Mono-black",
	r: "Mono-red",
	g: "Mono-green",
	wu: "Azorius",
	ub: "Dimir",
	br: "Rakdos",
	rg: "Gruul",
	wg: "Selesnya",
	wb: "Orzhov",
	ur: "Izzet",
	bg: "Golgari",
	wr: "Boros",
	ug: "Simic",
	wug: "Bant",
	wub: "Esper",
	ubr: "Grixis",
	brg: "Jund",
	wrg: "Naya",
	wbg: "Abzan",
	wur: "Jeskai",
	ubg: "Sultai",
	wbr: "Mardu",
	urg: "Temur",
	wubr: "Four colors, no green",
	ubrg: "Four colors, no white",
	wbrg: "Four colors, no blue",
	wurg: "Four colors, no black",
	wubg: "Four colors, no red",
	wubrg: "Five colors",
};

// The 31 non-empty combinations (plus colorless), the ones with a common name first, the order a person looks for them in.
export const IDENTITY_CODES: string[] = [
	"wu", "ub", "br", "rg", "wg", "wb", "ur", "bg", "wr", "ug",
	"wug", "wub", "ubr", "brg", "wrg", "wbg", "wur", "ubg", "wbr", "urg",
	"w", "u", "b", "r", "g", "c",
	"wubr", "ubrg", "wbrg", "wurg", "wubg", "wubrg",
];

// "ug", "gu", "UG" and "colorless" are all accepted; anything else (a repeated letter, another letter, a guild name Scryfall
// would understand by itself) is not ours and stays a plain word sent to Scryfall as typed.
export function parseIdentityValue(value: string): string | null {
	const v = value.trim().toLowerCase();
	if (v === "c" || v === "colorless") return "c";
	if (!/^[wubrg]{1,5}$/.test(v)) return null;
	if (new Set(v).size !== v.length) return null;
	return WUBRG.filter((l) => v.includes(l)).join("");
}

export function identityName(code: string): string {
	return IDENTITY_NAMES[code] ?? code.toUpperCase();
}

export function identityLetters(code: string): string {
	return code.toUpperCase();
}

// "Simic (UG)": what a chip and a suggestion say.
export function identityLabel(code: string): string {
	return `${identityName(code)} (${identityLetters(code)})`;
}

function colorWords(code: string): string {
	return code
		.split("")
		.map((l) => COLOR_WORDS[l])
		.join(", ");
}

// The name of a combination in the middle of a sentence ("Simic (blue, green)", "mono-blue", "colorless").
export function identitySentenceLabel(code: string): string {
	if (code === "c") return "colorless";
	const name = identityName(code);
	// A guild, shard or wedge needs its colors spelled out; the other names already say them.
	if (code.length === 2 || code.length === 3) return `${name} (${colorWords(code)})`;
	return name.charAt(0).toLowerCase() + name.slice(1);
}

// What a person may type to find a combination: "id:" followed by its code, by the color name of a mono color, or by the
// name of a guild, shard or wedge ("id:simic"). Every text is lower case and holds no space (a space ends the chip being
// typed). The bare name ("simic") is NOT offered: Enter takes the first suggestion, and a search for "Simic Signet" or
// "Rakdos Charm" would turn into a color identity chip.
export function identityMatchTexts(code: string): string[] {
	const texts = [`id:${code}`];
	if (code.length === 1 && code !== "c") texts.push(`id:${COLOR_WORDS[code]}`);
	if (code.length === 2 || code.length === 3) texts.push(`id:${identityName(code).toLowerCase()}`);
	return texts;
}
