import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The two sources are faked at their own door: the lists by name, the combos by what a test decides.
const sources = vi.hoisted(() => ({
	lists: {} as Record<string, string[] | null>,
	listCalls: [] as string[],
	combos: (() => ({ combos: [] })) as () => unknown,
	comboCalls: 0,
}));
vi.mock("../api/scryfall", () => ({
	fetchScryfallCardNames: async (query: string) => {
		sources.listCalls.push(query);
		return sources.lists[query] ?? null;
	},
}));
vi.mock("../api/commander-spellbook", () => ({
	fetchSpellbookCombos: async () => {
		sources.comboCalls++;
		return sources.combos();
	},
}));

import * as bracket from "./bracket";
import type { Deck, DeckCard } from "../core/data-model";

const PATH = "plugins/x/bracket-lists-cache.json";
const COMBOS_PATH = "plugins/x/bracket-combos-cache.json";

function makePlugin(files = new Map<string, string>()) {
	const plugin: any = {
		manifest: { dir: "plugins/x" },
		app: {
			vault: {
				adapter: {
					exists: async (p: string) => files.has(p),
					read: async (p: string) => files.get(p)!,
					write: async (p: string, text: string) => void files.set(p, text),
				},
			},
		},
		bracketLists: null,
		bracketListsInFlight: null,
		bracketListsRetryAt: 0,
		bracketCombos: new Map(),
		bracketCombosLoad: null,
		bracketCombosInFlight: new Map(),
		spellbookPausedUntil: 0,
		spellbookQueue: Promise.resolve(),
		spellbookGapMs: 0,
		shownBrackets: new Map(),
		bracketJobs: new Map(),
		bracketAsked: new Set(),
	};
	plugin.getBracketLists = bracket.getBracketLists;
	plugin.getDeckCombos = bracket.getDeckCombos;
	plugin.getBracketReport = bracket.getBracketReport;
	plugin.peekDeckBracket = bracket.peekDeckBracket;
	plugin.loadDeckBracket = bracket.loadDeckBracket;
	plugin.stopBracketLookups = bracket.stopBracketLookups;
	return { plugin, files };
}

const card = (name: string): DeckCard =>
	({ scryfallId: name, name, typeLine: "Creature", setName: "Test", count: 1, category: undefined }) as DeckCard;
const REPLAY_QUERIES = ["otag:copy-spell", "otag:recursion-instant", "otag:recursion-sorcery"];
const goodLists = () => ({
	"is:gamechanger": ["Rhystic Study"],
	"otag:mass-land-denial": ["Armageddon"],
	"otag:extra-turn": ["Time Warp"],
	"otag:copy-spell": ["Reverberate", "Archaeomancer"],
	"otag:recursion-instant": ["Archaeomancer"],
	"otag:recursion-sorcery": ["Past in Flames"],
});

beforeEach(() => {
	sources.lists = goodLists();
	sources.listCalls = [];
	sources.combos = () => ({ combos: [] });
	sources.comboCalls = 0;
	vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe("the lists of cards", () => {
	it("are asked once, kept in a file, and read back by the next start", async () => {
		const { plugin, files } = makePlugin();
		await plugin.getBracketLists();
		await plugin.getBracketLists();
		expect(sources.listCalls).toHaveLength(6);
		expect(JSON.parse(files.get(PATH)!).lists.gameChangers).toEqual(["Rhystic Study"]);
		const next = makePlugin(files).plugin;
		expect((await next.getBracketLists()).massLandDenial).toEqual(["Armageddon"]);
		expect(sources.listCalls).toHaveLength(6);
	});

	it("are renewed after a day, and the old ones are served when that fails", async () => {
		const { plugin } = makePlugin();
		await plugin.getBracketLists();
		later(bracket.BRACKET_LISTS_TTL_MS + 1);
		sources.lists = {};
		expect((await plugin.getBracketLists()).gameChangers).toEqual(["Rhystic Study"]);
		// The three required lists, and the first search of the fourth, which stops it.
		expect(sources.listCalls).toHaveLength(10);
		// Paused: not asked again at once, then asked again.
		await plugin.getBracketLists();
		expect(sources.listCalls).toHaveLength(10);
		later(bracket.BRACKET_LISTS_PAUSE_MS + 1);
		sources.lists = { ...goodLists(), "is:gamechanger": ["Cyclonic Rift"] };
		expect((await plugin.getBracketLists()).gameChangers).toEqual(["Cyclonic Rift"]);
	});

	it("are renewed one by one: a search that stops answering does not freeze the others, and is said after a month", async () => {
		const { plugin, files } = makePlugin();
		const start = Date.now();
		await plugin.getBracketLists();
		sources.lists = { ...goodLists(), "otag:mass-land-denial": null, "is:gamechanger": ["Cyclonic Rift"] };
		later(bracket.BRACKET_LISTS_TTL_MS + 1);
		const lists = await plugin.getBracketLists();
		expect(lists.gameChangers).toEqual(["Cyclonic Rift"]);
		expect(lists.massLandDenial).toEqual(["Armageddon"]);
		// The next start still knows which day each list is from.
		const next = makePlugin(files).plugin;
		later(bracket.BRACKET_LISTS_OUTDATED_MS);
		const report = await next.getBracketReport([card("Sol Ring")]);
		expect(report.outdated).toEqual([{ list: "massLandDenial", since: start }]);
	});

	it("reads a file written before each list had its own day, and asks only for the list it lacks", async () => {
		const old = { fetchedAt: Date.now(), lists: { gameChangers: ["Mana Drain"], massLandDenial: ["Armageddon"], extraTurns: ["Time Warp"] } };
		const { plugin, files } = makePlugin(new Map([[PATH, JSON.stringify(old)]]));
		const lists = await plugin.getBracketLists();
		expect(lists.gameChangers).toEqual(["Mana Drain"]);
		expect(lists.replay).toEqual(["Reverberate", "Archaeomancer", "Past in Flames"]);
		expect(sources.listCalls).toEqual(REPLAY_QUERIES);
		// Written once: the next start asks for nothing.
		expect(JSON.parse(files.get(PATH)!).lists.replay).toEqual(lists.replay);
		await makePlugin(files).plugin.getBracketLists();
		expect(sources.listCalls).toHaveLength(3);
	});

	it("are all or nothing when there is no copy yet", async () => {
		sources.lists = { ...goodLists(), "otag:extra-turn": null };
		const { plugin, files } = makePlugin();
		expect(await plugin.getBracketLists()).toBeNull();
		expect(files.size).toBe(0);
	});

	it("are fetched again when the file is damaged", async () => {
		const { plugin } = makePlugin(new Map([[PATH, '{"fetchedAt":1,"lists":{"gameChangers":[]}}']]));
		expect((await plugin.getBracketLists()).gameChangers).toEqual(["Rhystic Study"]);
	});
});

describe("the list of ways to replay spells", () => {
	const withoutReplay = () => {
		const lists: Record<string, string[] | null> = goodLists();
		for (const query of REPLAY_QUERIES) lists[query] = null;
		return lists;
	};

	it("joins its three searches, each card once", async () => {
		const { plugin } = makePlugin();
		expect((await plugin.getBracketLists()).replay).toEqual(["Reverberate", "Archaeomancer", "Past in Flames"]);
		expect(sources.listCalls).toEqual(["is:gamechanger", "otag:mass-land-denial", "otag:extra-turn", ...REPLAY_QUERIES]);
	});

	// Scryfall answers an unknown tag inside an "or" with the cards of the others: the searches stay apart, and all must answer.
	it("is all or nothing: one tag that stops answering leaves no part of it", async () => {
		sources.lists = { ...goodLists(), "otag:recursion-instant": null };
		const { plugin } = makePlugin();
		const lists = await plugin.getBracketLists();
		expect(lists.replay).toBeUndefined();
		expect(sources.listCalls.filter((q: string) => REPLAY_QUERIES.includes(q))).toEqual(["otag:copy-spell", "otag:recursion-instant"]);
	});

	it("never holds the three others back: they serve, are kept in the file, and it is asked again after the pause", async () => {
		sources.lists = withoutReplay();
		const { plugin, files } = makePlugin();
		const lists = await plugin.getBracketLists();
		expect(lists.gameChangers).toEqual(["Rhystic Study"]);
		expect(lists.replay).toBeUndefined();
		const written = JSON.parse(files.get(PATH)!);
		expect(written.lists.replay).toBeUndefined();
		expect(written.lists.gameChangers).toEqual(["Rhystic Study"]);
		// Paused, then asked again, and from then on it is there.
		const before = sources.listCalls.length;
		await plugin.getBracketLists();
		expect(sources.listCalls).toHaveLength(before);
		sources.lists = goodLists();
		later(bracket.BRACKET_LISTS_PAUSE_MS + 1);
		expect((await plugin.getBracketLists()).replay).toEqual(["Reverberate", "Archaeomancer", "Past in Flames"]);
		expect(sources.listCalls.slice(before)).toEqual(REPLAY_QUERIES);
	});

	it("keeps the copy it had when it cannot be renewed", async () => {
		const { plugin } = makePlugin();
		await plugin.getBracketLists();
		sources.lists = { ...goodLists(), "otag:copy-spell": null };
		later(bracket.BRACKET_LISTS_TTL_MS + 1);
		const lists = await plugin.getBracketLists();
		expect(lists.replay).toEqual(["Reverberate", "Archaeomancer", "Past in Flames"]);
	});

	it("is said not renewed after a month like the others, but not when it was never read", async () => {
		sources.lists = withoutReplay();
		const never = makePlugin().plugin;
		const start = Date.now();
		await never.getBracketLists();
		later(bracket.BRACKET_LISTS_OUTDATED_MS);
		sources.lists = withoutReplay();
		expect((await never.getBracketReport([card("Sol Ring")])).outdated).toEqual([]);

		sources.lists = goodLists();
		const { plugin } = makePlugin();
		await plugin.getBracketLists();
		later(bracket.BRACKET_LISTS_OUTDATED_MS);
		sources.lists = { ...goodLists(), "otag:copy-spell": null };
		const report = await plugin.getBracketReport([card("Sol Ring")]);
		expect(report.outdated.map((o: any) => o.list)).toEqual(["replay"]);
		expect(report.outdated[0].since).toBeGreaterThanOrEqual(start);
	});

	it("is read into the report: the deck's cards that copy or replay spells", async () => {
		const { plugin } = makePlugin();
		const report = await plugin.getBracketReport([card("Time Warp"), card("Archaeomancer"), card("Past in Flames"), card("Reverberate"), card("Sol Ring")]);
		expect(report.replayers.sort()).toEqual(["Archaeomancer", "Past in Flames", "Reverberate"]);
		expect(report.extraTurns).toEqual(["Time Warp"]);
		expect(report.floor).toBe(2);
	});
});

describe("getBracketReport", () => {
	it("asks for the combos of a deck once while it does not change", async () => {
		const { plugin } = makePlugin();
		expect((await plugin.getBracketReport([card("Rhystic Study")])).floor).toBe(3);
		await plugin.getBracketReport([card("Rhystic Study")]);
		expect(sources.comboCalls).toBe(1);
		await plugin.getBracketReport([card("Rhystic Study"), card("Sol Ring")]);
		expect(sources.comboCalls).toBe(2);
	});

	it("keeps no failure: the next opening asks again", async () => {
		sources.combos = () => null;
		const { plugin } = makePlugin();
		expect((await plugin.getBracketReport([card("Armageddon")])).combosChecked).toBe(false);
		sources.combos = () => ({ combos: [] });
		expect((await plugin.getBracketReport([card("Armageddon")])).combosChecked).toBe(true);
	});

	it("leaves Commander Spellbook alone for as long as it asked", async () => {
		sources.combos = () => ({ retryAfterMs: 60_000 });
		const { plugin } = makePlugin();
		await plugin.getBracketReport([card("Sol Ring")]);
		await plugin.getBracketReport([card("Forest")]);
		expect(sources.comboCalls).toBe(1);
		later(60_001);
		await plugin.getBracketReport([card("Forest")]);
		expect(sources.comboCalls).toBe(2);
	});

	it("remembers a few decks only", async () => {
		const { plugin } = makePlugin();
		for (let i = 0; i <= bracket.BRACKET_COMBOS_KEPT; i++) await plugin.getBracketReport([card(`Card ${i}`)]);
		expect(plugin.bracketCombos.size).toBe(bracket.BRACKET_COMBOS_KEPT);
		// The oldest was let go, so it is asked about again; the newest is not.
		await plugin.getBracketReport([card(`Card ${bracket.BRACKET_COMBOS_KEPT}`)]);
		expect(sources.comboCalls).toBe(bracket.BRACKET_COMBOS_KEPT + 1);
		await plugin.getBracketReport([card("Card 0")]);
		expect(sources.comboCalls).toBe(bracket.BRACKET_COMBOS_KEPT + 2);
	});

	it("says nothing when the lists were never read", async () => {
		sources.lists = {};
		const { plugin } = makePlugin();
		expect(await plugin.getBracketReport([card("Sol Ring")])).toBeNull();
	});
});

const combo = (over: Record<string, unknown> = {}) => ({
	cards: ["A", "B"],
	results: ["Win the game"],
	definitelyTwoCard: true,
	arguablyTwoCard: true,
	relevant: true,
	borderlineRelevant: true,
	massLandDenial: false,
	extraTurn: false,
	lock: false,
	skipTurns: false,
	controlAllOpponents: false,
	controlSomeOpponents: false,
	speed: 5,
	...over,
});
const harmless = () => combo({ definitelyTwoCard: false, arguablyTwoCard: false, borderlineRelevant: false });

describe("the combos kept on the device", () => {
	it("are read back by the next start, without asking again", async () => {
		sources.combos = () => ({ combos: [combo(), harmless()] });
		const { plugin, files } = makePlugin();
		await plugin.getBracketReport([card("Sol Ring")]);
		// Only what raises the floor is written.
		expect(JSON.parse(files.get(COMBOS_PATH)!).decks[0][1].combos).toHaveLength(1);
		const next = makePlugin(files).plugin;
		expect((await next.getBracketReport([card("Sol Ring")])).floor).toBe(4);
		expect(sources.comboCalls).toBe(1);
	});

	it("are renewed after a week, and the old ones are served when that fails", async () => {
		sources.combos = () => ({ combos: [combo()] });
		const { plugin } = makePlugin();
		await plugin.getBracketReport([card("Sol Ring")]);
		later(bracket.BRACKET_COMBOS_TTL_MS + 1);
		sources.combos = () => null;
		const report = await plugin.getBracketReport([card("Sol Ring")]);
		expect(report.floor).toBe(4);
		expect(report.combosChecked).toBe(true);
		expect(sources.comboCalls).toBe(2);
	});

	it("are ignored when the file is not what this version writes", () => {
		const good = [["k", { fetchedAt: 1, combos: [combo()] }]];
		expect(bracket.parseStoredCombos(JSON.stringify({ version: 2, decks: good }))).toHaveLength(1);
		// Version 1 kept only what raised the floor by the rules of before December 14, 2026.
		expect(bracket.parseStoredCombos(JSON.stringify({ version: 1, decks: good }))).toEqual([]);
		expect(bracket.parseStoredCombos(JSON.stringify({ version: 2, decks: [["k", { fetchedAt: 1, combos: [{}] }]] }))).toEqual([]);
		expect(bracket.parseStoredCombos("not json")).toEqual([]);
	});

	it("are asked for one deck at a time", async () => {
		let running = 0;
		let most = 0;
		sources.combos = async () => {
			most = Math.max(most, ++running);
			await new Promise((done) => setTimeout(done, 5));
			running--;
			return { combos: [] };
		};
		const { plugin } = makePlugin();
		await Promise.all([plugin.getBracketReport([card("A")]), plugin.getBracketReport([card("B")]), plugin.getBracketReport([card("C")])]);
		expect(sources.comboCalls).toBe(3);
		expect(most).toBe(1);
	});
});

const deck = (names: string[], over: Partial<Deck> = {}): Deck =>
	({ id: "d1", name: "D", format: "commander", cards: names.map(card), ...over }) as Deck;

describe("the bracket of a tile or header", () => {
	beforeEach(() => {
		vi.useRealTimers();
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
	});
	const run = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

	it("is nothing for another format or an empty deck, and asks nobody", async () => {
		const { plugin } = makePlugin();
		for (const d of [deck(["Sol Ring"], { format: "modern" }), deck([])]) {
			expect(plugin.peekDeckBracket(d)).toEqual({ floor: null, pending: false });
			expect(await plugin.loadDeckBracket(d)).toBeNull();
		}
		await run(bracket.BRACKET_SETTLE_MS);
		expect(sources.comboCalls + sources.listCalls.length).toBe(0);
	});

	it("is read at once the first time, then held", async () => {
		const { plugin } = makePlugin();
		const d = deck(["Rhystic Study"]);
		expect(plugin.peekDeckBracket(d)).toEqual({ floor: null, pending: true });
		const loaded = plugin.loadDeckBracket(d);
		await run();
		expect(await loaded).toBe(3);
		expect(plugin.peekDeckBracket(d)).toEqual({ floor: 3, pending: false });
	});

	it("waits for a deck being edited to stop changing, and keeps the last figure meanwhile", async () => {
		const { plugin } = makePlugin();
		void plugin.loadDeckBracket(deck(["Sol Ring"]));
		await run();
		const first = plugin.loadDeckBracket(deck(["Sol Ring", "Rhystic Study"]));
		expect(plugin.peekDeckBracket(deck(["Sol Ring", "Rhystic Study"]))).toEqual({ floor: 2, pending: true });
		await run(bracket.BRACKET_SETTLE_MS - 1);
		const second = plugin.loadDeckBracket(deck(["Sol Ring", "Rhystic Study", "Armageddon"]));
		await run(bracket.BRACKET_SETTLE_MS - 1);
		expect(sources.comboCalls).toBe(1);
		await run(1);
		// Every caller gets the answer for the deck as it ended up: one request for all the changes.
		expect(await first).toBe(5);
		expect(await second).toBe(5);
		expect(sources.comboCalls).toBe(2);
	});

	it("waits too for a deck first seen empty", async () => {
		const { plugin } = makePlugin();
		plugin.peekDeckBracket(deck([]));
		void plugin.loadDeckBracket(deck(["Sol Ring"]));
		await run(bracket.BRACKET_SETTLE_MS - 1);
		expect(sources.comboCalls).toBe(0);
		await run(1);
		expect(sources.comboCalls).toBe(1);
	});

	it("asks nothing for a change undone before the pause ends, or for a deck emptied meanwhile", async () => {
		const { plugin } = makePlugin();
		const asShown = deck(["Sol Ring"]);
		void plugin.loadDeckBracket(asShown);
		await run();
		const changed = deck(["Sol Ring", "Rhystic Study"]);
		for (const back of [asShown, deck([])]) {
			const waiting = plugin.loadDeckBracket(changed);
			plugin.peekDeckBracket(back);
			await run(bracket.BRACKET_SETTLE_MS);
			expect(await waiting).toBe(back === asShown ? 2 : null);
		}
		expect(sources.comboCalls).toBe(1);
		// The same change made again, and kept, is asked about.
		void plugin.loadDeckBracket(changed);
		await run(bracket.BRACKET_SETTLE_MS);
		expect(sources.comboCalls).toBe(2);
	});

	it("shows the floor of the cards alone when the combos cannot be had, and asks again later", async () => {
		sources.combos = () => null;
		const { plugin } = makePlugin();
		const d = deck(["Armageddon"]);
		const loaded = plugin.loadDeckBracket(d);
		await run();
		expect(await loaded).toBe(5);
		expect(plugin.peekDeckBracket(d)).toEqual({ floor: 5, pending: false });
		later(bracket.BRACKET_LISTS_PAUSE_MS + 1);
		expect(plugin.peekDeckBracket(d)).toEqual({ floor: 5, pending: true });
	});

	it("takes the combos had since by the Deck stats window", async () => {
		sources.combos = () => null;
		const { plugin } = makePlugin();
		const d = deck(["Sol Ring"]);
		void plugin.loadDeckBracket(d);
		await run();
		expect(plugin.peekDeckBracket(d)).toEqual({ floor: 2, pending: false });
		sources.combos = () => ({ combos: [combo()] });
		const report = plugin.getBracketReport(d.cards);
		// Past the pause between two requests (a timer of the faked clock).
		await run(10);
		expect((await report).floor).toBe(4);
		expect(plugin.peekDeckBracket(d).pending).toBe(true);
		const loaded = plugin.loadDeckBracket(d);
		await run();
		expect(await loaded).toBe(4);
		expect(sources.comboCalls).toBe(2);
	});

	it("is left alone once the plugin stops", async () => {
		const { plugin } = makePlugin();
		void plugin.loadDeckBracket(deck(["Sol Ring"]));
		plugin.stopBracketLookups();
		await run(bracket.BRACKET_SETTLE_MS);
		expect(sources.comboCalls).toBe(0);
	});
});
