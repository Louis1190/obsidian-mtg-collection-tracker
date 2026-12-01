import { describe, expect, it, vi } from "vitest";
import type { ScryfallCard } from "../api/scryfall";
import type { CollectionCard, WantlistCard } from "./card-model";
import type { CollectionList } from "./data-model";
import {
	arrangeMissing,
	describeMissingGroup,
	finishToWant,
	isOutlineSettled,
	isPaperCard,
	MISSING_GROUP_BY_OPTIONS,
	MISSING_SORT_BY_OPTIONS,
	missingArrangement,
	missingReport,
	outlineOfCards,
	priceToWant,
	releaseDayOfCards,
	slimSetCard,
	type MissingArrangement,
	type MissingCard,
	type MissingInput,
} from "./set-missing";

vi.mock("obsidian", () => ({ requestUrl: vi.fn() }));

const scry = (number: string, over: Partial<ScryfallCard> = {}): ScryfallCard => ({
	id: `id-${number}`,
	name: `Card ${number}`,
	set: "dsk",
	set_name: "Duskmourn",
	collector_number: number,
	rarity: "common",
	type_line: "Creature",
	finishes: ["nonfoil", "foil"],
	prices: { usd: "1.00", usd_foil: "3.00", eur: "2.00" },
	...over,
});

const held = (number: string, listId = "mine", over: Partial<CollectionCard> = {}) =>
	({ setCode: "dsk", collectorNumber: number, finish: "regular", count: 1, listId, ...over }) as CollectionCard;
const wanted = (number: string, listId: string, over: Partial<WantlistCard> = {}) =>
	({ setCode: "dsk", collectorNumber: number, finish: "regular", count: 1, listId, ...over }) as WantlistCard;

const lists = [
	{ id: "mine", name: "My Duskmourn" },
	{ id: "binder", name: "Binder" },
	{ id: "box", name: "Box" },
] as CollectionList[];

const input = (over: Partial<MissingInput> = {}): MissingInput => ({
	setCards: ["1", "2", "3", "4", "5"].map((n) => scry(n)),
	code: "dsk",
	size: { base: 3, total: 5, type: "expansion" },
	includeVariants: false,
	listId: "mine",
	collection: [],
	lists,
	wantlist: [],
	currency: "usd",
	...over,
});

describe("the card list of a set", () => {
	it("keeps the paper cards, and every card that does not say where it exists", () => {
		expect(isPaperCard({ games: ["paper", "mtgo"] })).toBe(true);
		expect(isPaperCard({ games: ["arena"] })).toBe(false);
		expect(isPaperCard({})).toBe(true);
	});

	it("gives each slot once, in order, the foil twin merged with its number", () => {
		expect(outlineOfCards(["1", "1\u2605", "2a", "2b", ""].map((n) => scry(n)))).toEqual(["1", "2a", "2b"]);
	});

	it("dates the set by its earliest card", () => {
		expect(releaseDayOfCards([scry("1", { released_at: "2026-10-02" }), scry("2", { released_at: "2026-09-27" }), scry("3")])).toBe("2026-09-27");
		expect(releaseDayOfCards([scry("1")])).toBe("");
	});

	it("is settled a week after the release, not before, and never without a date", () => {
		const at = (day: string) => Date.parse(day);
		expect(isOutlineSettled("2026-09-27", at("2026-10-04"))).toBe(true);
		expect(isOutlineSettled("2026-09-27", at("2026-10-03"))).toBe(false);
		expect(isOutlineSettled("2026-12-01", at("2026-11-25"))).toBe(false);
		expect(isOutlineSettled("", at("2026-11-25"))).toBe(false);
	});

	it("keeps of a card what the view and a wantlist read, and nothing heavy", () => {
		const full = {
			...scry("7", {
				mana_cost: "{1}{R}",
				cmc: 2,
				artist: "A",
				colors: ["R"],
				keywords: ["Haste"],
				released_at: "2026-09-27",
				image_uris: { normal: "n", small: "s", art_crop: "a", png: "p", large: "l" } as ScryfallCard["image_uris"],
				card_faces: [{ name: "F", oracle_text: "t", colors: ["U"], image_uris: { normal: "n1", png: "p1" } as ScryfallCard["image_uris"], artist: "B" }],
				border_color: "black",
				frame: "2015",
				frame_effects: ["showcase"],
				games: ["paper"],
				oracle_text: "x",
			}),
			legalities: { modern: "legal" },
			purchase_uris: { tcgplayer: "https://t" },
			set_uri: "https://s",
		} as ScryfallCard;
		const slim = slimSetCard(full);
		expect(slim).toMatchObject({ id: "id-7", name: "Card 7", set: "dsk", set_name: "Duskmourn", collector_number: "7", rarity: "common", type_line: "Creature", mana_cost: "{1}{R}", cmc: 2, artist: "A", colors: ["R"], keywords: ["Haste"], released_at: "2026-09-27", border_color: "black", frame: "2015", frame_effects: ["showcase"], games: ["paper"], oracle_text: "x", finishes: ["nonfoil", "foil"], prices: { usd: "1.00" } });
		expect(slim.image_uris).toEqual({ normal: "n", small: "s", art_crop: "a" });
		expect(slim.card_faces?.[0]).toMatchObject({ name: "F", oracle_text: "t", colors: ["U"], image_uris: { normal: "n1" } });
		expect(JSON.stringify(slim)).not.toMatch(/legalities|purchase_uris|set_uri|png|large/);
		expect(slimSetCard(scry("1")).image_uris).toBeUndefined();
	});
});

describe("the finish and price of a missing card", () => {
	it("wants a card regular whenever it exists that way", () => {
		expect(finishToWant({ finishes: ["foil", "nonfoil"] })).toBe("regular");
		expect(finishToWant({ finishes: ["foil"] })).toBe("foiled");
		expect(finishToWant({ finishes: ["foil", "etched"] })).toBe("foiled");
		expect(finishToWant({ finishes: ["etched"] })).toBe("etched");
		expect(finishToWant({})).toBe("regular");
	});

	it("prices it in the display currency, and never borrows the other one", () => {
		const card = scry("1", { prices: { usd: "1.50", eur: "1.20", usd_foil: "9" } });
		expect(priceToWant(card, "usd")).toBe(1.5);
		expect(priceToWant(card, "eur")).toBe(1.2);
		expect(priceToWant(scry("1", { prices: { usd: "1.50" } }), "eur")).toBeNull();
		expect(priceToWant(scry("1", { prices: undefined }), "usd")).toBeNull();
	});

	it("prices a foil-only or etched-only card by that finish", () => {
		expect(priceToWant(scry("1", { finishes: ["foil"], prices: { usd_foil: "4" } }), "usd")).toBe(4);
		expect(priceToWant(scry("1", { finishes: ["etched"], prices: { usd_etched: "6" } }), "usd")).toBe(6);
	});
});

describe("missingReport", () => {
	it("lists the cards of the goal the list does not hold, in the order of the card list, with their cost", () => {
		const report = missingReport(input({ collection: [held("2")] }));
		expect(report.missing.map((m) => m.slot)).toEqual(["1", "3"]);
		expect(report).toMatchObject({ goal: 3, owned: 1, wholeSet: false, hasVariants: true, cost: 2, unpriced: 0 });
	});

	it("takes the variants into the goal when asked", () => {
		const report = missingReport(input({ includeVariants: true, collection: [held("5")] }));
		expect(report.missing.map((m) => m.slot)).toEqual(["1", "2", "3", "4"]);
		expect(report).toMatchObject({ goal: 5, owned: 1, wholeSet: true, cost: 4 });
	});

	it("counts a card held in any finish or language, but not a proxy, an empty row or another set's card", () => {
		const collection = [
			held("1", "mine", { finish: "foiled", language: "fr" }),
			held("2", "mine", { finish: "proxy" }),
			held("3", "mine", { count: 0 }),
			held("3", "mine", { setCode: "tdsk" }),
		];
		expect(missingReport(input({ collection })).missing.map((m) => m.slot)).toEqual(["2", "3"]);
	});

	it("sums the known prices and counts the cards without one", () => {
		const setCards = [scry("1", { prices: { usd: "1.25" } }), scry("2", { prices: {} }), scry("3", { prices: { usd: "0.50" } })];
		const report = missingReport(input({ setCards }));
		expect(report.cost).toBeCloseTo(1.75);
		expect(report.unpriced).toBe(1);
		expect(report.missing.map((m) => m.price)).toEqual([1.25, null, 0.5]);
	});

	it("shows the plain card for a number, not its foil twin, whichever comes first", () => {
		const setCards = [scry("1\u2605", { id: "star", finishes: ["foil"] }), scry("1", { id: "plain" }), scry("2", { id: "two" }), scry("2\u2605", { id: "star2" })];
		const report = missingReport(input({ setCards, size: undefined }));
		expect(report.missing.map((m) => m.card.id)).toEqual(["plain", "two"]);
	});

	it("names the other lists that hold a missing card, once each, and says nothing of this list or a proxy", () => {
		const collection = [held("1", "binder"), held("1", "binder", { finish: "foiled" }), held("1", "box"), held("2", "box", { finish: "proxy" }), held("3", "gone"), held("2", "binder", { setCode: "mkm" }), held("3", "box", { setCode: "tdsk" })];
		const report = missingReport(input({ collection }));
		expect(report.missing.map((m) => m.heldIn)).toEqual([["Binder", "Box"], [], []]);
	});

	it("says which wantlists already ask for a missing card, whatever its finish or foil twin", () => {
		const wantlist = [wanted("1", "w1"), wanted("1\u2605", "w1"), wanted("1", "w2", { finish: "foiled" }), wanted("2", "w1", { setCode: "dom" }), wanted("3", "w2", { setCode: "DSK" })];
		const report = missingReport(input({ wantlist }));
		expect(report.missing.map((m) => m.wantedIn)).toEqual([["w1", "w2"], [], ["w2"]]);
	});

	it("is empty for a list that holds the whole goal", () => {
		const report = missingReport(input({ collection: [held("1"), held("2"), held("3")] }));
		expect(report).toMatchObject({ goal: 3, owned: 3, cost: 0, unpriced: 0 });
		expect(report.missing).toEqual([]);
	});

	it("counts the same goal as the progress line, from the same cards", async () => {
		const { setProgress } = await import("./set-progress");
		const setCards = ["1", "2", "3", "4a", "4b", "5", "5s"].map((n) => scry(n));
		const size = { base: 4, total: 7, type: "expansion" };
		const collection = [held("1"), held("4b"), held("5")];
		for (const includeVariants of [false, true]) {
			const report = missingReport(input({ setCards, size, includeVariants, collection }));
			const progress = setProgress(collection, "dsk", size, { includeVariants, outline: outlineOfCards(setCards) });
			expect({ owned: report.owned, size: report.goal, wholeSet: report.wholeSet }).toEqual(progress);
		}
	});
});

const miss = (slot: string, over: Partial<ScryfallCard> = {}, price: number | null = 1): MissingCard => ({
	slot,
	card: scry(slot, over),
	price,
	heldIn: [],
	wantedIn: [],
});
const how = (over: Partial<MissingArrangement> = {}): MissingArrangement => ({ groupBy: "none", sortBy: "collectorNumber", groupReverse: false, sortReverse: false, ...over });
const shape = (groups: ReturnType<typeof arrangeMissing>) => groups.map((g) => [g.label, g.cards.map((c) => c.slot)]);

describe("the choices of the window", () => {
	it("offers only what means something for cards nobody holds yet", () => {
		expect(MISSING_GROUP_BY_OPTIONS.map((o) => o.label)).toEqual(["Don't group", "Artist", "Color", "Mana value", "Rarity", "Type"]);
		expect(MISSING_SORT_BY_OPTIONS.map((o) => o.label)).toEqual(["Artist", "Collector's number", "Color", "Mana value", "Name", "Price", "Rarity", "Type"]);
	});

	it("starts ungrouped, in number order", () => {
		expect(missingArrangement({})).toEqual(how());
	});

	it("keeps a stored choice, and brings an unknown one back to the default", () => {
		const stored = { groupBy: "rarity", sortBy: "price", groupReverse: true, sortReverse: true } as const;
		expect(missingArrangement(stored)).toEqual(stored);
		expect(missingArrangement({ groupBy: "quantity", sortBy: "dateAdded", groupReverse: "yes", sortReverse: 1 })).toEqual(how());
		expect(missingArrangement({ groupBy: "nonsense", sortBy: null })).toEqual(how());
	});
});

describe("arrangeMissing", () => {
	it("keeps the order of the set's card list for the collector's number, however the numbers are written", () => {
		// Scryfall puts the starter cards of Eighth Edition beside their number, and The List sorts by the set each card comes from.
		const cards = ["S1", "2", "S2", "3", "ARB-1", "2X2-106"].map((n) => miss(n));
		expect(shape(arrangeMissing(cards, how()))).toEqual([["", ["S1", "2", "S2", "3", "ARB-1", "2X2-106"]]]);
		expect(arrangeMissing(cards, how({ sortReverse: true }))[0].cards.map((c) => c.slot)).toEqual(["2X2-106", "ARB-1", "3", "S2", "2", "S1"]);
	});

	it("sorts by price, a card without one as free, equal prices staying in number order", () => {
		const cards = [miss("1", {}, 5), miss("2", {}, 1), miss("3", {}, null), miss("4", {}, 1)];
		expect(arrangeMissing(cards, how({ sortBy: "price" }))[0].cards.map((c) => c.slot)).toEqual(["3", "2", "4", "1"]);
	});

	it("sorts by name", () => {
		const cards = [miss("1", { name: "Zombie" }), miss("2", { name: "Angel" })];
		expect(arrangeMissing(cards, how({ sortBy: "name" }))[0].cards.map((c) => c.slot)).toEqual(["2", "1"]);
	});

	it("groups by rarity from common to mythic, in number order inside, with the cost of each group", () => {
		const cards = [miss("1", { rarity: "rare" }, 3), miss("2", { rarity: "common" }, 0.1), miss("3", { rarity: "mythic" }, 20), miss("4", { rarity: "common" }, null), miss("5", { rarity: "rare" }, 4.5)];
		const groups = arrangeMissing(cards, how({ groupBy: "rarity" }));
		expect(shape(groups)).toEqual([
			["Common", ["2", "4"]],
			["Rare", ["1", "5"]],
			["Mythic", ["3"]],
		]);
		expect(groups.map((g) => [g.cost, g.unpriced])).toEqual([
			[0.1, 1],
			[7.5, 0],
			[20, 0],
		]);
		expect(shape(arrangeMissing(cards, how({ groupBy: "rarity", groupReverse: true }))).map((g) => g[0])).toEqual(["Mythic", "Rare", "Common"]);
	});

	it("files a double-faced card under its front face's color and type", () => {
		const saga = miss("1", {
			name: "Saga // Creature",
			type_line: "Enchantment — Saga // Enchantment Creature — Spirit",
			colors: undefined,
			card_faces: [{ type_line: "Enchantment — Saga", colors: ["U"] }, { type_line: "Enchantment Creature — Spirit", colors: ["U"] }],
		});
		const spellLand = miss("2", {
			type_line: "Sorcery // Land",
			colors: undefined,
			card_faces: [{ type_line: "Sorcery", colors: ["R"] }, { type_line: "Land", colors: [] }],
		});
		const split = miss("3", { type_line: "Instant // Instant", colors: ["R", "U"] });
		expect(shape(arrangeMissing([saga, spellLand, split], how({ groupBy: "color" })))).toEqual([
			["Blue", ["1"]],
			["Red", ["2"]],
			["Blue/Red", ["3"]],
		]);
		expect(shape(arrangeMissing([saga, spellLand, split], how({ groupBy: "type" })))).toEqual([
			["Enchantment", ["1"]],
			["Instant", ["3"]],
			["Sorcery", ["2"]],
		]);
	});

	it("reads the front type from the whole line when a card gives no faces", () => {
		expect(shape(arrangeMissing([miss("1", { type_line: "Sorcery // Land" })], how({ groupBy: "type" })))).toEqual([["Sorcery", ["1"]]]);
	});

	it("groups by mana value and by artist", () => {
		const cards = [miss("1", { cmc: 3, artist: "Zed" }), miss("2", { cmc: 1, artist: "Ann" }), miss("3", { cmc: undefined, artist: "Ann" })];
		expect(shape(arrangeMissing(cards, how({ groupBy: "manaValue" })))).toEqual([
			["Mana value 0", ["3"]],
			["Mana value 1", ["2"]],
			["Mana value 3", ["1"]],
		]);
		expect(shape(arrangeMissing(cards, how({ groupBy: "artist" })))).toEqual([
			["Ann", ["2", "3"]],
			["Zed", ["1"]],
		]);
	});

	it("gives nothing, not an empty group, when nothing is missing", () => {
		expect(arrangeMissing([], how())).toEqual([]);
		expect(arrangeMissing([], how({ groupBy: "rarity" }))).toEqual([]);
	});

	it("keeps every missing card exactly once, whatever the choice", () => {
		const cards = Array.from({ length: 40 }, (_, i) => miss(String(i + 1), { rarity: ["common", "rare", "special"][i % 3], cmc: i % 5, colors: i % 4 ? ["W"] : [] }, i % 7 ? i : null));
		for (const groupBy of MISSING_GROUP_BY_OPTIONS) {
			for (const sortBy of MISSING_SORT_BY_OPTIONS) {
				const slots = arrangeMissing(cards, how({ groupBy: groupBy.value, sortBy: sortBy.value })).flatMap((g) => g.cards.map((c) => c.slot));
				expect([...slots].sort((a, b) => Number(a) - Number(b))).toEqual(cards.map((c) => c.slot));
			}
		}
	});
});

describe("describeMissingGroup", () => {
	const group = (prices: (number | null)[]) => {
		const [only] = arrangeMissing(prices.map((p, i) => miss(String(i + 1), {}, p)), how());
		return only;
	};

	it("says how many cards and what they cost, and what the sum leaves out", () => {
		expect(describeMissingGroup(group([1, 2.5]), "usd")).toBe("2 cards · $3.50");
		expect(describeMissingGroup(group([4]), "eur")).toBe("1 card · €4.00");
		expect(describeMissingGroup(group([1, null]), "usd")).toBe("2 cards · $1.00 · 1 without a price");
		expect(describeMissingGroup(group([null, null]), "usd")).toBe("2 cards · no price");
	});
});
