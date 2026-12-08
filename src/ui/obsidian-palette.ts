// Obsidian's own Light and Dark colours, READ from the running app's stylesheet and declared on one element. Nothing of Obsidian's palette is
// stored in the plugin: no value, no list of its variables. docs/history/color-scheme.md is the story.
//
// WHY THE ELEMENT MUST REDECLARE THEM. Obsidian defines its semantic colours ON <body> (`--background-primary: var(--color-base-00)` & co) and
// the base colours under `.theme-dark` / `.theme-light`. A custom property holding a `var()` is resolved where it is DECLARED, and `color` is
// inherited as a computed value, so putting `theme-dark` on an inner element changes the base colours there and leaves the text and the
// backgrounds as <body> resolved them. The mapping and the base colours have to be declared together on the same element.
//
// WHAT IS READ. The rules of Obsidian's stylesheet that can match <body>: selectors made of `body`, classes and `:not(.class)` only. Of their
// declarations, the variables whose value depends on the scheme (declared under a scheme class, or referring to one that is), `color-scheme`,
// and the `color` and `caret-color` that <body> sets and everything inherits. The cascade is then worked out as the browser would for a
// <body> carrying the classes of the real one, with the wanted scheme in place of its own: specificity first, then order in the sheet.
//
// If the stylesheet is not where it is expected or no longer has this shape, nothing is read and the caller keeps Obsidian's colours.

export type Scheme = "light" | "dark";

export interface BodyRule {
	// Classes <body> must have, and must not have.
	required: string[];
	negated: string[];
	// 1 when the selector starts with `body` (a type selector counts for less than any class).
	types: number;
	declarations: [string, string][];
}

const SCHEME_CLASSES: Record<Scheme, string> = { light: "theme-light", dark: "theme-dark" };

// `body`, `.a.b`, `body.a:not(.b)`. Anything with a combinator, a pseudo-class or an element of its own names something else than <body>.
export function parseBodySelector(selector: string): Omit<BodyRule, "declarations"> | null {
	const match = /^(body)?((?:\.[\w-]+|:not\(\.[\w-]+\))*)$/.exec(selector.trim());
	if (!match || (!match[1] && !match[2])) return null;
	const required: string[] = [];
	const negated: string[] = [];
	for (const part of match[2].match(/\.[\w-]+|:not\(\.[\w-]+\)/g) ?? []) {
		if (part.startsWith(".")) required.push(part.slice(1));
		else negated.push(part.slice(":not(.".length, -1));
	}
	return { required, negated, types: match[1] ? 1 : 0 };
}

const referenced = (value: string): string[] => Array.from(value.matchAll(/var\(\s*(--[\w-]+)/g), (m) => m[1]);

// The part of one stylesheet that matters here, or null when it does not look like Obsidian's (no colours of its own for the two schemes).
export function readBodyRules(rules: ArrayLike<CSSRule>): BodyRule[] | null {
	const found: BodyRule[] = [];
	for (const rule of Array.from(rules)) {
		const { selectorText, style } = rule as Partial<CSSStyleRule>;
		if (!selectorText || !style) continue;
		const matching = selectorText.split(",").map(parseBodySelector).filter((parsed) => parsed !== null);
		if (!matching.length) continue;
		const declarations: [string, string][] = Array.from(style, (property): [string, string] => [property, style.getPropertyValue(property).trim()]);
		for (const parsed of matching) found.push({ ...parsed, declarations });
	}

	const dependent = new Set<string>();
	const declaredBy = (scheme: Scheme) => found.filter((r) => r.required.includes(SCHEME_CLASSES[scheme])).flatMap((r) => r.declarations);
	for (const scheme of ["light", "dark"] as const) {
		const names = declaredBy(scheme).map(([name]) => name).filter((name) => name.startsWith("--"));
		if (!names.length) return null;
		for (const name of names) dependent.add(name);
	}
	for (let grew = true; grew; ) {
		grew = false;
		for (const [name, value] of found.flatMap((r) => r.declarations)) {
			if (!name.startsWith("--") || dependent.has(name) || !referenced(value).some((other) => dependent.has(other))) continue;
			dependent.add(name);
			grew = true;
		}
	}

	return found
		.map((rule) => {
			// `color` and `caret-color` only from the plain `body` rule: a class rule that sets them is about something else.
			const plainBody = rule.types === 1 && !rule.required.length && !rule.negated.length;
			return {
				...rule,
				declarations: rule.declarations.filter(
					([name]) => dependent.has(name) || name === "color-scheme" || (plainBody && (name === "color" || name === "caret-color")),
				),
			};
		})
		.filter((rule) => rule.declarations.length);
}

// What a <body> carrying `bodyClasses`, but in `scheme`, would be given.
export function paletteFor(rules: BodyRule[], bodyClasses: ArrayLike<string>, scheme: Scheme): Map<string, string> {
	const classes = new Set(Array.from(bodyClasses));
	classes.delete(SCHEME_CLASSES.light);
	classes.delete(SCHEME_CLASSES.dark);
	classes.add(SCHEME_CLASSES[scheme]);
	const weight = (rule: BodyRule) => (rule.required.length + rule.negated.length) * 100 + rule.types;
	const out = new Map<string, string>();
	rules
		.filter((rule) => rule.required.every((c) => classes.has(c)) && !rule.negated.some((c) => classes.has(c)))
		// The sort is stable: rules of the same weight keep the order of the sheet, the later one winning.
		.sort((a, b) => weight(a) - weight(b))
		.forEach((rule) => rule.declarations.forEach(([name, value]) => out.set(name, value)));
	return out;
}

// Obsidian's own sheet is the page's `app.css`; themes, snippets and plugins' styles are not read.
const isObsidianSheet = (sheet: CSSStyleSheet) => !!sheet.href && /\/app\.css$/.test(sheet.href.split(/[?#]/)[0]);

let known: BodyRule[] | null = null;

// The rules of the window of `doc`. Read once: the stylesheet does not change while Obsidian runs, and every window has the same.
export function obsidianBodyRules(doc: Document): BodyRule[] | null {
	if (known) return known;
	for (const sheet of Array.from(doc.styleSheets)) {
		if (!isObsidianSheet(sheet)) continue;
		try {
			known = readBodyRules(sheet.cssRules);
		} catch {
			// a sheet the page may not read: keep Obsidian's colours
		}
		if (known) return known;
	}
	return null;
}

export function forgetObsidianBodyRules(): void {
	known = null;
}
