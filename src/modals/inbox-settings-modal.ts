import { Modal, App, Notice } from "obsidian";
import type { CollectionCard, WantlistCard } from "../core/card-model";
import type MTGCollectionPlugin from "../plugin";
import { applyModalOpenAnimation, addModalCloseButton, closeModalAnimated } from "../ui/modal-animation";
import type { MTGCollectionView } from "../view";
import { renderConfirmScreen } from "./entity-settings-screens";
import {
	addSectionTitle,
	createActionGrid,
	addActionButton,
	addIoButtons,
	addMergeDuplicatesButton,
	addCopyMoveButtons,
} from "./entity-settings-controls";
import { renderListAlertField, type ListAlertField } from "./list-alert-field";
import { formatCount } from "../core/number-format";

/* -------------------------------------------------------------------------- */
/*  Inbox settings modal ("...")                                              */
/* -------------------------------------------------------------------------- */
// System list "Inbox" (see CollectionList.isInbox/ensureInboxList,
// MTGCollectionView.renderListTile) — its own modal rather than one more
// branch in ListSettingsModal: explicitly requested ("not the 'List Settings'
// window... but 'Inbox settings'"). Modeled on ListSettingsModal (explicitly
// requested, "copy List settings") — same grid of action buttons, same
// Copy/Move flow via CopyCardModal, same "Clear list?" confirmation screen,
// same Export/Copy to clipboard/Import row — MINUS two things, explicitly
// requested:
// - the "Display settings" section (Cover image / Icon);
// - the "Merge lists" action (Merge duplicates stays, only that action is
//   excluded).
// Two other exclusions do NOT come from the request but from the safeguard
// already established on the plugin side (deleteList/renameList, see their
// respective comments — "the UI already no longer shows... for Inbox"):
// neither the "List name" field (renameList silently no-ops on isInbox), nor
// "Delete list" (deleteList no-ops likewise) — showing them would suggest
// that a click does something while that safeguard would cancel it without
// saying so.
// With no field to "save", no "Save and close" row either: the round close
// cross (addModalCloseButton) is enough, each action here applies immediately
// on click, exactly as Copy/Move/Clear/Merge duplicates/Export/Import already
// do in ListSettingsModal itself.
//
// ONE modal for both sections: the wantlist Inbox (Wantlist.isInbox, added
// after the list one) behaves exactly like it, and the two only differ by
// names — the noun, which array holds the entity and its cards, and which
// plugin/view methods act on them — so `kind` picks a small descriptor
// (inboxOps) instead of a second copy of this file. "list" stays the default:
// the My Collection call sites did not change.

export type InboxKind = "list" | "wantlist";

// What differs between the two Inboxes. Every function re-reads the settings
// when called (restoreBackup replaces the settings object, never cache it).
interface InboxOps {
	noun: InboxKind;
	sourceKind: "collection" | "wantlist";
	find: (id: string) => { id: string; name: string } | undefined;
	cards: (id: string) => (CollectionCard | WantlistCard)[];
	clear: (id: string) => void;
	remove: (id: string) => void;
	mergeDuplicates: (id: string) => { merged: number; removed: number };
	closeIfOpen: (id: string) => void;
	io: (id: string, close: () => void) => Parameters<typeof addIoButtons>[1];
}

function inboxOps(kind: InboxKind, plugin: MTGCollectionPlugin, view: MTGCollectionView): InboxOps {
	if (kind === "wantlist") {
		return {
			noun: "wantlist",
			sourceKind: "wantlist",
			find: (id) => plugin.settings.wantlists.find((w) => w.id === id),
			cards: (id) => plugin.settings.wantlist.filter((c) => c.listId === id),
			clear: (id) => plugin.clearWantlist(id),
			remove: (id) => plugin.deleteWantlist(id),
			mergeDuplicates: (id) => plugin.mergeWantlistDuplicates(id),
			closeIfOpen: (id) => view.closeWantlistIfOpen(id),
			io: (id, close) => ({
				close,
				exportCsv: () => view.exportWantlistCsv(id),
				exportTxt: () => view.exportWantlistTxt(id),
				copyTxt: () => view.copyWantlistTxt(id),
				importCsv: () => view.triggerImportIntoWantlist(id),
				importTxt: () => view.triggerImportTxtIntoWantlist(id),
			}),
		};
	}
	return {
		noun: "list",
		sourceKind: "collection",
		find: (id) => plugin.settings.lists.find((l) => l.id === id),
		cards: (id) => plugin.settings.collection.filter((c) => c.listId === id),
		clear: (id) => plugin.clearList(id),
		remove: (id) => plugin.deleteList(id),
		mergeDuplicates: (id) => plugin.mergeListDuplicates(id),
		closeIfOpen: (id) => view.closeListIfOpen(id),
		io: (id, close) => ({
			close,
			exportCsv: () => view.exportListCsv(id),
			exportTxt: () => view.exportListTxt(id),
			copyTxt: () => view.copyListTxt(id),
			importCsv: () => view.triggerImportIntoList(id),
			importTxt: () => view.triggerImportTxtIntoList(id),
		}),
	};
}

export class InboxSettingsModal extends Modal {
	private plugin: MTGCollectionPlugin;
	private view: MTGCollectionView;
	private listId: string;
	private ops: InboxOps;
	private confirmingClear = false;
	private alertField: ListAlertField | null = null;

	// `listId` is the id of the Inbox entity, whichever kind (a wantlist's for
	// "wantlist"): the name is kept from before the wantlist Inbox existed.
	constructor(app: App, plugin: MTGCollectionPlugin, view: MTGCollectionView, listId: string, kind: InboxKind = "list") {
		super(app);
		this.plugin = plugin;
		this.view = view;
		this.listId = listId;
		this.ops = inboxOps(kind, plugin, view);
	}

	onOpen() {
		// Opening fade + zoom, shared by all of the plugin's modals — see
		// modal-animation.ts.
		applyModalOpenAnimation(this);
		// Round close cross + hiding of Obsidian's native cross, shared by all of
		// the plugin's modals — see modal-animation.ts.
		addModalCloseButton(this);
		// Full screen and two buttons per row on a phone (styles.css), for the four settings windows only: other windows
		// share .mtg-list-actions-modal.
		this.modalEl.addClass("mtg-entity-settings-modal");
		this.draw();
	}

	close() {
		this.alertField?.save();
		closeModalAnimated(this, () => super.close());
	}

	draw() {
		const { contentEl } = this;
		this.alertField?.save();
		this.alertField = null;
		contentEl.empty();
		contentEl.addClass("mtg-list-actions-modal");

		const ops = this.ops;
		const list = ops.find(this.listId);
		if (!list) {
			this.close();
			return;
		}

		// Same full-format confirmation screen as ListSettingsModal (renderConfirmScreen) — Inbox can never be deleted,
		// but emptying it remains a valid action (clearList only touches settings.collection, never the list itself).
		if (this.confirmingClear) {
			const cardCount = ops.cards(list.id).length;
			renderConfirmScreen(contentEl, {
				title: `Clear ${ops.noun}?`,
				message: `Are you sure you want to remove all ${formatCount(cardCount)} card(s) from "${list.name}"? The ${ops.noun} itself will be kept. This cannot be undone.`,
				confirmLabel: "Yes, clear",
				onConfirm: () => {
					ops.clear(list.id);
					new Notice(`Cleared "${list.name}".`);
					this.confirmingClear = false;
					this.view.render();
					this.draw();
				},
				onCancel: () => {
					this.confirmingClear = false;
					this.draw();
				},
			});
			return;
		}

		contentEl.createEl("h2", { text: "Inbox settings" });

		this.alertField = renderListAlertField(contentEl, this.plugin, list.id, ops.noun === "list" ? "above" : "below");

		addSectionTitle(contentEl, "Actions");

		// The 7 "Actions" buttons all live in ONE grid container (3-3-1) rather than 3 separate rows bounded to 3
		// cells (see createActionGrid): explicitly reported via screenshot ("I'd like the buttons to 'wrap' naturally").
		// No "Merge with another list" nor Delete/Rename/Display settings: Inbox is a deliberately reduced variant of
		// ListSettingsModal.
		const actionsRow = createActionGrid(contentEl);
		// Copy / Move: Inbox is a normal list for these two operations.
		addCopyMoveButtons(actionsRow, {
			app: this.app,
			plugin: this.plugin,
			noun: ops.noun,
			sourceKind: ops.sourceKind,
			cards: () => ops.cards(list.id),
			afterCopy: () => {
				this.view.render();
				this.draw();
			},
			afterMove: () => {
				// deleteList/deleteWantlist no-op on Inbox (see their own safeguard) — Inbox therefore stays in place
				// once emptied, exactly the behavior wanted here.
				if (ops.cards(list.id).length === 0) {
					ops.remove(list.id);
				}
				ops.closeIfOpen(list.id);
				this.close();
			},
		});
		addActionButton(actionsRow, {
			icon: "eraser",
			label: `Clear ${ops.noun}`,
			danger: true,
			onClick: () => {
				this.confirmingClear = true;
				this.draw();
			},
		});
		addMergeDuplicatesButton(actionsRow, {
			noun: ops.noun,
			merge: () => ops.mergeDuplicates(list.id),
			onMerged: () => this.view.render(),
		});
		addIoButtons(actionsRow, ops.io(list.id, () => this.close()));
	}

	onClose() {
		this.contentEl.empty();
		this.view.render();
	}
}
