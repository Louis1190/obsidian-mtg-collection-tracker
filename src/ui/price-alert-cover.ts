import type { Notice } from "obsidian";
import { CARD_COPYRIGHT_LINE, formatCoverCredit } from "../core/card-model";
import type { Cover } from "../core/price";
import { addArtistIcon } from "./cover-credit";

/* -------------------------------------------------------------------------- */
/* The picture of a list behind its price alert: its row in Home's "Price alerts" block, and the notice. The picture is the
   list's cover (plugin.listAlertCover); the stylesheet draws it under a scrim that keeps white text readable on any
   artwork. Without a picture neither changes. The artist is named with it (ui/cover-credit.ts); the notice has no page to
   end, so it carries the copyright itself. */
/* -------------------------------------------------------------------------- */

export function setAlertCover(el: HTMLElement, cls: string, cover: string): void {
	el.addClass(cls);
	el.setCssProps({ "--mtg-alert-cover": `url("${cover}")` });
}

export interface ListAlertNoticeContent {
	name: string;
	line: string;
	cover: Cover;
}

// The notice is first made with its sentence as plain text, then laid out here: what stays if there is no picture.
export function decorateListAlertNotice(notice: Notice, { name, line, cover }: ListAlertNoticeContent): void {
	const box: HTMLElement | undefined = notice.containerEl;
	const body: HTMLElement | undefined = notice.messageEl;
	if (!cover.image || !box || !body) return;
	setAlertCover(box, "mtg-alert-notice", cover.image);
	body.empty();
	body.createDiv({ cls: "mtg-alert-notice-kicker", text: "Price alert" });
	body.createDiv({ cls: "mtg-alert-notice-name", text: name });
	body.createDiv({ cls: "mtg-alert-notice-line", text: line });
	const artist = formatCoverCredit(cover.artist);
	const credit = body.createDiv({ cls: "mtg-alert-notice-credit" });
	if (artist) addArtistIcon(credit);
	credit.createSpan({ text: [artist, CARD_COPYRIGHT_LINE].filter(Boolean).join(" · ") });
}
