import { AstralLogger } from "../../diagnostics/logger.js";
import { SpriteAnimationEditorActionController } from "./sprite-animation-editor-actions.js";
import { SpriteAnimationEditorDocumentController } from "./sprite-animation-editor-document-controller.js";
import { SpriteAnimationEditorView } from "./sprite-animation-editor-view.js";
import { SpriteAnimationTimelineView } from "./sprite-animation-timeline-view.js";

export class SpriteAnimationEditorPanel {
    constructor({
        rootElement,
        workspace,
        documentWorkspace,
        fileStore,
        imagePicker,
        resolveEntityName = null,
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
        this._workspace = workspace;
        this._documentWorkspace = documentWorkspace;
        this._logger = logger;
        this._message = "";
        this._messageState = "";
        this._isDisposed = false;
        this._timelineView = new SpriteAnimationTimelineView(rootElement);
        this._view = new SpriteAnimationEditorView(rootElement, {
            resolveEntityName,
            timelineView: this._timelineView,
        });
        this._documentController = new SpriteAnimationEditorDocumentController({
            rootElement,
            workspace,
            documentWorkspace,
            fileStore,
            imagePicker,
            logger,
            hasInvalidDurationEdit: (documentId) =>
                this._actions?.HasInvalidDurationEdit(documentId) ?? false,
            setMessage: (message, state) => this._SetMessage(message, state),
            handleError: (error) => this._HandleError(error),
        });
        this._actions = new SpriteAnimationEditorActionController({
            rootElement,
            workspace,
            view: this._view,
            timelineView: this._timelineView,
            documentController: this._documentController,
            imagePicker,
            logger,
            onRender: () => this._Render(),
            setMessage: (message, state) => this._SetMessage(message, state),
            handleError: (error) => this._HandleError(error),
        });
        this._unsubscribeDocuments = this._documentWorkspace.Subscribe(() =>
            this._HandleWorkspaceChange(),
        );
        this._Render();
    }

    OpenAsset(relativePath, assetId) {
        return this._workspace.OpenAsset(relativePath, assetId);
    }

    CloseDocument(documentId) {
        return this._documentController.CloseDocument(documentId);
    }

    CreateAnimation() {
        return this._documentController.CreateAnimation();
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._unsubscribeDocuments?.();
        this._actions.Dispose();
        this._documentController.Dispose();
        this._view.Dispose();
    }

    _HandleWorkspaceChange() {
        if (this._isDisposed) {
            return;
        }

        const active = this._documentWorkspace.ActiveDocument;
        const nextDocument = active?.kind === "sprite-animation"
            ? this._workspace.GetDocument(active.id)
            : null;
        this._actions.SetActiveDocument(nextDocument);
        this._Render();
    }

    _Render() {
        if (this._isDisposed) {
            return;
        }

        const state = this._actions.GetViewState();
        const { document } = state;
        state.snapshot = document?.GetSnapshot() ?? null;
        state.texture = document?.GetSelectedTexture() ?? null;
        state.message = this._message;
        state.messageState = this._messageState;
        state.conflict = document
            ? this._documentController.GetConflict(document.Id)
            : null;
        this._view.Render(state);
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
