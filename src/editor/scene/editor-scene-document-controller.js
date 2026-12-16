import { GetErrorMessage } from "../shared/error-message.js";
import { PROJECT_ASSETS_CHANGED_EVENT, SHA256_HEX_PATTERN } from "../shared/project-constants.js";
import { AstralLogger } from "../../diagnostics/logger.js";
import { JsonFormat } from "../../serialization/json-format.js";
import { ProjectJsonConflictError } from "../documents/project-json-file-store.js";
import { CloseOpenMenus } from "../ui/dom-utils.js";
import { DownloadSceneJson } from "./scene-document-download.js";
import { SceneAction } from "./editor-scene-change-policy.js";
import { SceneSaveAsDialog } from "./scene-save-as-dialog.js";
import { UnsavedSceneCloseDialog } from "./unsaved-scene-close-dialog.js";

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

function ValidateControllerOptions(
    rootElement,
    workspace,
    documentAdapter,
    fileStore,
    sceneChangePolicy,
    onSceneSaved,
) {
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
    if (
        !sceneChangePolicy ||
        !("IsPlayModeActive" in Object(sceneChangePolicy)) ||
        typeof sceneChangePolicy.CanChangeScene !== "function" ||
        typeof sceneChangePolicy.GetPlayModeBlockMessage !== "function" ||
        typeof sceneChangePolicy.Subscribe !== "function"
    ) {
        throw new TypeError(
            "Editor scene document controller requires a scene change policy.",
        );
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
}

export class EditorSceneDocumentController {
    constructor({
        rootElement,
        workspace,
        documentWorkspace = null,
        documentAdapter,
        fileStore = null,
        sceneChangePolicy,
        onSceneSaved = () => {},
        logger = AstralLogger,
    }) {
        ValidateControllerOptions(
            rootElement,
            workspace,
            documentAdapter,
            fileStore,
            sceneChangePolicy,
            onSceneSaved,
        );

        this._root = rootElement;
        this._workspace = workspace;
        this._documentWorkspace = documentWorkspace;
        this._documentAdapter = documentAdapter;
        this._fileStore = fileStore;
        this._sceneChangePolicy = sceneChangePolicy;
        this._onSceneSaved = onSceneSaved;
        this._logger = logger;
        this._InitializeControls(rootElement);
        this._unsubscribeWorkspace = null;
        this._unsubscribeDocuments = null;
        this._unsubscribePlayMode = null;
        this._isMounted = false;
        this._isDisposed = false;
        this._onSaveClick = this._HandleSaveClick.bind(this);
        this._onSaveAsClick = this._HandleSaveAsClick.bind(this);
        this._onCreateSceneClick = this._HandleCreateSceneClick.bind(this);
        this._onWorkspaceChange = this._UpdateEditorDocumentStatus.bind(this);
        this._onKeyDown = this._HandleKeyDown.bind(this);
    }

    _InitializeControls(rootElement) {
        this._status = rootElement.querySelector("#engine-status");
        this._documentStatus = rootElement.querySelector(
            '[data-role="editor-document-status"]',
        );
        this._emptySceneState = rootElement.querySelector(
            '[data-role="empty-scene"]',
        );
        this._saveButton = rootElement.querySelector("#editor-save-scene");
        this._saveAsButton = rootElement.querySelector("#editor-save-scene-as");
        this._createSceneButton = rootElement.querySelector("#editor-create-scene");
        this._unsavedCloseDialog = new UnsavedSceneCloseDialog(rootElement);
        this._saveAsDialog = new SceneSaveAsDialog(rootElement, {
            canSave: () => !this._ShowPlayModeBlock(SceneAction.Save),
            onSave: (relativePath) =>
                void this._SaveSceneDocument(
                    this._workspace.ActiveDocument,
                    relativePath,
                ),
        });
    }

    Mount() {
        if (this._isMounted || this._isDisposed) {
            throw new Error(
                "Editor scene document controller can only be mounted once.",
            );
        }

        this._isMounted = true;
        this._saveButton?.addEventListener("click", this._onSaveClick);
        this._saveAsButton?.addEventListener("click", this._onSaveAsClick);
        this._createSceneButton?.addEventListener("click", this._onCreateSceneClick);
        this._unsavedCloseDialog.Mount();
        this._saveAsDialog.Mount();
        window.addEventListener("keydown", this._onKeyDown);
        this._unsubscribeWorkspace = this._workspace.Subscribe(
            this._onWorkspaceChange,
        );
        this._unsubscribeDocuments = this._documentWorkspace?.Subscribe(
            this._onWorkspaceChange,
        ) ?? null;
        this._unsubscribePlayMode = this._sceneChangePolicy.Subscribe(
            this._onWorkspaceChange,
        ) ?? null;
        this._UpdateEditorDocumentStatus();
    }

    _HandleSaveClick() {
        CloseOpenMenus(this._root);
        void this._SaveActiveScene();
    }

    _HandleSaveAsClick() {
        CloseOpenMenus(this._root);
        this._OpenSaveAsDialog();
    }

    _HandleCreateSceneClick() {
        CloseOpenMenus(this._root);
        void this.CreateScene();
    }

    async OpenAssetScene(url, relativePath) {
        if (this._isDisposed) {
            return;
        }
        if (this._ShowPlayModeBlock(SceneAction.Open)) {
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
        this._saveButton?.removeEventListener("click", this._onSaveClick);
        this._saveAsButton?.removeEventListener("click", this._onSaveAsClick);
        this._createSceneButton?.removeEventListener("click", this._onCreateSceneClick);
        this._unsavedCloseDialog.Dispose();
        this._saveAsDialog.Dispose();
        window.removeEventListener("keydown", this._onKeyDown);
    }

    _UpdateEditorDocumentStatus() {
        const activeDocument = this._workspace.ActiveDocument ?? null;
        const activeEditorDocument =
            this._documentWorkspace?.ActiveDocument ?? activeDocument;
        const isSceneActive =
            !activeEditorDocument || activeEditorDocument.kind === "scene";
        const isPlayModeActive = Boolean(
            this._sceneChangePolicy.IsPlayModeActive,
        );
        this._UpdateEditorDocumentStatusControls(
            activeDocument,
            isSceneActive,
            isPlayModeActive,
        );
    }

    _UpdateEditorDocumentStatusControls(
        activeDocument,
        isSceneActive,
        isPlayModeActive,
    ) {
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
            DownloadSceneJson(
                documentData,
                () => CreateEditorSceneFileName(scene.Name),
            );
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
        if (this._ShowPlayModeBlock(SceneAction.Create)) {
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
        if (this._ShowPlayModeBlock(SceneAction.Save)) {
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
            this._saveAsDialog.Close();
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
            if (this._unsavedCloseDialog.IsOpen) {
                this._unsavedCloseDialog.ShowConflictMessage(
                    message + " Cancel this close, then use File > Save As.",
                );
            } else {
                this._OpenSaveAsDialog(documentRecord, { suggestCopy: true });
                if (this._saveAsDialog.HasMessage) {
                    this._saveAsDialog.ShowMessage(message);
                }
            }
        } else if (this._saveAsDialog.HasMessage && this._saveAsDialog.IsOpen) {
            this._saveAsDialog.ShowMessage(GetErrorMessage(error));
        }
        this._SetDocumentMessage(statusMessage);
        this._LogError("Editor scene save failed.", error);
    }

    _OpenSaveAsDialog(
        documentRecord = this._workspace.ActiveDocument,
        { suggestCopy = false } = {},
    ) {
        if (this._ShowPlayModeBlock(SceneAction.Save)) {
            return;
        }
        if (!this._saveAsDialog.IsAvailable || !documentRecord || !this._fileStore) {
            return;
        }
        const sceneName = SanitizeSceneName(documentRecord.sceneSession.Scene.Name);
        this._saveAsDialog.Open(sceneName, { suggestCopy });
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
        if (!this._unsavedCloseDialog.CanChoose) {
            return Promise.resolve("cancel");
        }
        return this._unsavedCloseDialog.Choose(documentRecord.title);
    }

    async _CloseEditorScene(documentId) {
        if (!this._sceneChangePolicy.CanChangeScene()) {
            this._ShowPlayModeBlock(SceneAction.Close);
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

    _ShowPlayModeBlock(action) {
        const message = this._sceneChangePolicy.GetPlayModeBlockMessage(action);
        if (message === null) {
            return false;
        }

        this._SetDocumentMessage(message);
        return true;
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
