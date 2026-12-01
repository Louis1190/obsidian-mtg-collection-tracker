import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// A source audit, like the HTML-injection and `document` ones: nothing that ships to users (the code and its comments, the texts of the
// interface, the stylesheet, the README) names the collection app whose CSV exports the importers also read. The wording is "another
// collection app" (the maintainer asked for no mention of it anywhere, 2026-11-24). The name is written in two pieces here so that this
// file does not contain it either; a CARD of the same name ("... of Secrets", used by the matching and harness fixtures) stays allowed.
const NAME = "Del" + "ver";
const MENTION = new RegExp(`${NAME}(?! of Secrets)`, "i");

const srcRoot = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = `${dir}/${name}`;
		if (statSync(path).isDirectory()) return sources(path);
		return name.endsWith(".ts") || name.endsWith(".md") ? [path] : [];
	});
}

/** Every line that names the app, as "file:line". */
export function appMentions(files: Record<string, string>): string[] {
	const found: string[] = [];
	for (const [file, text] of Object.entries(files)) {
		text.split("\n").forEach((line, i) => {
			if (MENTION.test(line)) found.push(`${file.startsWith(repoRoot) ? file.slice(repoRoot.length) : file}:${i + 1}`);
		});
	}
	return found;
}

describe("no mention of another collection app", () => {
	it("the source, the stylesheet and the README never name it", () => {
		const paths = [...sources(srcRoot), ...["styles.css", "README.md"].map((f) => `${repoRoot}${f}`).filter((f) => existsSync(f))];
		const files = Object.fromEntries(paths.map((f) => [f, readFileSync(f, "utf8")]));
		expect(Object.keys(files).length).toBeGreaterThan(100);
		expect(appMentions(files)).toEqual([]);
	});

	it("catches the name in a comment, a UI text and any letter case, but not a card that carries it", () => {
		expect(appMentions({ "a.ts": `// ${NAME} writes words`, "b.ts": `label("the ${NAME.toUpperCase()} column")`, "c.css": `/* ${NAME.toLowerCase()} lens */` })).toEqual(["a.ts:1", "b.ts:1", "c.css:1"]);
		expect(appMentions({ "a.ts": `expect(top("${NAME} of Secrets")).toBe("${NAME} of Secrets // Insectile Aberration")` })).toEqual([]);
		expect(appMentions({ "a.ts": `ok\n\n// ${NAME}'s export` })).toEqual(["a.ts:3"]);
	});
});
