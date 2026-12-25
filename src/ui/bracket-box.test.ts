// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

// card-detail-fx.ts imports Obsidian's Platform/setIcon at load.
vi.mock("obsidian", () => ({ Platform: { isMobile: false }, setIcon: () => {} }));

import type { BracketFloor, BracketReport, DeclaredBracket } from "../core/bracket";
import { renderBracketSection } from "./bracket-box";

// Obsidian's DOM helpers are not in jsdom: the ones the block uses.
beforeEach(() => {
	const proto = Element.prototype as unknown as Record<string, unknown>;
	const make = (tag: string) =>
		function (this: Element, o?: { cls?: string; text?: string; href?: string }) {
			const el = this.ownerDocument.createElement(tag);
			if (o?.cls) el.className = o.cls;
			if (o?.text) el.textContent = o.text;
			this.appendChild(el);
			return el;
		};
	proto.createDiv = make("div");
	proto.createSpan = make("span");
	proto.createEl = function (this: Element, tag: string, o?: { cls?: string; text?: string }) {
		return make(tag).call(this, o);
	};
	proto.empty = function (this: Element) {
		this.replaceChildren();
	};
	proto.addClass = function (this: Element, c: string) {
		this.classList.add(c);
	};
	proto.removeClass = function (this: Element, c: string) {
		this.classList.remove(c);
	};
});

const report = (floor: BracketFloor): BracketReport => ({
	floor,
	gameChangers: [],
	fastMana: [],
	massLandDenial: [],
	extraTurns: [],
	replayers: [],
	combos: [],
	combosChecked: false,
});

// The block is drawn under a host that stays in the document: the fill checks it is still connected.
async function draw(answer: BracketReport | null, declared?: DeclaredBracket | null) {
	const host = document.createElement("div");
	document.body.appendChild(host);
	renderBracketSection(host, () => Promise.resolve(answer), declared);
	await new Promise((resolve) => setTimeout(resolve, 0));
	return host;
}
const text = (el: Element, cls: string) => el.querySelector(`.${cls}`)?.textContent ?? null;

describe("renderBracketSection — the bracket the owner chose", () => {
	it("is shown first, with its name, and the cards' own are told apart", async () => {
		const host = await draw(report(2), 3);
		const children = Array.from(host.children).map((c) => c.className);
		expect(children[0]).toBe("mtg-deck-stats-title");
		expect(children[1]).toContain("mtg-bracket-declared");
		expect(text(host.querySelector(".mtg-bracket-declared")!, "mtg-bracket-floor")).toBe("3");
		expect(text(host.querySelector(".mtg-bracket-declared")!, "mtg-bracket-name")).toBe("Clash");
		expect(text(host, "mtg-bracket-cards-title")).toBe("What the cards show");
	});

	it("says so when the cards reach more than it, and keeps what was chosen", async () => {
		const host = await draw(report(4), 2);
		expect(text(host, "mtg-bracket-warning")).toBe("The cards reach 4 or higher, more than the 2 you chose.");
		expect(text(host.querySelector(".mtg-bracket-declared")!, "mtg-bracket-floor")).toBe("2");
		const five = await draw(report(5), 3);
		expect(text(five, "mtg-bracket-warning")).toBe("The cards reach 5, more than the 3 you chose.");
	});

	it.each([
		[report(3), 3],
		[report(3), 5],
		[report(2), 2],
		[report(2), 1],
	] as const)("says nothing when the cards (%j) do not reach more than %s", async (answer, declared) => {
		expect(text(await draw(answer, declared), "mtg-bracket-warning")).toBeNull();
	});

	it("is shown even when the cards could not be read", async () => {
		const host = await draw(null, 4);
		expect(text(host.querySelector(".mtg-bracket-declared")!, "mtg-bracket-floor")).toBe("4");
		expect(host.textContent).toContain("Couldn't be checked");
	});
});

describe("renderBracketSection — cEDH", () => {
	it("is named in bracket 5, the one the old cEDH bracket was merged into, whether chosen or read from the cards", async () => {
		const chosen = await draw(report(2), 5);
		expect(text(chosen.querySelector(".mtg-bracket-declared")!, "mtg-bracket-name")).toBe("Unlimited · includes cEDH");
		const read = await draw(report(5), null);
		expect(text(read, "mtg-bracket-name")).toBe("Unlimited · includes cEDH");
	});

	it("is named nowhere else", async () => {
		for (const n of [1, 2, 3, 4] as const) {
			expect((await draw(report(n === 1 ? 2 : (n as BracketFloor)), n)).textContent).not.toContain("cEDH");
		}
	});
});

describe("renderBracketSection — the intent to take extra turns", () => {
	const WAYS = ["Archaeomancer", "Mizzix's Mastery", "Past in Flames"];
	const withWays = (ways: string[], extra: Partial<BracketReport> = {}): BracketReport => ({
		...report(3),
		extraTurns: ["Time Warp"],
		replayers: ways,
		...extra,
	});
	const row = (host: Element) => Array.from(host.querySelectorAll(".mtg-bracket-row")).find((r) => r.textContent?.includes("Ways to copy or replay spells"));

	it("names the ways to replay spells and says it is bracket 4 if chaining is the plan, beside the extra turn card", async () => {
		const host = await draw(withWays(WAYS));
		const found = row(host);
		expect(found?.querySelector(".mtg-bracket-label")?.textContent).toBe("Ways to copy or replay spells (3)");
		expect(found?.textContent).toContain("Archaeomancer · Mizzix's Mastery · Past in Flames");
		expect(found?.textContent).toContain("if that is the plan, it is bracket 4");
		// The extra turn card keeps its own row, and the note about one being fine below 4.
		expect(host.textContent).toContain("One is fine below bracket 4.");
		// The minimum shown is still the cards'.
		expect(text(host, "mtg-bracket-floor")).toBe("3 or higher");
	});
	it("is not drawn without enough of them, with no extra turn card, or once the cards make it 4", async () => {
		expect(row(await draw(withWays(WAYS.slice(0, 2))))).toBeUndefined();
		expect(row(await draw(withWays(WAYS, { extraTurns: [] })))).toBeUndefined();
		expect(row(await draw(withWays(WAYS, { floor: 4 })))).toBeUndefined();
		expect(row(await draw(withWays(WAYS, { extraTurns: ["Time Warp", "Time Walk"] })))).toBeUndefined();
	});
	it("names the first six of a long list and counts the others", async () => {
		const many = Array.from({ length: 9 }, (_, i) => `Spell ${i + 1}`);
		const found = row(await draw(withWays(many)));
		expect(found?.querySelector(".mtg-bracket-label")?.textContent).toBe("Ways to copy or replay spells (9)");
		expect(found?.textContent).toContain("Spell 6 · + 3 more");
		expect(found?.textContent).not.toContain("Spell 7");
	});
	it("names the list in the notice of lists not renewed for a long time", async () => {
		const host = await draw({ ...report(2), outdated: [{ list: "replay", since: Date.UTC(2026, 10, 1) }] });
		expect(host.textContent).toContain("Card lists not renewed since");
		expect(host.textContent).toContain("ways to replay spells");
	});
});

describe("renderBracketSection — Automatic", () => {
	it("shows only what the cards show: no chosen bracket, no heading above it", async () => {
		const host = await draw(report(3), null);
		expect(host.querySelector(".mtg-bracket-declared")).toBeNull();
		expect(host.querySelector(".mtg-bracket-cards-title")).toBeNull();
		expect(host.querySelector(".mtg-bracket-warning")).toBeNull();
		expect(text(host, "mtg-bracket-floor")).toBe("3 or higher");
	});

	it("is what a call without the argument draws", async () => {
		const host = await draw(report(4));
		expect(host.querySelector(".mtg-bracket-declared")).toBeNull();
		expect(text(host, "mtg-bracket-floor")).toBe("4 or higher");
	});
});
