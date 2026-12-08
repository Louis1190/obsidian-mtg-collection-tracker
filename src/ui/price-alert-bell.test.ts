// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => ({ setIcon: () => {}, Notice: class {} }));

import * as priceAlerts from "../plugin/price-alerts";
import { colCard, makePlugin, saves } from "../plugin/__tests__/plugin-harness";
import { addPriceAlertBell } from "./price-alert-bell";
import { closeOpenPickerMenu, openPickerMenu } from "./picker-menu";

// Obsidian's DOM helpers are not in jsdom.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	type Info = { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
	proto.createEl = function (this: HTMLElement, tag: string, o?: Info) {
		const el = this.ownerDocument.createElement(tag);
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		if (o?.type) el.setAttribute("type", o.type);
		for (const [name, value] of Object.entries(o?.attr ?? {})) el.setAttribute(name, value);
		this.appendChild(el);
		return el;
	};
	proto.createDiv = function (this: HTMLElement, o?: Info) {
		return (this as unknown as { createEl: (t: string, i?: Info) => HTMLElement }).createEl("div", o);
	};
	proto.setText = function (this: HTMLElement, text: string) {
		this.textContent = text;
	};
	proto.addClass = function (this: HTMLElement, c: string) {
		this.classList.add(c);
	};
	proto.removeClass = function (this: HTMLElement, c: string) {
		this.classList.remove(c);
	};
	proto.toggleClass = function (this: HTMLElement, c: string, on: boolean) {
		this.classList.toggle(c, on);
	};
	proto.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
		for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
	};
}

beforeEach(() => {
	installHelpers();
	document.body.innerHTML = "";
});

afterEach(() => {
	closeOpenPickerMenu();
	document.body.innerHTML = "";
});

const card = () => colCard({ id: "a", scryfallId: "s1", name: "Sol Ring", priceEur: "10", priceUsd: "10", priceEurFoil: "", priceUsdFoil: "" });

function setup(settings: Record<string, unknown> = {}) {
	const plugin = makePlugin([priceAlerts], { priceCurrency: "eur", priceRefreshIntervalHours: 24, collection: [card()], wantlist: [], ...settings });
	Object.assign(plugin, { app: { loadLocalStorage: () => null, saveLocalStorage: () => {} } });
	const shown = plugin.settings.collection[0];
	const row = document.body.appendChild(document.createElement("div"));
	const elsewhere = document.body.appendChild(document.createElement("div"));
	const onChanged = vi.fn();
	const handle = addPriceAlertBell(plugin, row, shown, "above", onChanged);
	const bell = () => row.querySelector<HTMLElement>(".mtg-price-alert-bell")!;
	const panel = () => row.querySelector<HTMLElement>(".mtg-price-alert-pop");
	const input = () => row.querySelector<HTMLInputElement>(".mtg-price-alert-input")!;
	const note = () => row.querySelector<HTMLElement>(".mtg-price-alert-note")!.textContent;
	const removeButton = () => row.querySelector<HTMLElement>(".mtg-price-alert-remove")!;
	const type = (text: string) => (input().value = text);
	const enter = () => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	const target = () => plugin.getPriceAlert(shown, "above")?.target;
	return { plugin, shown, row, elsewhere, handle, onChanged, bell, panel, input, note, removeButton, type, enter, target };
}

describe("the price alert bell", () => {
	it("is off without an alert, on with one, and says the target", () => {
		const off = setup();
		expect(off.bell().classList.contains("is-active")).toBe(false);
		expect(off.bell().getAttribute("title")).toBe("Set a price alert");

		document.body.innerHTML = "";
		const seeded = setup();
		seeded.plugin.setPriceAlert(seeded.shown, "above", 20);
		seeded.row.innerHTML = "";
		addPriceAlertBell(seeded.plugin, seeded.row, seeded.shown, "above", () => {});
		expect(seeded.bell().classList.contains("is-active")).toBe(true);
		expect(seeded.bell().getAttribute("title")).toMatch(/^Price alert at .*20/);
	});

	it("opens a panel with the field focused, in the display currency, and no Remove while there is no alert", () => {
		const t = setup();
		t.bell().click();
		expect(document.activeElement).toBe(t.input());
		expect(t.panel()!.textContent).toContain("Alert me at (€)");
		expect(t.note()).toBe("Tells you when the price rises to it");
		expect(t.removeButton().classList.contains("mtg-hidden")).toBe(true);
	});

	it("saves on Enter, closes, and fills the bell", () => {
		const t = setup();
		t.bell().click();
		// The row is raised above the card name of a phone's window while the panel is open, and only then.
		expect(t.row.classList.contains("is-alert-open")).toBe(true);
		t.type("25,5");
		t.enter();
		expect(t.row.classList.contains("is-alert-open")).toBe(false);
		expect(t.target()).toBe(25.5);
		expect(t.panel()).toBeNull();
		expect(t.bell().classList.contains("is-active")).toBe(true);
		expect(t.onChanged).toHaveBeenCalledTimes(1);
		expect(saves(t.plugin)).toBe(1);
	});

	it("saves what was typed on a click elsewhere, and closes", () => {
		const t = setup();
		t.bell().click();
		t.type("30");
		t.elsewhere.click();
		expect(t.target()).toBe(30);
		expect(t.panel()).toBeNull();
		expect(saves(t.plugin)).toBe(1);
		// The document listener left with the panel: a later click writes nothing.
		t.elsewhere.click();
		expect(saves(t.plugin)).toBe(1);
	});

	it("closes and saves on a second press of the bell, and does not reopen", () => {
		const t = setup();
		t.bell().click();
		t.type("30");
		t.bell().click();
		expect(t.panel()).toBeNull();
		expect(t.target()).toBe(30);
		t.bell().click();
		expect(t.input().value).toBe("30.00");
	});

	it("stays open on a click inside it, also once it has been closed and opened again", () => {
		const t = setup();
		t.bell().click();
		t.elsewhere.click();
		t.bell().click();
		t.panel()!.click();
		t.input().click();
		expect(t.panel()).not.toBeNull();
	});

	it("saves what was typed when the window closes it (a redraw, another card)", () => {
		const t = setup();
		t.bell().click();
		t.type("40");
		t.handle.close();
		t.handle.close();
		expect(t.target()).toBe(40);
		expect(t.panel()).toBeNull();
		expect(saves(t.plugin)).toBe(1);
		expect(t.onChanged).toHaveBeenCalledTimes(1);
	});

	it("writes the printing and finish it was built for, whatever the card has become", () => {
		const t = setup();
		t.bell().click();
		t.type("40");
		t.shown.finish = "foiled";
		t.handle.close();
		expect(t.plugin.settings.priceAlerts!.map((a) => a.finish)).toEqual(["regular"]);
	});

	it("saves on blur and stays open (a keyboard put away)", () => {
		const t = setup();
		t.bell().click();
		t.type("12");
		t.input().blur();
		expect(t.target()).toBe(12);
		expect(t.panel()).not.toBeNull();
		expect(t.removeButton().classList.contains("mtg-hidden")).toBe(false);
		expect(t.note()).toBe("Waiting · now €10.00");
	});

	it("keeps the panel open on what is not a price, and writes nothing", () => {
		const t = setup();
		t.bell().click();
		t.type("abc");
		t.enter();
		expect(t.panel()).not.toBeNull();
		expect(t.note()).toBe("Enter a price, like 25.50");
		expect(t.input().value).toBe("abc");
		expect(saves(t.plugin)).toBe(0);
	});

	it("keeps an existing target when what is typed over it is not a price", () => {
		const t = setup();
		t.plugin.setPriceAlert(t.shown, "above", 20);
		t.bell().click();
		t.type("abc");
		t.elsewhere.click();
		expect(t.target()).toBe(20);
	});

	it("writes nothing when opened and closed untouched", () => {
		const t = setup();
		t.bell().click();
		t.bell().click();
		expect(saves(t.plugin)).toBe(0);
		expect(t.onChanged).not.toHaveBeenCalled();
	});

	it("removes the alert with Remove, or by emptying the field", () => {
		const t = setup();
		t.plugin.setPriceAlert(t.shown, "above", 20);
		t.bell().click();
		t.removeButton().click();
		expect(t.target()).toBeUndefined();
		expect(t.panel()).toBeNull();
		expect(t.bell().classList.contains("is-active")).toBe(false);

		t.plugin.setPriceAlert(t.shown, "above", 20);
		t.bell().click();
		t.type("");
		t.elsewhere.click();
		expect(t.target()).toBeUndefined();
	});

	it("keeps the focus in the field when the press is on the bell or beside the field", () => {
		const t = setup();
		const press = (el: Element) => {
			const evt = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
			el.dispatchEvent(evt);
			return evt.defaultPrevented;
		};
		expect(press(t.bell())).toBe(true);
		t.bell().click();
		expect(press(t.removeButton())).toBe(true);
		expect(press(t.panel()!)).toBe(true);
		// In the field itself the press places the cursor.
		expect(press(t.input())).toBe(false);
	});

	it("closes a menu left open on another button", () => {
		const t = setup();
		openPickerMenu(t.elsewhere, [{ render: (el) => (el.textContent = "NM"), onSelect: () => {} }]);
		expect(document.querySelector(".mtg-picker-menu")).not.toBeNull();
		t.bell().click();
		expect(document.querySelector(".mtg-picker-menu")).toBeNull();
		expect(t.panel()).not.toBeNull();
	});
});
