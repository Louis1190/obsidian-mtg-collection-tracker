import { App, Modal, Notice } from "obsidian";
import type MTGCollectionPlugin from "../plugin";
import type { MTGCollectionView } from "../view";
import { findCoverCard, groupByList } from "../core/price";
import { applyModalOpenAnimation, closeModalAnimated, addModalCloseButton } from "../ui/modal-animation";
import { MergeListsModal } from "./merge-modals";
import {
	renderConfirmScreen,
	renderMergeTargetScreen,
	renderCoverPickerScreen,
	renderIconPickerScreen,
	newIconPickerState,
	openIconPicker,
} from "./entity-settings-screens";
import {
	renderNameField,
	addSectionTitle,
	createActionGrid,
	addActionButton,
	addIoButtons,
	addMergeDuplicatesButton,
	addCopyMoveButtons,
	renderDisplaySettings,
	renderSaveRow,
} from "./entity-settings-controls";
import { chosenSet, renderSetField, renderSetSuggestions, renderSetLinkReviewScreen } from "./set-link-field";
import { renderListAlertField, type ListAlertField } from "./list-alert-field";
import type { LinkedSet } from "../core/data-model";
import { formatCount } from "../core/number-format";

/* -------------------------------------------------------------------------- */
/*  List actions modal ("...")                                                */
/* -------------------------------------------------------------------------- */

export class ListSettingsModal extends Modal {
	private plugin: MTGCollectionPlugin;
	private view: MTGCollectionView;
	private listId: string;
	private confirmingDelete = false;
	private confirmingClear = false;
	private pickingMergeTarget = false;
	private pickingCoverImage = false;
	private pickingIcon = false;
	private reviewingSetLinks = false;
	// What has been typed in the name field and not saved yet: a redraw (a set linked, an icon chosen) must not lose it.
	private typedName: string | null = null;
	private alertField: ListAlertField | null = null;
	// State of the icon picker (current choice, tab, deduplicated sets), see IconPickerState.
	private iconPicker = newIconPickerState();

	constructor(app: App, plugin: MTGCollectionPlugin, view: MTGCollectionView, listId: string) {
		super(app);
		this.plugin = plugin;
		this.view = view;
		this.listId = listId;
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

		const list = this.plugin.settings.lists.find((l) => l.id === this.listId);
		if (!list) {
			this.close();
			return;
		}

		if (this.confirmingDelete) {
			const cardCount = this.plugin.settings.collection.filter(
				(c) => c.listId === list.id
			).length;
			renderConfirmScreen(contentEl, {
				title: "Delete list?",
				message: `Are you sure you want to delete "${list.name}"? This will remove ${formatCount(cardCount)} card(s) from your collection. This cannot be undone.`,
				confirmLabel: "Yes, delete",
				onConfirm: () => {
					this.plugin.deleteList(list.id);
					this.view.closeListIfOpen(list.id);
					this.close();
				},
				onCancel: () => {
					this.confirmingDelete = false;
					this.draw();
				},
			});
			return;
		}

		// Same full-format confirmation screen as "Delete list?" above (not the in-place Delete/Cancel swap of the
		// bulk-actions bar) — consistent with the other destructive action in this window. The entity itself is not
		// deleted, so no close*IfOpen/close() here, just a refresh.
		if (this.confirmingClear) {
			const cardCount = this.plugin.settings.collection.filter(
				(c) => c.listId === list.id
			).length;
			renderConfirmScreen(contentEl, {
				title: "Clear list?",
				message: `Are you sure you want to remove all ${formatCount(cardCount)} card(s) from "${list.name}"? The list itself will be kept. This cannot be undone.`,
				confirmLabel: "Yes, clear",
				onConfirm: () => {
					this.plugin.clearList(list.id);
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

		// Screen for choosing the 2nd entity (renderMergeTargetScreen, entity-settings-screens.ts); the merge itself
		// is delegated to MergeListsModal (merge-modals.ts).
		if (this.pickingMergeTarget) {
			const otherLists = this.plugin.settings.lists.filter((l) => l.id !== list.id && !l.isInbox);
			renderMergeTargetScreen(contentEl, {
				noun: "list",
				currentName: list.name,
				candidates: groupByList(otherLists, this.plugin.settings.collection, this.plugin.settings.priceCurrency),
				onChoose: (targetId) => {
					this.close();
					new MergeListsModal(this.app, this.plugin, this.view, [list.id, targetId]).open();
				},
				onCancel: () => {
					this.pickingMergeTarget = false;
					this.draw();
				},
			});
			return;
		}

		// "Cover image" screen (renderCoverPickerScreen, entity-settings-screens.ts).
		if (this.pickingCoverImage) {
			const rows = this.plugin.settings.collection.filter((c) => c.listId === list.id);
			renderCoverPickerScreen(contentEl, {
				noun: "list",
				cards: [...rows]
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((c) => ({ key: c.id, name: c.name, artCropUrl: c.artCropUrl, imageUrl: c.imageUrl, artist: c.artist })),
				// The copy the cover stands on, which may no longer be the one chosen.
				currentKey: findCoverCard(rows, list.coverCardId, list.coverPicture)?.id ?? list.coverCardId,
				save: (key) => this.plugin.setListCoverCard(list.id, key),
				onDone: () => {
					this.pickingCoverImage = false;
					this.view.render();
					this.draw();
				},
				onCancel: () => {
					this.pickingCoverImage = false;
					this.draw();
				},
			});
			return;
		}

		// "Icon" screen (renderIconPickerScreen, entity-settings-screens.ts); its state (current choice, tab,
		// deduplicated sets) lives in this.iconPicker to survive tab changes.
		if (this.pickingIcon) {
			renderIconPickerScreen(contentEl, {
				plugin: this.plugin,
				noun: "list",
				state: this.iconPicker,
				save: (icon) => this.plugin.setListIcon(list.id, icon),
				onDone: () => {
					this.pickingIcon = false;
					this.view.render();
					this.draw();
				},
				onCancel: () => {
					this.pickingIcon = false;
					this.draw();
				},
			});
			return;
		}

		// Every suggested link at once (set-link-field.ts), for the lists that existed before the "Set" field.
		if (this.reviewingSetLinks) {
			const done = () => {
				this.reviewingSetLinks = false;
				this.draw();
			};
			renderSetLinkReviewScreen(contentEl, {
				plugin: this.plugin,
				onDone: () => {
					this.view.render();
					done();
				},
				onCancel: done,
			});
			return;
		}

		contentEl.createEl("h2", { text: "List settings" });

		const nameInput = renderNameField(contentEl, "List name", this.typedName ?? list.name);
		nameInput.addEventListener("input", () => (this.typedName = nameInput.value));

		// A choice here acts at once, like the icon and the cover; the whole window is redrawn since linking can give
		// the list its icon.
		const changeSet = (linkedSet: LinkedSet | undefined) => {
			this.plugin.setListLinkedSet(list.id, linkedSet);
			this.view.render();
			this.draw();
		};
		renderSetField(contentEl, {
			plugin: this.plugin,
			selected: list.linkedSet,
			onChange: changeSet,
			// No redraw of the window: the box already shows the choice.
			onVariantsChange: (includeVariants) => {
				this.plugin.setListIncludeVariants(list.id, includeVariants);
				this.view.render();
			},
		});
		renderSetSuggestions(contentEl, {
			plugin: this.plugin,
			listId: list.id,
			onLink: (linkedSet) => changeSet(chosenSet(this.plugin, linkedSet)),
			onReview: () => {
				this.reviewingSetLinks = true;
				this.draw();
			},
		});

		renderDisplaySettings(contentEl, {
			noun: "list",
			icon: list.listIcon,
			onChooseCover: () => {
				this.pickingCoverImage = true;
				this.draw();
			},
			onChooseIcon: () => {
				openIconPicker(this.iconPicker, list.listIcon);
				this.pickingIcon = true;
				this.draw();
			},
			removeIcon: () => this.plugin.setListIcon(list.id, undefined),
			onDone: () => {
				this.view.render();
				this.draw();
			},
		});

		this.alertField = renderListAlertField(contentEl, this.plugin, list.id, "above");

		addSectionTitle(contentEl, "Actions");

		// One grid, in this order: Copy/Move/Delete, Clear/Merge duplicates/Merge lists, Export/Copy to clipboard/Import
		// (three per row on a computer). See entity-settings-controls.ts for what each button does; here only what is
		// specific to a list.
		const actionsRow = createActionGrid(contentEl, { caretAtEnd: true });
		addCopyMoveButtons(actionsRow, {
			app: this.app,
			plugin: this.plugin,
			noun: "list",
			sourceKind: "collection",
			cards: () => this.plugin.settings.collection.filter((c) => c.listId === list.id),
			afterCopy: () => {
				this.view.render();
				this.draw();
			},
			afterMove: () => {
				// Checked rather than assumed: once all the cards have gone
				// (moveCollectionCardToList/moveCardToDeck/moveCollectionCardToWantlist remove them all from
				// settings.collection without exception), the emptied list no longer has a reason to exist.
				if (this.plugin.settings.collection.every((c) => c.listId !== list.id)) {
					this.plugin.deleteList(list.id);
				}
				// No explicit view.render() here: onClose() (called by close() below) already takes care of it.
				this.view.closeListIfOpen(list.id);
				this.close();
			},
		});
		addActionButton(actionsRow, {
			icon: "trash-2",
			label: "Delete list",
			danger: true,
			onClick: () => {
				this.confirmingDelete = true;
				this.draw();
			},
		});

		// Clear empties the list (keeps it, see clearList) via the same full-format confirmation screen as Delete;
		// Merge lists opens the pickingMergeTarget screen above, which delegates to MergeListsModal.
		addActionButton(actionsRow, {
			icon: "eraser",
			label: "Clear list",
			danger: true,
			onClick: () => {
				this.confirmingClear = true;
				this.draw();
			},
		});
		addMergeDuplicatesButton(actionsRow, {
			noun: "list",
			merge: () => this.plugin.mergeListDuplicates(list.id),
			onMerged: () => this.view.render(),
		});
		addActionButton(actionsRow, {
			icon: "git-merge",
			label: "Merge lists",
			onClick: () => {
				this.pickingMergeTarget = true;
				this.draw();
			},
		});

		addIoButtons(actionsRow, {
			close: () => this.close(),
			exportCsv: () => this.view.exportListCsv(list.id),
			exportTxt: () => this.view.exportListTxt(list.id),
			copyTxt: () => this.view.copyListTxt(list.id),
			importCsv: () => this.view.triggerImportIntoList(list.id),
			importTxt: () => this.view.triggerImportTxtIntoList(list.id),
		});

		renderSaveRow(contentEl, () => {
			const newName = nameInput.value.trim();
			if (!newName) return;
			this.plugin.renameList(list.id, newName);
			new Notice("List renamed.");
			this.close();
		});
	}

	onClose() {
		this.contentEl.empty();
		this.view.render();
	}
}

