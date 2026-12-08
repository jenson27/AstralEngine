import { PROJECT_ASSETS_CHANGED_EVENT } from "../shared/project-constants.js";
import { AstralLogger } from "../../diagnostics/logger.js";
import { ProjectJsonConflictError } from "../documents/project-json-file-store.js";
import { CloseOpenMenus } from "../ui/dom-utils.js";

const ACTION_NOT_HANDLED = null;

export class SpriteAnimationEditorDocumentController {
    constructor({
        rootElement,
        workspace,
        documentWorkspace,
        fileStore,
        imagePicker,
        logger = AstralLogger,
        hasInvalidDurationEdit = () => false,
        setMessage,
        handleError,
    }) {
        this._root = rootElement;
        this._ownerDocument = rootElement.ownerDocument ?? globalThis.document;
        this._workspace = workspace;
        this._documentWorkspace = documentWorkspace;
        this._fileStore = fileStore;
        this._imagePicker = imagePicker;
        this._logger = logger;
        this._hasInvalidDurationEdit = hasInvalidDurationEdit;
        this._setMessage = setMessage;
        this._handleError = handleError;
        this._conflicts = new Map();
        this._creationTexturePath = null;
        this._isDisposed = false;
        this._createAnimationDialog = this._ownerDocument?.getElementById?.(
            "editor-create-animation-dialog",
        );
        this._createAnimationButton = this._ownerDocument?.getElementById?.(
            "editor-create-sprite-animation",
        );
        this._onCreateAnimationClick = () => {
            CloseOpenMenus(this._ownerDocument);
            this.CreateAnimation();
        };
        this._onCreateDialogClick = (event) => {
            void this._HandleCreateDialogClick(event);
        };
        this._createAnimationButton?.addEventListener(
            "click",
            this._onCreateAnimationClick,
        );
        this._createAnimationDialog?.addEventListener(
            "click",
            this._onCreateDialogClick,
        );
    }

    CreateAnimation() {
        if (!this._createAnimationDialog || this._isDisposed) {
            return false;
        }

        this._creationTexturePath = null;
        this._createAnimationDialog.querySelector('[data-role="animation-create-name"]').value = "";
        this._createAnimationDialog.querySelector('[data-role="animation-create-image"]').textContent = "No image selected";
        this._createAnimationDialog.querySelector('[data-role="animation-create-message"]').textContent =
            "Choose a name and sprite sheet image. You can change the frame grid later.";
        this._createAnimationDialog.showModal();
        return true;
    }

    GetConflict(documentId) {
        return this._conflicts.get(documentId) ?? null;
    }

    ClearConflict(documentId) {
        this._conflicts.delete(documentId);
    }

    HandleAction(action, document) {
        if (action === "save") {
            return this.SaveDocument(document);
        }
        if (action === "overwrite-latest") {
            return this.OverwriteLatest(document);
        }
        return ACTION_NOT_HANDLED;
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._createAnimationButton?.removeEventListener(
            "click",
            this._onCreateAnimationClick,
        );
        this._createAnimationDialog?.removeEventListener(
            "click",
            this._onCreateDialogClick,
        );
    }

    async CloseDocument(documentId) {
        const document = this._workspace.GetDocument(documentId);
        if (!document) {
            return false;
        }
        if (document.IsDirty) {
            const action = await this._ChooseUnsavedCloseAction(document);
            if (action === "cancel") {
                return false;
            }
            if (action === "save" && !(await this.SaveDocument(document))) {
                return false;
            }
        }
        this._conflicts.delete(documentId);
        return this._workspace.CloseDocument(documentId);
    }

    async SaveDocument(document, expectedHash = document.GetHash()) {
        if (this._hasInvalidDurationEdit(document.Id)) {
            this._setMessage("Fix the frame duration or press Escape to cancel it.", "error");
            return false;
        }
        const wasDraft = document.GetSnapshot().isDraft;
        try {
            if (typeof this._fileStore.SaveAssetTransaction === "function") {
                await this._workspace.SaveDocument(
                    document.Id,
                    expectedHash === document.GetHash()
                        ? undefined
                        : { expectedHash },
                );
            } else {
                const content = document.Serialize();
                const result = await this._fileStore.Save(
                    document.RelativePath,
                    content,
                    expectedHash,
                );
                document.MarkSaved(result.hash, JSON.parse(content));
            }
            this._conflicts.delete(document.Id);
            globalThis.window?.dispatchEvent?.(
                new Event(PROJECT_ASSETS_CHANGED_EVENT),
            );
            this._setMessage(wasDraft ? "Created in project." : "Saved to project.");
            return true;
        } catch (error) {
            if (error instanceof ProjectJsonConflictError) {
                if (!document.GetSnapshot().isDraft && error.currentHash) {
                    this._conflicts.set(document.Id, {
                        currentHash: error.currentHash,
                        canOverwrite: true,
                    });
                } else if (!document.GetSnapshot().isDraft) {
                    this._conflicts.set(document.Id, { canOverwrite: false });
                }
                if (document.GetSnapshot().isDraft) {
                    this._setMessage(
                        "That name or asset ID is already in use. Change the draft name, then create it again.",
                        "error",
                    );
                    return false;
                }
            }
            this._handleError(error);
            return false;
        }
    }

    async OverwriteLatest(document) {
        const conflict = this._conflicts.get(document.Id);
        if (!conflict?.currentHash) {
            this._setMessage("Reload the current file before overwriting.", "error");
            return false;
        }
        if (!globalThis.confirm("Overwrite the newer project file with your editor version?")) {
            return false;
        }
        return this.SaveDocument(document, conflict.currentHash);
    }

    async _ChooseUnsavedCloseAction(document) {
        const dialog = this._root.ownerDocument.getElementById(
            "editor-animation-unsaved-close-dialog",
        );
        if (!dialog?.showModal) {
            return "cancel";
        }
        const message = dialog.querySelector("[data-role='animation-unsaved-message']");
        if (message) {
            message.textContent = `${document.Title} has unsaved animation changes.`;
        }
        return new Promise((resolve) => {
            dialog.addEventListener(
                "close",
                () => resolve(dialog.returnValue || "cancel"),
                { once: true },
            );
            dialog.showModal();
        });
    }

    async _HandleCreateDialogClick(event) {
        const button = event.target.closest("[data-animation-create-action]");
        if (!button || !this._createAnimationDialog?.contains(button)) {
            return;
        }
        const message = this._createAnimationDialog.querySelector('[data-role="animation-create-message"]');
        if (button.dataset.animationCreateAction === "cancel") {
            this._createAnimationDialog.close();
            return;
        }
        if (button.dataset.animationCreateAction === "choose-image") {
            const imagePath = await this._imagePicker?.PickImage();
            if (imagePath) {
                this._creationTexturePath = imagePath;
                this._createAnimationDialog.querySelector('[data-role="animation-create-image"]').textContent = imagePath;
            }
            return;
        }
        if (button.dataset.animationCreateAction !== "create") {
            return;
        }
        button.disabled = true;
        try {
            const name = this._createAnimationDialog.querySelector('[data-role="animation-create-name"]').value.trim();
            const grid = {
                frameWidth: Number(this._createAnimationDialog.querySelector('[data-role="animation-grid-width"]').value),
                frameHeight: Number(this._createAnimationDialog.querySelector('[data-role="animation-grid-height"]').value),
                columns: Number(this._createAnimationDialog.querySelector('[data-role="animation-grid-columns"]').value),
            };
            const document = await this._workspace.CreateDraft({
                name,
                texturePath: this._creationTexturePath,
                grid,
            });
            this._createAnimationDialog.close();
            await this._documentWorkspace.ActivateDocument(document.Id);
            this._setMessage("Draft created. Review the grid, then select Create Asset to save it to the project.");
        } catch (error) {
            message.textContent = error.message;
            this._logger?.Error("Sprite animation draft creation failed.", error);
        } finally {
            button.disabled = false;
        }
    }
}
