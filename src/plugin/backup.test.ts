import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => {
	class TFile {
		constructor(public path: string, public stat: { mtime: number; size: number }) {}
		get name() {
			return this.path.split("/").pop()!;
		}
	}
	class TFolder {
		children: unknown[] = [];
		constructor(public path: string) {}
	}
	return { TFile, TFolder, normalizePath: (p: string) => p.replace(/[\\/]+/g, "/").replace(/^\/|\/$/g, "") };
});

import { TFile, TFolder } from "obsidian";
import { backupFolderPath, exportBackup, lastBackupHere, listBackupFiles, maybeAutoBackup, parseBackupFile, pruneAutoBackups, readBackupFile, restoreBackup, runAutoBackup } from "./backup";
import type MTGCollectionPlugin from "../plugin";

// The real Obsidian classes have no usable constructor here: we build those of the mock above.
const makeFile = (path: string, stat: { mtime: number; size: number }) => new (TFile as unknown as new (p: string, s: unknown) => TFile)(path, stat);
const makeFolder = (path: string) => new (TFolder as unknown as new (p: string) => TFolder)(path);

// A fake vault: a backups folder with two files and a subfolder, and the reading of a file.
function fakePlugin(folderSetting: string, entries: Record<string, unknown>) {
	const folder = makeFolder("MTG Backups");
	folder.children = [
		makeFile("MTG Backups/mtg-collection-backup-auto-2026-10-05.json", { mtime: 5, size: 111 }),
		makeFile("MTG Backups/notes.txt", { mtime: 1, size: 3 }),
		makeFolder("MTG Backups/old"),
	];
	const read = vi.fn(async (file: TFile) => `content of ${file.path}`);
	const plugin = {
		settings: { autoBackupFolder: folderSetting },
		app: { vault: { getAbstractFileByPath: (path: string) => (path === "MTG Backups" ? folder : entries[path] ?? null), read } },
	};
	return { plugin: plugin as unknown as MTGCollectionPlugin, read };
}

describe("backupFolderPath", () => {
	it("uses the setting, normalised, and falls back to the default name when it is blank", () => {
		expect(backupFolderPath({ settings: { autoBackupFolder: " Sauvegardes//MTG/ " } } as MTGCollectionPlugin)).toBe("Sauvegardes/MTG");
		expect(backupFolderPath({ settings: { autoBackupFolder: "   " } } as MTGCollectionPlugin)).toBe("MTG Backups");
	});
});

describe("listBackupFiles", () => {
	it("returns the files of the backup folder (not its sub-folders) with their name, date and size", () => {
		const { plugin } = fakePlugin("MTG Backups", {});
		expect(listBackupFiles.call(plugin)).toEqual([
			{ path: "MTG Backups/mtg-collection-backup-auto-2026-10-05.json", name: "mtg-collection-backup-auto-2026-10-05.json", mtime: 5, size: 111 },
			{ path: "MTG Backups/notes.txt", name: "notes.txt", mtime: 1, size: 3 },
		]);
	});

	it("is empty, not an error, when the folder does not exist (yet)", () => {
		const { plugin } = fakePlugin("Elsewhere", {});
		expect(listBackupFiles.call(plugin)).toEqual([]);
	});
});

describe("readBackupFile", () => {
	it("reads the file through the Vault API", async () => {
		const file = makeFile("MTG Backups/b.json", { mtime: 1, size: 1 });
		const { plugin, read } = fakePlugin("MTG Backups", { "MTG Backups/b.json": file });
		await expect(readBackupFile.call(plugin, "MTG Backups/b.json")).resolves.toBe("content of MTG Backups/b.json");
		expect(read).toHaveBeenCalledTimes(1);
	});

	it("says so when the file is gone (deleted between the list and the click)", async () => {
		const { plugin } = fakePlugin("MTG Backups", {});
		await expect(readBackupFile.call(plugin, "MTG Backups/gone.json")).rejects.toThrow("no longer exists");
	});
});

describe("restoreBackup and the value history", () => {
	const point = (day: string, usd: number, dateModified = 1000) => ({ day, usd, eur: usd, cards: 5, dateModified });

	function restoring(current: unknown) {
		const plugin = {
			settings: { cardbaseApiKey: "key", valueHistory: current },
			runSettingsMigrations: vi.fn(async () => {}),
			saveSettings: vi.fn(async () => {}),
			refreshAppearance: vi.fn(),
			refreshCollectionRibbonIcon: vi.fn(),
			refreshOpenViews: vi.fn(),
		};
		return plugin as unknown as MTGCollectionPlugin & { settings: { valueHistory?: unknown } };
	}

	it("does not rewind the curve: what was recorded since the backup stays, the backup's older days are added", async () => {
		const plugin = restoring([point("2026-11-20", 20), point("2026-11-21", 21)]);
		await restoreBackup.call(plugin, { collection: [], valueHistory: [point("2026-11-10", 10), point("2026-11-20", 99, 1)] } as never);
		const days = (plugin.settings.valueHistory as { day: string; usd: number }[]).map((p) => [p.day, p.usd]);
		expect(days).toEqual([
			["2026-11-10", 10],
			["2026-11-20", 20],
			["2026-11-21", 21],
		]);
	});

	it("keeps the current history when the backup predates it", async () => {
		const plugin = restoring([point("2026-11-20", 20)]);
		await restoreBackup.call(plugin, { collection: [] } as never);
		expect(plugin.settings.valueHistory).toHaveLength(1);
	});

	it("takes the backup's history when there is none yet, and leaves none when neither has any", async () => {
		const fresh = restoring(undefined);
		await restoreBackup.call(fresh, { valueHistory: [point("2026-11-10", 10)] } as never);
		expect(fresh.settings.valueHistory).toHaveLength(1);
		const none = restoring(undefined);
		await restoreBackup.call(none, {} as never);
		expect("valueHistory" in none.settings).toBe(false);
	});

	it("does not trust a history of the file: junk is dropped", async () => {
		const plugin = restoring(undefined);
		await restoreBackup.call(plugin, { valueHistory: [null, { day: "nope" }, point("2026-11-10", 10)] } as never);
		expect(plugin.settings.valueHistory).toHaveLength(1);
	});
});

describe("restoreBackup and the price alerts", () => {
	const alert = (target: number) => ({ id: "above:s1:regular", scryfallId: "s1", finish: "regular", direction: "above", target, currency: "usd", dateModified: 1 });

	function restoring(priceAlerts: unknown) {
		const plugin = {
			settings: { cardbaseApiKey: "key", priceAlerts },
			runSettingsMigrations: vi.fn(async () => {}),
			saveSettings: vi.fn(async () => {}),
			refreshAppearance: vi.fn(),
			refreshCollectionRibbonIcon: vi.fn(),
			refreshOpenViews: vi.fn(),
		};
		return plugin as unknown as MTGCollectionPlugin & { settings: { priceAlerts?: unknown } };
	}

	it("takes the backup's alerts, like its cards", async () => {
		const plugin = restoring([alert(20)]);
		await restoreBackup.call(plugin, { collection: [], priceAlerts: [alert(30)] } as never);
		// Dated anew, so that the other devices take it over their own.
		expect(plugin.settings.priceAlerts).toEqual([{ ...alert(30), dateModified: expect.any(Number) }]);
		expect((plugin.settings.priceAlerts as { dateModified: number }[])[0].dateModified).toBeGreaterThan(1);
		const emptied = restoring([alert(20)]);
		await restoreBackup.call(emptied, { collection: [], priceAlerts: [] } as never);
		expect(emptied.settings.priceAlerts).toEqual([]);
	});

	it("keeps the current ones when the backup predates them, and invents none", async () => {
		const plugin = restoring([alert(20)]);
		await restoreBackup.call(plugin, { collection: [] } as never);
		expect(plugin.settings.priceAlerts).toEqual([alert(20)]);
		const none = restoring(undefined);
		delete none.settings.priceAlerts;
		await restoreBackup.call(none, {} as never);
		expect("priceAlerts" in none.settings).toBe(false);
	});
});

describe("the layout of a backup file", () => {
	// Two cards with accents and a quote, so that the layout is compared on something that has to be escaped.
	const settings = {
		collection: [{ id: "a", name: "Séance \"Éclair\"", count: 2 }, { id: "b", name: "Mox Ruby", count: 1 }],
		lists: [{ id: "l1", name: "Main" }],
		decks: [],
		wantlist: [],
		wantlists: [],
		cardbaseApiKey: "never-in-the-file",
		autoBackupFolder: "MTG Backups",
		autoBackupKeepCount: 7,
	};

	function fakeBackupPlugin() {
		const written = new Map<string, string>();
		const vault = {
			getAbstractFileByPath: (path: string) => (path === "MTG Backups" ? makeFolder("MTG Backups") : written.has(path) ? makeFile(path, { mtime: 1, size: 1 }) : null),
			createFolder: vi.fn(async () => {}),
			create: vi.fn(async (path: string, content: string) => void written.set(path, content)),
			modify: vi.fn(async (file: { path: string }, content: string) => void written.set(file.path, content)),
		};
		const plugin = {
			settings: { ...settings, lastAutoBackup: 0 },
			manifest: { version: "9.9.9" },
			app: { vault, fileManager: { trashFile: vi.fn() } },
			saveSettings: vi.fn(async () => {}),
			exportBackup,
			pruneAutoBackups,
		};
		return { plugin: plugin as unknown as MTGCollectionPlugin, written };
	}

	it("the manual export stays indented (a person may open it), the key is left out", () => {
		const { plugin } = fakeBackupPlugin();
		const text = exportBackup.call(plugin);
		expect(text).toMatch(/\n {2}"format"/);
		expect(text).not.toContain("never-in-the-file");
	});

	it("an automatic backup is written compact: one line, the same content", async () => {
		const { plugin, written } = fakeBackupPlugin();
		const manual = JSON.parse(exportBackup.call(plugin)); // before the run: it records lastAutoBackup afterwards
		const result = await runAutoBackup.call(plugin);
		expect("path" in result).toBe(true);
		const [[path, text]] = [...written];
		expect(path).toMatch(/^MTG Backups\/mtg-collection-backup-auto-\d{4}-\d{2}-\d{2}\.json$/);
		expect(text).not.toMatch(/\n/);
		expect(text).toBe(JSON.stringify(JSON.parse(text))); // not one space outside a string
		expect(text).not.toContain("never-in-the-file");
		const auto = JSON.parse(text);
		expect({ ...auto, exportedAt: 0 }).toEqual({ ...manual, exportedAt: 0 }); // only the layout differs
	});

	it("restoring reads both layouts and gives the same summary and settings", () => {
		const { plugin } = fakeBackupPlugin();
		const indented = parseBackupFile.call(plugin, exportBackup.call(plugin));
		const compact = parseBackupFile.call(plugin, exportBackup.call(plugin, true));
		expect("error" in indented).toBe(false);
		expect("error" in compact).toBe(false);
		if ("error" in indented || "error" in compact) return;
		expect(compact.summary.cards).toBe(2);
		expect({ ...compact.summary, exportedAt: 0 }).toEqual({ ...indented.summary, exportedAt: 0 });
		expect(compact.settings).toEqual(indented.settings);
	});

	it("a compact backup is smaller than the indented one for the same content", () => {
		const { plugin } = fakeBackupPlugin();
		expect(exportBackup.call(plugin, true).length).toBeLessThan(exportBackup.call(plugin).length);
	});
});

describe("when an automatic backup is due on THIS device", () => {
	const HOUR = 3_600_000;
	const NOW = Date.parse("2026-12-08T12:00:00Z");
	const file = (name: string, mtime: number) => ({ path: `MTG Backups/${name}`, name, mtime, size: 1 });
	const auto = (day: string, mtime = Date.parse(`${day}T10:00:00Z`)) => file(`mtg-collection-backup-auto-${day}.json`, mtime);

	async function due(settings: Record<string, unknown>, files: ReturnType<typeof file>[]): Promise<boolean> {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(NOW);
		const runAutoBackup = vi.fn(async () => ({ path: "" }));
		const plugin = {
			settings: { autoBackupIntervalHours: 168, lastAutoBackup: 0, lastDeviceAutoBackup: 0, ...settings },
			listBackupFiles: () => files,
			lastBackupHere,
			runAutoBackup,
		} as unknown as MTGCollectionPlugin;
		await maybeAutoBackup.call(plugin);
		vi.useRealTimers();
		return runAutoBackup.mock.calls.length === 1;
	}

	it("is due on a device whose vault holds none, however recent the date another device sent", async () => {
		expect(await due({ lastAutoBackup: NOW - HOUR }, [])).toBe(true);
	});

	it("is not when a recent one is in the folder, written here or brought by a vault sync", async () => {
		expect(await due({}, [auto("2026-12-05")])).toBe(false);
	});

	it("is when the newest one there is older than the interval", async () => {
		expect(await due({}, [auto("2026-11-20"), auto("2026-11-27")])).toBe(true);
	});

	it("is not just after this device wrote one, even if the folder cannot be listed", async () => {
		expect(await due({ lastDeviceAutoBackup: NOW - HOUR }, [])).toBe(false);
	});

	it("does not count a manual export dropped in the folder", async () => {
		expect(await due({}, [file("mtg-collection-backup-2026-12-08.json", NOW - HOUR)])).toBe(true);
	});

	it("does not believe a modification time later than the day the file is named after", async () => {
		expect(await due({}, [auto("2026-11-20", NOW - HOUR)])).toBe(true);
	});

	it("is never due when automatic backups are off", async () => {
		expect(await due({ autoBackupIntervalHours: 0 }, [])).toBe(false);
	});
});
