// @vitest-environment jsdom
// The only test that runs the BUILT main.js, the minified file that is released. Every other test loads the sources, so a build tool that broke its
// output would go unseen. It is not part of `npm test`, which runs before there is anything to load: `npm run build`, then `npm run test:bundle`;
// both release workflows do so.
//
// It plays Obsidian's part with as little as it can, and with NO network (every request fails, as on a device that is offline): it loads the
// plugin, opens its view, walks through the sections, opens one card window and unloads. It asks that all of this happens without an error, not that
// it looks right.
//
// A name newly imported from "obsidian", or a new method of Obsidian's on DOM elements, needs its stand-in here: without one this test fails
// ("Class extends value undefined", "… is not a function") while the plugin is fine.
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../core/data-model";

const BUNDLE = process.env.MTG_BUNDLE ?? "main.js";
const PLUGIN_DIR = ".obsidian/plugins/mtg-collection-tracker";
const VIEW_TYPE = "mtg-collection-view";

/* --------------------------------------- what Obsidian adds to the DOM --------------------------------------- */

function applyOptions(el: any, o: any): void {
	if (!o) return;
	if (typeof o === "string") {
		el.className = o;
		return;
	}
	if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
	if (o.text != null) el.textContent = String(o.text);
	for (const key of ["type", "placeholder", "value", "title", "href"]) if (o[key] != null) el[key] = o[key];
	for (const [name, value] of Object.entries(o.attr ?? {})) el.setAttribute(name, String(value));
}

function make(tag: string, o?: any, done?: (el: any) => void): any {
	const el = document.createElement(tag);
	applyOptions(el, o);
	done?.(el);
	return el;
}

const globals = globalThis as any;
globals.createEl = make;
globals.createDiv = (o?: any, done?: (el: any) => void) => make("div", o, done);
globals.createSpan = (o?: any, done?: (el: any) => void) => make("span", o, done);

Object.assign(Element.prototype as any, {
	createEl(this: Element, tag: string, o?: any, done?: (el: any) => void) {
		const el = make(tag, o);
		this.appendChild(el);
		done?.(el);
		return el;
	},
	createDiv(this: any, o?: any, done?: (el: any) => void) {
		return this.createEl("div", o, done);
	},
	createSpan(this: any, o?: any, done?: (el: any) => void) {
		return this.createEl("span", o, done);
	},
	addClass(this: Element, ...names: string[]) {
		this.classList.add(...names);
	},
	removeClass(this: Element, ...names: string[]) {
		this.classList.remove(...names);
	},
	toggleClass(this: Element, names: string | string[], on: boolean) {
		for (const name of Array.isArray(names) ? names : [names]) this.classList.toggle(name, on);
	},
	hasClass(this: Element, name: string) {
		return this.classList.contains(name);
	},
	setCssProps(this: HTMLElement, props: Record<string, string>) {
		for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
	},
	empty(this: Element) {
		this.replaceChildren();
	},
	setText(this: Element, text: string) {
		this.textContent = text;
	},
	setAttr(this: Element, name: string, value: string) {
		this.setAttribute(name, value);
	},
	detach(this: Element) {
		this.remove();
	},
});

class NoObserver {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
	takeRecords(): unknown[] {
		return [];
	}
}
globals.IntersectionObserver ??= NoObserver;
globals.ResizeObserver ??= NoObserver;

/* ------------------------------------------- the "obsidian" module ------------------------------------------- */

// Every address the plugin asked for. Nothing answers: a test must never reach the real services.
const requests: string[] = [];
const offline = (url: unknown): Promise<never> => {
	requests.push(String((url as { url?: string })?.url ?? url));
	return Promise.reject(new Error("offline (bundle test)"));
};
vi.stubGlobal("fetch", offline);

class Component {
	cleanups: (() => void)[] = [];
	register(done: () => void): void {
		this.cleanups.push(done);
	}
	registerEvent(): void {}
	registerInterval(id: number): number {
		this.cleanups.push(() => window.clearInterval(id));
		return id;
	}
	registerDomEvent(el: EventTarget, type: string, cb: EventListener, options?: boolean): void {
		el.addEventListener(type, cb, options);
		this.cleanups.push(() => el.removeEventListener(type, cb, options));
	}
	unload(): void {
		for (const done of this.cleanups.splice(0).reverse()) done();
	}
}

class Plugin extends Component {
	views: Record<string, (leaf: any) => any> = {};
	commands: unknown[] = [];
	tabs: any[] = [];
	constructor(
		public app: any,
		public manifest: any
	) {
		super();
	}
	registerView(type: string, factory: (leaf: any) => any): void {
		this.views[type] = factory;
	}
	addCommand(command: unknown): void {
		this.commands.push(command);
	}
	addSettingTab(tab: unknown): void {
		this.tabs.push(tab);
	}
	addRibbonIcon(): HTMLElement {
		return make("div");
	}
}

class ItemView extends Component {
	app: any;
	containerEl = make("div", "workspace-leaf-content");
	contentEl: HTMLElement;
	constructor(public leaf: any) {
		super();
		this.app = leaf.app;
		this.containerEl.createDiv("view-header");
		this.contentEl = this.containerEl.createDiv("view-content");
	}
}

class Modal {
	containerEl = make("div", "modal-container");
	modalEl: any;
	contentEl: any;
	constructor(public app: any) {
		this.containerEl.createDiv("modal-bg");
		this.modalEl = this.containerEl.createDiv("modal");
		this.contentEl = this.modalEl.createDiv("modal-content");
	}
	open(): void {
		document.body.appendChild(this.containerEl);
		(this as any).onOpen?.();
	}
	close(): void {
		(this as any).onClose?.();
		this.containerEl.remove();
	}
}

class PluginSettingTab {
	containerEl = make("div");
	constructor(
		public app: any,
		public plugin: any
	) {}
}

const obsidian = {
	Plugin,
	ItemView,
	Modal,
	PluginSettingTab,
	Setting: class {},
	AbstractInputSuggest: class {},
	Notice: class {
		hide(): void {}
		setMessage(): void {}
	},
	App: class {},
	TFile: class {},
	TFolder: class {},
	WorkspaceLeaf: class {},
	Platform: {
		isMobile: false,
		isMobileApp: false,
		isDesktop: true,
		isDesktopApp: true,
		isPhone: false,
		isTablet: false,
		isAndroidApp: false,
		isIosApp: false,
		isMacOS: false,
		isWin: false,
		isLinux: true,
		isSafari: false,
	},
	setIcon: () => {},
	addIcon: () => {},
	normalizePath: (path: string) => path.replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
	arrayBufferToBase64: (buffer: ArrayBuffer) => Buffer.from(buffer).toString("base64"),
	requestUrl: offline,
};

/* ------------------------------------------------- the vault ------------------------------------------------- */

const files = new Map<string, string>();
const folders = new Set<string>();
const adapter = {
	exists: async (path: string) => files.has(path) || folders.has(path),
	read: async (path: string) => {
		const text = files.get(path);
		if (text === undefined) throw new Error(`ENOENT ${path}`);
		return text;
	},
	write: async (path: string, text: string) => void files.set(path, text),
	stat: async (path: string) => (files.has(path) ? { type: "file", ctime: 1, mtime: 1, size: files.get(path)!.length } : null),
	mkdir: async (path: string) => void folders.add(path),
	list: async (folder: string) => ({ files: [...files.keys()].filter((path) => path.startsWith(`${folder}/`)), folders: [] }),
	remove: async (path: string) => void files.delete(path),
};

const local = new Map<string, unknown>();
const layoutReady: (() => void)[] = [];
const leaves: any[] = [];
const app: any = {
	vault: {
		adapter,
		getAbstractFileByPath: (path: string) => (files.has(path) || folders.has(path) ? { path } : null),
		createFolder: async (path: string) => void folders.add(path),
		create: async (path: string, text: string) => void files.set(path, text),
		modify: async (file: { path: string }, text: string) => void files.set(file.path, text),
		read: async (file: { path: string }) => files.get(file.path) ?? "",
		getAllFolders: () => [],
	},
	workspace: {
		on: () => ({}),
		onLayoutReady: (done: () => void) => layoutReady.push(done),
		getLeavesOfType: () => leaves,
		getMostRecentLeaf: () => undefined,
	},
	fileManager: { trashFile: async (file: { path: string }) => void files.delete(file.path) },
	loadLocalStorage: (key: string) => local.get(key) ?? null,
	saveLocalStorage: (key: string, value: unknown) => void (value === null ? local.delete(key) : local.set(key, value)),
};

/* ----------------------------------------------- a few cards ------------------------------------------------- */

const card = (name: string, n: number) => ({
	scryfallId: `00000000-0000-4000-8000-00000000000${n}`,
	name,
	setCode: "tst",
	setName: "Test Set",
	collectorNumber: String(n),
	rarity: "rare",
	manaCost: "{1}",
	manaValue: 1,
	typeLine: "Artifact",
	artist: "Nobody",
	colors: [] as string[],
	keywords: [] as string[],
	releasedAt: "2020-01-01",
	imageUrl: "",
	artCropUrl: "",
	priceUsd: "2.50",
	priceUsdFoil: "",
	priceEur: "2.00",
	priceEurFoil: "",
	priceUsdEtched: "",
	priceEurEtched: "",
	count: 2,
	finish: "regular",
	language: "en",
	condition: "NM",
	dateAdded: 1_700_000_000_000,
	dateModified: 1_700_000_000_000,
});

const stored = {
	...DEFAULT_SETTINGS,
	lists: [{ id: "list1", name: "Smoke list", dateCreated: 2 }],
	collection: [
		{ ...card("Alpha Relic", 1), id: "c1", listId: "list1" },
		{ ...card("Beta Relic", 2), id: "c2", listId: "list1" },
	],
	decks: [{ id: "deck1", name: "Smoke deck", dateCreated: 3, cards: [{ ...card("Gamma Relic", 3), category: "mainboard" }] }],
	wantlists: [{ id: "want1", name: "Smoke wantlist", dateCreated: 4 }],
	wantlist: [{ ...card("Delta Relic", 4), id: "w1", listId: "want1" }],
};

/* -------------------------------------------------- the run --------------------------------------------------- */

const errors: string[] = [];
const consoleError = console.error;
console.error = (...args: unknown[]) => {
	errors.push(args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : String(a))).join(" "));
};
afterAll(() => {
	console.error = consoleError;
});

const wait = (ms: number) => new Promise((done) => window.setTimeout(done, ms));

describe("the built plugin", () => {
	it("loads, draws its screens and unloads, offline", { timeout: 60_000 }, async () => {
		files.set(`${PLUGIN_DIR}/data.json`, JSON.stringify(stored));

		// As Obsidian loads a plugin: the file is a CommonJS module, "obsidian" is the one thing it asks for.
		const module: { exports: any } = { exports: {} };
		const requireStub = (name: string): unknown => {
			if (name === "obsidian") return obsidian;
			throw new Error(`main.js requires "${name}", which a phone does not have`);
		};
		new Function("module", "exports", "require", readFileSync(BUNDLE, "utf8"))(module, module.exports, requireStub);
		const PluginClass = module.exports.default;
		expect(typeof PluginClass).toBe("function");

		const plugin = new PluginClass(app, { id: "mtg-collection-tracker", dir: PLUGIN_DIR, version: "0.0.0" });
		await plugin.onload();
		for (const done of layoutReady.splice(0)) done();
		expect(plugin.commands.length).toBeGreaterThan(0);

		const leaf: any = { app };
		const view = plugin.views[VIEW_TYPE](leaf);
		leaf.view = view;
		leaves.push(leaf);
		document.body.appendChild(view.containerEl);
		await view.onOpen();

		const shown = (): string => view.containerEl.textContent ?? "";
		const show = async (state: Record<string, unknown>): Promise<string> => {
			Object.assign(view, { openListId: null, openDeckId: null, openWantlistId: null }, state);
			view.render();
			await wait(100);
			return shown();
		};

		expect(await show({ activeSection: "home" })).toContain("Overview");
		expect(await show({ activeSection: "collection" })).toContain("Smoke list");
		const list = await show({ activeSection: "collection", openListId: "list1" });
		expect(list).toContain("Alpha Relic");
		expect(list).toContain("Beta Relic");
		expect(await show({ activeSection: "decks" })).toContain("Smoke deck");
		expect(await show({ activeSection: "decks", openDeckId: "deck1" })).toContain("Gamma Relic");
		expect(await show({ activeSection: "wantlists" })).toContain("Smoke wantlist");
		expect(await show({ activeSection: "wantlists", openWantlistId: "want1" })).toContain("Delta Relic");

		// One card window, opened the way a person opens it.
		await show({ activeSection: "collection", openListId: "list1" });
		view.containerEl.querySelector(".mtg-card-row").click();
		await wait(300);
		expect(document.querySelector(".modal")?.textContent).toContain("Alpha Relic");

		// The settings tab, as Obsidian 1.13 and later read it.
		expect(plugin.tabs[0].getSettingDefinitions().length).toBeGreaterThan(0);

		// What the plugin does on its own after loading (price refresh, backfills) finds no network and must stay quiet.
		await wait(2000);
		expect(requests.length).toBeGreaterThan(0);
		expect([...files.keys()].some((path) => path.startsWith(`${DEFAULT_SETTINGS.autoBackupFolder}/`))).toBe(true);

		await view.onClose();
		view.unload();
		plugin.onunload();
		plugin.unload();
		await wait(500);
		expect(errors).toEqual([]);
	});
});
