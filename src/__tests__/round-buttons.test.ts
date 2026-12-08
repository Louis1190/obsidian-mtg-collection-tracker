import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../../styles.css", import.meta.url)), "utf8");

function stripComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, "");
}

// The declarations of every rule whose selector is exactly `selector` (whitespace folded), the last value of each property winning, as the
// cascade does inside one selector. Declarations hold no braces, so one pass over innermost blocks is enough, at-rule blocks included.
export function declarationsOf(text: string, selector: string): Map<string, string> {
	const wanted = selector.replace(/\s+/g, " ").trim();
	const found = new Map<string, string>();
	for (const m of stripComments(text).matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
		if (m[1]!.replace(/\s+/g, " ").trim() !== wanted) continue;
		for (const d of m[2]!.matchAll(/(--?[\w-]+)\s*:\s*([^;]+)/g)) found.set(d[1]!, d[2]!.trim());
	}
	return found;
}

const ROOT = ".mtg-scheme-root";
const CARD_WINDOWS = ".mtg-card-detail-modal, .mtg-grading-modal";

describe("the round buttons in styles.css", () => {
	it("every scheme root declares the half-circle radius and the round corner shape", () => {
		expect(css.length).toBeGreaterThan(100_000);
		const root = declarationsOf(css, ROOT);
		expect(root.get("--button-radius")).toBe("999px");
		expect(root.get("--button-corner-shape")).toBe("round");
	});

	it("the card detail windows and the grading window give Obsidian's own values back (their buttons keep the old shape)", () => {
		const windows = declarationsOf(css, CARD_WINDOWS);
		expect(windows.get("--button-radius")).toBe("var(--input-radius)");
		expect(windows.get("--button-corner-shape")).toBe("var(--corner-shape)");
	});

	it("the audit itself can fail: a missing, renamed or changed declaration is found, and a comment does not count", () => {
		const good = `${ROOT} { --button-radius: 999px; --button-corner-shape: round; }`;
		expect(declarationsOf(good, ROOT).get("--button-radius")).toBe("999px");
		// No rule at all, another selector, a changed value and a declaration only in a comment each leave the answer wrong.
		expect(declarationsOf("", ROOT).get("--button-radius")).toBeUndefined();
		expect(declarationsOf(".mtg-scheme-roots { --button-radius: 999px; }", ROOT).get("--button-radius")).toBeUndefined();
		expect(declarationsOf(`${ROOT} { --button-radius: 8px; }`, ROOT).get("--button-radius")).not.toBe("999px");
		expect(declarationsOf(`/* ${ROOT} { --button-radius: 999px; } */`, ROOT).get("--button-radius")).toBeUndefined();
		// The selector list of the card windows is matched whatever its line breaks, and inside an at-rule too; a later value wins.
		const windows = `@media (min-width: 1px) {\n.mtg-card-detail-modal,\n.mtg-grading-modal { --button-radius: 1px; --button-radius: var(--input-radius); }\n}`;
		expect(declarationsOf(windows, CARD_WINDOWS).get("--button-radius")).toBe("var(--input-radius)");
		expect(declarationsOf(".mtg-card-detail-modal { --button-radius: var(--input-radius); }", CARD_WINDOWS).size).toBe(0);
	});
});
