import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COLOR_THEME_LABELS } from "../ui/color-scheme";

// A source audit of `styles.css` for the colour scheme (docs/history/color-scheme.md). Forcing Light or Dark only works if the stylesheet
// never asks "is Obsidian dark?" by itself: `.theme-dark` / `.theme-light` describe the PAGE (the <body>), not the element, so a rule keyed
// on them stays in Obsidian's scheme inside a window the person forced to the other one. The plugin's own rules key on `.mtg-scheme-dark` /
// `.mtg-scheme-light`, which `ui/color-scheme.ts` puts on every scheme root. The audit reads the stylesheet's rules (comments cut out), so a
// comment that names the old classes does not count.
const css = readFileSync(fileURLToPath(new URL("../../styles.css", import.meta.url)), "utf8");

function stripComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, "");
}

interface Rule {
	selector: string;
	body: string;
}

// Every `selector { declarations }` of a stylesheet without comments. At-rules that wrap rules (`@container`, `@media`) are walked into: their
// own prelude is not a rule, the rules inside are. Declarations hold no braces, so one pass over innermost blocks is enough.
function rulesOf(text: string): Rule[] {
	const rules: Rule[] = [];
	const plain = stripComments(text);
	const innermost = /([^{};]+)\{([^{}]*)\}/g;
	for (const m of plain.matchAll(innermost)) {
		const selector = m[1]!.trim();
		if (selector.startsWith("@")) continue;
		rules.push({ selector, body: m[2]! });
	}
	return rules;
}

/** Selectors that test Obsidian's own scheme classes instead of the element's `.mtg-scheme-*`. */
export function pageThemeSelectors(text: string): string[] {
	return rulesOf(text)
		.map((r) => r.selector)
		.filter((s) => /\.theme-(dark|light)\b/.test(s));
}

/** Rules that draw on the plugin's accent with a text colour that does not follow it (white, or Obsidian's own, which stays white for a light "Accent color"). */
export function fixedTextOnAccent(text: string): string[] {
	return rulesOf(text)
		.filter((r) => {
			const bare = r.body.replace(/var\(--mtg-on-accent, var\(--text-on-accent\)\)/g, "");
			if (bare.includes("var(--text-on-accent)")) return true;
			const solidAccent = /background(-color)?:\s*var\(--mtg-accent, var\(--interactive-accent\)\)\s*(;|$)/.test(r.body);
			return solidAccent && /(^|;)\s*color:\s*(#fff(fff)?|white)\b/.test(r.body);
		})
		.map((r) => r.selector);
}

/** Rules outside the colour themes that give Obsidian's grey ramp a value of the stylesheet's own: a copy of its palette. */
export function rampOutsideThemes(text: string): string[] {
	const plain = text.replace(/\/\* >>> Colour themes[\s\S]*?\/\* <<< Colour themes \*\//, "");
	return rulesOf(plain)
		.filter((r) => /--color-base-\d+\s*:/.test(r.body))
		.map((r) => r.selector);
}

describe("the colour scheme in styles.css", () => {
	it("no rule is keyed on Obsidian's .theme-dark / .theme-light (use .mtg-scheme-dark / .mtg-scheme-light, which follow a forced scheme)", () => {
		expect(css.length).toBeGreaterThan(100_000);
		expect(pageThemeSelectors(css)).toEqual([]);
	});

	it("the audit itself can fail: a selector with either class is found, in a media or container block too, and a comment is not", () => {
		const bad = [
			".theme-dark .a { color: red; }",
			".b.theme-light { color: red; }",
			"@container x (min-width: 1px) { body.theme-dark .c, .d { color: red; } }",
			".is-mobile.theme-dark .e { color: red; }",
		].join("\n");
		expect(pageThemeSelectors(bad)).toEqual([".theme-dark .a", ".b.theme-light", "body.theme-dark .c, .d", ".is-mobile.theme-dark .e"]);
		const fine = "/* the old .theme-dark rule */\n.mtg-scheme-dark .a { color: red; }\n.theme-darkish .b { color: red; }\n.x { content: 'theme-dark'; }";
		expect(pageThemeSelectors(fine)).toEqual([]);
	});

	it("holds no copy of Obsidian's palette: its colours are read from the running app (ui/obsidian-palette.ts), never shipped", () => {
		expect(rampOutsideThemes(css)).toEqual([]);
		expect(rampOutsideThemes(".a { --color-base-00: #fff; }")).toEqual([".a"]);
		expect(rampOutsideThemes("/* >>> Colour themes */ .t { --color-base-00: #000; } /* <<< Colour themes */ .b { color: var(--color-base-00); }")).toEqual([]);
	});

	it("the two palettes of the donut charts and the scheme-keyed rules use the element's scheme classes", () => {
		const keyed = rulesOf(css).filter((r) => /\.mtg-scheme-(dark|light)\b/.test(r.selector));
		expect(keyed.length).toBeGreaterThan(5);
		// The categorical colours are declared for both schemes on the roots, with the light ones also on <body> as the default.
		const cat = (scheme: string) => keyed.some((r) => r.selector.includes(`.mtg-scheme-${scheme}`) && r.body.includes("--mtg-cat-1"));
		expect(cat("light")).toBe(true);
		expect(cat("dark")).toBe(true);
	});
});

// ---- The colour themes ----

const THEMES_BEGIN = "/* >>> Colour themes";
const THEMES_END = "/* <<< Colour themes */";
const THEME_IDS = Object.keys(COLOR_THEME_LABELS).filter((id) => id !== "default");
const RAMP = ["00", "05", "10", "20", "25", "30", "35", "40", "50", "60", "70", "100"];

function themesBlock(): string {
	const from = css.indexOf(THEMES_BEGIN);
	const to = css.indexOf(THEMES_END);
	expect(from, "the themes block's opening marker").toBeGreaterThan(-1);
	expect(to, "the themes block's closing marker").toBeGreaterThan(from);
	return css.slice(from, to + THEMES_END.length);
}

function declarations(body: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1]!, m[2]!.trim());
	return out;
}

function themeRule(id: string, scheme: "dark" | "light"): { selector: string; vars: Map<string, string> } {
	const rule = rulesOf(themesBlock()).find((r) => r.selector.includes(`.mtg-theme-${id}`) && r.selector.includes(`.mtg-scheme-${scheme}`));
	expect(rule, `the ${scheme} rule of the theme ${id}`).toBeDefined();
	return { selector: rule!.selector, vars: declarations(rule!.body) };
}

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
function luminance(hex: string): number {
	const [r, g, b] = [0, 1, 2].map((i) => {
		const v = channel(hex, i);
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi! + 0.05) / (lo! + 0.05);
}
function hslToHex(h: number, s: number, l: number): string {
	const a = s * Math.min(l, 1 - l);
	const f = (n: number) => {
		const k = (n + h / 30) % 12;
		return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
	};
	return "#" + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}

describe("the colour themes in styles.css", () => {
	it("the themes block is there once, and the audit's own contrast maths gives the known values", () => {
		expect(css.split(THEMES_BEGIN).length - 1).toBe(1);
		expect(THEME_IDS.length).toBeGreaterThan(0);
		expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
		expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
		expect(hslToHex(0, 1, 0.5)).toBe("#ff0000");
	});

	it.each(THEME_IDS)("%s: one rule per scheme, on a root that was given Obsidian's colours, no !important", (id) => {
		for (const scheme of ["dark", "light"] as const) {
			const { selector } = themeRule(id, scheme);
			expect(selector).toContain(".mtg-palette-own");
			expect(selector).toContain(".mtg-scheme-root");
		}
		expect(stripComments(themesBlock())).not.toContain("!important");
	});

	// Everything else of Obsidian's that depends on the scheme is declared INLINE on the root, so a rule here could never replace it.
	it.each(THEME_IDS)("%s: declares only the grey ramp, the accent, the text on it and the plugin's own variables", (id) => {
		for (const scheme of ["dark", "light"] as const) {
			const names = [...themeRule(id, scheme).vars.keys()];
			expect(names.filter((n) => !/^--(color-base-\d+|accent-[hsl]|text-on-accent|mtg-[\w-]+)$/.test(n))).toEqual([]);
		}
	});

	it.each(THEME_IDS)("%s: both variants declare the whole grey ramp, the accent, the text on it and the pinned tile (colour and price accent)", (id) => {
		const dark = themeRule(id, "dark").vars;
		const light = themeRule(id, "light").vars;
		for (const vars of [dark, light]) {
			for (const stop of RAMP) expect(vars.get(`--color-base-${stop}`), `--color-base-${stop}`).toMatch(/^#[0-9a-f]{6}$/);
			for (const name of ["--accent-h", "--accent-s", "--accent-l", "--text-on-accent", "--mtg-pinned-tile-bg", "--mtg-accent-on-dark"]) expect(vars.has(name), name).toBe(true);
		}
		expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
	});

	it.each(THEME_IDS)("%s: the ramp keeps Obsidian's order (dark gets lighter from 00 up, light gets darker), so surfaces and borders stay in layers", (id) => {
		for (const [scheme, sign] of [["dark", 1], ["light", -1]] as const) {
			const vars = themeRule(id, scheme).vars;
			const lums = RAMP.map((stop) => luminance(vars.get(`--color-base-${stop}`)!));
			for (let i = 1; i < lums.length; i++) expect((lums[i]! - lums[i - 1]!) * sign, `${scheme}: base-${RAMP[i]} after base-${RAMP[i - 1]}`).toBeGreaterThan(0);
		}
	});

	it.each(THEME_IDS)("%s: text stays readable on the page and on its tiles in both variants", (id) => {
		for (const scheme of ["dark", "light"] as const) {
			const v = themeRule(id, scheme).vars;
			const at = (stop: string) => v.get(`--color-base-${stop}`)!;
			for (const surface of ["00", "20"]) {
				expect(contrast(at("100"), at(surface)), `${scheme}: text on base-${surface}`).toBeGreaterThanOrEqual(7);
				expect(contrast(at("70"), at(surface)), `${scheme}: muted text on base-${surface}`).toBeGreaterThanOrEqual(4.5);
				expect(contrast(at("50"), at(surface)), `${scheme}: faint text on base-${surface}`).toBeGreaterThanOrEqual(3);
			}
		}
	});

	// Obsidian derives the accent shades from --accent-h/s/l (its formulas, which these checks mirror): the button fill is
	// the accent itself in dark and its first shade in light, and the accent text is the first shade in dark and the accent in light.
	it.each(THEME_IDS)("%s: the accent is readable as text on the page and under the text of a button, in both variants", (id) => {
		for (const [scheme, buttonL, textL, buttonH, buttonS] of [
			["dark", 1, 1.15, 0, 1],
			["light", 1.075, 1, -1, 1.01],
		] as const) {
			const v = themeRule(id, scheme).vars;
			const h = parseFloat(v.get("--accent-h")!);
			const s = parseFloat(v.get("--accent-s")!) / 100;
			const l = parseFloat(v.get("--accent-l")!) / 100;
			const button = hslToHex(h + buttonH, Math.min(1, s * buttonS), l * buttonL);
			const accentText = scheme === "dark" ? hslToHex(h - 3, Math.min(1, s * 1.02), l * textL) : hslToHex(h, s, l);
			expect(contrast(v.get("--text-on-accent")!, button), `${scheme}: text on the button`).toBeGreaterThanOrEqual(4.5);
			expect(contrast(accentText, v.get("--color-base-00")!), `${scheme}: accent text on the page`).toBeGreaterThanOrEqual(4.5);
			expect(contrast(accentText, v.get("--color-base-20")!), `${scheme}: accent text on a tile`).toBeGreaterThanOrEqual(4.5);
		}
	});

	// "All cards" / "All wanted" are a fixed dark tile with WHITE text in both schemes (styles.css reads --mtg-pinned-tile-bg, #2b2b2f without a theme):
	// a theme that left it out would show a neutral grey block in the middle of its colours.
	it.each(THEME_IDS)("%s: the pinned tile is dark enough for its white text, and stands out from the page in the dark variant", (id) => {
		for (const scheme of ["dark", "light"] as const) {
			const v = themeRule(id, scheme).vars;
			const tile = v.get("--mtg-pinned-tile-bg")!;
			expect(tile, `${scheme}: tile`).toMatch(/^#[0-9a-f]{6}$/);
			expect(contrast("#ffffff", tile), `${scheme}: white text on the tile`).toBeGreaterThanOrEqual(7);
			expect(contrast(tile, v.get("--color-base-00")!), `${scheme}: tile against the page`).toBeGreaterThanOrEqual(1.25);
			// The price on that tile is accent text on a DARK tile in both variants (the usual accent text of a light variant is dark: unreadable there).
			expect(contrast(v.get("--mtg-accent-on-dark")!, tile), `${scheme}: the price on the tile`).toBeGreaterThanOrEqual(4.5);
		}
	});

	it("the two pinned tiles read the variables (and keep the old grey and the usual accent as the fallback without a theme)", () => {
		for (const cls of ["all-cards", "all-wanted"]) {
			const rule = rulesOf(css).find((r) => r.selector === `.mtg-set-tile-${cls}`);
			expect(rule, cls).toBeDefined();
			expect(rule!.body).toContain("background: var(--mtg-pinned-tile-bg, #2b2b2f)");
		}
		const price = rulesOf(css).find((r) => r.selector.includes(".mtg-set-tile-all-cards .mtg-set-tile-value") && !r.selector.includes(".mtg-scheme-light") && r.body.includes("color:"));
		expect(price?.selector).toContain(".mtg-set-tile-all-wanted .mtg-set-tile-value");
		expect(price?.body).toContain("color: var(--mtg-accent-on-dark, var(--text-accent))");
	});

	// A tile with a PICTURE (a list, a deck, a wantlist with a cover) keeps its text at the bottom, under a scrim of 85% black: at worst, over a white
	// picture, #262626. Its text is white in every scheme, so the price has to be a LIGHT accent there too.
	const SCRIM_WORST = "#262626";

	it.each(THEME_IDS)("%s: the light accent of the price stays readable under a picture tile's scrim, in both variants", (id) => {
		for (const scheme of ["dark", "light"] as const) {
			expect(contrast(themeRule(id, scheme).vars.get("--mtg-accent-on-dark")!, SCRIM_WORST), scheme).toBeGreaterThanOrEqual(4.5);
		}
	});

	it("the light scheme gives the price of a picture tile (and of the pinned tiles) the light accent, with a fallback readable whatever accent was picked; the dark scheme is left alone", () => {
		const rule = rulesOf(css).find((r) => r.selector.includes(".mtg-scheme-light .mtg-set-tile-bg ~ .mtg-set-tile-content .mtg-set-tile-value"));
		expect(rule, "the picture tile's rule").toBeDefined();
		for (const cls of ["all-cards", "all-wanted"]) expect(rule!.selector, cls).toContain(`.mtg-scheme-light .mtg-set-tile-${cls} .mtg-set-tile-value`);
		const mix = rule!.body.match(/color: var\(--mtg-accent-on-dark, color-mix\(in srgb, var\(--text-accent\) (\d+)%, #fff\)\)/);
		expect(mix, "reads the variable, then a mix with white").not.toBeNull();
		// Worst case: the person's accent is black, so the mix is white at (100 - share)%.
		const channel = Math.round((255 * (100 - Number(mix![1]))) / 100).toString(16).padStart(2, "0");
		expect(contrast(`#${channel}${channel}${channel}`, SCRIM_WORST), "fallback, worst case (a black accent)").toBeGreaterThanOrEqual(4.5);
		// Nothing the dark scheme draws is touched: no rule of that scheme sets the tile price.
		expect(rulesOf(css).filter((r) => r.selector.includes(".mtg-scheme-dark") && r.selector.includes("mtg-set-tile-value")).length).toBe(0);
	});

	it("every theme has a distinct name and a distinct accent, so choosing one changes what the person sees", () => {
		expect(THEME_IDS.length).toBeGreaterThanOrEqual(3);
		for (const scheme of ["dark", "light"] as const) {
			const accents = THEME_IDS.map((id) => themeRule(id, scheme).vars.get("--accent-h"));
			expect(new Set(accents).size, `${scheme}: accent hues`).toBe(THEME_IDS.length);
			const pages = THEME_IDS.map((id) => themeRule(id, scheme).vars.get("--color-base-00"));
			expect(new Set(pages).size, `${scheme}: page colours`).toBe(THEME_IDS.length);
		}
		expect(new Set(Object.values(COLOR_THEME_LABELS)).size).toBe(Object.keys(COLOR_THEME_LABELS).length);
	});

	it("the audit can fail: an unreadable palette is caught by the same maths", () => {
		expect(contrast("#777777", "#808080")).toBeLessThan(1.2);
		expect(contrast("#fffaf0", hslToHex(39, 0.62, 0.54))).toBeLessThan(4.5);
	});
});

describe("text on the plugin's accent", () => {
	it("follows the accent everywhere in styles.css: --mtg-on-accent first, never a fixed colour", () => {
		expect(css.split("var(--mtg-on-accent, var(--text-on-accent))").length).toBeGreaterThan(30);
		expect(fixedTextOnAccent(css)).toEqual([]);
	});

	it("the audit can fail: a bare --text-on-accent or a white on the accent is found, a tint of the accent and a comment are not", () => {
		expect(fixedTextOnAccent(".a { color: var(--text-on-accent); }")).toEqual([".a"]);
		expect(fixedTextOnAccent(".b { background: var(--mtg-accent, var(--interactive-accent));\n\tcolor: #fff;\n}")).toEqual([".b"]);
		expect(fixedTextOnAccent(".c { color: var(--mtg-on-accent, var(--text-on-accent)); }")).toEqual([]);
		expect(fixedTextOnAccent(".d { background: color-mix(in srgb, var(--mtg-accent, var(--interactive-accent)) 50%, #000); color: #fff; }")).toEqual([]);
		expect(fixedTextOnAccent("/* color: var(--text-on-accent); */ .e { color: red; }")).toEqual([]);
	});
});

