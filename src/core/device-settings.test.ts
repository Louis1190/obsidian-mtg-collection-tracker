import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS } from "./data-model";
import { DEVICE_LOCAL_KEYS, omitDeviceLocal, pickDeviceLocal } from "./device-settings";

describe("DEVICE_LOCAL_KEYS", () => {
	// A typo here wouldn't raise any error: the targeted key would simply stay synced
	// across devices. Hence this cross-check with the data model.
	// Plain: loadDeviceLocalSettings takes a stored value back only when its `typeof` is the default's.
	it("only names settings that exist, with a plain (string/boolean/number) default", () => {
		for (const k of DEVICE_LOCAL_KEYS) {
			expect(Object.keys(DEFAULT_SETTINGS), `${k} is not a setting`).toContain(k);
			const type = typeof (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[k];
			expect(["string", "boolean", "number"], `${k} is a ${type}`).toContain(type);
		}
	});

	// The colour scheme is a choice of the screen in front of the person (a phone in the sun, a laptop at night), like the view modes;
	// the accent colour stays shared on purpose (it is in the list of shared keys below).
	it("holds the colour scheme: it is chosen per device", () => {
		expect(DEVICE_LOCAL_KEYS.has("colorScheme")).toBe(true);
		expect(DEFAULT_SETTINGS.colorScheme).toBe("auto");
		expect(DEVICE_LOCAL_KEYS.has("colorTheme")).toBe(true);
		expect(DEFAULT_SETTINGS.colorTheme).toBe("default");
	});

	it("keeps configuration (the settings tab) and data shared", () => {
		for (const k of [
			"collection",
			"decks",
			"lists",
			"wantlist",
			"wantlists",
			"savedSearchFilters",
			"accentColor",
			"priceCurrency",
			"customIconSvg",
			"cardbaseApiKey",
			"autoBackupIntervalHours",
			"priceRefreshIntervalHours",
		]) {
			expect(DEVICE_LOCAL_KEYS.has(k), k).toBe(false);
		}
	});
});

describe("omitDeviceLocal / pickDeviceLocal", () => {
	const s = { collection: [1], collectionViewMode: "card", navCollapsed: true, priceCurrency: "eur" };

	it("splits a settings object into what is synced and what stays on the device", () => {
		expect(omitDeviceLocal(s)).toEqual({ collection: [1], priceCurrency: "eur" });
		expect(pickDeviceLocal(s)).toEqual({ collectionViewMode: "card", navCollapsed: true });
	});

	it("does not mutate its input and shares the entity arrays", () => {
		const out = omitDeviceLocal(s);
		expect(out.collection).toBe(s.collection);
		expect(s.collectionViewMode).toBe("card");
	});

	it("skips a device-local key that is not set", () => {
		expect(pickDeviceLocal({ priceCurrency: "usd" })).toEqual({});
	});
});
