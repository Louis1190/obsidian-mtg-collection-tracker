import { Notice, setIcon } from "obsidian";
import type MTGCollectionPlugin from "../plugin";
import type { LinkedSet } from "../core/data-model";
import type { ScryfallSetSummary } from "../api/scryfall";
import { ListSetSuggestion, searchSets, suggestSetsForLists } from "../core/set-link";
import { setHasVariants } from "../core/set-progress";
import { formatCount } from "../core/number-format";

/* -------------------------------------------------------------------------- */
/*  Linking a list to a set: the "Set" field (new list and list settings),    */
/*  the suggested link under it, and the review of every suggested link       */
/* -------------------------------------------------------------------------- */
// The pure half (which set a list is about, the search) is in core/set-link.ts.

const RESULTS_SHOWN = 30;

// The set's symbol as a plain image from Scryfall's file server (no rate limit, cached by the browser). Not
// getSetIconSvg: its queue fetches one symbol after the other, which a list redrawn at each keystroke would fill
// with symbols nobody is looking at any more.
function addSetSymbol(parent: HTMLElement, set: ScryfallSetSummary | undefined) {
	const holder = parent.createSpan({ cls: "mtg-set-field-symbol" });
	if (set?.icon_svg_uri) holder.createEl("img", { attr: { src: set.icon_svg_uri, alt: "" } });
}

const findSet = (sets: readonly ScryfallSetSummary[], code: string) => sets.find((s) => s.code === code);

// A set the person has just chosen: its variants count unless the box is unticked. Nothing is stored for a set known to
// have none.
export function chosenSet(plugin: MTGCollectionPlugin, set: LinkedSet): LinkedSet {
	const linkedSet: LinkedSet = { code: set.code, name: set.name };
	if (setHasVariants(plugin.setSizes, set.code) !== false) linkedSet.includeVariants = true;
	return linkedSet;
}

// The field: the chosen set with a button to remove it and, under it, the "variants" box; or a text field with the
// matching sets under it. `onChange` is told every choice of set and `onVariantsChange` every tick of the box; the
// field redraws itself, so a caller that only keeps the values does nothing else.
export function renderSetField(
	container: HTMLElement,
	f: {
		plugin: MTGCollectionPlugin;
		selected: LinkedSet | undefined;
		onChange: (linkedSet: LinkedSet | undefined) => void;
		onVariantsChange: (includeVariants: boolean) => void;
	}
) {
	const field = container.createDiv({ cls: "mtg-search-field mtg-set-field" });
	field.createEl("label", { text: "Set (optional)" });
	const body = field.createDiv();
	let selected = f.selected;
	const choose = (linkedSet: LinkedSet | undefined) => {
		selected = linkedSet;
		draw();
		f.onChange(linkedSet);
	};

	const drawChosen = (linkedSet: LinkedSet) => {
		const row = body.createDiv({ cls: "mtg-set-field-chosen" });
		// The symbol's room is kept from the start, so the name does not move when it arrives.
		const symbol = row.createSpan({ cls: "mtg-set-field-symbol-slot" });
		row.createSpan({ cls: "mtg-set-field-name", text: linkedSet.name });
		row.createSpan({ cls: "mtg-set-field-meta", text: linkedSet.code.toUpperCase() });
		const removeBtn = row.createEl("button", { cls: "mtg-set-field-remove", attr: { "aria-label": "Remove set" } });
		setIcon(removeBtn, "x");
		removeBtn.addEventListener("click", () => choose(undefined));
		// The name is already shown: the symbol is added when the set list arrives, and never if it cannot.
		void f.plugin.getAllScryfallSets().then((sets) => addSetSymbol(symbol, findSet(sets, linkedSet.code)));
		drawVariants(linkedSet);
	};

	// The same choice as "Count the variants too" in the missing-cards window. Not drawn for a set without a card past its
	// base. While the set sizes are being read, it waits for them; if they cannot tell, it is drawn.
	const drawVariants = (linkedSet: LinkedSet) => {
		const slot = body.createDiv();
		const drawBox = () => {
			if (setHasVariants(f.plugin.setSizes, linkedSet.code) === false) return;
			const label = slot.createEl("label", { cls: "mtg-set-field-variants" });
			const box = label.createEl("input", { type: "checkbox" });
			box.checked = !!linkedSet.includeVariants;
			const text = label.createDiv();
			text.createDiv({ text: "Count the variants too" });
			text.createDiv({
				cls: "mtg-set-field-variants-hint",
				text:
					"Showcase, extended art, borderless and the other cards numbered after the base set count too, each as a " +
					"card to collect. Unticked: the base set only.",
			});
			box.addEventListener("change", () => f.onVariantsChange(box.checked));
		};
		if (setHasVariants(f.plugin.setSizes, linkedSet.code) !== undefined) {
			drawBox();
			return;
		}
		f.plugin.ensureSetSizes();
		const reading = f.plugin.setSizesInFlight;
		if (reading) void reading.then(drawBox, drawBox);
		else drawBox();
	};

	const drawSearch = () => {
		const input = body.createEl("input", {
			type: "text",
			cls: "mtg-set-field-input",
			attr: { placeholder: "Search a set by name or code…", autocomplete: "off" },
		});
		const results = body.createDiv({ cls: "mtg-set-field-results mtg-hidden" });
		// A press on the list must not take the focus from the field: the list closes when the field loses it.
		results.addEventListener("mousedown", (evt) => evt.preventDefault());
		let sets: ScryfallSetSummary[] | null = null;
		let loading = false;
		let shown: ScryfallSetSummary[] = [];
		let highlighted = 0;

		const pick = (set: ScryfallSetSummary) => choose(chosenSet(f.plugin, set));
		const highlight = () => {
			results.querySelectorAll(".mtg-set-field-result").forEach((el, i) => el.toggleClass("is-highlighted", i === highlighted));
		};
		const drawResults = () => {
			results.empty();
			shown = [];
			if (!sets) {
				results.createDiv({ cls: "mtg-set-field-status", text: "Loading sets…" });
				return;
			}
			if (sets.length === 0) {
				results.createDiv({ cls: "mtg-set-field-status", text: "The list of sets could not be loaded. Check your connection." });
				return;
			}
			shown = searchSets(sets, input.value, RESULTS_SHOWN);
			if (shown.length === 0) {
				results.createDiv({ cls: "mtg-set-field-status", text: "No set found." });
				return;
			}
			shown.forEach((set) => {
				const option = results.createEl("button", { cls: "mtg-set-field-result" });
				addSetSymbol(option, set);
				option.createSpan({ cls: "mtg-set-field-name", text: set.name });
				const year = set.released_at ? ` · ${set.released_at.slice(0, 4)}` : "";
				option.createSpan({ cls: "mtg-set-field-meta", text: set.code.toUpperCase() + year });
				option.addEventListener("click", () => pick(set));
			});
			highlighted = 0;
			highlight();
		};
		const load = () => {
			if (loading) return;
			loading = true;
			sets = null;
			void f.plugin.getAllScryfallSets().then((loaded) => {
				loading = false;
				sets = loaded;
				drawResults();
			});
		};
		const open = () => {
			results.removeClass("mtg-hidden");
			drawResults();
		};

		// An empty answer is a failed load (getAllScryfallSets keeps nothing then). Coming back to the field tries
		// again; typing does not, or being offline would send one request per keystroke.
		input.addEventListener("focus", () => {
			if (!sets || sets.length === 0) load();
			open();
		});
		input.addEventListener("input", () => {
			if (!sets) load();
			open();
		});
		input.addEventListener("blur", () => results.addClass("mtg-hidden"));
		input.addEventListener("keydown", (evt) => {
			if (shown.length === 0) return;
			if (evt.key === "ArrowDown" || evt.key === "ArrowUp") {
				evt.preventDefault();
				highlighted = (highlighted + (evt.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
				highlight();
				results.querySelectorAll(".mtg-set-field-result")[highlighted]?.scrollIntoView?.({ block: "nearest" });
			} else if (evt.key === "Enter") {
				evt.preventDefault();
				pick(shown[highlighted]);
			}
		});
	};

	const draw = () => {
		body.empty();
		if (selected) drawChosen(selected);
		else drawSearch();
	};
	draw();
}

const plural = (n: number, word: string) => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;

// Why this set is suggested, in one sentence.
export function describeSuggestion(s: ListSetSuggestion): string {
	const set = `${s.set.name} (${s.set.code.toUpperCase()})`;
	if (s.inSet < s.total) {
		return `${formatCount(s.inSet)} of ${formatCount(s.total)} cards in this list are from ${set}, the others from sets attached to it (tokens, promos…).`;
	}
	return s.total === 1 ? `The only card in this list is from ${set}.` : `All ${formatCount(s.total)} cards in this list are from ${set}.`;
}

// Under the "Set" field of the list settings, once the set list is known: the link suggested for this list, and the
// way to the review when other lists could be linked too. Shows nothing at all when there is nothing to suggest.
export function renderSetSuggestions(
	container: HTMLElement,
	s: {
		plugin: MTGCollectionPlugin;
		listId: string;
		onLink: (linkedSet: LinkedSet) => void;
		onReview: () => void;
	}
) {
	const box = container.createDiv({ cls: "mtg-set-suggestions" });
	void s.plugin.getAllScryfallSets().then((sets) => {
		const suggestions = suggestSetsForLists(s.plugin.settings.lists, s.plugin.settings.collection, sets);
		const own = suggestions.find((x) => x.listId === s.listId);
		if (own) {
			const row = box.createDiv({ cls: "mtg-set-suggestion" });
			row.createSpan({ cls: "mtg-set-suggestion-text", text: describeSuggestion(own) });
			const linkBtn = row.createEl("button", { text: "Link", cls: "mtg-search-add-btn" });
			linkBtn.addEventListener("click", () => s.onLink(own.set));
		}
		if (suggestions.some((x) => x.listId !== s.listId)) {
			const reviewBtn = box.createEl("button", {
				cls: "mtg-modal-cancel-btn mtg-set-review-btn",
				text: `Review all suggested links (${formatCount(suggestions.length)})`,
			});
			reviewBtn.addEventListener("click", s.onReview);
		}
	});
}

// Sub-screen of the list settings: every suggested link, each with a box to tick, linked in one go. The lists too
// small to be sure of start unticked.
export function renderSetLinkReviewScreen(
	contentEl: HTMLElement,
	s: { plugin: MTGCollectionPlugin; onDone: () => void; onCancel: () => void }
) {
	contentEl.createEl("h2", { text: "Link lists to their set" });
	contentEl.createEl("p", {
		cls: "mtg-status",
		text:
			"Each list below holds the cards of one set (its tokens and promos count too). A linked list without an icon takes " +
			"the set's symbol. Lists with fewer than 3 cards start unticked.",
	});
	const body = contentEl.createDiv({ cls: "mtg-set-review-body" });
	body.createEl("p", { cls: "mtg-status", text: "Loading sets…" });

	void s.plugin.getAllScryfallSets().then((sets) => {
		body.empty();
		const suggestions = suggestSetsForLists(s.plugin.settings.lists, s.plugin.settings.collection, sets);
		const ticked = new Set(suggestions.filter((x) => x.confident).map((x) => x.listId));

		const toggleAllBtn = body.createEl("button", { cls: "mtg-modal-cancel-btn mtg-set-review-toggle" });
		const rows = body.createDiv({ cls: "mtg-set-review-rows" });
		const actions = body.createDiv({ cls: "mtg-svg-btn-row mtg-list-actions-save-row" });
		const cancelBtn = actions.createEl("button", { text: "Cancel", cls: "mtg-modal-cancel-btn" });
		const linkBtn = actions.createEl("button", { cls: "mtg-search-add-btn" });

		const boxes: { listId: string; box: HTMLInputElement }[] = [];
		const refresh = () => {
			boxes.forEach(({ listId, box }) => (box.checked = ticked.has(listId)));
			toggleAllBtn.setText(ticked.size === suggestions.length ? "Untick all" : "Tick all");
			linkBtn.setText(`Link ${plural(ticked.size, "list")}`);
			linkBtn.disabled = ticked.size === 0;
		};

		suggestions.forEach((x) => {
			const row = rows.createEl("label", { cls: "mtg-set-review-row" });
			const box = row.createEl("input", { type: "checkbox" });
			boxes.push({ listId: x.listId, box });
			box.addEventListener("change", () => {
				if (box.checked) ticked.add(x.listId);
				else ticked.delete(x.listId);
				refresh();
			});
			addSetSymbol(row, findSet(sets, x.set.code));
			const text = row.createDiv({ cls: "mtg-set-review-text" });
			text.createDiv({ cls: "mtg-set-field-name", text: x.listName });
			text.createDiv({
				cls: "mtg-set-field-meta",
				text: `${x.set.name} (${x.set.code.toUpperCase()}) · ${plural(x.total, "card")}`,
			});
		});

		toggleAllBtn.addEventListener("click", () => {
			if (ticked.size === suggestions.length) ticked.clear();
			else suggestions.forEach((x) => ticked.add(x.listId));
			refresh();
		});
		cancelBtn.addEventListener("click", s.onCancel);
		linkBtn.addEventListener("click", () => {
			const links = suggestions.filter((x) => ticked.has(x.listId)).map((x) => ({ listId: x.listId, linkedSet: x.set }));
			const linked = s.plugin.linkListsToSets(links);
			new Notice(`Linked ${plural(linked, "list")} to their set.`);
			s.onDone();
		});
		refresh();
	});
}
