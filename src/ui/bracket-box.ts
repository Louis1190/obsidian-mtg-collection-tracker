import { SPELLBOOK_SITE_URL } from "../api/commander-spellbook";
import {
	BRACKET_RULES_DATE,
	MAX_FAST_MANA_IN_BRACKET_4,
	MAX_GAME_CHANGERS_IN_BRACKET_4,
	bracketStatsName,
	cardsReachMoreThan,
	floorText,
	suggestsExtraTurnIntent,
	type BracketCombo,
	type BracketListKey,
	type BracketReport,
	type DeclaredBracket,
} from "../core/bracket";
import { formatCount } from "../core/number-format";
import { openExternalUrl, renderLoadingDots } from "./card-detail-fx";

/* -------------------------------------------------------------------------- */
/* The "Bracket" block of the Deck stats of a Commander deck */
/* -------------------------------------------------------------------------- */
// Drawn at once with loading dots, filled when the two sources have answered (or given up): the block then grows to its
// height instead of pushing the charts below it down in one jump.

const COMBOS_SHOWN = 6;
// A spell deck can hold a few dozen ways to replay spells: the note names the first ones.
const REPLAYERS_SHOWN = 6;
const GROW_MS = 220;
// What a combo does, the part that ends a game first: its list also names every trigger on the way.
const GAME_ENDING = /^(?:win|infinite (?:damage|lifeloss|mill))/i;
const LIST_LABELS: Record<BracketListKey, string> = {
	gameChangers: "Game Changers",
	massLandDenial: "mass land denial",
	extraTurns: "extra turns",
	replay: "ways to replay spells",
};

// declared: the bracket the owner chose, shown first and at once (it needs no answer). The cards' own are then told apart as
// what the cards show, and one that reaches more than the owner chose is said.
export function renderBracketSection(section: HTMLElement, load: () => Promise<BracketReport | null>, declared: DeclaredBracket | null = null): void {
	section.createDiv({ cls: "mtg-deck-stats-title", text: "Bracket" });
	if (declared !== null) {
		const chosen = section.createDiv({ cls: "mtg-bracket-headline mtg-bracket-declared" });
		chosen.createSpan({ cls: "mtg-bracket-floor", text: String(declared) });
		chosen.createSpan({ cls: "mtg-bracket-name", text: bracketStatsName(declared) });
		chosen.createSpan({ cls: "mtg-bracket-note", text: "your choice" });
	}
	const body = section.createDiv({ cls: "mtg-bracket-body" });
	renderLoadingDots(body);
	const fill = (report: BracketReport | null) => {
		// The window may have been closed while we were waiting.
		if (!body.isConnected) return;
		const from = body.offsetHeight;
		body.removeClass("mtg-loading-dots");
		body.empty();
		if (report) drawReport(body, report, declared);
		else body.createDiv({ cls: "mtg-bracket-note", text: "Couldn't be checked: the card lists can't be read from Scryfall." });
		const to = body.offsetHeight;
		if (from !== to && typeof body.animate === "function") {
			body.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: GROW_MS, easing: "ease" });
		}
	};
	void load().then(fill, () => fill(null));
}

function drawReport(body: HTMLElement, report: BracketReport, declared: DeclaredBracket | null): void {
	if (declared !== null) body.createDiv({ cls: "mtg-bracket-note mtg-bracket-cards-title", text: "What the cards show" });
	const headline = body.createDiv({ cls: "mtg-bracket-headline" });
	headline.createSpan({ cls: "mtg-bracket-floor", text: floorText(report.floor) });
	headline.createSpan({ cls: "mtg-bracket-name", text: bracketStatsName(report.floor) });
	if (cardsReachMoreThan(report.floor, declared)) {
		body.createDiv({
			cls: "mtg-bracket-row mtg-bracket-warning",
			text: `The cards reach ${floorText(report.floor)}, more than the ${declared} you chose.`,
		});
	}

	const cardRow = (label: string, names: string[], note?: string) => {
		if (names.length === 0) return;
		const row = body.createDiv({ cls: "mtg-bracket-row" });
		row.createDiv({ cls: "mtg-bracket-label", text: `${label} (${formatCount(names.length)})` });
		// Not commas: card names have their own.
		row.createDiv({ text: names.join(" · ") });
		if (note) row.createDiv({ cls: "mtg-bracket-note", text: note });
	};
	const tooMany = report.gameChangers.length > MAX_GAME_CHANGERS_IN_BRACKET_4;
	cardRow("Game Changers", report.gameChangers, tooMany ? `More than ${MAX_GAME_CHANGERS_IN_BRACKET_4}: bracket 5.` : undefined);
	cardRow(
		"Permanent fast mana",
		report.fastMana,
		report.fastMana.length > MAX_FAST_MANA_IN_BRACKET_4
			? `Game Changers too. More than ${MAX_FAST_MANA_IN_BRACKET_4}: bracket 5.`
			: "Game Changers too, barred below bracket 4."
	);
	cardRow("Mass land denial", report.massLandDenial, "Bracket 5 only.");
	cardRow(
		"Extra turns",
		report.extraTurns,
		report.extraTurns.length > 1 ? "More than one: bracket 4, by Wizards' rule of thumb." : "One is fine below bracket 4."
	);
	if (suggestsExtraTurnIntent(report)) drawExtraTurnIntent(body, report.replayers);
	if (report.combos.length > 0) drawCombos(body, report.combos);

	if (report.floor === 2) {
		body.createDiv({
			cls: "mtg-bracket-row",
			text: report.combosChecked
				? "No Game Changer, mass land denial or combo that raises it."
				: "No Game Changer or mass land denial.",
		});
	}
	if (!report.combosChecked) {
		body.createDiv({ cls: "mtg-bracket-row", text: "Combos not checked: no usable answer from Commander Spellbook." });
	}
	const outdated = report.outdated ?? [];
	if (outdated.length > 0) {
		const since = new Date(Math.min(...outdated.map((o) => o.since)));
		const day = since.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
		const names = outdated.map((o) => LIST_LABELS[o.list]).join(", ");
		body.createDiv({ cls: "mtg-bracket-row", text: `Card lists not renewed since ${day}: ${names}.` });
	}
	body.createDiv({
		cls: "mtg-bracket-note",
		text: `A list can't show theme or intent: take this as a minimum. Wizards' rules of ${BRACKET_RULES_DATE} (beta).`,
	});
	if (report.combosChecked) {
		const link = body.createEl("a", { cls: "mtg-bracket-link", text: "Combos from Commander Spellbook", href: SPELLBOOK_SITE_URL });
		link.addEventListener("click", (event) => {
			event.preventDefault();
			openExternalUrl(SPELLBOOK_SITE_URL);
		});
	}
}

// Wizards asks whether the owner means to take several extra turns, which no list answers: the one extra turn card is fine
// below bracket 4 unless it is the plan. Only said here, so the minimum on the tile and header stays what the cards force.
function drawExtraTurnIntent(body: HTMLElement, replayers: string[]): void {
	const row = body.createDiv({ cls: "mtg-bracket-row" });
	row.createDiv({ cls: "mtg-bracket-label", text: `Ways to copy or replay spells (${formatCount(replayers.length)})` });
	const shown = replayers.slice(0, REPLAYERS_SHOWN);
	const more = replayers.length - shown.length;
	row.createDiv({ text: more > 0 ? `${shown.join(" · ")} · + ${formatCount(more)} more` : shown.join(" · ") });
	row.createDiv({
		cls: "mtg-bracket-note",
		text: "Wizards counts the intent to take several extra turns, which a list can't show. With this many ways to replay spells, the one extra turn could be built to be chained: if that is the plan, it is bracket 4.",
	});
}

function drawCombos(body: HTMLElement, combos: BracketCombo[]): void {
	const row = body.createDiv({ cls: "mtg-bracket-row" });
	row.createDiv({ cls: "mtg-bracket-label", text: `Combos (${formatCount(combos.length)})` });
	for (const combo of combos.slice(0, COMBOS_SHOWN)) {
		const item = row.createDiv({ cls: "mtg-bracket-combo" });
		item.createDiv({ text: combo.cards.join(" + ") });
		const ending = combo.results.filter((result) => GAME_ENDING.test(result));
		const does = (ending.length > 0 ? ending : combo.results).slice(0, 2);
		const floor = combo.floor === 5 ? "bracket 5" : floorText(combo.floor);
		item.createDiv({ cls: "mtg-bracket-note", text: [...does, floor].join(" · ") });
	}
	if (combos.length > COMBOS_SHOWN) {
		row.createDiv({ cls: "mtg-bracket-note", text: `+ ${formatCount(combos.length - COMBOS_SHOWN)} more` });
	}
}
