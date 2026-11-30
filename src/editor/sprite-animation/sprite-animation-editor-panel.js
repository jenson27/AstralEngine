import { AstralLogger } from "../../diagnostics/logger.js";
import { ProjectJsonConflictError } from "../documents/project-json-file-store.js";
import { CloseOpenMenus } from "../ui/dom-utils.js";
import { GetClipNames, GetFrameTriggers } from "./sprite-animation-editor-utils.js";
import { SpriteAnimationEditorView } from "./sprite-animation-editor-view.js";

export class SpriteAnimationEditorPanel {
    constructor({
        rootElement,
        workspace,
        documentWorkspace,
        fileStore,
        imagePicker,
        logger = AstralLogger,
    }) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError("SpriteAnimationEditorPanel requires a workspace element.");
        }
        if (
            !workspace ||
            typeof workspace.GetDocument !== "function" ||
            typeof workspace.Subscribe !== "function" ||
            typeof workspace.CloseDocument !== "function"
        ) {
            throw new TypeError("SpriteAnimationEditorPanel requires an animation workspace.");
        }
        if (
            !documentWorkspace ||
            typeof documentWorkspace.GetDocument !== "function" ||
            typeof documentWorkspace.Subscribe !== "function"
        ) {
            throw new TypeError("SpriteAnimationEditorPanel requires shared document tabs.");
        }
        if (!fileStore || typeof fileStore.Save !== "function") {
            throw new TypeError("SpriteAnimationEditorPanel requires a project JSON file store.");
        }

        this._root = rootElement;
        this._ownerDocument = rootElement.ownerDocument ?? globalThis.document;
        this._view = new SpriteAnimationEditorView(rootElement);
        this._workspace = workspace;
        this._documentWorkspace = documentWorkspace;
        this._fileStore = fileStore;
        this._imagePicker = imagePicker;
        this._logger = logger;
        this._activeDocument = null;
        this._selectedClipById = new Map();
        this._selectedStepById = new Map();
        this._selectedSheetFrames = new Set();
        this._lastSheetFrame = null;
        this._conflicts = new Map();
        this._message = "";
        this._messageState = "";
        this._isDisposed = false;
        this._creationTexturePath = null;
        this._createAnimationDialog = this._ownerDocument?.getElementById?.(
            "editor-create-animation-dialog",
        );
        this._unsubscribeDocument = null;
        this._unsubscribeWorkspace = this._workspace.Subscribe(() =>
            this._HandleWorkspaceChange(),
        );
        this._unsubscribeDocuments = this._documentWorkspace.Subscribe(() =>
            this._HandleWorkspaceChange(),
        );
        this._onClick = (event) => this._HandleClick(event);
        this._onChange = (event) => this._HandleChange(event);
        this._onDragStart = (event) => this._HandleDragStart(event);
        this._onDragOver = (event) => this._HandleDragOver(event);
        this._onDrop = (event) => this._HandleDrop(event);
        this._onKeyDown = (event) => this._HandleKeyDown(event);
        this._onCreateAnimationClick = () => {
            CloseOpenMenus(this._ownerDocument);
            this.CreateAnimation();
        };
        this._onCreateDialogClick = (event) => {
            void this._HandleCreateDialogClick(event);
        };
        this._ownerDocument
            ?.getElementById?.("editor-create-sprite-animation")
            ?.addEventListener("click", this._onCreateAnimationClick);
        this._createAnimationDialog?.addEventListener(
            "click",
            this._onCreateDialogClick,
        );
        this._root.addEventListener("click", this._onClick);
        this._root.addEventListener("change", this._onChange);
        this._root.addEventListener("dragstart", this._onDragStart);
        this._root.addEventListener("dragover", this._onDragOver);
        this._root.addEventListener("drop", this._onDrop);
        this._root.addEventListener("keydown", this._onKeyDown);
        this._Render();
    }

    OpenAsset(relativePath, assetId) {
        return this._workspace.OpenAsset(relativePath, assetId);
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
            if (action === "save" && !(await this._SaveDocument(document))) {
                return false;
            }
        }
        this._conflicts.delete(documentId);
        return this._workspace.CloseDocument(documentId);
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }
        this._isDisposed = true;
        this._unsubscribeDocument?.();
        this._unsubscribeWorkspace?.();
        this._unsubscribeDocuments?.();
        this._root.removeEventListener("click", this._onClick);
        this._root.removeEventListener("change", this._onChange);
        this._root.removeEventListener("dragstart", this._onDragStart);
        this._root.removeEventListener("dragover", this._onDragOver);
        this._root.removeEventListener("drop", this._onDrop);
        this._root.removeEventListener("keydown", this._onKeyDown);
        this._ownerDocument
            ?.getElementById?.("editor-create-sprite-animation")
            ?.removeEventListener("click", this._onCreateAnimationClick);
        this._createAnimationDialog?.removeEventListener(
            "click",
            this._onCreateDialogClick,
        );
        this._view.Dispose();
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

    _HandleWorkspaceChange() {
        if (this._isDisposed) {
            return;
        }
        const active = this._documentWorkspace.ActiveDocument;
        const nextDocument = active?.kind === "sprite-animation"
            ? this._workspace.GetDocument(active.id)
            : null;
        if (nextDocument !== this._activeDocument) {
            this._unsubscribeDocument?.();
            this._activeDocument = nextDocument;
            this._unsubscribeDocument = nextDocument?.Subscribe(() => this._Render()) ?? null;
            this._selectedSheetFrames.clear();
            this._lastSheetFrame = null;
            if (nextDocument) {
                const definition = nextDocument.GetSnapshot().definition;
                const clipName = definition?.defaultClip;
                this._selectedClipById.set(
                    nextDocument.Id,
                    GetClipNames(definition).includes(clipName)
                        ? clipName
                        : GetClipNames(definition)[0] ?? null,
                );
                this._selectedStepById.set(nextDocument.Id, 0);
            }
        }
        this._Render();
    }

    _Render() {
        if (this._isDisposed) {
            return;
        }
        const document = this._activeDocument;
        const snapshot = document?.GetSnapshot() ?? null;
        const clipName = document
            ? this._selectedClipById.get(document.Id) ?? null
            : null;
        const frames = document && clipName
            ? document.GetFrameSequence(clipName)
            : [];
        const selectedStep = document
            ? this._selectedStepById.get(document.Id) ?? 0
            : 0;

        this._view.Render({
            snapshot,
            texture: document?.GetSelectedTexture() ?? null,
            clipName,
            frames,
            selectedStep,
            selectedSheetFrames: this._selectedSheetFrames,
            message: this._message,
            messageState: this._messageState,
            conflict: document ? this._conflicts.get(document.Id) ?? null : null,
        });
    }

    _HandleClick(event) {
        const sheetCell = event.target.closest("[data-frame-index]");
        if (sheetCell && this._root.contains(sheetCell)) {
            this._SelectSheetFrame(Number(sheetCell.dataset.frameIndex), event);
            return;
        }
        const timelineFrame = event.target.closest("[data-step-index]");
        if (timelineFrame && this._root.contains(timelineFrame)) {
            this._selectedStepById.set(
                this._activeDocument.Id,
                Number(timelineFrame.dataset.stepIndex),
            );
            this._Render();
            return;
        }
        const button = event.target.closest("[data-action]");
        if (!button || !this._root.contains(button) || !this._activeDocument) {
            return;
        }
        void this._RunAction(button.dataset.action, button);
    }

    _HandleChange(event) {
        const gridControl = event.target.closest("[data-grid-field]");
        if (gridControl && this._activeDocument) {
            this._SetGridField(gridControl.dataset.gridField, Number(gridControl.value));
            return;
        }
        const control = event.target.closest("[data-change]");
        if (!control || !this._activeDocument) {
            return;
        }
        const clipName = this._GetSelectedClipName();
        try {
            if (control.dataset.change === "loop") {
                this._activeDocument.SetLoop(clipName, control.checked);
            } else if (control.dataset.change === "default-clip") {
                this._activeDocument.SetDefaultClip(control.value);
            } else if (control.dataset.change === "event-clip") {
                this._activeDocument.SetEventClip(control.dataset.eventName, control.value);
            }
            this._SetMessage("Changes applied.");
        } catch (error) {
            this._HandleError(error);
        }
    }

    _HandleDragStart(event) {
        const frame = event.target.closest("[data-step-index]");
        if (!frame || !this._activeDocument) {
            return;
        }
        event.dataTransfer?.setData(
            "text/plain",
            JSON.stringify({ documentId: this._activeDocument.Id, stepIndex: Number(frame.dataset.stepIndex) }),
        );
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
        }
    }

    _HandleDragOver(event) {
        if (event.target.closest("[data-step-index]")) {
            event.preventDefault();
        }
    }

    _HandleDrop(event) {
        const target = event.target.closest("[data-step-index]");
        if (!target || !this._activeDocument) {
            return;
        }
        event.preventDefault();
        try {
            const dragged = JSON.parse(event.dataTransfer?.getData("text/plain") ?? "null");
            if (dragged?.documentId !== this._activeDocument.Id) {
                return;
            }
            this._activeDocument.MoveFrame(
                this._GetSelectedClipName(),
                dragged.stepIndex,
                Number(target.dataset.stepIndex),
            );
            this._selectedStepById.set(this._activeDocument.Id, Number(target.dataset.stepIndex));
        } catch (error) {
            this._HandleError(error);
        }
    }

    _HandleKeyDown(event) {
        if (!event.ctrlKey && !event.metaKey) {
            return;
        }
        const target = event.target;
        if (
            target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            target instanceof HTMLSelectElement
        ) {
            return;
        }
        if (event.key.toLowerCase() === "s") {
            event.preventDefault();
            void this._SaveActiveDocument();
        } else if (event.key.toLowerCase() === "z") {
            event.preventDefault();
            if (event.shiftKey) {
                this._activeDocument?.Redo();
            } else {
                this._activeDocument?.Undo();
            }
        } else if (event.key.toLowerCase() === "y") {
            event.preventDefault();
            this._activeDocument?.Redo();
        }
    }

    async _RunAction(action, button) {
        const document = this._activeDocument;
        if (!document) {
            return;
        }
        const clipName = this._GetSelectedClipName();
        try {
            switch (action) {
                case "undo":
                    document.Undo();
                    break;
                case "redo":
                    document.Redo();
                    break;
                case "save":
                    await this._SaveActiveDocument();
                    return;
                case "change-image": {
                    const texturePath = await this._imagePicker?.PickImage();
                    if (!texturePath) {
                        return;
                    }
                    await this._workspace.ChangeTexture(document.Id, texturePath);
                    this._SetMessage("Sprite sheet image changed. Check the frame grid before saving.");
                    break;
                }
                case "rename-draft": {
                    const name = this._root.querySelector('[data-role="draft-name"]')?.value.trim() ?? "";
                    await this._workspace.RenameDraft(document.Id, name);
                    this._SetMessage("Draft name updated.");
                    break;
                }
                case "add-clip": {
                    const input = this._root.querySelector('[data-role="new-clip-name"]');
                    const name = document.AddClip(input?.value ?? "");
                    this._selectedClipById.set(document.Id, name);
                    this._selectedStepById.set(document.Id, 0);
                    input.value = "";
                    break;
                }
                case "select-clip":
                    this._selectedClipById.set(document.Id, button.dataset.clipName);
                    this._selectedStepById.set(document.Id, 0);
                    break;
                case "add-frames": {
                    const clip = this._RequireSelectedClip();
                    const frameIndices = [...this._selectedSheetFrames].sort((a, b) => a - b);
                    const selectedStep = this._selectedStepById.get(document.Id) ?? null;
                    document.AddFrames(clip, frameIndices, selectedStep);
                    this._selectedSheetFrames.clear();
                    this._selectedStepById.set(document.Id, document.GetFrameSequence(clip).length - 1);
                    break;
                }
                case "rename-clip": {
                    const input = this._root.querySelector('[data-role="clip-name"]');
                    const nextName = input?.value ?? "";
                    document.RenameClip(clipName, nextName);
                    this._selectedClipById.set(document.Id, nextName.trim());
                    break;
                }
                case "delete-clip": {
                    const frames = document.GetFrameSequence(clipName);
                    const hasTriggers = frames.some((frame) => GetFrameTriggers(frame).length > 0);
                    if (hasTriggers && !globalThis.confirm("This clip contains gameplay actions. Delete the clip and its actions?")) {
                        return;
                    }
                    document.DeleteClip(clipName);
                    const definition = document.GetSnapshot().definition;
                    this._selectedClipById.set(
                        document.Id,
                        definition.defaultClip ?? GetClipNames(definition)[0] ?? null,
                    );
                    this._selectedStepById.set(document.Id, 0);
                    break;
                }
                case "delete-frame": {
                    const step = this._selectedStepById.get(document.Id) ?? 0;
                    const frame = document.GetFrameSequence(clipName)[step];
                    const hasTriggers = GetFrameTriggers(frame).length > 0;
                    if (hasTriggers && !globalThis.confirm("Remove this frame and its gameplay actions?")) {
                        return;
                    }
                    document.RemoveFrame(clipName, step, true);
                    this._selectedStepById.set(document.Id, Math.max(0, step - 1));
                    break;
                }
                case "set-duration": {
                    const input = this._root.querySelector('[data-role="frame-duration"]');
                    document.SetFrameDuration(
                        clipName,
                        this._selectedStepById.get(document.Id) ?? 0,
                        Number(input?.value),
                    );
                    break;
                }
                case "add-event": {
                    const eventName = this._root.querySelector('[data-role="new-event-name"]')?.value ?? "";
                    const targetClip = this._root.querySelector('[data-role="new-event-clip"]')?.value ?? null;
                    document.SetEventClip(eventName, targetClip);
                    break;
                }
                case "remove-event": {
                    const row = button.closest("[data-event-name]");
                    document.SetEventClip(row.dataset.eventName, null);
                    break;
                }
                case "reload-latest":
                    if (document.IsDirty && !globalThis.confirm("Discard editor changes and reload the latest file?")) {
                        return;
                    }
                    await this._workspace.ReloadDocument(document.Id);
                    this._conflicts.delete(document.Id);
                    this._SetMessage("Loaded the latest file.");
                    break;
                case "overwrite-latest":
                    await this._OverwriteLatest(document);
                    return;
                default:
                    return;
            }
            this._SetMessage("Changes applied.");
            this._Render();
        } catch (error) {
            this._HandleError(error);
        }
    }

    _SelectSheetFrame(frameIndex, event) {
        if (event.shiftKey && Number.isSafeInteger(this._lastSheetFrame)) {
            const minimum = Math.min(frameIndex, this._lastSheetFrame);
            const maximum = Math.max(frameIndex, this._lastSheetFrame);
            for (let index = minimum; index <= maximum; index += 1) {
                this._selectedSheetFrames.add(index);
            }
        } else if (event.ctrlKey || event.metaKey) {
            if (this._selectedSheetFrames.has(frameIndex)) {
                this._selectedSheetFrames.delete(frameIndex);
            } else {
                this._selectedSheetFrames.add(frameIndex);
            }
            this._lastSheetFrame = frameIndex;
        } else {
            this._selectedSheetFrames = new Set([frameIndex]);
            this._lastSheetFrame = frameIndex;
        }
        this._Render();
    }

    async _SaveActiveDocument() {
        if (!this._activeDocument) {
            return false;
        }
        return this._SaveDocument(this._activeDocument);
    }

    async _SaveDocument(document, expectedHash = document.GetHash()) {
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
                new Event("astral:project-assets-changed"),
            );
            this._SetMessage(wasDraft ? "Created in project." : "Saved to project.");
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
                    this._SetMessage(
                        "That name or asset ID is already in use. Change the draft name, then create it again.",
                        "error",
                    );
                    return false;
                }
            }
            this._HandleError(error);
            return false;
        }
    }

    _SetGridField(field, value) {
        const definition = this._activeDocument?.GetSnapshot().definition;
        if (!definition?.grid) {
            return;
        }
        const grid = {
            ...definition.grid,
            margin: [...(definition.grid.margin ?? [0, 0])],
            spacing: [...(definition.grid.spacing ?? [0, 0])],
        };
        if (field === "marginX") {
            grid.margin[0] = value;
        } else if (field === "marginY") {
            grid.margin[1] = value;
        } else if (field === "spacingX") {
            grid.spacing[0] = value;
        } else if (field === "spacingY") {
            grid.spacing[1] = value;
        } else {
            grid[field] = value;
        }
        this._activeDocument.SetGrid(grid);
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
            this._SetMessage("Draft created. Review the grid, then select Create Asset to save it to the project.");
        } catch (error) {
            message.textContent = error.message;
            this._logger?.Error("Sprite animation draft creation failed.", error);
        } finally {
            button.disabled = false;
        }
    }

    async _OverwriteLatest(document) {
        const conflict = this._conflicts.get(document.Id);
        if (!conflict?.currentHash) {
            this._SetMessage("Reload the current file before overwriting.", "error");
            return false;
        }
        if (!globalThis.confirm("Overwrite the newer project file with your editor version?")) {
            return false;
        }
        return this._SaveDocument(document, conflict.currentHash);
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

    _RequireSelectedClip() {
        const clipName = this._GetSelectedClipName();
        if (!clipName) {
            throw new Error("Select a clip before adding frames.");
        }
        return clipName;
    }

    _GetSelectedClipName() {
        return this._activeDocument
            ? this._selectedClipById.get(this._activeDocument.Id) ?? null
            : null;
    }

    _SetMessage(message, state = "") {
        this._message = message;
        this._messageState = state;
        this._Render();
    }

    _HandleError(error) {
        this._SetMessage(error.message, "error");
        this._logger?.Error("Sprite animation editor action failed.", error);
    }
}
