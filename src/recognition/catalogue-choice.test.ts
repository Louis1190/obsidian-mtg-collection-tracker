// Which list of card names the title reader reads with: the one built into the plugin, or a later one downloaded since (catalogue.ts `CatalogueChoice`).
import { describe, expect, it, vi } from "vitest";
import { CatalogueChoice, NAMES_SLACK, type NamesSource } from "./catalogue";

const list = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix} number ${i}`).join("\n");
const BUILT = 600;

function choice() {
	const text = vi.fn(async () => list(BUILT, "Built"));
	return { text, names: new CatalogueChoice({ date: "2026-11-17", cards: BUILT, languages: ["fr"], text }) };
}
/** A source holding one list, which answers only for a day before its own (as the one of the plugin does). */
function holding(date: string, cards: number): ReturnType<typeof vi.fn> & NamesSource {
	return vi.fn(async (after: string) => (date > after ? { date, text: list(cards, "Newer") } : null)) as never;
}

describe("CatalogueChoice", () => {
	it("reads the built-in list when there is no other, once", async () => {
		const { names, text } = choice();
		const first = await names.get();
		expect(first.rows).toHaveLength(BUILT);
		expect(await names.get()).toBe(first);
		expect(text).toHaveBeenCalledTimes(1);
		expect(names.date).toBe("2026-11-17");
	});

	it("takes a later list, without unpacking the built-in one, and says its day", async () => {
		const { names, text } = choice();
		names.source = holding("2027-02-08", BUILT + 300);
		expect((await names.get()).rows).toHaveLength(BUILT + 300);
		expect(names.date).toBe("2027-02-08");
		expect(text).not.toHaveBeenCalled();
	});

	it("takes a list that arrives after a first reading, and parses it once", async () => {
		const { names } = choice();
		const built = await names.get();
		const source = holding("2027-02-08", BUILT + 1);
		names.source = source;
		const newer = await names.get();
		expect(newer).not.toBe(built);
		expect(newer.rows).toHaveLength(BUILT + 1);
		expect(await names.get()).toBe(newer);
		expect(source.mock.calls.map((c) => c[0])).toEqual(["2026-11-17", "2027-02-08"]);
	});

	it("keeps the built-in list against an earlier one (a plugin updated since)", async () => {
		const { names } = choice();
		names.source = holding("2026-10-01", BUILT + 5);
		expect((await names.get()).rows[0].english).toBe("Built number 0");
	});

	it("refuses a list much shorter than the built-in one, and does not ask for it again", async () => {
		const { names } = choice();
		const source = holding("2027-02-08", BUILT - NAMES_SLACK - 1);
		names.source = source;
		expect((await names.get()).rows).toHaveLength(BUILT);
		await names.get();
		expect(names.date).toBe("2026-11-17");
		expect(source.mock.calls.map((c) => c[0])).toEqual(["2026-11-17", "2027-02-08"]);
	});

	it("two readings asked together share one list; after `drop` it is read again", async () => {
		const { names, text } = choice();
		const [a, b] = await Promise.all([names.get(), names.get()]);
		expect(a).toBe(b);
		names.drop();
		expect(await names.get()).not.toBe(a);
		expect(text).toHaveBeenCalledTimes(2);
	});

	it("a failure is not kept", async () => {
		const { names, text } = choice();
		text.mockRejectedValueOnce(new Error("broken"));
		await expect(names.get()).rejects.toThrow("broken");
		expect((await names.get()).rows).toHaveLength(BUILT);
	});
});
