// The colour scheme of the plugin's own views and windows: "Same as Obsidian" (what the plugin always did), or Light / Dark forced
// whatever Obsidian is set to. Per device (`colorScheme` is in DEVICE_LOCAL_KEYS); docs/history/color-scheme.md is the story.
//
// HOW IT WORKS. Every element the plugin owns at the top of its own DOM is a "scheme root": the view's container, each window's
// `containerEl`, the picker menu, the card-name preview (the last two are attached to <body>, outside the view). A root carries:
//   - `mtg-scheme-root`   a marker, so a refresh finds every root in every window without keeping a list (a list would pin closed windows);
//   - `mtg-scheme-light` or `mtg-scheme-dark`   the scheme THAT ELEMENT is drawn in: forced, or Obsidian's own read from <body>. styles.css
//                         keys its few scheme-dependent rules on these, never on Obsidian's `.theme-dark`/`.theme-light` (which describe the
//                         page, not the element: `src/__tests__/color-scheme-palette.test.ts` pins that);
//   - `mtg-palette-own`   only when a scheme is forced OR a colour theme is chosen: Obsidian's colours for that scheme, read from its running
//                         stylesheet (ui/obsidian-palette.ts), are then declared on the element itself, as inline custom properties;
//   - `mtg-theme-<id>`    only when a colour theme is chosen: the theme's own colours (a hand-written block of styles.css, one rule per scheme),
//                         declared on the same element. A theme replaces the grey ramp, so Obsidian's ramp is not declared inline then;
//   - `--mtg-accent`      the accent colour chosen in the settings, ONLY with the Default theme (a named theme brings its own accent: both together
//                         drew two accents in one view). It used to be set on the view only: the windows never had it.
// With "Same as Obsidian" and no theme nothing is declared and every colour still comes from Obsidian's own variables, so that is the old behaviour.
// A theme comes in a dark and a light variant: the scheme (forced, or Obsidian's own) decides which one is drawn.
// If Obsidian's stylesheet cannot be read, there is nothing to force or to build a theme on: everything is drawn as "Same as Obsidian".
//
// The settings are read through a getter the plugin registers, not copied, so a restored backup or a merged accent is seen at the next
// window or refresh (`this.settings` is replaced by `restoreBackup`).

import type { ColorSchemeSetting, ColorThemeSetting } from "../core/data-model";
import { forgetObsidianBodyRules, obsidianBodyRules, paletteFor, type Scheme } from "./obsidian-palette";

export type { ColorSchemeSetting, ColorThemeSetting, Scheme };

export const COLOR_SCHEME_LABELS: Record<ColorSchemeSetting, string> = {
	auto: "Same as Obsidian",
	light: "Light",
	dark: "Dark",
};

// The themes, in the order the setting lists them. A new theme = a new entry here, a new `ColorThemeSetting` value, and its two rules in styles.css
// (`.mtg-theme-<id>`, dark and light): `__tests__/color-scheme-palette.test.ts` checks that each one has both and that their colours stay readable.
export const COLOR_THEME_LABELS: Record<ColorThemeSetting, string> = {
	default: "Default",
	grimoire: "Grimoire",
	midnight: "Midnight",
	emerald: "Emerald",
	crimson: "Crimson",
	graphite: "Graphite",
	amethyst: "Amethyst",
};

const THEME_CLASS_PREFIX = "mtg-theme-";
const THEME_IDS = (Object.keys(COLOR_THEME_LABELS) as ColorThemeSetting[]).filter((id) => id !== "default");

// What a stored value means: anything unknown (an older or newer version's) is the default, never an error.
export function normalizeColorScheme(value: unknown): ColorSchemeSetting {
	return value === "light" || value === "dark" ? value : "auto";
}

export function normalizeColorTheme(value: unknown): ColorThemeSetting {
	return typeof value === "string" && (THEME_IDS as string[]).includes(value) ? (value as ColorThemeSetting) : "default";
}

interface AppearanceSettings {
	colorScheme?: unknown;
	colorTheme?: unknown;
	accentColor?: unknown;
}

const ROOT_CLASS = "mtg-scheme-root";
const PALETTE_CLASS = "mtg-palette-own";
// The names of Obsidian's grey ramp, which a theme of ours replaces.
const RAMP_PREFIX = "--color-base-";
const ACCENT_PROPERTY = "--mtg-accent";
// The text drawn ON the accent. styles.css reads it as `var(--mtg-on-accent, var(--text-on-accent))`.
const ON_ACCENT_PROPERTY = "--mtg-on-accent";

// "Accent color" is a free picker, and Obsidian's own text colour only follows the accent of Obsidian's settings: a light colour of ours kept
// white text on it. White stays while it reads 3:1 on the colour, black otherwise. Null for anything but the picker's `#rrggbb`.
export function textOnAccent(accent: string): "white" | "black" | null {
	const hex = /^#([0-9a-f]{6})$/i.exec(accent)?.[1];
	if (!hex) return null;
	const [r, g, b] = [0, 2, 4].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return 1.05 / (luminance + 0.05) >= 3 ? "white" : "black";
}

let readSettings: (() => AppearanceSettings) | null = null;

// Called by the plugin at load (`() => this.settings`) and with null at unload.
export function setAppearanceSource(read: (() => AppearanceSettings) | null): void {
	readSettings = read;
	if (!read) forgetObsidianBodyRules();
}

function current(): { mode: ColorSchemeSetting; theme: ColorThemeSetting; accent: string } {
	const s = readSettings?.() ?? {};
	const theme = normalizeColorTheme(s.colorTheme);
	// The stored accent is kept while a theme is chosen (it is back when the person returns to Default), it just is not drawn.
	return { mode: normalizeColorScheme(s.colorScheme), theme, accent: theme === "default" && typeof s.accentColor === "string" ? s.accentColor : "" };
}

export function colorSchemeSetting(): ColorSchemeSetting {
	return current().mode;
}

export function colorThemeSetting(): ColorThemeSetting {
	return current().theme;
}

// Whether the "Accent color" setting does anything right now: only with the Default theme. The settings tab shows the row on this (and the
// search finds it on this), so a person never changes a colour that is not drawn.
export function accentColorApplies(): boolean {
	return current().theme === "default";
}

// The scheme `el` is drawn in. Obsidian's own comes from the <body> of the element's window (a popout window has its own).
export function effectiveScheme(el: Element): Scheme {
	const { mode } = current();
	if (mode !== "auto" && obsidianBodyRules(el.ownerDocument)) return mode;
	return el.ownerDocument.body.classList.contains("theme-dark") ? "dark" : "light";
}

// What each root was given of Obsidian's colours, to take it back. Weak: a closed window must not be kept alive by it.
const declared = new WeakMap<HTMLElement, string[]>();

function declare(el: HTMLElement, colors: Map<string, string>): void {
	for (const name of declared.get(el) ?? []) if (!colors.has(name)) el.style.removeProperty(name);
	// An empty value would REMOVE the property: a space keeps it declared and empty, as in the stylesheet.
	for (const [name, value] of colors) el.style.setProperty(name, value || " ");
	declared.set(el, Array.from(colors.keys()));
}

// Makes `el` a scheme root and gives it the classes, the colours and the accent of the moment. Safe to call again on the same element.
export function applyAppearance(el: HTMLElement): void {
	const { mode, theme, accent } = current();
	const scheme = effectiveScheme(el);
	// A theme redeclares the base colours, which only works next to Obsidian's mapping on the same element: so it needs the palette even when
	// the scheme itself is Obsidian's.
	const rules = mode !== "auto" || theme !== "default" ? obsidianBodyRules(el.ownerDocument) : null;
	el.classList.add(ROOT_CLASS);
	el.classList.toggle("mtg-scheme-dark", scheme === "dark");
	el.classList.toggle("mtg-scheme-light", scheme === "light");
	el.classList.toggle(PALETTE_CLASS, rules !== null);
	for (const id of THEME_IDS) el.classList.toggle(THEME_CLASS_PREFIX + id, rules !== null && id === theme);
	const colors = rules ? paletteFor(rules, el.ownerDocument.body.classList, scheme) : new Map<string, string>();
	if (theme !== "default") for (const name of Array.from(colors.keys())) if (name.startsWith(RAMP_PREFIX)) colors.delete(name);
	declare(el, colors);
	if (accent) el.style.setProperty(ACCENT_PROPERTY, accent);
	else el.style.removeProperty(ACCENT_PROPERTY);
	const onAccent = textOnAccent(accent);
	if (onAccent) el.style.setProperty(ON_ACCENT_PROPERTY, onAccent);
	else el.style.removeProperty(ON_ACCENT_PROPERTY);
}

// Redraws every root of the given windows: the setting or the accent changed, or Obsidian switched its own scheme ("css-change").
export function refreshAppearanceRoots(docs: Iterable<Document>): void {
	for (const doc of new Set(docs)) {
		doc.querySelectorAll<HTMLElement>(`.${ROOT_CLASS}`).forEach((el) => applyAppearance(el));
	}
}
