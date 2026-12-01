import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

// A source audit: a card's saved `artCropUrl` is never shown or fetched as it is. The addresses saved before 2026-11-30 are of
// a format Scryfall removes on 2027-01-01 (core/scryfall-images.ts), and the saved data is not rewritten, so a new place that
// reads the field by hand would work until that day and show nothing afterwards. What to write: `artworkUrl(card)`.
// Allowed as they are: writing the field, copying it into another `artCropUrl`, asking whether it is there (`!`, `===`,
// `!==`, an `if`), and handing it to `currentPictureUrl`. The audit reads the syntax tree: a comment never counts.
const root = fileURLToPath(new URL("..", import.meta.url));

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = `${dir}/${name}`;
		if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
		return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [path] : [];
	});
}

const COMPARISONS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken]);

function allowed(node: ts.PropertyAccessExpression): boolean {
	const parent = node.parent;
	if (ts.isBinaryExpression(parent)) {
		if (parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.left === node) return true;
		if (COMPARISONS.has(parent.operatorToken.kind)) return true;
	}
	if (ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken) return true;
	if (ts.isIfStatement(parent) && parent.expression === node) return true;
	// Copied into another `artCropUrl`, possibly with fallbacks: `artCropUrl: c.artCropUrl ?? c.imageUrl ?? ""`.
	let value: ts.Node = node;
	while (ts.isBinaryExpression(value.parent) && value.parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) value = value.parent;
	if (ts.isPropertyAssignment(value.parent) && value.parent.name.getText() === "artCropUrl") return true;
	for (let up: ts.Node = node; up.parent; up = up.parent) {
		if (ts.isCallExpression(up.parent) && up.parent.expression.getText() === "currentPictureUrl") return true;
	}
	return false;
}

/** Every place that takes a saved artwork address to use it, as "file:line". */
export function rawArtworkSites(files: Record<string, string>): string[] {
	const found: string[] = [];
	for (const [file, text] of Object.entries(files)) {
		const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.ES2020, true);
		const report = (node: ts.Node) => {
			const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
			found.push(`${file.startsWith(root) ? file.slice(root.length) : file}:${line}`);
		};
		const visit = (node: ts.Node) => {
			if (ts.isPropertyAccessExpression(node) && node.name.text === "artCropUrl" && !allowed(node)) report(node);
			// `const { artCropUrl } = card` takes it just as well.
			if (ts.isBindingElement(node) && (node.propertyName ?? node.name).getText(sourceFile) === "artCropUrl") report(node);
			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}
	return found;
}

describe("saved artwork addresses", () => {
	it("no source file shows or fetches a card's `artCropUrl` without artworkUrl()", () => {
		const files = Object.fromEntries(sources(root).map((f) => [f, readFileSync(f, "utf8")]));
		expect(Object.keys(files).length).toBeGreaterThan(50);
		expect(rawArtworkSites(files)).toEqual([]);
	});

	it("the audit itself can fail: each way of using the address is found, and the allowed ones are not", () => {
		const bad: Record<string, string> = {
			"a.ts": "bg.update(el, this.card.artCropUrl);",
			"b.ts": "\nimg.createEl('img', { attr: { src: art ? this.card.artCropUrl : other } });",
			"c.ts": "const cover = c.artCropUrl || c.imageUrl;",
			"d.ts": "el.style.backgroundImage = `url(\"${card.artCropUrl}\")`;",
			"e.ts": "return chosen.artCropUrl;",
			"f.ts": "const { artCropUrl } = card;",
			"g.ts": "const x = { coverImage: card.artCropUrl };",
		};
		expect(rawArtworkSites(bad)).toEqual(["a.ts:1", "b.ts:2", "c.ts:1", "d.ts:1", "e.ts:1", "f.ts:1", "g.ts:1"]);
		const fine: Record<string, string> = {
			"a.ts": "card.artCropUrl = getArtCropUrl(scry);\n// url(card.artCropUrl)",
			"b.ts": "const copy = { artCropUrl: c.artCropUrl };\nconst filled = { artCropUrl: c.artCropUrl ?? c.imageUrl ?? '' };",
			"c.ts": "if (this.card.artCropUrl) draw();\nconst m = !c.artCropUrl || c.artCropUrl === c.imageUrl || c.artCropUrl !== '';",
			"d.ts": "return currentPictureUrl(card.artCropUrl ?? '');\nconst a = artworkUrl(card) || card.imageUrl;",
		};
		expect(rawArtworkSites(fine)).toEqual([]);
	});
});
