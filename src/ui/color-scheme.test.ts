// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { accentColorApplies, applyAppearance, COLOR_THEME_LABELS, colorSchemeSetting, colorThemeSetting, effectiveScheme, normalizeColorScheme, normalizeColorTheme, refreshAppearanceRoots, setAppearanceSource, textOnAccent } from "./color-scheme";
import { applyModalOpenAnimation } from "./modal-animation";
import { fakeSheet, installFakeAppCss, installStyleSheets } from "../__tests__/fake-app-css";

const div = (doc: Document = document) => doc.body.appendChild(doc.createElement("div"));
const classes = (el: Element) => Array.from(el.classList).sort();

beforeEach(() => {
	document.body.className = "";
	document.body.innerHTML = "";
	installFakeAppCss();
	setAppearanceSource(null);
});

afterEach(() => setAppearanceSource(null));

describe("normalizeColorScheme", () => {
	it("keeps the two forced values and turns anything else into 'Same as Obsidian'", () => {
		expect(normalizeColorScheme("light")).toBe("light");
		expect(normalizeColorScheme("dark")).toBe("dark");
		for (const other of ["auto", "", "Dark", "sepia", undefined, null, 42, {}]) expect(normalizeColorScheme(other)).toBe("auto");
	});

	it("reads the setting through the registered getter, 'auto' without one", () => {
		expect(colorSchemeSetting()).toBe("auto");
		setAppearanceSource(() => ({ colorScheme: "dark" }));
		expect(colorSchemeSetting()).toBe("dark");
		setAppearanceSource(() => ({ colorScheme: "from a newer version" }));
		expect(colorSchemeSetting()).toBe("auto");
	});
});

describe("applyAppearance, 'Same as Obsidian'", () => {
	it("draws in Obsidian's own scheme and declares no palette (every colour is still Obsidian's)", () => {
		setAppearanceSource(() => ({ colorScheme: "auto", accentColor: "" }));
		const dark = div();
		document.body.classList.add("theme-dark");
		applyAppearance(dark);
		expect(classes(dark)).toEqual(["mtg-scheme-dark", "mtg-scheme-root"]);

		document.body.className = "theme-light";
		applyAppearance(dark);
		expect(classes(dark)).toEqual(["mtg-scheme-light", "mtg-scheme-root"]);
	});

	it("is the default when nothing registered a source", () => {
		const el = div();
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-scheme-light", "mtg-scheme-root"]);
	});

	it("reads the <body> of the element's OWN window (a popout window has its own theme classes)", () => {
		const popout = document.implementation.createHTMLDocument("popout");
		popout.body.classList.add("theme-dark");
		document.body.classList.add("theme-light");
		expect(effectiveScheme(div(popout))).toBe("dark");
		expect(effectiveScheme(div(document))).toBe("light");
	});
});

describe("applyAppearance, a forced scheme", () => {
	it.each([
		["light", "theme-dark"],
		["dark", "theme-light"],
	] as const)("%s wins over what Obsidian shows (%s) and turns the plugin's palette on", (forced, bodyClass) => {
		setAppearanceSource(() => ({ colorScheme: forced }));
		document.body.className = bodyClass;
		const el = div();
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-palette-own", `mtg-scheme-${forced}`, "mtg-scheme-root"]);
	});

	it("switches back and forth without leaving a class of the other scheme behind", () => {
		let colorScheme = "dark";
		setAppearanceSource(() => ({ colorScheme }));
		document.body.className = "theme-light";
		const el = div();
		applyAppearance(el);
		colorScheme = "light";
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-palette-own", "mtg-scheme-light", "mtg-scheme-root"]);
		colorScheme = "auto";
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-scheme-light", "mtg-scheme-root"]);
	});
});

describe("normalizeColorTheme", () => {
	it("keeps the themes that exist and turns anything else into 'Default' (an older or newer version's value is never an error)", () => {
		for (const theme of ["grimoire", "midnight", "emerald", "crimson", "graphite", "amethyst"]) expect(normalizeColorTheme(theme)).toBe(theme);
		for (const other of ["default", "", "Grimoire", "sepia", "__proto__", "toString", "constructor", undefined, null, 42, {}]) expect(normalizeColorTheme(other)).toBe("default");
	});

	it("every theme but the default has a label, and the setting is read through the registered getter", () => {
		expect(COLOR_THEME_LABELS.default).toBe("Default");
		expect(COLOR_THEME_LABELS.grimoire).toBe("Grimoire");
		expect(COLOR_THEME_LABELS.midnight).toBe("Midnight");
		expect(COLOR_THEME_LABELS.emerald).toBe("Emerald");
		expect(COLOR_THEME_LABELS.crimson).toBe("Crimson");
		expect(COLOR_THEME_LABELS.graphite).toBe("Graphite");
		expect(COLOR_THEME_LABELS.amethyst).toBe("Amethyst");
		expect(colorThemeSetting()).toBe("default");
		setAppearanceSource(() => ({ colorTheme: "grimoire" }));
		expect(colorThemeSetting()).toBe("grimoire");
	});
});

describe("applyAppearance, a colour theme", () => {
	it("with Obsidian's own scheme it still declares the palette (a theme redeclares the base colours next to the palette's mapping) and follows Obsidian's dark/light", () => {
		setAppearanceSource(() => ({ colorScheme: "auto", colorTheme: "grimoire" }));
		document.body.className = "theme-dark";
		const el = div();
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-palette-own", "mtg-scheme-dark", "mtg-scheme-root", "mtg-theme-grimoire"]);
		document.body.className = "theme-light";
		refreshAppearanceRoots([document]);
		expect(classes(el)).toEqual(["mtg-palette-own", "mtg-scheme-light", "mtg-scheme-root", "mtg-theme-grimoire"]);
	});

	it("with a forced scheme the theme is drawn in THAT scheme's variant", () => {
		setAppearanceSource(() => ({ colorScheme: "light", colorTheme: "grimoire" }));
		document.body.className = "theme-dark";
		const el = div();
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-palette-own", "mtg-scheme-light", "mtg-scheme-root", "mtg-theme-grimoire"]);
	});

	it.each(["grimoire", "midnight", "emerald", "crimson", "graphite", "amethyst"])("%s draws its own class and no other theme's, whichever theme the root had before", (theme) => {
		let colorTheme = "grimoire";
		setAppearanceSource(() => ({ colorScheme: "auto", colorTheme }));
		const el = div();
		applyAppearance(el);
		colorTheme = theme;
		applyAppearance(el);
		expect(Array.from(el.classList).filter((c) => c.startsWith("mtg-theme-"))).toEqual([`mtg-theme-${theme}`]);
		expect(el.classList.contains("mtg-palette-own")).toBe(true);
	});

	it("going back to 'Default' leaves no theme class, and no palette when the scheme is Obsidian's", () => {
		let colorTheme = "grimoire";
		setAppearanceSource(() => ({ colorScheme: "auto", colorTheme }));
		const el = div();
		applyAppearance(el);
		colorTheme = "default";
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-scheme-light", "mtg-scheme-root"]);
	});

	it("going back to 'Default' keeps the palette when a scheme is still forced", () => {
		let colorTheme = "grimoire";
		setAppearanceSource(() => ({ colorScheme: "dark", colorTheme }));
		const el = div();
		applyAppearance(el);
		colorTheme = "default";
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-palette-own", "mtg-scheme-dark", "mtg-scheme-root"]);
	});

	it("is redrawn on every root of every window when the setting changes, and an unknown stored value draws no theme", () => {
		const popout = document.implementation.createHTMLDocument("popout");
		const roots = [div(document), div(popout)];
		let colorTheme: unknown = "default";
		setAppearanceSource(() => ({ colorTheme }));
		roots.forEach((r) => applyAppearance(r));
		colorTheme = "grimoire";
		refreshAppearanceRoots([document, popout]);
		expect(roots.map((r) => r.classList.contains("mtg-theme-grimoire"))).toEqual([true, true]);
		colorTheme = "a theme of a newer version";
		refreshAppearanceRoots([document, popout]);
		expect(roots.map((r) => Array.from(r.classList).some((c) => c.startsWith("mtg-theme-")))).toEqual([false, false]);
		expect(roots.map((r) => r.classList.contains("mtg-palette-own"))).toEqual([false, false]);
	});
});

describe("the accent", () => {
	it("is set on the root, replaced when it changes, removed when it is cleared", () => {
		let accentColor = "#e91e63";
		setAppearanceSource(() => ({ accentColor }));
		const el = div();
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent")).toBe("#e91e63");
		accentColor = "#00aa00";
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent")).toBe("#00aa00");
		accentColor = "";
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent")).toBe("");
	});

	it("ignores a stored value that is not a string", () => {
		setAppearanceSource(() => ({ accentColor: 42 }));
		const el = div();
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent")).toBe("");
	});

	// A named theme brings its own accent: the person's accent drew a second one beside it (a violet button next to gold text in Grimoire).
	it.each(["grimoire", "midnight", "emerald", "crimson", "graphite", "amethyst"])("is not drawn with the %s theme, and is back (still stored) with Default", (theme) => {
		let colorTheme = "default";
		setAppearanceSource(() => ({ colorTheme, accentColor: "#e91e63" }));
		const el = div();
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent")).toBe("#e91e63");
		expect(accentColorApplies()).toBe(true);
		colorTheme = theme;
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent"), "removed from the root").toBe("");
		expect(accentColorApplies()).toBe(false);
		colorTheme = "default";
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent"), "back").toBe("#e91e63");
	});

	it("a forced scheme alone changes nothing: the accent still applies with the Default theme", () => {
		setAppearanceSource(() => ({ colorScheme: "light", colorTheme: "default", accentColor: "#e91e63" }));
		const el = div();
		applyAppearance(el);
		expect(el.style.getPropertyValue("--mtg-accent")).toBe("#e91e63");
	});

	it("an unknown stored theme is Default, so the accent applies", () => {
		setAppearanceSource(() => ({ colorTheme: "from-a-newer-version", accentColor: "#e91e63" }));
		expect(accentColorApplies()).toBe(true);
	});
});

// The settings tab cannot be drawn here (it needs Obsidian's own classes): the two lines that make the "Accent color" row follow the theme are read
// from its source, so removing either one is seen.
describe("the settings tab: the Accent color row follows the theme", () => {
	const source = readFileSync("src/setting-tab.ts", "utf8");
	const between = (from: string, to: string) => {
		const a = source.indexOf(from);
		const b = source.indexOf(to, a + from.length);
		expect(a, from).toBeGreaterThan(-1);
		expect(b, to).toBeGreaterThan(a);
		return source.slice(a, b);
	};

	it("the row is offered, and found by the search, only while the accent applies", () => {
		const row = between('name: "Accent color"', "render:");
		expect(row).toContain("visible: accentColorApplies");
		expect(row).toContain("searchable: accentColorApplies");
	});

	it("choosing a theme redraws the rows that depend on it", () => {
		expect(between('name: "Color theme"', 'name: "Accent color"')).toContain("this.refreshVisibility()");
	});
});

describe("refreshAppearanceRoots", () => {
	it("redraws every root of every given window and leaves other elements alone", () => {
		const popout = document.implementation.createHTMLDocument("popout");
		const roots = [div(document), div(popout)];
		const stranger = div(document);
		let colorScheme = "auto";
		setAppearanceSource(() => ({ colorScheme, accentColor: "#112233" }));
		roots.forEach((r) => applyAppearance(r));
		expect(roots.map((r) => r.classList.contains("mtg-palette-own"))).toEqual([false, false]);

		colorScheme = "dark";
		refreshAppearanceRoots([document, popout, document]);
		expect(roots.map(classes)).toEqual([
			["mtg-palette-own", "mtg-scheme-dark", "mtg-scheme-root"],
			["mtg-palette-own", "mtg-scheme-dark", "mtg-scheme-root"],
		]);
		expect(roots.map((r) => r.style.getPropertyValue("--mtg-accent"))).toEqual(["#112233", "#112233"]);
		expect(stranger.className).toBe("");
	});

	it("follows Obsidian when it switches its own scheme (the 'css-change' refresh)", () => {
		setAppearanceSource(() => ({ colorScheme: "auto" }));
		document.body.className = "theme-light";
		const el = div();
		applyAppearance(el);
		document.body.className = "theme-dark";
		refreshAppearanceRoots([document]);
		expect(classes(el)).toEqual(["mtg-scheme-dark", "mtg-scheme-root"]);
	});

	it("does not pin a window that was closed: it keeps no list, a detached root is simply not found", () => {
		setAppearanceSource(() => ({ colorScheme: "dark" }));
		const el = div();
		applyAppearance(el);
		el.remove();
		expect(() => refreshAppearanceRoots([document])).not.toThrow();
		expect(el.classList.contains("mtg-scheme-root")).toBe(true);
	});

	it("reads the settings at the moment of the refresh, not when the source was registered (a restored backup replaces the object)", () => {
		let settings: { colorScheme: string } = { colorScheme: "light" };
		setAppearanceSource(() => settings);
		const el = div();
		applyAppearance(el);
		settings = { colorScheme: "dark" };
		refreshAppearanceRoots([document]);
		expect(classes(el)).toContain("mtg-scheme-dark");
	});
});

describe("Obsidian's colours, declared on the element", () => {
	const color = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);

	it("gives a forced scheme the mapping, the ramp and the text colour, and takes them all back with 'Same as Obsidian'", () => {
		let colorScheme = "dark";
		setAppearanceSource(() => ({ colorScheme }));
		const el = div();
		el.style.setProperty("--kept", "1");
		applyAppearance(el);
		expect(color(el, "--color-base-00")).toBe("#121212");
		expect(color(el, "--background-primary")).toBe("var(--color-base-00)");
		expect(color(el, "color")).toBe("var(--text-normal)");
		expect(color(el, "color-scheme")).toBe("dark");
		expect(color(el, "--font-text-size")).toBe("");

		colorScheme = "light";
		applyAppearance(el);
		expect(color(el, "--color-base-00")).toBe("#fefefe");

		colorScheme = "auto";
		applyAppearance(el);
		expect(el.getAttribute("style")).toBe("--kept: 1;");
	});

	it("declares nothing at all with 'Same as Obsidian' and no theme", () => {
		setAppearanceSource(() => ({ colorScheme: "auto" }));
		const el = div();
		applyAppearance(el);
		expect(el.getAttribute("style") ?? "").toBe("");
	});

	it("leaves the grey ramp to a theme's rule, also when the element had Obsidian's before", () => {
		let colorTheme = "default";
		setAppearanceSource(() => ({ colorScheme: "dark", colorTheme }));
		const el = div();
		applyAppearance(el);
		expect(color(el, "--color-base-100")).toBe("#ededed");
		colorTheme = "grimoire";
		applyAppearance(el);
		expect(color(el, "--color-base-00")).toBe("");
		expect(color(el, "--color-base-100")).toBe("");
		expect(color(el, "--text-normal")).toBe("var(--color-base-100)");
	});

	it("follows the device <body> says it is", () => {
		setAppearanceSource(() => ({ colorScheme: "dark" }));
		document.body.className = "is-mobile";
		const el = div();
		applyAppearance(el);
		expect(color(el, "--color-base-00")).toBe("#010101");
	});

	it("draws everything as 'Same as Obsidian' when its stylesheet cannot be read: no half-forced scheme, no theme", () => {
		installStyleSheets(document, fakeSheet([["body", { color: "red" }]]));
		setAppearanceSource(() => ({ colorScheme: "light", colorTheme: "grimoire" }));
		document.body.className = "theme-dark";
		const el = div();
		applyAppearance(el);
		expect(classes(el)).toEqual(["mtg-scheme-dark", "mtg-scheme-root"]);
		expect(el.getAttribute("style") ?? "").toBe("");
	});
});

describe("every window of the plugin gets it through the shared opening", () => {
	it("applyModalOpenAnimation makes the modal's container a scheme root (a window hangs on <body>, outside the view)", () => {
		const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
		proto.addClass = function (this: HTMLElement, c: string) {
			this.classList.add(c);
		};
		(window as unknown as { requestAnimationFrame: () => number }).requestAnimationFrame = () => 0;
		setAppearanceSource(() => ({ colorScheme: "light", accentColor: "#e91e63" }));
		document.body.className = "theme-dark";
		const containerEl = div();
		const modalEl = containerEl.appendChild(document.createElement("div"));
		applyModalOpenAnimation({ containerEl, modalEl } as never);
		expect(classes(containerEl)).toEqual(expect.arrayContaining(["mtg-palette-own", "mtg-scheme-light", "mtg-scheme-root"]));
		expect(containerEl.style.getPropertyValue("--mtg-accent")).toBe("#e91e63");
	});
});

describe("the text on the accent", () => {
	it.each(["#000000", "#7c3aed", "#7c5cff", "#3b82f6", "#ec4899", "#e91e63"])("stays white on %s", (accent) => {
		expect(textOnAccent(accent)).toBe("white");
	});

	it.each(["#ffffff", "#ffeb3b", "#00e5ff", "#f59e0b", "#22c55e", "#FFEB3B"])("turns black on %s, where white would read under 3:1", (accent) => {
		expect(textOnAccent(accent)).toBe("black");
	});

	it("says nothing about what is not the picker's #rrggbb", () => {
		for (const value of ["", "#fff", "yellow", "rgb(255, 235, 59)", "#ffeb3b; color: red"]) expect(textOnAccent(value), value).toBeNull();
	});

	it("is set next to the accent on the root, and goes with it: cleared, or under a named theme (which brings its own text colour)", () => {
		let settings = { colorTheme: "default", accentColor: "#ffeb3b" };
		setAppearanceSource(() => settings);
		const el = div();
		const text = () => el.style.getPropertyValue("--mtg-on-accent");
		applyAppearance(el);
		expect(text()).toBe("black");
		settings = { colorTheme: "default", accentColor: "#7c3aed" };
		applyAppearance(el);
		expect(text()).toBe("white");
		settings = { colorTheme: "default", accentColor: "" };
		applyAppearance(el);
		expect(text()).toBe("");
		settings = { colorTheme: "grimoire", accentColor: "#ffeb3b" };
		applyAppearance(el);
		expect(text()).toBe("");
	});
});

