import { describe, expect, it } from "vitest";
import { COLLECTION_MOVERS_LIMIT, computeCollectionMovers } from "./collection-movers";
import type { PricePair, PriceTrendCard, PriceTrendRequest } from "./price-trend";

type Row = PriceTrendCard & { id: string };

let next = 0;
function row(scryfallId: string, over: Partial<Row> = {}): Row {
	return {
		id: `row-${++next}`,
		scryfallId,
		finish: "regular",
		priceUsd: "10.00",
		priceUsdFoil: "20.00",
		priceEur: "9.00",
		priceEurFoil: "18.00",
		priceUsdEtched: "",
		priceEurEtched: "",
		count: 1,
		...over,
	};
}

/** Pairs by "id|finish"; every request is written down. */
function pairs(byKey: Record<string, PricePair>) {
	const asked: PriceTrendRequest[] = [];
	const pairOf = (request: PriceTrendRequest) => {
		asked.push(request);
		return byKey[`${request.scryfallId}|${request.finish}`];
	};
	return { pairOf, asked };
}

const ids = (movers: { card: Row }[]) => movers.map((m) => m.card.scryfallId);

describe("computeCollectionMovers", () => {
	it("ranks by the amount the copies gained, not by the percentage", () => {
		const { pairOf } = pairs({
			"cents|normal": { before: 3, now: 7 },
			"dear|normal": { before: 30000, now: 31500 },
			"mid|normal": { before: 300, now: 360 },
		});
		const { rises, falls } = computeCollectionMovers([row("cents"), row("dear"), row("mid")], "usd", pairOf);
		expect(ids(rises)).toEqual(["dear", "mid", "cents"]);
		expect(rises.map((m) => m.change)).toEqual([1500, 60, 4]);
		expect(rises.map((m) => m.percent)).toEqual([5, 20, 133.3]);
		expect(falls).toEqual([]);
	});

	it("counts every copy of a printing and finish together, and opens the row that holds the most", () => {
		const { pairOf, asked } = pairs({
			"den|normal": { before: 415, now: 479 },
			"den|foil": { before: 1000, now: 1100 },
			"smaug|normal": { before: 3259, now: 3516 },
		});
		const few = row("den", { count: 2 });
		const most = row("den", { count: 4 });
		const one = row("den", { count: 1 });
		const foil = row("den", { finish: "foiled", count: 1 });
		const { rises } = computeCollectionMovers([few, most, one, foil, row("smaug")], "usd", pairOf);
		expect(rises.map((m) => [m.key, m.copies, m.change])).toEqual([
			["den|normal|usd", 7, 448],
			["smaug|normal|usd", 1, 257],
			["den|foil|usd", 1, 100],
		]);
		expect(rises[0].card).toBe(most);
		// One request per printing and finish, not one per row.
		expect(asked.map((r) => `${r.scryfallId}|${r.finish}`)).toEqual(["den|normal", "den|foil", "smaug|normal"]);
	});

	it("lists the falls from the biggest loss, and leaves out what did not move", () => {
		const { pairOf } = pairs({
			"island|normal": { before: 947, now: 811 },
			"elder|normal": { before: 568, now: 490 },
			"same|normal": { before: 500, now: 500 },
			"up|normal": { before: 100, now: 150 },
		});
		const { rises, falls } = computeCollectionMovers(
			[row("elder"), row("island", { count: 11 }), row("same", { count: 9 }), row("up")],
			"usd",
			pairOf
		);
		expect(ids(falls)).toEqual(["island", "elder"]);
		expect(falls.map((m) => m.change)).toEqual([-1496, -78]);
		expect(falls.map((m) => m.percent)).toEqual([-14.4, -13.7]);
		expect(ids(rises)).toEqual(["up"]);
	});

	it("keeps to the limit on each side", () => {
		const byKey: Record<string, PricePair> = {};
		const cards: Row[] = [];
		for (let i = 1; i <= 8; i++) {
			byKey[`u${i}|normal`] = { before: 1000, now: 1000 + i };
			byKey[`d${i}|normal`] = { before: 1000, now: 1000 - i };
			cards.push(row(`u${i}`), row(`d${i}`));
		}
		const { rises, falls } = computeCollectionMovers(cards, "usd", pairs(byKey).pairOf);
		expect(ids(rises)).toEqual(["u8", "u7", "u6", "u5", "u4"].slice(0, COLLECTION_MOVERS_LIMIT));
		expect(ids(falls)).toEqual(["d8", "d7", "d6", "d5", "d4"].slice(0, COLLECTION_MOVERS_LIMIT));
		expect(ids(computeCollectionMovers(cards, "usd", pairs(byKey).pairOf, 2).rises)).toEqual(["u8", "u7"]);
	});

	it("leaves out a proxy, a card with no pair, a price of 0, a jump no market makes and a row of no copy", () => {
		const { pairOf, asked } = pairs({
			"proxy|normal": { before: 100, now: 900 },
			"jump|normal": { before: 400, now: 99999 },
			"zero|normal": { before: 0, now: 500 },
			// Under the $2 the jump rule looks at: only the 0 itself leaves it out.
			"cheapzero|normal": { before: 0, now: 150 },
			"gone|normal": { before: 500, now: 0 },
			"empty|normal": { before: 100, now: 900 },
			"ok|normal": { before: 100, now: 110 },
		});
		const { rises, falls } = computeCollectionMovers(
			[
				row("proxy", { finish: "proxy" }),
				row("none"),
				row("jump"),
				row("jump", { count: 3 }),
				row("zero"),
				row("cheapzero"),
				row("gone"),
				row("empty", { count: 0 }),
				row("ok"),
			],
			"usd",
			pairOf
		);
		expect(ids(rises)).toEqual(["ok"]);
		expect(falls).toEqual([]);
		// A key left out is not asked again for its other rows.
		expect(asked.filter((r) => r.scryfallId === "jump")).toHaveLength(1);
		expect(asked.some((r) => r.scryfallId === "proxy" || r.scryfallId === "empty")).toBe(false);
	});

	it("asks in the currency given, for the finish the card is priced as", () => {
		const { pairOf, asked } = pairs({ "only|foil": { before: 1000, now: 1200 } });
		// A foil-only printing left on "regular" is priced, and followed, as a foil.
		const { rises } = computeCollectionMovers([row("only", { priceEur: "", priceUsd: "" })], "eur", pairOf);
		expect(asked).toEqual([{ key: "only|foil|eur", scryfallId: "only", finish: "foil" }]);
		expect(rises[0].key).toBe("only|foil|eur");
	});

	it("rounds the percentage to one decimal, a tiny fall to 0 and never -0", () => {
		const { pairOf } = pairs({
			"tinyup|normal": { before: 100000, now: 100001 },
			"tinydown|normal": { before: 100001, now: 100000 },
		});
		const { rises, falls } = computeCollectionMovers([row("tinyup"), row("tinydown")], "usd", pairOf);
		expect(Object.is(rises[0].percent, 0)).toBe(true);
		expect(Object.is(falls[0].percent, 0)).toBe(true);
	});

	it("breaks a tie by the percentage, then the same way everywhere", () => {
		const { pairOf } = pairs({
			"b|normal": { before: 1000, now: 1100 },
			"a|normal": { before: 1000, now: 1100 },
			// Same amount (100 x 1), bigger percentage.
			"c|normal": { before: 200, now: 300 },
		});
		const order = ids(computeCollectionMovers([row("b"), row("a"), row("c")], "usd", pairOf).rises);
		expect(order).toEqual(["c", "a", "b"]);
		expect(ids(computeCollectionMovers([row("a"), row("c"), row("b")], "usd", pairOf).rises)).toEqual(order);
	});
});
