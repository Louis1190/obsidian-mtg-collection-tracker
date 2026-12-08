// NOT a test: a stand-in for Obsidian's stylesheet, for the tests of the colour scheme. It has the SHAPE the plugin's reader looks for
// (ui/obsidian-palette.ts): a mapping on `body`, a grey ramp under each scheme class and a phone rule. The values are made up.
export type FakeRule = [selector: string, declarations: Record<string, string>];

export const FAKE_APP_RULES: FakeRule[] = [
	["body", { "--background-primary": "var(--color-base-00)", "--text-normal": "var(--color-base-100)", "--font-text-size": "16px", color: "var(--text-normal)", "caret-color": "var(--text-normal)", margin: "0" }],
	[".theme-light", { "color-scheme": "light", "--color-base-00": "#fefefe", "--color-base-100": "#101010" }],
	[".theme-dark", { "color-scheme": "dark", "--color-base-00": "#121212", "--color-base-100": "#ededed" }],
	[".is-mobile.theme-dark", { "--color-base-00": "#010101" }],
];

export function fakeRules(rules: FakeRule[]): CSSRule[] {
	return rules.map(([selectorText, declarations]) => {
		const names = Object.keys(declarations);
		const style = Object.assign({ length: names.length, getPropertyValue: (name: string) => declarations[name] ?? "" }, names);
		return { selectorText, style } as unknown as CSSRule;
	});
}

export function fakeSheet(rules: FakeRule[] = FAKE_APP_RULES, href: string | null = "app://obsidian.md/app.css"): CSSStyleSheet {
	return { href, cssRules: fakeRules(rules) } as unknown as CSSStyleSheet;
}

export function installStyleSheets(doc: Document, ...sheets: CSSStyleSheet[]): void {
	Object.defineProperty(doc, "styleSheets", { configurable: true, get: () => sheets });
}

export function installFakeAppCss(doc: Document = document): void {
	installStyleSheets(doc, fakeSheet());
}
