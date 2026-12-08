import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backupAtStartup, exportBackup, lastBackupHere, maybeAutoBackup, parseBackupFile, pruneAutoBackups, listBackupFiles, restoreBackup, runAutoBackup } from "./backup";
import {
	Obj,
	deliver,
	card,
	deckCard,
	setNow,
	seededDevice,
	cloneDevice,
	disposeDevices,
	FakeGithub,
	enableGithub,
	ghState,
} from "./__tests__/sync-test-harness";

// Backups on devices that are synchronised: writing one must not disturb the sync, and restoring one must hold on every
// device. Same fake devices as the sync tests, with a small fake vault of their own for the backup files.
const mocks = vi.hoisted(() => ({ gh: null as unknown as FakeGithub }));

vi.mock("obsidian", () => {
	class TFile {
		stat = { mtime: 0, size: 0 };
		constructor(public path: string) {}
		get name() {
			return this.path.split("/").pop()!;
		}
	}
	class TFolder {
		children: unknown[] = [];
		constructor(public path: string) {}
	}
	return {
		TFile,
		TFolder,
		Notice: class {},
		Platform: { isIosApp: false, isAndroidApp: false },
		requestUrl: (p: Parameters<FakeGithub["request"]>[0]) => mocks.gh.request(p),
		arrayBufferToBase64: (b: ArrayBuffer) => Buffer.from(b).toString("base64"),
		normalizePath: (p: string) => p.replace(/[\\/]+/g, "/").replace(/^\/+|\/+$/g, ""),
	};
});

import { TFile, TFolder } from "obsidian";

vi.stubGlobal("window", globalThis);

let gh: FakeGithub;
beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.parse("2026-12-01T10:00:00Z"));
	gh = new FakeGithub();
	mocks.gh = gh;
});
afterEach(() => {
	disposeDevices();
	vi.useRealTimers();
});

const DAY = 86_400_000;
const later = (ms = 60_000) => setNow(Date.now() + ms);

// A vault of this device's own: just the backup folder.
function giveVault(dev: Obj) {
	const folder = new (TFolder as any)("MTG Backups");
	const texts = new Map<string, string>();
	let exists = false;
	const find = (path: string) => (path === folder.path ? (exists ? folder : null) : (folder.children.find((f: any) => f.path === path) ?? null));
	Object.assign(dev.app.vault, {
		getAbstractFileByPath: find,
		createFolder: async () => void (exists = true),
		create: async (path: string, text: string) => {
			exists = true;
			const file = new (TFile as any)(path);
			file.stat = { mtime: Date.now(), size: text.length };
			folder.children.push(file);
			texts.set(path, text);
		},
		modify: async (file: any, text: string) => {
			file.stat = { mtime: Date.now(), size: text.length };
			texts.set(file.path, text);
		},
	});
	dev.app.fileManager = { trashFile: async (file: any) => void (folder.children = folder.children.filter((f: any) => f !== file)) };
	dev.manifest.version = "test";
	const fns = { exportBackup, parseBackupFile, restoreBackup, runAutoBackup, maybeAutoBackup, backupAtStartup, lastBackupHere, listBackupFiles, pruneAutoBackups };
	for (const [k, fn] of Object.entries(fns)) dev[k] = (fn as (...a: any[]) => any).bind(dev);
	dev.runSettingsMigrations = async () => {};
	dev.refreshAppearance = () => {};
	dev.refreshCollectionRibbonIcon = () => {};
	// saveSettings without its debounce.
	dev.saveSettings = async () => {
		dev.saveDeviceLocalSettings();
		dev.markGithubDirty();
		await dev.persistSettings();
	};
	dev.backupTexts = texts;
	return dev;
}

const sync = async (dev: Obj) => {
	await dev.githubSync("manual");
	await dev.persistChain;
};

// What a person would call "my data": no dates, no prices.
const view = (s: Obj) => ({
	collection: s.collection.map((c: Obj) => `${c.id}x${c.count}`).sort(),
	wantlist: s.wantlist.map((c: Obj) => `${c.id}x${c.count}`).sort(),
	lists: s.lists.map((l: Obj) => `${l.id}:${l.name}`).sort(),
	decks: s.decks.map((d: Obj) => `${d.id}:${d.name}:${d.cards.map((c: Obj) => `${c.scryfallId}x${c.count}`).sort().join(",")}`).sort(),
});

async function firstDevice() {
	const dev = await seededDevice([card("a"), card("b"), card("c")], Date.now());
	Object.assign(dev.settings, {
		lists: [{ id: "L", name: "One", dateModified: 100 }],
		wantlist: [card("w1"), card("w2")],
		decks: [{ id: "D", name: "Deck", dateModified: 100, cards: [deckCard("x"), deckCard("y")] }],
	});
	await dev.persistSettings();
	return giveVault(dev);
}

// What happens after the backup: one card of each kind goes, one changes, one arrives, a list is renamed.
async function change(dev: Obj) {
	later(DAY);
	const s = dev.settings;
	s.collection = s.collection.filter((c: Obj) => c.id !== "a");
	Object.assign(s.collection.find((c: Obj) => c.id === "b"), { count: 5, dateModified: Date.now() });
	s.collection.push(card("d", { dateAdded: Date.now(), dateModified: Date.now() }));
	s.wantlist = s.wantlist.filter((c: Obj) => c.id !== "w1");
	Object.assign(s.wantlist.find((c: Obj) => c.id === "w2"), { count: 3, dateModified: Date.now() });
	s.lists[0].name = "Renamed";
	s.decks[0].cards = s.decks[0].cards.filter((c: Obj) => c.scryfallId !== "x");
	Object.assign(s.decks[0].cards[0], { count: 4, dateModified: Date.now() });
	await dev.saveSettings();
}

describe("restoring a backup on synchronised devices", () => {
	it("holds on every device with the GitHub sync", async () => {
		const a = await firstDevice();
		enableGithub(a, gh);
		await sync(a);
		const b = giveVault(await cloneDevice(a));
		enableGithub(b, gh);
		await sync(b);
		const backup = a.exportBackup();
		const wanted = view(a.settings);

		await change(b);
		await sync(b);
		await sync(a);
		expect(view(a.settings)).toEqual(view(b.settings));

		later();
		const parsed = a.parseBackupFile(backup);
		await a.restoreBackup(parsed.settings);
		await sync(a);
		await sync(b);
		await sync(a);

		expect(view(a.settings)).toEqual(wanted);
		expect(view(b.settings)).toEqual(wanted);
		expect(view(ghState(gh))).toEqual(wanted);
	});

	it("brings back a whole list, deck and wantlist deleted since, and a shared setting changed since", async () => {
		const a = await firstDevice();
		a.settings.wantlists = [...a.settings.wantlists, { id: "W", name: "Wanted", dateModified: 100 }];
		a.settings.wantlist.push(card("w3", { listId: "W" }));
		a.settings.priceCurrency = "eur";
		await a.saveSettings();
		enableGithub(a, gh);
		await sync(a);
		const b = giveVault(await cloneDevice(a));
		enableGithub(b, gh);
		await sync(b);
		const backup = a.exportBackup();
		const wanted = view(a.settings);
		const wantedNames = a.settings.wantlists.map((w: Obj) => w.id).sort();

		later(DAY);
		b.settings.lists = b.settings.lists.filter((l: Obj) => l.id !== "L");
		b.settings.collection = [];
		b.settings.decks = [];
		b.settings.wantlists = b.settings.wantlists.filter((w: Obj) => w.id !== "W");
		b.settings.wantlist = b.settings.wantlist.filter((c: Obj) => c.listId !== "W");
		b.settings.priceCurrency = "usd";
		await b.saveSettings();
		await sync(b);
		await sync(a);
		expect(a.settings.decks).toEqual([]);
		expect(a.settings.priceCurrency).toBe("usd");

		later();
		await a.restoreBackup(a.parseBackupFile(backup).settings);
		await sync(a);
		await sync(b);
		await sync(a);
		await sync(b);

		for (const s of [a.settings, b.settings]) {
			expect(view(s)).toEqual(wanted);
			expect(s.wantlists.map((w: Obj) => w.id).sort()).toEqual(wantedNames);
			expect(s.priceCurrency).toBe("eur");
		}
	});

	it("holds on every device when the vault sync carries data.json", async () => {
		const a = await firstDevice();
		const b = giveVault(await cloneDevice(a));
		const backup = a.exportBackup();
		const wanted = view(a.settings);

		await change(b);
		deliver(b.fs, a.fs);
		await a.checkForExternalChange("poll");
		expect(view(a.settings)).toEqual(view(b.settings));

		later();
		await a.restoreBackup(a.parseBackupFile(backup).settings);
		later();
		deliver(a.fs, b.fs);
		await b.checkForExternalChange("poll");
		later();
		deliver(b.fs, a.fs);
		await a.checkForExternalChange("poll");

		expect(view(a.settings)).toEqual(wanted);
		expect(view(b.settings)).toEqual(wanted);
	});

	it("does not bring back a card deleted here just before, and unknown to the backup", async () => {
		const a = await firstDevice();
		enableGithub(a, gh);
		await sync(a);
		const backup = a.exportBackup();
		later(DAY);
		a.settings.collection.push(card("late", { dateAdded: Date.now(), dateModified: Date.now() }));
		await a.saveSettings();
		await sync(a);
		const b = giveVault(await cloneDevice(a));
		enableGithub(b, gh);
		await sync(b);
		later();
		a.settings.collection = a.settings.collection.filter((c: Obj) => c.id !== "late");
		await a.saveSettings();

		// Restored before that deletion has left this device: the other one still holds the card.
		later();
		await a.restoreBackup(a.parseBackupFile(backup).settings);
		await sync(a);
		await sync(b);
		await sync(a);

		expect(view(a.settings).collection).toEqual(["ax1", "bx1", "cx1"]);
		expect(view(b.settings).collection).toEqual(["ax1", "bx1", "cx1"]);
	});

	it("leaves an unchanged card its date, so that nothing is sent for it and the sort by date keeps its order", async () => {
		const a = await firstDevice();
		const backup = a.exportBackup();
		later(DAY);
		Object.assign(a.settings.collection.find((c: Obj) => c.id === "b"), { count: 5, dateModified: Date.now() });
		await a.saveSettings();
		later();
		const restoredAt = Date.now();

		await a.restoreBackup(a.parseBackupFile(backup).settings);

		const dates = Object.fromEntries(a.settings.collection.map((c: Obj) => [c.id, c.dateModified]));
		expect(dates).toEqual({ a: 100, b: restoredAt, c: 100 });
		expect(a.settings.decks[0].cards.map((c: Obj) => c.dateModified)).toEqual([100, 100]);
	});

	it("keeps this device's own sync, folder and display settings, whichever device wrote the file", async () => {
		const other = await firstDevice();
		other.settings.colorScheme = "light";
		const backup = other.exportBackup();

		const a = await firstDevice();
		enableGithub(a, gh);
		a.settings.colorScheme = "dark";
		a.settings.lastDeviceAutoBackup = 123;
		await a.restoreBackup(a.parseBackupFile(backup).settings);

		expect(a.settings.githubSyncEnabled).toBe(true);
		expect(a.settings.githubRepo).toBe(gh.repo);
		expect(a.settings.githubPath).toBe("mtg-collection");
		expect(a.settings.colorScheme).toBe("dark");
		expect(a.settings.lastDeviceAutoBackup).toBe(123);
	});
});

describe("automatic backups on synchronised devices", () => {
	it("the one made at start waits for the first exchange, and holds what the other device did", async () => {
		const a = await firstDevice();
		enableGithub(a, gh);
		await sync(a);
		const b = giveVault(await cloneDevice(a));
		enableGithub(b, gh);
		await sync(b);
		await change(a);
		await sync(a);

		// B starts: the exchange is under way when the backup is asked for.
		void b.githubSync("startup");
		await b.backupAtStartup();

		const [text] = [...b.backupTexts.values()] as string[];
		expect(view(JSON.parse(text).settings)).toEqual(view(a.settings));
	});

	it("is still made at start when GitHub cannot be reached", async () => {
		const a = await firstDevice();
		enableGithub(a, gh);
		gh.offline = true;
		void a.githubSync("startup");
		await a.backupAtStartup();
		expect(a.backupTexts.size).toBe(1);
	});

	it("each device writes its own, and writing one changes nothing on GitHub or on the other device", async () => {
		const a = await firstDevice();
		enableGithub(a, gh);
		await sync(a);
		const b = giveVault(await cloneDevice(a));
		enableGithub(b, gh);
		await sync(b);

		await a.maybeAutoBackup();
		await sync(a);
		await sync(b);
		const puts = gh.count("PUT");
		const before = view(b.settings);

		later(DAY);
		await b.maybeAutoBackup();
		await sync(b);
		await sync(a);
		await sync(b);

		expect(a.backupTexts.size).toBe(1);
		expect(b.backupTexts.size).toBe(1);
		expect(gh.count("PUT")).toBe(puts);
		expect(view(b.settings)).toEqual(before);
		expect(view(a.settings)).toEqual(before);
	});
});
