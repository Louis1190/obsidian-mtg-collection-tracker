import { describe, expect, it } from "vitest";
import { formatImportSummary } from "./import-summary";

describe("formatImportSummary", () => {
	it("says how many were added and updated, and nothing about missing lines when there are none", () => {
		expect(formatImportSummary(12, 3, 0, "not found")).toBe("12 added, 3 updated");
	});

	it("appends the missing count with the label of the import", () => {
		expect(formatImportSummary(12, 3, 2, "not found")).toBe("12 added, 3 updated, 2 not found");
		expect(formatImportSummary(0, 0, 5, "skipped")).toBe("0 added, 0 updated, 5 skipped");
	});

	it("leaves out the updated part when the import only adds (decklist into a deck)", () => {
		expect(formatImportSummary(60, undefined, 0, "not found")).toBe("60 added");
		expect(formatImportSummary(58, undefined, 2, "not found")).toBe("58 added, 2 not found");
	});

	it("says in how many lists the cards went when the file chose them, in the singular for one", () => {
		expect(formatImportSummary(3393, 0, 0, "not found", 95)).toBe("3,393 added in 95 lists, 0 updated");
		expect(formatImportSummary(59, 2, 1, "not found", 1)).toBe("59 added in 1 list, 2 updated, 1 not found");
		expect(formatImportSummary(5, 0, 0, "not found", 0)).toBe("5 added in 0 lists, 0 updated");
	});

	it("says nothing about lists when the import went to a list the person chose", () => {
		expect(formatImportSummary(12, 3, 0, "not found", undefined)).toBe("12 added, 3 updated");
	});
});
