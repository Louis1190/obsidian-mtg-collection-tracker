import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ answer: (() => ({ status: 200, headers: {}, text: "" })) as () => unknown, calls: [] as Record<string, unknown>[] }));
vi.mock("obsidian", () => ({
	requestUrl: async (params: Record<string, unknown>) => {
		net.calls.push(params);
		return net.answer();
	},
}));

import { fetchSpellbookCombos, parseSpellbookCombos, SPELLBOOK_TIMEOUT_MS } from "./commander-spellbook";

const deck = { commanders: [{ name: "Atraxa", count: 1 }], main: [{ name: "Sol Ring", count: 1 }, { name: "Forest", count: 20 }] };
// The shape of a real answer (estimate-bracket, 2026-12-14), cut to what is read.
const body = JSON.stringify({
	bracketTag: "R",
	cards: [],
	combos: [
		{
			combo: {
				uses: [{ card: { name: "Demonic Consultation" } }, { card: { name: "Thassa's Oracle" } }],
				produces: [{ feature: { name: "Exile your library" } }, { feature: { name: "Win the game" } }],
			},
			relevant: true, borderlineRelevant: true, arguablyTwoCard: true, definitelyTwoCard: true, speed: 5,
			massLandDenial: false, extraTurn: false, lock: false, skipTurns: false, controlAllOpponents: false, controlSomeOpponents: false,
		},
	],
});

beforeEach(() => {
	net.calls = [];
	net.answer = () => ({ status: 200, headers: {}, text: body });
});
afterEach(() => vi.useRealTimers());

describe("parseSpellbookCombos", () => {
	it("reads cards, results, flags and speed", () => {
		const combos = parseSpellbookCombos(body)!;
		expect(combos).toHaveLength(1);
		expect(combos[0]).toMatchObject({
			cards: ["Demonic Consultation", "Thassa's Oracle"],
			results: ["Exile your library", "Win the game"],
			definitelyTwoCard: true, lock: false, speed: 5,
		});
	});
	it("is null for anything that is not an answer", () => {
		for (const text of ["", "<html>", "[]", "{}", '{"combos":{}}']) expect(parseSpellbookCombos(text)).toBeNull();
	});
	// Read as "no", a renamed field would drop every combo while the window says they were checked.
	it("is null when a combo is not what is read here", () => {
		for (const [from, to] of [
			['"definitelyTwoCard"', '"definitely_two_card"'],
			['"lock"', '"locks"'],
			['"speed":5', '"speed":"fast"'],
			['"card":', '"piece":'],
		]) {
			expect(body).toContain(from);
			expect(parseSpellbookCombos(body.split(from).join(to))).toBeNull();
		}
		expect(parseSpellbookCombos('{"combos":[null]}')).toBeNull();
		expect(parseSpellbookCombos('{"combos":[]}')).toEqual([]);
	});
});

describe("fetchSpellbookCombos", () => {
	it("sends the names and counts, commanders apart, with a named User-Agent", async () => {
		const got = await fetchSpellbookCombos(deck);
		expect(got).toMatchObject({ combos: [{ speed: 5 }] });
		const sent = net.calls[0] as { url: string; method: string; body: string; headers: Record<string, string> };
		expect(sent.url).toBe("https://backend.commanderspellbook.com/estimate-bracket");
		expect(sent.method).toBe("POST");
		expect(sent.headers["User-Agent"]).toContain("ObsidianMTGCollectionTracker");
		expect(JSON.parse(sent.body)).toEqual({
			commanders: [{ card: "Atraxa", quantity: 1 }],
			main: [{ card: "Sol Ring", quantity: 1 }, { card: "Forest", quantity: 20 }],
		});
	});
	it("says the commander is unknown when none is designated", async () => {
		await fetchSpellbookCombos({ commanders: [], main: deck.main });
		expect((net.calls[0] as { url: string }).url).toBe("https://backend.commanderspellbook.com/estimate-bracket?unknown_commanders=true");
	});
	it("answers how long to wait on a 429, from their header when there is one", async () => {
		net.answer = () => ({ status: 429, headers: { "retry-after": "30" }, text: "" });
		expect(await fetchSpellbookCombos(deck)).toEqual({ retryAfterMs: 30_000 });
		net.answer = () => ({ status: 429, headers: {}, text: "" });
		expect(await fetchSpellbookCombos(deck)).toEqual({ retryAfterMs: 60_000 });
	});
	it("is null on a refusal, on an unreadable body and without a network", async () => {
		net.answer = () => ({ status: 500, headers: {}, text: body });
		expect(await fetchSpellbookCombos(deck)).toBeNull();
		net.answer = () => ({ status: 200, headers: {}, text: "<html>captive portal</html>" });
		expect(await fetchSpellbookCombos(deck)).toBeNull();
		net.answer = () => { throw new Error("net::ERR_INTERNET_DISCONNECTED"); };
		expect(await fetchSpellbookCombos(deck)).toBeNull();
	});
	it("gives up on a connection that hangs", async () => {
		vi.useFakeTimers();
		net.answer = () => new Promise(() => {});
		const got = fetchSpellbookCombos(deck);
		await vi.advanceTimersByTimeAsync(SPELLBOOK_TIMEOUT_MS);
		expect(await got).toBeNull();
	});
});
