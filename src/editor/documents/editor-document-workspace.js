import { EditorDocumentTabs } from "../ui/editor-document-tabs.js";
import { AstralLogger } from "../../diagnostics/logger.js";

export class EditorDocumentWorkspace {
    constructor({
        rootElement,
        sceneWorkspace,
        animationWorkspace,
        onCloseDocument,
    }) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError("EditorDocumentWorkspace requires an editor root.");
        }
        if (
            !sceneWorkspace ||
            typeof sceneWorkspace.GetSnapshot !== "function" ||
            typeof sceneWorkspace.Subscribe !== "function" ||
            typeof sceneWorkspace.ActivateDocument !== "function" ||
            !animationWorkspace ||
            typeof animationWorkspace.GetSnapshot !== "function" ||
            typeof animationWorkspace.Subscribe !== "function"
        ) {
            throw new TypeError("EditorDocumentWorkspace requires scene and animation workspaces.");
        }
        if (typeof onCloseDocument !== "function") {
            throw new TypeError("EditorDocumentWorkspace requires a close handler.");
        }

        this._root = rootElement;
        this._sceneWorkspace = sceneWorkspace;
        this._animationWorkspace = animationWorkspace;
        this._onCloseDocument = onCloseDocument;
        this._listeners = new Set();
        this._activeDocumentId = sceneWorkspace.ActiveDocument?.id ?? null;
        this._previousDocumentIds = [];
        this._closingDocumentId = null;
        this._activationIntent = 0;
        this._isDisposed = false;
        this._tabs = new EditorDocumentTabs(
            rootElement.querySelector("#editor-document-tabs"),
            {
                onSelect: (id) => void this.ActivateDocument(id),
                onClose: (id) => void this.CloseDocument(id),
            },
        );
        this._sceneView = rootElement.querySelector("#editor-scene-document-view");
        this._animationView = rootElement.querySelector("#editor-sprite-animation-workspace");
        this._status = rootElement.querySelector('[data-role="editor-document-status"]');
        this._sceneSaveButton = rootElement.querySelector("#editor-save-scene");
        this._sceneSaveAsButton = rootElement.querySelector("#editor-save-scene-as");
        this._sceneFileMenu = rootElement.querySelector("#editor-file-menu");
        this._unsubscribers = [
            sceneWorkspace.Subscribe(() => this._HandleProviderChange("scene")),
            animationWorkspace.Subscribe(() => this._HandleProviderChange("sprite-animation")),
        ];
        this._Render();
    }

    get ActiveDocument() {
        return this.GetDocument(this._activeDocumentId);
    }

    GetDocument(documentId) {
        const sceneDocument = this._sceneWorkspace.GetDocument(documentId);
        if (sceneDocument) {
            return {
                id: sceneDocument.id,
                title: sceneDocument.title,
                relativePath: sceneDocument.relativePath,
                isDirty: sceneDocument.documentSession.IsDirty,
                kind: "scene",
                document: sceneDocument,
            };
        }
        const animationDocument = this._animationWorkspace.GetDocument(documentId);
        return animationDocument
            ? {
                id: animationDocument.Id,
                title: animationDocument.Title,
                relativePath: animationDocument.RelativePath,
                isDirty: animationDocument.IsDirty,
                kind: "sprite-animation",
                document: animationDocument,
            }
            : null;
    }

    GetSnapshot() {
        const sceneSnapshot = this._sceneWorkspace.GetSnapshot();
        const animationSnapshot = this._animationWorkspace.GetSnapshot();
        return {
            documents: [
                ...sceneSnapshot.documents.map((document) => ({
                    ...document,
                    kind: "scene",
                })),
                ...animationSnapshot.documents.map((document) => ({
                    ...document,
                    kind: "sprite-animation",
                })),
            ],
            activeDocumentId: this._activeDocumentId,
        };
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError("EditorDocumentWorkspace listener must be a function.");
        }
        this._listeners.add(listener);
        listener(this, null);
        return () => this._listeners.delete(listener);
    }

    BeginActivationIntent() {
        this._activationIntent += 1;
        return this._activationIntent;
    }

    ShowStatusMessage(message) {
        if (this._status) {
            this._status.textContent = message;
        }
    }

    async ActivateDocument(documentId, activationIntent = null) {
        if (this._isDisposed) {
            return false;
        }
        if (activationIntent === null) {
            this._activationIntent += 1;
        } else if (activationIntent !== this._activationIntent) {
            return false;
        }
        const document = this.GetDocument(documentId);
        if (!document) {
            return false;
        }
        if (document.kind === "scene") {
            try {
                this._sceneWorkspace.ActivateDocument(documentId);
            } catch (error) {
                AstralLogger.Warn("Editor document activation was blocked.", error);
                this.ShowStatusMessage(error.message);
                return false;
            }
        }
        if (this._activeDocumentId !== documentId) {
            if (this._activeDocumentId) {
                this._previousDocumentIds = [
                    this._activeDocumentId,
                    ...this._previousDocumentIds.filter((id) => id !== this._activeDocumentId),
                ];
            }
            this._activeDocumentId = documentId;
            this._Render();
            this._Notify({ type: "active-document", documentId });
        }
        return true;
    }

    async CloseDocument(documentId) {
        const document = this.GetDocument(documentId);
        if (!document) {
            return false;
        }
        this._closingDocumentId = documentId;
        let closed;
        try {
            closed = await this._onCloseDocument(document);
        } catch (error) {
            AstralLogger.Error("Editor document close failed.", error);
            return false;
        } finally {
            this._closingDocumentId = null;
        }
        if (closed === false) {
            return false;
        }
        this._previousDocumentIds = this._previousDocumentIds.filter((id) => id !== documentId);
        if (this._activeDocumentId === documentId) {
            const nextId = this._previousDocumentIds.find((id) => this.GetDocument(id)) ??
                this.GetSnapshot().documents[0]?.id ??
                null;
            this._activeDocumentId = null;
            if (nextId) {
                await this.ActivateDocument(nextId);
            }
        }
        this._Render();
        this._Notify({ type: "closed-document", documentId });
        return true;
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }
        this._isDisposed = true;
        this._unsubscribers.forEach((unsubscribe) => unsubscribe());
        this._unsubscribers.length = 0;
        this._tabs.Dispose();
        this._listeners.clear();
    }

    _HandleProviderChange(kind) {
        if (this._isDisposed) {
            return;
        }
        const current = this.GetDocument(this._activeDocumentId);
        const isClosingActiveDocument =
            this._closingDocumentId !== null &&
            this._closingDocumentId === this._activeDocumentId;
        if (!current && !isClosingActiveDocument) {
            const snapshot = kind === "scene"
                ? this._sceneWorkspace.GetSnapshot()
                : null;
            const sourceActiveId = snapshot?.activeDocumentId;
            this._activeDocumentId =
                (sourceActiveId && this.GetDocument(sourceActiveId)
                    ? sourceActiveId
                    : null) ??
                this.GetSnapshot().documents[0]?.id ??
                null;
        }
        this._Render();
        this._Notify({ type: "documents", kind });
    }

    _Render() {
        if (!this._tabs) {
            return;
        }
        const snapshot = this.GetSnapshot();
        this._tabs.Render(snapshot);
        const activeDocument = this.GetDocument(snapshot.activeDocumentId);
        const isAnimation = activeDocument?.kind === "sprite-animation";
        this._root.dataset.activeDocumentKind = activeDocument?.kind ?? "none";
        if (this._sceneFileMenu) {
            this._sceneFileMenu.hidden = isAnimation;
        }
        if (this._sceneView) {
            this._sceneView.hidden = isAnimation;
        }
        if (this._animationView) {
            this._animationView.hidden = !isAnimation;
        }
        if (this._sceneSaveButton) {
            this._sceneSaveButton.hidden = isAnimation;
        }
        if (this._sceneSaveAsButton) {
            this._sceneSaveAsButton.hidden = isAnimation;
        }
        if (this._status) {
            this._status.textContent = activeDocument
                ? `${activeDocument.title} · ${activeDocument.isDirty ? "Unsaved changes" : "Saved"}`
                : "Editor document · No scene open";
        }
    }

    _Notify(change) {
        for (const listener of [...this._listeners]) {
            listener(this, change);
        }
    }
}
