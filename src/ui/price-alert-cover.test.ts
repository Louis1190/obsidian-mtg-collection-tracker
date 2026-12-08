// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// The stand-in records which icon was asked for, on the element that was to receive it.
vi.mock("obsidian", () => ({ setIcon: (el: HTMLElement, name: string) => el.setAttribute("data-icon", name) }));

// The notice of a list's price alert, laid out over the list's picture.
import { decorateListAlertNotice } from "./price-alert-cover";

// Obsidian's DOM helpers are not in jsdom.
function installHelpers() {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	proto.createDiv = function (this: HTMLElement, o?: { cls?: string; text?: string }) {
		const el = this.ownerDocument.createElement("div");
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		this.appendChild(el);
		return el;
	};
	proto.empty = function (this: HTMLElement) {
		this.textContent = "";
	};
	proto.addClass = function (this: HTMLElement, c: string) {
		this.classList.add(c);
	};
	proto.createSpan = function (this: HTMLElement, o?: { cls?: string; text?: string }) {
		const el = this.ownerDocument.createElement("span");
		if (o?.cls) el.className = o.cls;
		if (o?.text) el.textContent = o.text;
		this.appendChild(el);
		return el;
	};
	proto.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
		for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
	};
}

beforeEach(() => {
	installHelpers();
	document.body.innerHTML = "";
});

// The two elements of Obsidian's Notice, holding the sentence it was made with.
function notice() {
	const containerEl = document.body.appendChild(document.createElement("div"));
	containerEl.className = "notice";
	const messageEl = containerEl.appendChild(document.createElement("div"));
	messageEl.textContent = "Price alert: the sentence.";
	return { containerEl, messageEl };
}

const content = {
	name: "Binder",
	line: "Worth $110.00 · target $100.00 or more",
	cover: { image: "https://img/a-art.jpg", artist: "John Avon" },
};

describe("decorateListAlertNotice", () => {
	it("puts the picture behind the notice and sets its lines in place of the sentence", () => {
		const n = notice();
		decorateListAlertNotice(n as never, content);
		expect(n.containerEl.classList.contains("mtg-alert-notice")).toBe(true);
		expect(n.containerEl.style.getPropertyValue("--mtg-alert-cover")).toBe('url("https://img/a-art.jpg")');
		// Nodes, not elements: the sentence is a text node, and it must be gone.
		expect(Array.from(n.messageEl.childNodes).map((node) => node.textContent)).toEqual([
			"Price alert",
			"Binder",
			"Worth $110.00 · target $100.00 or more",
			"John Avon · ™ & © Wizards of the Coast",
		]);
		expect(n.messageEl.lastElementChild!.firstElementChild!.getAttribute("data-icon")).toBe("brush");
	});

	// The notice has no page to end: it carries the copyright itself, with or without a name.
	it("keeps the copyright line of a picture whose artist is not stored", () => {
		const n = notice();
		decorateListAlertNotice(n as never, { ...content, cover: { ...content.cover, artist: "" } });
		expect(n.messageEl.lastElementChild?.textContent).toBe("™ & © Wizards of the Coast");
		// No name, so no brush either.
		expect(n.messageEl.querySelector("[data-icon]")).toBeNull();
	});

	it("leaves the sentence of a list that has no picture", () => {
		const n = notice();
		decorateListAlertNotice(n as never, { ...content, cover: { image: "", artist: "" } });
		expect(n.containerEl.className).toBe("notice");
		expect(n.messageEl.textContent).toBe("Price alert: the sentence.");
	});

	it("does nothing to a notice that does not have the two elements", () => {
		expect(() => decorateListAlertNotice({} as never, content)).not.toThrow();
	});
});
