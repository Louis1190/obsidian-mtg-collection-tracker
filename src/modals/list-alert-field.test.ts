// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// The "Price alert" section of a list's settings window.
vi.mock("obsidian", () => ({ setIcon: () => {}, Modal: class {}, Notice: class {}, requestUrl: () => {} }));

import * as priceAlerts from "../plugin/price-alerts";
import { colCard, makePlugin, saves } from "../plugin/__tests__/plugin-harness";
import { renderListAlertField } from "./list-alert-field";

// Obsidian's DOM helpers are not in jsdom.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	type Info = { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
	const create = function (this: HTMLElement, tag: string, o?: Info) {
		const el = this.ownerDocument.createElement(tag);
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		if (o?.type) el.setAttribute("type", o.type);
		for (const [name, value] of Object.entries(o?.attr ?? {})) el.setAttribute(name, value);
		this.appendChild(el);
		return el;
	};
	proto.createEl = create;
	proto.createDiv = function (this: HTMLElement, o?: Info) {
		return create.call(this, "div", o);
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
	proto.setText = function (this: HTMLElement, text: string) {
		this.textContent = text;
	};
}

beforeEach(() => {
	installHelpers();
	document.body.innerHTML = "";
});

const priced = (usd: string) => ({ priceUsd: usd, priceEur: usd, priceUsdFoil: "", priceEurFoil: "" });

function field(settings: Record<string, unknown> = {}) {
	const plugin = makePlugin([priceAlerts], {
		priceCurrency: "usd",
		priceRefreshIntervalHours: 24,
		lists: [{ id: "l1", name: "Binder", dateCreated: 1 }],
		collection: [colCard({ id: "a", scryfallId: "a", listId: "l1", count: 3, ...priced("30") })],
		wantlists: [],
		wantlist: [],
		...settings,
	});
	Object.assign(plugin, { app: { loadLocalStorage: () => null, saveLocalStorage: () => {} } });
	const content = document.body.appendChild(document.createElement("div"));
	const handle = renderListAlertField(content, plugin, "l1", "above");
	const input = content.querySelector("input")!;
	const note = () => content.querySelector(".mtg-price-alert-note")!.textContent;
	const label = () => content.querySelector("label")!.textContent;
	const remove = content.querySelector<HTMLButtonElement>(".mtg-list-alert-remove")!;
	const hidden = () => remove.classList.contains("mtg-hidden");
	const type = (value: string) => {
		input.focus();
		input.value = value;
	};
	return { plugin, handle, input, note, label, remove, hidden, type, content };
}

describe("renderListAlertField", () => {
	it("says what it does and what the list is worth now", () => {
		const t = field();
		expect(t.label()).toBe("Alert me when this list is worth at least ($)");
		expect(t.input.value).toBe("");
		expect(t.note()).toBe("Total now $90.00");
		expect(t.hidden()).toBe(true);
	});

	it("saves on blur and on Enter, and shows where the total stands", () => {
		const t = field();
		t.type("100");
		t.input.blur();
		expect(t.plugin.getListAlert("l1", "above")?.target).toBe(100);
		expect(t.input.value).toBe("100.00");
		expect(t.note()).toBe("Waiting · now $90.00");
		expect(t.hidden()).toBe(false);
		t.type("80");
		t.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
		expect(t.plugin.getListAlert("l1", "above")?.target).toBe(80);
		expect(t.note()).toBe("Reached · now $90.00");
		expect(saves(t.plugin)).toBe(2);
	});

	it("keeps what is not a price in the field and changes nothing", () => {
		const t = field();
		t.type("lots");
		t.input.blur();
		expect(t.input.value).toBe("lots");
		expect(t.note()).toBe("Enter a price, like 25.50");
		expect(saves(t.plugin)).toBe(0);
	});

	it("saves what is typed when the window says so, without a blur", () => {
		const t = field();
		t.input.value = "100";
		t.handle.save();
		expect(t.plugin.getListAlert("l1", "above")?.target).toBe(100);
	});

	it("removes with its button, and with an emptied field", () => {
		const t = field();
		t.type("100");
		t.input.blur();
		t.remove.click();
		expect(t.plugin.settings.priceAlerts).toEqual([]);
		expect(t.input.value).toBe("");
		expect(t.hidden()).toBe(true);
		t.type("100");
		t.input.blur();
		t.type("");
		t.input.blur();
		expect(t.plugin.settings.priceAlerts).toEqual([]);
	});

	it("shows an alert in its own currency", () => {
		const t = field({
			priceCurrency: "eur",
			priceAlerts: [{ id: "list:above:l1", listId: "l1", direction: "above", target: 100, currency: "usd", dateModified: 1 }],
		});
		expect(t.label()).toBe("Alert me when this list is worth at least ($)");
		expect(t.input.value).toBe("100.00");
		expect(t.note()).toBe("Waiting · now $90.00");
		expect(saves(t.plugin)).toBe(0);
	});
});
