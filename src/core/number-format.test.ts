import { describe, expect, it } from "vitest";
import { formatCount, groupThousands } from "./number-format";

describe("groupThousands", () => {
	it("separates every group of three digits of the whole part", () => {
		expect(groupThousands("1000")).toBe("1,000");
		expect(groupThousands("3588.39")).toBe("3,588.39");
		expect(groupThousands("202315.35")).toBe("202,315.35");
		expect(groupThousands("1234567")).toBe("1,234,567");
	});

	it("leaves the decimals alone, however long", () => {
		expect(groupThousands("0.123456")).toBe("0.123456");
		expect(groupThousands("12.")).toBe("12.");
	});

	it("leaves a small number as it is", () => {
		for (const value of ["0", "7", "999", "999.99", "0.05"]) expect(groupThousands(value)).toBe(value);
	});

	it("keeps the minus sign in front", () => {
		expect(groupThousands("-1000")).toBe("-1,000");
		expect(groupThousands("-999")).toBe("-999");
	});

	it("gives back what is not a plain decimal", () => {
		for (const value of ["", "—", "1,000", "1e21", "NaN", "Infinity"]) expect(groupThousands(value)).toBe(value);
	});
});

describe("formatCount", () => {
	it("writes a count with its separators", () => {
		expect(formatCount(0)).toBe("0");
		expect(formatCount(6778)).toBe("6,778");
		expect(formatCount(1000000)).toBe("1,000,000");
	});
});
