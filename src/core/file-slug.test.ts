import { describe, expect, it } from "vitest";
import { fileSlug } from "./file-slug";

describe("fileSlug", () => {
	it("keeps what it always kept", () => {
		expect(fileSlug("Commander bulk", "list")).toBe("commander-bulk");
		expect(fileSlug("Lorwyn (2007)", "list")).toBe("lorwyn-2007");
	});
	it("keeps accented letters and other alphabets", () => {
		expect(fileSlug("Créatures à échanger", "list")).toBe("créatures-à-échanger");
		expect(fileSlug("Драконы", "list")).toBe("драконы");
		expect(fileSlug("ドラゴン 2", "list")).toBe("ドラゴン-2");
		// The same name typed with a separate accent gives the same file name.
		expect(fileSlug("Énergie".normalize("NFD"), "list")).toBe("énergie");
	});
	it("takes the fallback when nothing is left", () => {
		expect(fileSlug("★★★", "deck")).toBe("deck");
		expect(fileSlug("", "wantlist")).toBe("wantlist");
	});
	it("leaves no character a file name refuses, and stays short", () => {
		expect(fileSlug('a/b\\c:d*e?f"g<h>i|j', "list")).toBe("a-b-c-d-e-f-g-h-i-j");
		expect(Array.from(fileSlug("龍".repeat(200), "list"))).toHaveLength(60);
		expect(fileSlug(`${"a".repeat(59)} b`, "list")).toBe("a".repeat(59));
	});
});
