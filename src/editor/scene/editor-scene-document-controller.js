import { GetErrorMessage } from "../shared/error-message.js";
import { PROJECT_ASSETS_CHANGED_EVENT, SHA256_HEX_PATTERN } from "../shared/project-constants.js";
import { AstralLogger } from "../../diagnostics/logger.js";
import { JsonFormat } from "../../serialization/json-format.js";
import { ProjectJsonConflictError } from "../documents/project-json-file-store.js";
import { CloseOpenMenus } from "../ui/dom-utils.js";

function SanitizeSceneName(sceneName) {
    return sceneName
        .trim()
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
        .replace(/[. ]+$/g, "") || "scene";
}

function CreateEditorSceneFileName(sceneName) {
    return SanitizeSceneName(sceneName) + ".editor-scene.json";
}

function HasRequiredSceneWorkspaceMethods(workspace) {
    return (
        !!workspace &&
        typeof workspace.OpenAssetScene === "function" &&
        typeof workspace.GetDocument === "function" &&
        typeof workspace.CloseDocument === "function" &&
        typeof workspace.ActivateDocument === "function" &&
        typeof workspace.Subscribe === "function"
    );
}

export class EditorSceneDocumentController {
    constructor({
        rootElement,
        workspace,
        documentWorkspace = null,
        documentAdapter,
        fileStore = null,
        playMode = null,
        onSceneSaved = () => {},
        canChangeScene = () => true,
        logger = AstralLogger,
    }) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError(
                "Editor scene document controller requires a root element.",
            );
        }
        if (!HasRequiredSceneWorkspaceMethods(workspace)) {
            throw new TypeError(
                "Editor scene document controller requires a scene workspace.",
            );
        }
        if (
            !documentAdapter ||
            typeof documentAdapter.Serialize !== "function"
        ) {
            throw new TypeError(
                "Editor scene document controller requires a document adapter.",
            );
        }
        if (typeof canChangeScene !== "function") {
            throw new TypeError(
                "Editor scene document controller requires a scene change guard.",
            );
        }
        if (
            playMode !== null &&
            (!playMode || !("IsActive" in Object(playMode)) ||
                typeof playMode.Subscribe !== "function")
        ) {
            throw new TypeError("Editor scene document controller requires a play mode controller.");
        }
        if (
            fileStore !== null &&
            (typeof fileStore.Save !== "function" ||
                typeof fileStore.Create !== "function")
        ) {
            throw new TypeError("Editor scene document controller requires a project JSON file store.");
        }
        if (typeof onSceneSaved !== "function") {
            throw new TypeError("Editor scene save notification must be a function.");
        }

        this._root = rootElement;
        this._workspace = workspace;
        this._documentWorkspace = documentWorkspace;
        this._documentAdapter = documentAdapter;
        this._fileStore = fileStore;
        this._playMode = playMode;
        this._onSceneSaved = onSceneSaved;
        this._canChangeScene = canChangeScene;
        this._logger = logger;
        this._status = rootElement.querySelector("#engine-status");
        this._projectMenus = [
            ...rootElement.querySelectorAll(".editor-project-menus > .editor-menu"),
        ];
        this._documentStatus = rootElement.querySelector(
            '[data-role="editor-document-status"]',
        );
        this._emptySceneState = rootElement.querySelector(
            '[data-role="empty-scene"]',
        );
        this._saveButton = rootElement.querySelector("#editor-save-scene");
        this._saveAsButton = rootElement.querySelector("#editor-save-scene-as");
        this._createSceneButton = rootElement.querySelector("#editor-create-scene");
        this._unsavedCloseDialog =
            rootElement.ownerDocument.getElementById(
                "editor-unsaved-close-dialog",
            );
        this._unsavedCloseMessage =
            rootElement.ownerDocument.getElementById(
                "editor-unsaved-close-message",
            );
        this._saveAsDialog = rootElement.ownerDocument.getElementById(
            "editor-save-scene-as-dialog",
        );
        this._saveAsInput = this._saveAsDialog?.querySelector(
            '[data-role="scene-save-path"]',
        );
        this._saveAsMessage = this._saveAsDialog?.querySelector(
            '[data-role="scene-save-message"]',
        );
        this._unsubscribeWorkspace = null;
        this._unsubscribeDocuments = null;
        this._unsubscribePlayMode = null;
        this._isMounted = false;
        this._isDisposed = false;
        this._onSaveClick = () => {
            CloseOpenMenus(this._root);
            void this._SaveActiveScene();
        };
        this._onSaveAsClick = () => {
            CloseOpenMenus(this._root);
            this._OpenSaveAsDialog();
        };
        this._onCreateSceneClick = () => {
            CloseOpenMenus(this._root);
            void this.CreateScene();
        };
        this._onUnsavedCloseDialogClick = (event) =>
            this._HandleUnsavedCloseDialogClick(event);
        this._onWorkspaceChange = () =>
            this._UpdateEditorDocumentStatus();
        this._onSaveAsDialogClick = (event) =>
            this._HandleSaveAsDialogClick(event);
        this._onKeyDown = (event) => this._HandleKeyDown(event);
        this._onProjectMenuPointerLeave = (event) => {
            if (event.pointerType !== "touch") {
                event.currentTarget.open = false;
            }
        };
    }

    Mount() {
        if (this._isMounted || this._isDisposed) {
            throw new Error(
                "Editor scene document controller can only be mounted once.",
            );
        }

        this._isMounted = true;
        for (const menu of this._projectMenus) {
            menu.addEventListener(
                "pointerleave",
                this._onProjectMenuPointerLeave,
            );
        }
        this._saveButton?.addEventListener("click", this._onSaveClick);
        this._saveAsButton?.addEventListener("click", this._onSaveAsClick);
        this._createSceneButton?.addEventListener("click", this._onCreateSceneClick);
        this._unsavedCloseDialog?.addEventListener(
            "click",
            this._onUnsavedCloseDialogClick,
        );
        this._saveAsDialog?.addEventListener(
            "click",
            this._onSaveAsDialogClick,
        );
        window.addEventListener("keydown", this._onKeyDown);
        this._unsubscribeWorkspace = this._workspace.Subscribe(
            this._onWorkspaceChange,
        );
        this._unsubscribeDocuments = this._documentWorkspace?.Subscribe(
            this._onWorkspaceChange,
        ) ?? null;
        this._unsubscribePlayMode = this._playMode?.Subscribe(
            this._onWorkspaceChange,
        ) ?? null;
        this._UpdateEditorDocumentStatus();
    }

    async OpenAssetScene(url, relativePath) {
        if (this._isDisposed) {
            return;
        }
        if (this._playMode?.IsActive) {
            this._SetDocumentMessage("Stop play mode to open another scene.");
            return;
        }

        try {
            const document = await this._workspace.OpenAssetScene(url, relativePath);
            await this._documentWorkspace?.ActivateDocument(document.id);
        } catch (error) {
            this._SetDocumentMessage(
                "Could not open scene: " + GetErrorMessage(error),
            );
            this._LogError("Editor scene asset failed to open.", error);
        }
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._unsubscribeWorkspace?.();
        this._unsubscribeWorkspace = null;
        this._unsubscribeDocuments?.();
        this._unsubscribeDocuments = null;
        this._unsubscribePlayMode?.();
        this._unsubscribePlayMode = null;
        for (const menu of this._projectMenus) {
            menu.removeEventListener(
                "pointerleave",
                this._onProjectMenuPointerLeave,
            );
        }
        this._saveButton?.removeEventListener("click", this._onSaveClick);
        this._saveAsButton?.removeEventListener("click", this._onSaveAsClick);
        this._createSceneButton?.removeEventListener("click", this._onCreateSceneClick);
        this._unsavedCloseDialog?.removeEventListener(
            "click",
            this._onUnsavedCloseDialogClick,
        );
        this._saveAsDialog?.removeEventListener(
            "click",
            this._onSaveAsDialogClick,
        );
        window.removeEventListener("keydown", this._onKeyDown);
    }

    _UpdateEditorDocumentStatus() {
        const activeDocument = this._workspace.ActiveDocument ?? null;
        const activeEditorDocument =
            this._documentWorkspace?.ActiveDocument ?? activeDocument;
        const isSceneActive =
            !activeEditorDocument || activeEditorDocument.kind === "scene";
        const isPlayModeActive = Boolean(this._playMode?.IsActive);
        if (this._saveButton) {
            this._saveButton.disabled =
                !activeDocument || !isSceneActive || !this._fileStore || isPlayModeActive;
        }
        if (this._saveAsButton) {
            this._saveAsButton.disabled =
                !activeDocument || !isSceneActive || !this._fileStore || isPlayModeActive;
        }
        if (this._createSceneButton) {
            this._createSceneButton.disabled = isPlayModeActive;
        }
        if (this._emptySceneState) {
            this._emptySceneState.hidden = Boolean(activeDocument);
        }
        if (this._status && isSceneActive) {
            this._status.textContent = activeDocument
                ? "Scene loaded. WebGPU ready."
                : "No scene open. WebGPU ready.";
        }
    }

    _DownloadSceneDocument(documentRecord) {
        if (!documentRecord) {
            return false;
        }

        const scene = documentRecord.sceneSession.Scene;
        try {
            const documentData = this._documentAdapter.Serialize(scene);
            const json = JsonFormat.Stringify(documentData);
            const blob = new Blob([json], { type: "application/json" });
            const objectUrl = URL.createObjectURL(blob);
            const downloadLink = document.createElement("a");
            downloadLink.href = objectUrl;
            downloadLink.download = CreateEditorSceneFileName(scene.Name);
            downloadLink.hidden = true;
            document.body.append(downloadLink);
            downloadLink.click();
            downloadLink.remove();
            window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
            return true;
        } catch (error) {
            this._SetDocumentMessage(
                "Editor export failed: " + GetErrorMessage(error),
            );
            this._LogError("Editor scene export failed.", error);
            return false;
        }
    }

    async CreateScene(name = "Untitled Scene") {
        if (this._isDisposed) {
            return null;
        }
        if (this._playMode?.IsActive) {
            this._SetDocumentMessage("Stop play mode to create a scene.");
            return null;
        }
        try {
            return await this._workspace.CreateScene(name);
        } catch (error) {
            this._SetDocumentMessage("Could not create scene: " + GetErrorMessage(error));
            this._LogError("Editor scene creation failed.", error);
            return null;
        }
    }

    async _SaveActiveScene() {
        if (this._playMode?.IsActive) {
            this._SetDocumentMessage("Stop play mode to save the scene.");
            return false;
        }
        const activeDocument = this._documentWorkspace?.ActiveDocument;
        if (activeDocument && activeDocument.kind !== "scene") {
            return false;
        }
        return this._SaveSceneDocument(this._workspace.ActiveDocument);
    }

    async _SaveSceneDocument(documentRecord, relativePath = null) {
        if (!documentRecord || !this._fileStore || this._isDisposed) {
            return false;
        }
        try {
            await documentRecord.fileHashPromise;
            if (
                documentRecord.relativePath &&
                !SHA256_HEX_PATTERN.test(documentRecord.fileHash ?? "")
            ) {
                this._SetDocumentMessage(
                    "Could not verify the current scene file. Save As to a new path to keep your changes.",
                );
                this._OpenSaveAsDialog(documentRecord, { suggestCopy: true });
                return false;
            }
            const savedRevision = documentRecord.documentSession.Revision;
            const scene = documentRecord.sceneSession.Scene;
            const documentData = this._documentAdapter.Serialize(scene);
            const content = JsonFormat.Stringify(documentData);
            const destination = relativePath ?? documentRecord.relativePath;
            if (!destination) {
                this._OpenSaveAsDialog(documentRecord);
                return false;
            }
            const result = documentRecord.relativePath === destination
                ? await this._fileStore.Save(
                    destination,
                    content,
                    documentRecord.fileHash,
                )
                : await this._fileStore.Create(destination, content);
            this._workspace.SetDocumentPath(
                documentRecord.id,
                destination,
                result.hash,
                savedRevision,
            );
            this._saveAsDialog?.close();
            window.dispatchEvent(new Event(PROJECT_ASSETS_CHANGED_EVENT));
            this._onSceneSaved();
            this._SetDocumentMessage("Saved " + destination + ".");
            return true;
        } catch (error) {
            this._HandleSceneSaveError(documentRecord, relativePath, error);
            return false;
        }
    }

    _HandleSceneSaveError(documentRecord, relativePath, error) {
        let statusMessage = "Scene save failed: " + GetErrorMessage(error);
        if (
            error instanceof ProjectJsonConflictError &&
            documentRecord.relativePath === relativePath
        ) {
            const message =
                "The project scene changed outside the editor. Save As can preserve your version as a new file.";
            statusMessage = message;
            if (this._unsavedCloseDialog?.open) {
                this._unsavedCloseMessage.textContent = message +
                    " Cancel this close, then use File > Save As.";
            } else {
                this._OpenSaveAsDialog(documentRecord, { suggestCopy: true });
                if (this._saveAsMessage) {
                    this._saveAsMessage.textContent = message;
                }
            }
        } else if (this._saveAsMessage && this._saveAsDialog?.open) {
            this._saveAsMessage.textContent = GetErrorMessage(error);
        }
        this._SetDocumentMessage(statusMessage);
        this._LogError("Editor scene save failed.", error);
    }

    _OpenSaveAsDialog(
        documentRecord = this._workspace.ActiveDocument,
        { suggestCopy = false } = {},
    ) {
        if (this._playMode?.IsActive) {
            this._SetDocumentMessage("Stop play mode to save the scene.");
            return;
        }
        if (!this._saveAsDialog || !documentRecord || !this._fileStore) {
            return;
        }
        const sceneName = SanitizeSceneName(documentRecord.sceneSession.Scene.Name);
        this._saveAsInput.value = `scenes/${sceneName}${suggestCopy ? "-copy" : ""}.scene.json`;
        if (this._saveAsMessage) {
            this._saveAsMessage.textContent = "Save under assets/scenes. Use a new file name to create a copy.";
        }
        if (!this._saveAsDialog.open) {
            this._saveAsDialog.showModal();
        }
    }

    _HandleSaveAsDialogClick(event) {
        const button = event.target.closest("[data-scene-save-action]");
        if (!button || !this._saveAsDialog?.contains(button)) {
            return;
        }
        if (button.dataset.sceneSaveAction === "cancel") {
            this._saveAsDialog.close();
            return;
        }
        if (button.dataset.sceneSaveAction !== "save") {
            return;
        }
        if (this._playMode?.IsActive) {
            this._SetDocumentMessage("Stop play mode to save the scene.");
            return;
        }
        const value = this._saveAsInput?.value.trim() ?? "";
        const relativePath = value.startsWith("scenes/") ? value : `scenes/${value}`;
        if (!relativePath.endsWith(".scene.json")) {
            this._saveAsMessage.textContent = "Use a .scene.json file name.";
            return;
        }
        void this._SaveSceneDocument(
            this._workspace.ActiveDocument,
            relativePath,
        );
    }

    _HandleKeyDown(event) {
        if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") {
            return;
        }
        if (
            event.target instanceof HTMLInputElement ||
            event.target instanceof HTMLTextAreaElement ||
            event.target instanceof HTMLSelectElement
        ) {
            return;
        }
        const activeDocument = this._documentWorkspace?.ActiveDocument;
        if (activeDocument?.kind === "sprite-animation") {
            return;
        }
        event.preventDefault();
        void this._SaveActiveScene();
    }

    _ChooseUnsavedCloseAction(documentRecord) {
        if (
            !this._unsavedCloseDialog ||
            typeof this._unsavedCloseDialog.showModal !== "function"
        ) {
            return Promise.resolve("cancel");
        }

        this._unsavedCloseMessage.textContent =
            documentRecord.title +
            " has unsaved changes. Save writes them to the project. Export Copy downloads a JSON copy and closes this tab without saving to the project.";
        return new Promise((resolve) => {
            this._unsavedCloseDialog.addEventListener(
                "close",
                () =>
                    resolve(
                        this._unsavedCloseDialog.returnValue || "cancel",
                    ),
                { once: true },
            );
            this._unsavedCloseDialog.showModal();
        });
    }

    _HandleUnsavedCloseDialogClick(event) {
        if (!this._unsavedCloseDialog) {
            return;
        }

        const button = event.target.closest("[data-unsaved-action]");
        if (!button || !this._unsavedCloseDialog.contains(button)) {
            return;
        }
        this._unsavedCloseDialog.close(button.dataset.unsavedAction);
    }

    async _CloseEditorScene(documentId) {
        if (!this._canChangeScene()) {
            if (this._playMode?.IsActive) {
                this._SetDocumentMessage("Stop play mode to close this scene.");
            }
            return false;
        }

        const documentRecord = this._workspace.GetDocument(documentId);
        if (!documentRecord) {
            return false;
        }

        let discardChanges = false;
        if (documentRecord.documentSession.IsDirty) {
            const action =
                await this._ChooseUnsavedCloseAction(documentRecord);
            if (action === "cancel") {
                return false;
            }
            if (
                action === "save" &&
                !(await this._SaveSceneDocument(documentRecord))
            ) {
                return false;
            }
            if (
                action === "export" &&
                !this._DownloadSceneDocument(documentRecord)
            ) {
                return false;
            }
            discardChanges = action === "discard" || action === "export";
        }

        try {
            this._workspace.CloseDocument(documentId, { discardChanges });
            this._onSceneSaved();
            return true;
        } catch (error) {
            this._SetDocumentMessage(GetErrorMessage(error));
            this._LogError("Editor scene tab failed to close.", error);
            return false;
        }
    }

    CloseDocument(documentId) {
        return this._CloseEditorScene(documentId);
    }

    _ActivateEditorScene(documentId) {
        if (!this._canChangeScene()) {
            if (this._playMode?.IsActive) {
                this._SetDocumentMessage("Stop play mode to switch scenes.");
            }
            return;
        }

        try {
            if (this._documentWorkspace) {
                void this._documentWorkspace.ActivateDocument(documentId);
            } else {
                this._workspace.ActivateDocument(documentId);
            }
        } catch (error) {
            this._SetDocumentMessage(GetErrorMessage(error));
            this._LogError("Editor scene tab failed to activate.", error);
        }
    }

    _SetDocumentMessage(message) {
        if (this._documentWorkspace) {
            this._documentWorkspace.ShowStatusMessage(message);
        } else if (this._documentStatus) {
            this._documentStatus.textContent = message;
        }
    }

    _LogError(message, error) {
        this._logger.Error(message, error);
    }
}
