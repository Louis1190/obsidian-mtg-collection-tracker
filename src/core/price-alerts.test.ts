import { describe, expect, it } from "vitest";
import type { Finish } from "./card-model";
import {
	crossedByPrices,
	findCardIdentity,
	listAlertId,
	listAlertNote,
	listAlertOverview,
	listTotalMove,
	readListAlerts,
	rearmedListAlertIds,
	rowsTotal,
	type ListPriceAlert,
	parseTargetPrice,
	planAnnouncements,
	priceAlertId,
	listNoticeLine,
	priceAlertMessage,
	priceAlertNote,
	priceAlertOverview,
	priceAlertState,
	reachedPriceAlerts,
	readPriceAlerts,
	rearmedPriceAlertIds,
	withPriceAlert,
	type AlertCard,
	type PriceAlert,
	type PriceAlertDirection,
} from "./price-alerts";

function card(over: Partial<AlertCard> = {}): AlertCard {
	return {
		scryfallId: "s1",
		finish: "regular",
		priceUsd: "10.00",
		priceUsdFoil: "30.00",
		priceEur: "9.00",
		priceEurFoil: "27.00",
		priceUsdEtched: "",
		priceEurEtched: "",
		count: 1,
		...over,
	};
}

function alert(direction: PriceAlertDirection, target: number, over: Partial<PriceAlert> = {}): PriceAlert {
	const scryfallId = over.scryfallId ?? "s1";
	const finish: Finish = over.finish ?? "regular";
	return {
		id: priceAlertId(direction, scryfallId, finish),
		scryfallId,
		finish,
		direction,
		target,
		currency: "usd",
		dateModified: 1,
		...over,
	};
}

describe("parseTargetPrice", () => {
	it.each([
		["25", 25],
		["25.5", 25.5],
		["25,50", 25.5],
		[" €25 ", 25],
		["$1,250.00", 1250],
		["1.250,50", 1250.5],
		["1 250,50", 1250.5],
		["1\u00a0250,50", 1250.5],
		["1\u202f250,50 €", 1250.5],
		["1,250", 1250],
		["0,125", 0.13],
		[".5", 0.5],
		["7.", 7],
	])("reads %j as %d", (text, value) => {
		expect(parseTargetPrice(text)).toBe(value);
	});

	it.each(["", "0", "-3", "abc", "12abc", "1.2.3", "£5", "99999999", "0.001"])("refuses %j", (text) => {
		expect(parseTargetPrice(text)).toBeNull();
	});
});

describe("readPriceAlerts / withPriceAlert", () => {
	const good = alert("above", 20);

	it("keeps the well-formed entries only", () => {
		const stored = [
			good,
			null,
			"x",
			{ ...good, target: 0 },
			{ ...good, currency: "gbp" },
			{ ...good, finish: "galaxy" },
			{ ...good, direction: "sideways" },
			{ ...good, id: "something else" },
		];
		expect(readPriceAlerts(stored)).toEqual([good]);
		expect(readPriceAlerts(undefined)).toEqual([]);
		expect(readPriceAlerts({})).toEqual([]);
	});

	it("replaces, adds and removes ONE entry, leaving the others as they are, readable or not", () => {
		const newer = { id: "above:s9:galaxy", from: "a newer version" };
		const stored = [good, newer];
		const changed = alert("above", 30);
		expect(withPriceAlert(stored, good.id, changed)).toEqual([newer, changed]);
		const added = alert("below", 5);
		expect(withPriceAlert(stored, added.id, added)).toEqual([good, newer, added]);
		expect(withPriceAlert(stored, good.id, null)).toEqual([newer]);
		expect(withPriceAlert(undefined, good.id, good)).toEqual([good]);
		expect(stored).toEqual([good, newer]);
	});
});

describe("priceAlertState", () => {
	it("'above' is reached at the target and past it", () => {
		expect(priceAlertState(alert("above", 10), card())).toBe("reached");
		expect(priceAlertState(alert("above", 9.99), card())).toBe("reached");
		expect(priceAlertState(alert("above", 10.01), card())).toBe("waiting");
	});

	it("'below' is reached at the target and under it", () => {
		expect(priceAlertState(alert("below", 10), card())).toBe("reached");
		expect(priceAlertState(alert("below", 10.01), card())).toBe("reached");
		expect(priceAlertState(alert("below", 9.99), card())).toBe("waiting");
	});

	it("reads the alert's own currency and the card's finish", () => {
		expect(priceAlertState(alert("above", 9.5, { currency: "eur" }), card())).toBe("waiting");
		expect(priceAlertState(alert("above", 9, { currency: "eur" }), card())).toBe("reached");
		expect(priceAlertState(alert("above", 25), card({ finish: "foiled" }))).toBe("reached");
	});

	it("a printing that only exists in foil is priced as foil, like everywhere else", () => {
		const foilOnly = card({ priceUsd: "", priceEur: "" });
		expect(priceAlertState(alert("above", 25), foilOnly)).toBe("reached");
	});

	it("is never reached without a price: a missing one is not a price of zero", () => {
		const unpriced = card({ priceUsd: "", priceUsdFoil: "", priceEur: "", priceEurFoil: "" });
		expect(priceAlertState(alert("below", 5), unpriced)).toBe("no-price");
		expect(priceAlertState(alert("above", 5), unpriced)).toBe("no-price");
		expect(priceAlertState(alert("below", 5), card({ finish: "proxy" }))).toBe("no-price");
	});
});

describe("priceAlertNote", () => {
	it("says what an empty field does, in its direction", () => {
		expect(priceAlertNote("above", undefined, card(), false)).toBe("Tells you when the price rises to it");
		expect(priceAlertNote("below", undefined, card(), false)).toBe("Tells you when the price drops to it");
	});

	it("gives the price now, in the alert's currency, and whether the target is reached", () => {
		expect(priceAlertNote("above", alert("above", 20), card(), false)).toBe("Waiting · now $10.00");
		expect(priceAlertNote("above", alert("above", 9, { currency: "eur" }), card(), false)).toBe("Reached · now €9.00");
	});

	it("says when nothing would be told by itself", () => {
		expect(priceAlertNote("above", undefined, card(), true)).toBe("Automatic price refresh is off");
		expect(priceAlertNote("above", alert("above", 20), card(), true)).toBe("Now $10.00 · automatic refresh is off");
		// A reached target is reached whatever the setting.
		expect(priceAlertNote("above", alert("above", 5), card(), true)).toBe("Reached · now $10.00");
	});

	it("says so for a card without a price", () => {
		const unpriced = card({ priceUsd: "", priceUsdFoil: "" });
		expect(priceAlertNote("above", alert("above", 20), unpriced, false)).toBe("No price for this card yet");
	});
});

describe("reachedPriceAlerts", () => {
	it("looks for an 'above' alert in the collection only, and a 'below' one in the wantlist only", () => {
		const alerts = [alert("above", 5), alert("below", 50)];
		expect(reachedPriceAlerts(alerts, [card()], []).map((r) => r.alert.direction)).toEqual(["above"]);
		expect(reachedPriceAlerts(alerts, [], [card()]).map((r) => r.alert.direction)).toEqual(["below"]);
		expect(reachedPriceAlerts(alerts, [card()], [card()]).map((r) => r.alert.direction)).toEqual(["above", "below"]);
	});

	it("says nothing for a printing no longer held, or held in another finish", () => {
		expect(reachedPriceAlerts([alert("above", 5)], [], [])).toEqual([]);
		expect(reachedPriceAlerts([alert("above", 5)], [card({ finish: "foiled" })], [])).toEqual([]);
	});

	it("is one entry for every row of the printing, with the copies added up and a priced row", () => {
		const unpriced = card({ priceUsd: "", priceUsdFoil: "", priceEur: "", priceEurFoil: "", count: 2 });
		const [reached, ...rest] = reachedPriceAlerts([alert("above", 5)], [unpriced, card({ count: 3 })], []);
		expect(rest).toEqual([]);
		expect(reached.copies).toBe(5);
		expect(reached.price).toBe(10);
	});

	it("lists the dearest first within a direction", () => {
		const alerts = [alert("above", 1, { scryfallId: "cheap" }), alert("above", 1, { scryfallId: "dear" })];
		const rows = [card({ scryfallId: "cheap", priceUsd: "2" }), card({ scryfallId: "dear", priceUsd: "200" })];
		expect(reachedPriceAlerts(alerts, rows, []).map((r) => r.row.scryfallId)).toEqual(["dear", "cheap"]);
	});
});

describe("priceAlertOverview", () => {
	const rows = [
		card({ scryfallId: "done", priceUsd: "30" }),
		card({ scryfallId: "near", priceUsd: "19" }),
		card({ scryfallId: "far", priceUsd: "5" }),
		card({ scryfallId: "unpriced", priceUsd: "", priceUsdFoil: "", priceEur: "", priceEurFoil: "" }),
	];
	const above = (scryfallId: string) => alert("above", 20, { scryfallId });

	it("puts every alert in one group: reached, waiting, or no longer held", () => {
		const alerts = [above("far"), above("unpriced"), above("done"), above("sold"), above("near")];
		const o = priceAlertOverview(alerts, rows, []);
		expect(o.reached.map((r) => r.alert.scryfallId)).toEqual(["done"]);
		// The nearest to its target first, a card without a price last.
		expect(o.waiting.map((r) => [r.alert.scryfallId, r.price])).toEqual([["near", 19], ["far", 5], ["unpriced", 0]]);
		expect(o.dormant.map((a) => a.scryfallId)).toEqual(["sold"]);
	});

	it("measures the distance of a wanted card the other way round", () => {
		const below = (scryfallId: string) => alert("below", 4, { scryfallId });
		const o = priceAlertOverview([below("done"), below("far"), below("near")], [], rows);
		expect(o.waiting.map((r) => r.alert.scryfallId)).toEqual(["far", "near", "done"]);
	});

	it("calls an alert gone when its section does not hold that printing and finish", () => {
		const alerts = [alert("above", 20), alert("below", 20), alert("above", 20, { finish: "foiled" })];
		const o = priceAlertOverview(alerts, [card()], []);
		expect(o.waiting.map((r) => r.alert.id)).toEqual([alerts[0].id]);
		expect(o.dormant.map((a) => a.id)).toEqual([alerts[2].id, alerts[1].id]);
		expect(priceAlertOverview([], [card()], [])).toEqual({ reached: [], waiting: [], dormant: [] });
	});
});

describe("findCardIdentity", () => {
	const row = (scryfallId: string, name: string) => ({ scryfallId, name, setCode: "lea", collectorNumber: "1", rarity: "rare", imageUrl: "x", extra: 1 });

	it("takes the first row with the printing, group after group, and only what names it", () => {
		const found = findCardIdentity("b", [[row("a", "A")], [row("b", "Second")], [row("b", "Third")]]);
		expect(found).toEqual({ name: "Second", setCode: "lea", collectorNumber: "1", rarity: "rare", imageUrl: "x" });
		expect(findCardIdentity("z", [[row("a", "A")], []])).toBeUndefined();
	});
});

describe("rearmedPriceAlertIds", () => {
	const at = (usd: string) => card({ priceUsd: usd });
	const above = alert("above", 20);
	const below = alert("below", 20);
	const rearms = (usd: string, a: PriceAlert) =>
		rearmedPriceAlertIds([a], a.direction === "above" ? [at(usd)] : [], a.direction === "below" ? [at(usd)] : []).has(a.id);

	it("'above' arms again from 10 % under the target", () => {
		expect([rearms("25.00", above), rearms("20.00", above), rearms("19.00", above), rearms("18.01", above)]).toEqual([false, false, false, false]);
		expect([rearms("18.00", above), rearms("5.00", above)]).toEqual([true, true]);
	});

	it("'below' arms again from 10 % over the target", () => {
		expect([rearms("15.00", below), rearms("20.00", below), rearms("21.00", below), rearms("21.99", below)]).toEqual([false, false, false, false]);
		expect([rearms("22.00", below), rearms("90.00", below)]).toEqual([true, true]);
	});

	it("compares whole cents, so a small target is not rounded in either direction", () => {
		const small = alert("above", 0.99);
		expect([rearms("0.90", small), rearms("0.89", small)]).toEqual([false, true]);
		const wanted = alert("below", 0.99);
		expect([rearms("1.08", wanted), rearms("1.09", wanted)]).toEqual([false, true]);
	});

	it("takes a price: a card without one, or one no longer held, arms nothing", () => {
		const unpriced = card({ priceUsd: "", priceUsdFoil: "", priceEur: "", priceEurFoil: "" });
		expect(rearmedPriceAlertIds([above], [unpriced], []).size).toBe(0);
		expect(rearmedPriceAlertIds([below], [], [unpriced]).size).toBe(0);
		expect(rearmedPriceAlertIds([above], [], []).size).toBe(0);
		expect(rearmedPriceAlertIds([above], [card({ finish: "foiled", priceUsdFoil: "1.00" })], []).size).toBe(0);
		// Held in the other section only: that is not where this alert looks.
		expect(rearmedPriceAlertIds([above], [], [at("1.00")]).size).toBe(0);
	});

	it("reads the same row as the reached state: a priced one, in the alert's currency", () => {
		const unpriced = card({ priceUsd: "", priceUsdFoil: "", priceEur: "", priceEurFoil: "" });
		expect(rearmedPriceAlertIds([above], [unpriced, at("10.00")], []).has(above.id)).toBe(true);
		const euros = alert("above", 20, { currency: "eur" });
		expect(rearmedPriceAlertIds([euros], [card({ priceEur: "19.00", priceUsd: "1.00" })], []).size).toBe(0);
	});
});

describe("planAnnouncements", () => {
	const a = alert("above", 5);
	const reached = reachedPriceAlerts([a], [card()], []);
	const none = new Set<string>();

	it("tells a reached alert once", () => {
		const first = planAnnouncements([a], reached, {}, none);
		expect(first.fresh).toHaveLength(1);
		const again = planAnnouncements([a], reached, first.told, none);
		expect(again.fresh).toEqual([]);
		expect(again.told).toEqual(first.told);
	});

	it("says nothing more after a dip that did not arm the alert again", () => {
		const told = planAnnouncements([a], reached, {}, none).told;
		const dipped = planAnnouncements([a], [], told, none);
		expect(planAnnouncements([a], reached, dipped.told, none).fresh).toEqual([]);
	});

	it("tells again once the alert was armed again and the price returned", () => {
		const told = planAnnouncements([a], reached, {}, none).told;
		const away = planAnnouncements([a], [], told, new Set([a.id]));
		expect(away.told).toEqual({});
		expect(away.fresh).toEqual([]);
		expect(planAnnouncements([a], reached, away.told, none).fresh).toHaveLength(1);
	});

	it("tells again once the target or its currency changed", () => {
		const told = planAnnouncements([a], reached, {}, none).told;
		for (const changed of [alert("above", 6), alert("above", 5, { currency: "eur" })]) {
			const r = reachedPriceAlerts([changed], [card()], []);
			expect(planAnnouncements([changed], r, told, none).fresh).toHaveLength(1);
		}
	});

	it("forgets what was told about an alert that is gone", () => {
		const told = planAnnouncements([a], reached, {}, none).told;
		expect(planAnnouncements([], [], told, none).told).toEqual({});
	});
});

describe("priceAlertMessage", () => {
	const line = { name: "Sol Ring", direction: "above" as const, price: 31, target: 30, currency: "eur" as const };

	it("gives the price and the target of a single card, with its direction", () => {
		expect(priceAlertMessage([line])).toBe("Price alert: Sol Ring is at €31.00 (your target: €30.00 or more).");
		expect(priceAlertMessage([{ ...line, direction: "below", price: 8, target: 9, currency: "usd" }])).toBe(
			"Price alert: Sol Ring is at $8.00 (your target: $9.00 or less)."
		);
	});

	it("names three of several and counts the rest", () => {
		const many = ["A", "B", "C", "D", "E"].map((name) => ({ ...line, name }));
		expect(priceAlertMessage(many)).toBe("Price alerts: 5 cards reached their target price: A, B, C and 2 more. See Home.");
		expect(priceAlertMessage(many.slice(0, 2))).toBe("Price alerts: 2 cards reached their target price: A, B. See Home.");
	});

	it("has a short line for the notice that shows a list's name above it", () => {
		expect(listNoticeLine({ ...line, list: true, price: 112, target: 100 })).toBe("Worth €112.00 · target €100.00 or more");
		expect(listNoticeLine({ ...line, list: true, direction: "below", price: 45, target: 50, currency: "usd" })).toBe(
			"Costs $45.00 · target $50.00 or less"
		);
	});
});

/* ---------------------------------------------------------------------------- */
/* Alerts on the total of a list or wantlist */
/* ---------------------------------------------------------------------------- */

const onList = (direction: PriceAlertDirection, listId: string, target: number, over: Partial<ListPriceAlert> = {}): ListPriceAlert => ({
	id: listAlertId(direction, listId),
	listId,
	direction,
	target,
	currency: "usd",
	dateModified: 1,
	...over,
});
const inList = (listId: string, usd: string, count = 1, over: Partial<AlertCard> = {}) => ({
	...card({ priceUsd: usd, priceUsdFoil: "", count, ...over }),
	listId,
});

describe("list alerts: what is stored", () => {
	const cardAlert: PriceAlert = {
		id: priceAlertId("above", "s1", "regular"),
		scryfallId: "s1",
		finish: "regular",
		direction: "above",
		target: 5,
		currency: "usd",
		dateModified: 1,
	};
	const listAlert = onList("above", "l1", 100);

	it("keeps the two kinds apart", () => {
		const stored = [cardAlert, listAlert];
		expect(readPriceAlerts(stored)).toEqual([cardAlert]);
		expect(readListAlerts(stored)).toEqual([listAlert]);
	});

	it("ignores a list entry that is not well formed", () => {
		const bad = [
			{ ...listAlert, id: "list:above:other" },
			{ ...listAlert, target: 0 },
			{ ...listAlert, target: "100" },
			{ ...listAlert, currency: "gbp" },
			{ ...listAlert, listId: 4 },
			{ ...listAlert, direction: "sideways" },
			null,
		];
		expect(readListAlerts(bad)).toEqual([]);
		expect(readListAlerts(undefined)).toEqual([]);
	});

	it("changing one kind leaves the other and anything unknown where it is", () => {
		const unknown = { id: "from-a-newer-version" };
		const stored = [cardAlert, unknown, listAlert];
		expect(withPriceAlert(stored, listAlert.id, null)).toEqual([cardAlert, unknown]);
		expect(withPriceAlert(stored, cardAlert.id, null)).toEqual([unknown, listAlert]);
	});
});

describe("list alerts: the total and what prices did to it", () => {
	it("is the sum the header of an open list shows", () => {
		const rows = [
			card({ priceUsd: "10.00", count: 3 }),
			card({ finish: "foiled", priceUsdFoil: "30.00", count: 2 }),
			card({ finish: "proxy", count: 9 }),
			card({ priceUsd: "", count: 1 }),
		];
		expect(rowsTotal(rows, "usd")).toBe(90);
		expect(rowsTotal([card({ priceEur: "9.00", count: 2 })], "eur")).toBe(18);
	});

	it("counts a card that gained or lost its price the same at both ends", () => {
		expect(
			listTotalMove([
				{ before: 10, after: 12, count: 2 },
				{ before: 0, after: 50, count: 1 }, // gained
				{ before: 7, after: 0, count: 3 }, // lost
			])
		).toEqual({ before: 20 + 50 + 21, after: 24 + 50 + 21 });
	});

	it("says whether prices took the total to the target", () => {
		const above = onList("above", "l1", 100);
		expect(crossedByPrices(above, { before: 99.99, after: 100 })).toBe(true);
		expect(crossedByPrices(above, { before: 100, after: 120 })).toBe(false); // already there
		expect(crossedByPrices(above, { before: 80, after: 99 })).toBe(false);
		expect(crossedByPrices(above, { before: 120, after: 90 })).toBe(false);
		expect(crossedByPrices(above, { before: 0, after: 150 })).toBe(false); // nothing was priced

		const below = onList("below", "w1", 50);
		expect(crossedByPrices(below, { before: 50.01, after: 50 })).toBe(true);
		expect(crossedByPrices(below, { before: 50, after: 40 })).toBe(false); // already there
		expect(crossedByPrices(below, { before: 60, after: 0 })).toBe(false); // nothing is priced now
		expect(crossedByPrices(below, { before: 40, after: 60 })).toBe(false);
	});
});

describe("listAlertOverview", () => {
	const lists = [
		{ id: "l1", name: "Binder" },
		{ id: "l2", name: "Bulk" },
		{ id: "l3", name: "Empty" },
	];
	const wantlists = [
		{ id: "w1", name: "Deck wants" },
		{ id: "w2", name: "Nothing yet" },
	];
	const collection = [inList("l1", "60.00", 2), inList("l2", "1.00", 5), inList("l2", "", 4)];
	const wanted = [inList("w1", "20.00", 2)];

	it("sorts each alert by where it stands, collection lists first", () => {
		const overview = listAlertOverview(
			[
				onList("above", "l1", 100),
				onList("above", "l2", 100),
				onList("above", "l3", 1),
				onList("above", "gone", 1),
				onList("below", "w1", 45),
				onList("below", "w2", 45),
			],
			lists,
			collection,
			wantlists,
			wanted
		);
		const names = (entries: { name?: string }[]) => entries.map((e) => e.name);
		expect(names(overview.reached)).toEqual(["Binder", "Deck wants"]);
		// The nearest to its target first; an empty list and an empty wantlist are not "there", and come last.
		expect(names(overview.waiting)).toEqual(["Bulk", "Empty", "Nothing yet"]);
		expect(overview.dormant.map((e) => e.alert.listId)).toEqual(["gone"]);
		expect(overview.reached[0]).toMatchObject({ total: 120, copies: 2 });
		expect(overview.waiting[0]).toMatchObject({ total: 5, copies: 9 });
	});

	it("looks for a list's cards in its own section", () => {
		// Same ids in both sections: a wantlist alert must not read the collection.
		const overview = listAlertOverview(
			[onList("below", "x", 10)],
			[{ id: "x", name: "A list" }],
			[inList("x", "500.00")],
			[{ id: "x", name: "A wantlist" }],
			[inList("x", "8.00")]
		);
		expect(overview.reached).toHaveLength(1);
		expect(overview.reached[0]).toMatchObject({ name: "A wantlist", total: 8 });
	});
});

describe("rearmedListAlertIds", () => {
	const entry = (alert: ListPriceAlert, total: number) => ({ alert, name: "x", total, copies: 1 });

	it("arms again 10 % back from the target, now or before the refresh", () => {
		const above = onList("above", "l1", 100);
		expect(rearmedListAlertIds([entry(above, 90)], undefined).has(above.id)).toBe(true);
		expect(rearmedListAlertIds([entry(above, 90.01)], undefined).size).toBe(0);
		expect(rearmedListAlertIds([entry(above, 110)], new Map([[above.id, { before: 85, after: 110 }]])).has(above.id)).toBe(true);
		expect(rearmedListAlertIds([entry(above, 110)], new Map([[above.id, { before: 99, after: 110 }]])).size).toBe(0);

		const below = onList("below", "w1", 100);
		expect(rearmedListAlertIds([entry(below, 110)], undefined).has(below.id)).toBe(true);
		expect(rearmedListAlertIds([entry(below, 109.99)], undefined).size).toBe(0);
	});

	it("does not take a total without any price as a way back", () => {
		const above = onList("above", "l1", 100);
		expect(rearmedListAlertIds([entry(above, 0)], undefined).size).toBe(0);
	});
});

describe("listAlertNote", () => {
	const above = onList("above", "l1", 100);

	it("shows the total before a target is typed", () => {
		expect(listAlertNote(undefined, 42, "usd", 0, false)).toBe("Total now $42.00");
		expect(listAlertNote(undefined, 42, "eur", 3, false)).toBe("Total now €42.00 · 3 without a price");
		expect(listAlertNote(undefined, 0, "usd", 2, false)).toBe("Nothing in it has a price yet");
		expect(listAlertNote(undefined, 42, "usd", 0, true)).toBe("Automatic price refresh is off");
	});

	it("says where the total stands against the target", () => {
		expect(listAlertNote(above, 120, "usd", 0, false)).toBe("Reached · now $120.00");
		expect(listAlertNote(above, 90, "usd", 1, false)).toBe("Waiting · now $90.00 · 1 without a price");
		expect(listAlertNote(above, 90, "usd", 0, true)).toBe("Total now $90.00 · automatic refresh is off");
		expect(listAlertNote(above, 0, "usd", 0, false)).toBe("Nothing in it has a price yet");
		// In the currency of the alert, whatever is displayed since.
		expect(listAlertNote(onList("above", "l1", 100, { currency: "eur" }), 120, "usd", 0, false)).toBe("Reached · now €120.00");
	});
});

describe("priceAlertMessage with lists", () => {
	const list = { name: "Binder", direction: "above" as const, price: 120, target: 100, currency: "usd" as const, list: true };
	const wants = { name: "Wants", direction: "below" as const, price: 45, target: 50, currency: "eur" as const, list: true };
	const one = { name: "Sol Ring", direction: "above" as const, price: 3, target: 2, currency: "usd" as const };

	it("names a list's total and a wantlist's cost", () => {
		expect(priceAlertMessage([list])).toBe("Price alert: list “Binder” is worth $120.00 (your target: $100.00 or more).");
		expect(priceAlertMessage([wants])).toBe("Price alert: wantlist “Wants” costs €45.00 (your target: €50.00 or less).");
	});

	it("counts them with the cards as targets", () => {
		expect(priceAlertMessage([list, wants, one])).toBe("Price alerts: 3 targets reached: list “Binder”, wantlist “Wants”, Sol Ring. See Home.");
		expect(priceAlertMessage([one, { ...one, name: "Mox" }])).toBe("Price alerts: 2 cards reached their target price: Sol Ring, Mox. See Home.");
	});
});
