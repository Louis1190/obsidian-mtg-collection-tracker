// The real entry of the card recognition (entry.ts): what the plugin's start asks of it. The look for a webcam itself is availability.ts's, tested there.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type MTGCollectionPlugin from "../plugin";

const h = vi.hoisted(() => ({ stopWatching: vi.fn(), watch: vi.fn(), useNames: vi.fn(), names: vi.fn() }));
vi.mock("obsidian", () => ({ Platform: { isMobileApp: false } }));
vi.mock("./availability", () => ({ watchWebcam: h.watch }));
vi.mock("./shared", () => ({ stopSharedCardRecognition: vi.fn(async () => {}), useDownloadedNames: h.useNames }));
vi.mock("./ui/fingerprint-base", () => ({ stopFingerprintBase: vi.fn(), fingerprintBaseOf: () => ({ names: h.names }) }));
vi.mock("./ui/add-cards-scan", () => ({ AddCardsScan: class {} }));
vi.mock("./ui/setting-rows", () => ({ cardRecognitionSettingRows: () => [] }));

import { startCardRecognition } from "./entry";

beforeEach(() => {
	h.stopWatching.mockReset();
	h.watch.mockReset();
	h.watch.mockReturnValue(h.stopWatching);
});

describe("startCardRecognition", () => {
	it("starts looking for a webcam and hands the plugin what stops the look, so it ends with the plugin", () => {
		const register = vi.fn();
		startCardRecognition({ register } as unknown as MTGCollectionPlugin);
		expect(h.watch).toHaveBeenCalledTimes(1);
		expect(register).toHaveBeenCalledTimes(1);
		expect(register).toHaveBeenCalledWith(h.stopWatching);
	});

	it("tells the title reader where a downloaded list of card names is, and reads nothing before it is asked", async () => {
		startCardRecognition({ register: vi.fn() } as unknown as MTGCollectionPlugin);
		expect(h.names).not.toHaveBeenCalled();
		h.names.mockResolvedValue({ date: "2027-02-08", text: "Some Card" });
		const source = h.useNames.mock.calls.at(-1)![0] as (after: string) => Promise<unknown>;
		await expect(source("2026-11-17")).resolves.toEqual({ date: "2027-02-08", text: "Some Card" });
		expect(h.names).toHaveBeenCalledWith("2026-11-17");
	});
});
