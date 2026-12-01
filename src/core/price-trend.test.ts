import { describe, expect, it } from "vitest";
import {
	computePriceTrend,
	describePriceTrend,
	formatPriceTrend,
	isImplausibleJump,
	priceTrendRequest,
	type PricePair,
	type PriceTrend,
	type PriceTrendCard,
} from "./price-trend";

function card(over: Partial<PriceTrendCard> = {}): PriceTrendCard {
	return {
		scryfallId: "aaa11111",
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

const pairs = (byId: Record<string, PricePair>) => (request: { scryfallId: string }) => byId[request.scryfallId];
const trendOf = (now: number, before: number) => computePriceTrend([card()], "usd", () => ({ now, before }));

describe("priceTrendRequest", () => {
	it("asks for the finish the card is priced as, in the currency asked", () => {
		expect(priceTrendRequest(card(), "usd")).toEqual({ key: "aaa11111|normal|usd", scryfallId: "aaa11111", finish: "normal" });
		expect(priceTrendRequest(card({ finish: "foiled" }), "eur")?.key).toBe("aaa11111|foil|eur");
		expect(priceTrendRequest(card({ finish: "surged" }), "usd")?.finish).toBe("foil");
		expect(priceTrendRequest(card({ finish: "etched" }), "usd")?.finish).toBe("etched");
	});

	it("a foil-only printing followed as regular is read as a foil, like its displayed price", () => {
		expect(priceTrendRequest(card({ priceUsd: "", priceEur: "" }), "usd")?.finish).toBe("foil");
	});

	it("a proxy has no market price, nor has a row without a printing", () => {
		expect(priceTrendRequest(card({ finish: "proxy" }), "usd")).toBeNull();
		expect(priceTrendRequest(card({ scryfallId: "" }), "usd")).toBeNull();
	});
});

describe("computePriceTrend", () => {
	it("prices the cards held now at both dates, copies included", () => {
		const cards = [card({ scryfallId: "a", count: 3 }), card({ scryfallId: "b", count: 1 })];
		// Now 3 x 110 + 500 = 830; before 3 x 100 + 500 = 800.
		const trend = computePriceTrend(cards, "usd", pairs({ a: { now: 110, before: 100 }, b: { now: 500, before: 500 } }));
		expect(trend).toEqual({ percent: 3.8, direction: "up", countedCopies: 4, pricedCopies: 4 });
	});

	it("adding a card whose price did not move is no rise", () => {
		const held = [card({ scryfallId: "a" })];
		const lookup = pairs({ a: { now: 1000, before: 1000 }, b: { now: 150000, before: 150000 } });
		expect(computePriceTrend(held, "usd", lookup)?.percent).toBe(0);
		expect(computePriceTrend([...held, card({ scryfallId: "b", priceUsd: "1500.00" })], "usd", lookup)?.percent).toBe(0);
	});

	it("is neutral under half a percent either way, and coloured from half a percent", () => {
		expect(trendOf(10040, 10000)).toMatchObject({ percent: 0.4, direction: "flat" });
		expect(trendOf(9960, 10000)).toMatchObject({ percent: -0.4, direction: "flat" });
		expect(trendOf(10050, 10000)).toMatchObject({ percent: 0.5, direction: "up" });
		expect(trendOf(9950, 10000)).toMatchObject({ percent: -0.5, direction: "down" });
	});

	it("takes the colour from the rounded figure, so the two never disagree", () => {
		// +0.46 % is shown as +0.5 %.
		expect(trendOf(100460, 100000)).toMatchObject({ percent: 0.5, direction: "up" });
	});

	it("a tiny fall is 0, never -0", () => {
		const trend = trendOf(999999, 1000000);
		expect(Object.is(trend?.percent, 0)).toBe(true);
		expect(formatPriceTrend(trend!)).toBe("0.0% (7d)");
	});

	it("leaves out a card with no comparison, and says how many copies were compared", () => {
		const cards = [card({ scryfallId: "a", priceUsd: "30.00" }), card({ scryfallId: "b", count: 2, priceUsd: "1.00" })];
		const trend = computePriceTrend(cards, "usd", pairs({ a: { now: 3300, before: 3000 } }));
		expect(trend).toEqual({ percent: 10, direction: "up", countedCopies: 1, pricedCopies: 3 });
	});

	it("shows nothing when the cards compared are under half of the displayed total", () => {
		const cards = [card({ scryfallId: "a", priceUsd: "4.00" }), card({ scryfallId: "b", priceUsd: "6.00" })];
		expect(computePriceTrend(cards, "usd", pairs({ a: { now: 440, before: 400 } }))).toBeNull();
		expect(computePriceTrend(cards, "usd", pairs({ b: { now: 660, before: 600 } }))?.percent).toBe(10);
	});

	it("a proxy neither counts nor weighs against the coverage", () => {
		const cards = [card({ scryfallId: "a" }), card({ scryfallId: "p", finish: "proxy", count: 40 })];
		expect(computePriceTrend(cards, "usd", pairs({ a: { now: 1100, before: 1000 } }))).toMatchObject({ percent: 10, countedCopies: 1, pricedCopies: 1 });
	});

	it("shows nothing without a card, a displayed total or an earlier price", () => {
		expect(computePriceTrend([], "usd", () => ({ now: 1, before: 1 }))).toBeNull();
		expect(computePriceTrend([card({ priceUsd: "", priceUsdFoil: "" })], "usd", () => ({ now: 100, before: 100 }))).toBeNull();
		expect(trendOf(100, 0)).toBeNull();
		expect(computePriceTrend([card()], "usd", () => null)).toBeNull();
	});

	it("does not let a vendor's placeholder price swing the list", () => {
		const cards = [card({ scryfallId: "a", priceUsd: "100.00" }), card({ scryfallId: "b", priceUsd: "1.00" })];
		const trend = computePriceTrend(cards, "usd", pairs({ a: { now: 10100, before: 10000 }, b: { now: 99999, before: 100 } }));
		expect(trend).toMatchObject({ percent: 1, countedCopies: 1, pricedCopies: 2 });
	});
});

describe("isImplausibleJump", () => {
	it("refuses a price multiplied or divided by more than 5", () => {
		expect(isImplausibleJump({ now: 1001, before: 200 })).toBe(true);
		expect(isImplausibleJump({ now: 200, before: 1001 })).toBe(true);
		expect(isImplausibleJump({ now: 1000, before: 200 })).toBe(false);
		expect(isImplausibleJump({ now: 99999, before: 0 })).toBe(true);
	});

	it("refuses an expensive card (250 and up) that more than doubled or halved", () => {
		expect(isImplausibleJump({ now: 41322, before: 8892 })).toBe(true);
		expect(isImplausibleJump({ now: 40000, before: 20000 })).toBe(false);
	});

	it("keeps cards worth cents whatever they do: they weigh next to nothing", () => {
		expect(isImplausibleJump({ now: 150, before: 2 })).toBe(false);
		expect(isImplausibleJump({ now: 0, before: 3 })).toBe(false);
	});
});

describe("wording", () => {
	const trend = (percent: number, direction: PriceTrend["direction"], countedCopies = 3, pricedCopies = 4): PriceTrend => ({ percent, direction, countedCopies, pricedCopies });

	it("writes the sign and the period, and no arrow: the view draws it", () => {
		expect(formatPriceTrend(trend(2.3, "up"))).toBe("+2.3% (7d)");
		expect(formatPriceTrend(trend(-1.8, "down"))).toBe("-1.8% (7d)");
		expect(formatPriceTrend(trend(0.2, "flat"))).toBe("+0.2% (7d)");
		expect(formatPriceTrend(trend(-0.2, "flat"))).toBe("-0.2% (7d)");
		expect(formatPriceTrend(trend(12, "up"))).toBe("+12.0% (7d)");
	});

	it("names the market the currency is read from", () => {
		expect(describePriceTrend(trend(1, "up"), "usd")).toBe("TCGplayer price change over 7 days for the cards now here (3 of 4 copies compared)");
		expect(describePriceTrend(trend(1, "up", 1, 1), "eur")).toBe("Cardmarket price change over 7 days for the cards now here (1 of 1 copy compared)");
	});
});
