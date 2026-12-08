import { formatCount } from "./number-format";
// The summary of a file import, without "Done: " or a final period (file-import.ts adds them): "12 added, 3
// updated, 2 not found". `updated` is absent for a deck's decklist import (there are only additions); the last
// part only appears if there are discarded lines, named by `missingLabel` ("not found" for a card Scryfall
// doesn't know, "skipped" for a deck CSV). `lists` is only given by an import that chose the lists itself (the file named
// them): "3393 added in 95 lists, 0 updated".
export function formatImportSummary(
	added: number,
	updated: number | undefined,
	missing: number,
	missingLabel: string,
	lists?: number
): string {
	const listsPart = lists === undefined ? "" : ` in ${formatCount(lists)} ${lists === 1 ? "list" : "lists"}`;
	const updatedPart = updated === undefined ? "" : `, ${formatCount(updated)} updated`;
	const missingPart = missing > 0 ? `, ${formatCount(missing)} ${missingLabel}` : "";
	return `${formatCount(added)} added${listsPart}${updatedPart}${missingPart}`;
}
