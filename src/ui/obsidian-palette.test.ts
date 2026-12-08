// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fakeRules, fakeSheet, FAKE_APP_RULES, installStyleSheets, type FakeRule } from "../__tests__/fake-app-css";
import { forgetObsidianBodyRules, obsidianBodyRules, paletteFor, parseBodySelector, readBodyRules } from "./obsidian-palette";

const read = (rules: FakeRule[]) => readBodyRules(fakeRules(rules))!;
const names = (rules: FakeRule[], classes: string[], scheme: "light" | "dark") => [...paletteFor(read(rules), classes, scheme).keys()].sort();

beforeEach(() => forgetObsidianBodyRules());

describe("parseBodySelector", () => {
	it("takes what can match <body>: `body`, classes and :not(.class)", () => {
		expect(parseBodySelector("body")).toEqual({ required: [], negated: [], types: 1 });
		expect(parseBodySelector(".theme-dark")).toEqual({ required: ["theme-dark"], negated: [], types: 0 });
		expect(parseBodySelector(" body.is-mobile.theme-dark ")).toEqual({ required: ["is-mobile", "theme-dark"], negated: [], types: 1 });
		expect(parseBodySelector(".is-translucent:not(.is-fullscreen)")).toEqual({ required: ["is-translucent"], negated: ["is-fullscreen"], types: 0 });
	});

	it.each(["", "div", "body div", ".a .b", ".a > .b", ".a:hover", "body::before", ":root", "#id", "[data-x]", ":not(.a, .b)"])("leaves %j alone", (selector) => {
		expect(parseBodySelector(selector)).toBeNull();
	});
});

describe("readBodyRules", () => {
	it("keeps what depends on the scheme, `color-scheme`, and <body>'s own text and caret colour", () => {
		expect(names(FAKE_APP_RULES, [], "dark")).toEqual(["--background-primary", "--color-base-00", "--color-base-100", "--text-normal", "caret-color", "color", "color-scheme"]);
	});

	it("follows a chain of var() references to a scheme's colour, whatever the order of the rules", () => {
		const rules: FakeRule[] = [
			["body", { "--c": "var(--b)", "--b": "color-mix(in srgb, var(--a) 50%, red)", "--unrelated": "var(--size)" }],
			[".theme-light", { "--a": "white" }],
			[".theme-dark", { "--a": "black" }],
		];
		expect(names(rules, [], "light")).toEqual(["--a", "--b", "--c"]);
	});

	it("takes `color` from the plain `body` rule only", () => {
		const rules: FakeRule[] = [...FAKE_APP_RULES, [".is-mobile", { color: "red" }]];
		expect(paletteFor(read(rules), ["is-mobile"], "dark").get("color")).toBe("var(--text-normal)");
	});

	it("gives nothing for a sheet that has no colours of its own for the two schemes", () => {
		expect(readBodyRules(fakeRules([["body", { color: "red" }], [".theme-dark", { "--a": "black" }]]))).toBeNull();
		expect(readBodyRules(fakeRules([[".theme-dark .x", { "--a": "black" }], [".theme-light .x", { "--a": "white" }]]))).toBeNull();
		expect(readBodyRules([])).toBeNull();
	});
});

describe("paletteFor", () => {
	it("draws the wanted scheme whatever scheme class <body> carries", () => {
		const rules = read(FAKE_APP_RULES);
		expect(paletteFor(rules, ["theme-light"], "dark").get("--color-base-00")).toBe("#121212");
		expect(paletteFor(rules, ["theme-dark"], "light").get("--color-base-00")).toBe("#fefefe");
	});

	it("applies the rules of the device <body> says it is", () => {
		const rules = read(FAKE_APP_RULES);
		expect(paletteFor(rules, ["is-mobile"], "dark").get("--color-base-00")).toBe("#010101");
		expect(paletteFor(rules, ["is-mobile"], "light").get("--color-base-00")).toBe("#fefefe");
	});

	it("resolves as a browser: more classes win over order, and at equal weight the later rule wins", () => {
		const rules = read([
			[".is-mobile.theme-dark", { "--a": "two classes" }],
			[".theme-dark", { "--a": "one class, later", "--b": "first" }],
			[".theme-light", { "--a": "light" }],
			[".is-mobile", { "--b": "second" }],
			["body", { "--b": "type only, last" }],
		]);
		const out = paletteFor(rules, ["is-mobile"], "dark");
		expect(out.get("--a")).toBe("two classes");
		expect(out.get("--b")).toBe("second");
	});

	it("leaves out a rule whose :not() class <body> has", () => {
		const rules = read([...FAKE_APP_RULES, [".is-translucent:not(.is-fullscreen)", { "--background-primary": "transparent" }]]);
		expect(paletteFor(rules, ["is-translucent"], "dark").get("--background-primary")).toBe("transparent");
		expect(paletteFor(rules, ["is-translucent", "is-fullscreen"], "dark").get("--background-primary")).toBe("var(--color-base-00)");
	});
});

describe("obsidianBodyRules", () => {
	it("reads the page's app.css and nothing else (a theme or a snippet has no address of its own)", () => {
		const theme = fakeSheet([[".theme-dark", { "--x": "1" }], [".theme-light", { "--x": "2" }]], null);
		const other = fakeSheet([[".theme-dark", { "--y": "1" }], [".theme-light", { "--y": "2" }]], "https://example.test/not-app.css");
		installStyleSheets(document, theme, other, fakeSheet(FAKE_APP_RULES, "http://localhost/app.css?v=3"));
		expect(paletteFor(obsidianBodyRules(document)!, [], "dark").get("--color-base-00")).toBe("#121212");
	});

	it("gives nothing, without throwing, when there is no such sheet or it cannot be read", () => {
		installStyleSheets(document);
		expect(obsidianBodyRules(document)).toBeNull();
		const locked = { href: "app://obsidian.md/app.css", get cssRules(): CSSRule[] { throw new Error("SecurityError"); } } as unknown as CSSStyleSheet;
		installStyleSheets(document, locked);
		expect(obsidianBodyRules(document)).toBeNull();
	});

	it("reads once and serves every window from it, until the plugin forgets", () => {
		installStyleSheets(document, fakeSheet());
		const first = obsidianBodyRules(document);
		installStyleSheets(document);
		expect(obsidianBodyRules(document)).toBe(first);
		forgetObsidianBodyRules();
		expect(obsidianBodyRules(document)).toBeNull();
	});
});
