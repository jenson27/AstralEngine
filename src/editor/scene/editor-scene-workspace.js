import { SHA256_HEX_PATTERN } from "../shared/project-constants.js";
import { AstralLogger } from "../../diagnostics/logger.js";
import { JsonFormat } from "../../serialization/json-format.js";
import { GetAssetFileUrl } from "../shared/asset-file-url.js";
import { EditorDocumentSession } from "../documents/editor-document-session.js";

const PLAY_MODE_SCENE_CHANGE_MESSAGE = "Stop play mode before changing scenes.";

function GetFileName(path) {
    return path.split("/").filter(Boolean).at(-1) ?? "Scene";
}

function GetAssetRelativePath(url) {
    if (typeof url !== "string" || !url.startsWith("/assets/")) {
        return null;
    }

    try {
        return url
            .slice("/assets/".length)
            .split("/")
            .map((segment) => decodeURIComponent(segment))
            .join("/");
    } catch {
        return url.slice("/assets/".length);
    }
}

function ValidateWorkspaceDependencies(
    sceneManager,
    commandHistory,
    selection,
    canChangeActiveScene,
) {
    if (
        !sceneManager ||
        typeof sceneManager.LoadSceneSession !== "function" ||
        typeof sceneManager.LoadSceneDataSession !== "function" ||
        typeof sceneManager.ActivateSceneSession !== "function" ||
        typeof sceneManager.DisposeSceneSession !== "function" ||
        typeof sceneManager.Subscribe !== "function"
    ) {
        throw new TypeError(
            "Editor scene workspace requires scene session management.",
        );
    }
    if (
        !commandHistory ||
        typeof commandHistory.SetScene !== "function" ||
        typeof commandHistory.ForgetScene !== "function" ||
        typeof commandHistory.IsBusy !== "boolean"
    ) {
        throw new TypeError(
            "Editor scene workspace requires editor command history.",
        );
    }
    if (!selection || typeof selection.Clear !== "function") {
        throw new TypeError("Editor scene workspace requires selection.");
    }
    if (typeof canChangeActiveScene !== "function") {
        throw new TypeError(
            "Editor scene workspace requires an active-scene guard.",
        );
    }
}

export class EditorSceneWorkspace {
    constructor({
        sceneManager,
        commandHistory,
        selection,
        fileStore = null,
        canChangeActiveScene = () => true,
        logger = AstralLogger,
    }) {
        ValidateWorkspaceDependencies(
            sceneManager,
            commandHistory,
            selection,
            canChangeActiveScene,
        );

        this._sceneManager = sceneManager;
        this._history = commandHistory;
        this._selection = selection;
        this._fileStore = fileStore;
        this._canChangeActiveScene = canChangeActiveScene;
        this._logger = logger;
        this._documents = new Map();
        this._documentsByPath = new Map();
        this._listeners = new Set();
        this._nextDocumentId = 1;
        this._activeSceneDocumentId = null;
        this._playSession = null;
        this._pendingOpenCount = 0;
        this._openQueue = Promise.resolve();
        this._isDisposed = false;
        this._unsubscribeSceneManager = sceneManager.Subscribe(
            (_manager, change) => this._HandleSceneManagerChange(change),
        );

        const activeSession = sceneManager.ActiveSceneSession;
        if (activeSession) {
            const relativePath = GetAssetRelativePath(activeSession.Url);
            const document = this._CreateDocument(
                activeSession,
                relativePath,
                relativePath ? GetFileName(relativePath) : activeSession.Scene.Name,
            );
            if (relativePath && this._fileStore) {
                document.fileHashPromise = this._LoadFileHash(document);
            }
            this._activeSceneDocumentId = document.id;
            this._history.SetScene(activeSession.Scene);
        }
    }

    get ActiveDocument() {
        return this._documents.get(this._activeSceneDocumentId) ?? null;
    }

    get PlaySession() {
        return this._playSession;
    }

    get IsBusy() {
        return this._pendingOpenCount > 0;
    }

    GetDocument(documentId) {
        return this._documents.get(documentId) ?? null;
    }

    GetSnapshot() {
        return {
            documents: [...this._documents.values()].map((document) => ({
                id: document.id,
                title: document.title,
                relativePath: document.relativePath,
                isDirty: document.documentSession.IsDirty,
            })),
            activeDocumentId: this._activeSceneDocumentId,
            isBusy: this.IsBusy,
        };
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError(
                "Editor scene workspace listener must be a function.",
            );
        }

        this._listeners.add(listener);
        listener(this, null);
        return () => this._listeners.delete(listener);
    }

    OpenAssetScene(url, relativePath) {
        this._RequireNotDisposed();
        if (this._playSession) {
            return Promise.reject(
                new Error(PLAY_MODE_SCENE_CHANGE_MESSAGE),
            );
        }
        if (
            typeof url !== "string" ||
            url.trim() === "" ||
            typeof relativePath !== "string" ||
            relativePath.trim() === ""
        ) {
            return Promise.reject(
                new TypeError("Asset scene path must be a non-empty string."),
            );
        }

        const existingDocument = this._documentsByPath.get(relativePath);
        if (existingDocument) {
            this.ActivateDocument(existingDocument.id);
            return Promise.resolve(existingDocument);
        }

        return this._QueueOpen(async () => {
            const currentDocument = this._documentsByPath.get(relativePath);
            if (currentDocument) {
                this.ActivateDocument(currentDocument.id);
                return currentDocument;
            }

            let sceneSession;
            let fileHash = null;
            if (this._fileStore) {
                const fileData = await this._fileStore.Read(relativePath);
                fileHash = fileData.hash;
                sceneSession = await this._sceneManager.LoadSceneDataSession(
                    JsonFormat.Parse(fileData.content),
                    url,
                );
            } else {
                sceneSession = await this._sceneManager.LoadSceneSession(url);
            }
            return this._RegisterAndActivate(sceneSession, {
                relativePath,
                title: GetFileName(relativePath),
                fileHash,
            });
        });
    }

    CreateScene(name = "Untitled Scene") {
        this._RequireNotDisposed();
        if (typeof name !== "string" || name.trim() === "") {
            throw new TypeError("New scene name must be a non-empty string.");
        }
        if (typeof globalThis.crypto?.randomUUID !== "function") {
            throw new Error("This browser cannot create a scene entity ID.");
        }
        const cameraId = globalThis.crypto.randomUUID();
        const data = {
            format: "astral-scene",
            version: 1,
            name: name.trim(),
            assets: [],
            activeCameraEntityId: cameraId,
            entities: [
                {
                    name: "Main Camera",
                    id: cameraId,
                    components: [
                        {
                            typeId: "transform",
                            version: 1,
                            data: {
                                position: [0, 0, 3],
                                rotation: [0, 0, 0],
                                scale: [1, 1, 1],
                            },
                        },
                        {
                            typeId: "camera",
                            version: 1,
                            data: {
                                fieldOfView: Math.PI / 3,
                                nearPlane: 0.1,
                                farPlane: 100,
                            },
                        },
                    ],
                },
            ],
        };
        return this.OpenImportedScene(data, `${data.name}.scene.json`).then(
            (document) => {
                document.documentSession.MarkDirty(document.sceneSession.Scene);
                return document;
            },
        );
    }

    SetDocumentPath(documentId, relativePath, fileHash, savedRevision) {
        this._RequireNotDisposed();
        const document = this._documents.get(documentId);
        if (!document) {
            throw new Error("Scene document is no longer open.");
        }
        if (
            typeof relativePath !== "string" ||
            relativePath.trim() === "" ||
            !SHA256_HEX_PATTERN.test(fileHash ?? "")
        ) {
            throw new TypeError("Saved scene path and hash are invalid.");
        }
        const existing = this._documentsByPath.get(relativePath);
        if (existing && existing !== document) {
            throw new Error("A scene document is already open at this path.");
        }
        if (typeof this._sceneManager.SetSceneSessionUrl === "function") {
            document.sceneSession = this._sceneManager.SetSceneSessionUrl(
                document.sceneSession,
                GetAssetFileUrl(relativePath),
            );
        }
        if (document.relativePath) {
            this._documentsByPath.delete(document.relativePath);
        }
        document.relativePath = relativePath;
        document.title = GetFileName(relativePath);
        document.fileHash = fileHash;
        document.fileHashPromise = Promise.resolve();
        this._documentsByPath.set(relativePath, document);
        document.documentSession.MarkSaved(
            document.sceneSession.Scene,
            savedRevision,
        );
        this._Notify({ type: "document", documentId });
        return document;
    }

    OpenImportedScene(data, fileName) {
        this._RequireNotDisposed();
        if (this._playSession) {
            return Promise.reject(
                new Error(PLAY_MODE_SCENE_CHANGE_MESSAGE),
            );
        }
        if (typeof fileName !== "string" || fileName.trim() === "") {
            return Promise.reject(
                new TypeError("Imported scene file name must be a string."),
            );
        }

        return this._QueueOpen(async () => {
            const sceneSession = await this._sceneManager.LoadSceneDataSession(data);
            const title = this._GetUniqueImportedTitle(fileName);
            return this._RegisterAndActivate(sceneSession, {
                relativePath: null,
                title,
            });
        });
    }

    ActivateDocument(documentId) {
        this._RequireNotDisposed();
        if (this._playSession?.documentId === documentId) {
            return false;
        }
        if (this._playSession) {
            throw new Error(PLAY_MODE_SCENE_CHANGE_MESSAGE);
        }
        const document = this._documents.get(documentId);
        if (!document) {
            return false;
        }
        if (
            documentId === this._activeSceneDocumentId &&
            document.sceneSession === this._sceneManager.ActiveSceneSession
        ) {
            return false;
        }

        this._RequireSceneCanChange();
        this._sceneManager.ActivateSceneSession(document.sceneSession);
        return true;
    }

    AttachPlaySession(documentId, playSession) {
        this._RequireNotDisposed();
        if (!playSession) {
            throw new TypeError("Play session is required.");
        }
        const document = this._documents.get(documentId);
        if (!document || this._activeSceneDocumentId !== documentId) {
            throw new Error("Play mode requires the active scene document.");
        }
        if (this._FindDocumentBySession(playSession)) {
            throw new Error("Play session is owned by a scene document.");
        }
        if (this._playSession && this._playSession.documentId !== documentId) {
            throw new Error(PLAY_MODE_SCENE_CHANGE_MESSAGE);
        }
        if (this._playSession?.session === playSession) {
            return Promise.resolve(true);
        }

        const previousPlaySession = this._playSession;
        this._playSession = Object.freeze({ documentId, session: playSession });
        try {
            this._sceneManager.ActivateSceneSession(playSession);
        } catch (error) {
            this._playSession = previousPlaySession;
            throw error;
        }

        if (previousPlaySession) {
            this._history.ForgetScene(previousPlaySession.session.Scene);
            return this._sceneManager.DisposeSceneSession(
                previousPlaySession.session,
            );
        }
        return Promise.resolve(true);
    }

    DetachPlaySession() {
        const playSession = this._playSession;
        if (!playSession) {
            return Promise.resolve(false);
        }

        const document = this._documents.get(playSession.documentId);
        this._playSession = null;
        if (!document) {
            const playScene = playSession.session.Scene;
            this._history.ForgetScene(playScene);
            return this._sceneManager.DisposeSceneSession(playSession.session).then(() => {
                throw new Error("Play mode document is no longer open.");
            });
        }
        this._sceneManager.ActivateSceneSession(document.sceneSession);
        this._history.ForgetScene(playSession.session.Scene);
        return this._sceneManager.DisposeSceneSession(playSession.session);
    }

    CloseDocument(documentId, { discardChanges = false } = {}) {
        this._RequireNotDisposed();
        const document = this._documents.get(documentId);
        if (!document) {
            return false;
        }
        if (this._playSession) {
            this._RequireSceneCanChange();
        }
        if (document.documentSession.IsDirty && !discardChanges) {
            throw new Error(
                "Save or discard unsaved changes before closing this scene.",
            );
        }
        this._RequireSceneCanChange();

        if (documentId === this._activeSceneDocumentId) {
            const documents = [...this._documents.values()];
            const documentIndex = documents.indexOf(document);
            const nextDocument =
                documents[documentIndex - 1] ?? documents[documentIndex + 1];
            this._sceneManager.ActivateSceneSession(
                nextDocument?.sceneSession ?? null,
            );
        }

        this._RemoveDocument(document);
        void this._sceneManager.DisposeSceneSession(document.sceneSession);
        this._Notify({ type: "closed", documentId });
        return true;
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._unsubscribeSceneManager?.();
        this._unsubscribeSceneManager = null;

        const playSession = this._playSession;
        this._playSession = null;
        if (playSession) {
            this._history.ForgetScene(playSession.session.Scene);
            void this._sceneManager.DisposeSceneSession(playSession.session);
        }

        for (const document of [...this._documents.values()]) {
            this._RemoveDocument(document);
            void this._sceneManager.DisposeSceneSession(
                document.sceneSession,
            );
        }

        this._activeSceneDocumentId = null;
        this._history.SetScene(null);
        this._selection.Clear();
        this._listeners.clear();
    }

    _QueueOpen(operation) {
        this._pendingOpenCount += 1;
        this._Notify({ type: "open-queued" });
        const queuedOperation = this._openQueue.then(async () => {
            this._RequireNotDisposed();
            return operation();
        }).finally(() => {
            this._pendingOpenCount -= 1;
            this._Notify({ type: "open-finished" });
        });
        this._openQueue = queuedOperation.catch(() => {});
        return queuedOperation;
    }

    async _RegisterAndActivate(sceneSession, { relativePath, title, fileHash = null }) {
        if (this._isDisposed) {
            await this._sceneManager.DisposeSceneSession(sceneSession);
            throw new Error("Editor scene workspace has been disposed.");
        }

        const existingDocument = this._FindDocumentBySession(sceneSession);
        if (existingDocument) {
            this.ActivateDocument(existingDocument.id);
            return existingDocument;
        }

        const document = this._CreateDocument(
            sceneSession,
            relativePath,
            title,
            fileHash,
        );
        try {
            this.ActivateDocument(document.id);
            return document;
        } catch (error) {
            this._RemoveDocument(document);
            await this._sceneManager.DisposeSceneSession(sceneSession);
            throw error;
        }
    }

    _CreateDocument(sceneSession, relativePath, title, fileHash = null) {
        const document = {
            id: `scene-document-${this._nextDocumentId++}`,
            title,
            relativePath,
            fileHash,
            fileHashPromise: Promise.resolve(),
            sceneSession,
            documentSession: new EditorDocumentSession(
                this._history,
                sceneSession.Scene,
            ),
            unsubscribeDocument: null,
        };

        this._documents.set(document.id, document);
        if (relativePath) {
            this._documentsByPath.set(relativePath, document);
        }
        document.unsubscribeDocument = document.documentSession.Subscribe(() =>
            this._Notify({
                type: "document",
                documentId: document.id,
            }),
        );
        return document;
    }

    async _LoadFileHash(document) {
        try {
            const fileData = await this._fileStore.Read(document.relativePath);
            document.fileHash = fileData.hash;
        } catch (error) {
            this._logger?.Warn?.("Could not read the scene save hash.", error);
        }
    }

    _GetUniqueImportedTitle(fileName) {
        const normalizedName = GetFileName(fileName.trim());
        const existingTitles = new Set(
            [...this._documents.values()].map((document) => document.title),
        );
        if (!existingTitles.has(normalizedName)) {
            return normalizedName;
        }

        let suffix = 2;
        while (existingTitles.has(`${normalizedName} (${suffix})`)) {
            suffix += 1;
        }
        return `${normalizedName} (${suffix})`;
    }

    _HandleSceneManagerChange(change) {
        if (this._isDisposed || change?.type !== "active-session") {
            return;
        }

        const { previousSession, session } = change;
        const document = this._ResolveDocumentForSessionChange(
            session,
            previousSession,
        );

        if (previousSession?.Scene !== session?.Scene) {
            this._selection.Clear();
        }
        this._activeSceneDocumentId = document?.id ?? null;
        this._history.SetScene(session?.Scene ?? null);
        this._Notify({ type: "active" });
    }

    _ResolveDocumentForSessionChange(session, previousSession) {
        if (session === this._playSession?.session) {
            return this._documents.get(this._playSession.documentId) ?? null;
        }

        let document = this._FindDocumentBySession(session);
        const previousDocument = this._FindDocumentBySession(previousSession);

        if (
            session &&
            !document &&
            previousDocument &&
            previousDocument.id === this._activeSceneDocumentId
        ) {
            this._ReplaceDocumentSession(previousDocument, session);
            return previousDocument;
        }
        if (!session || document) {
            return document;
        }

        const relativePath = GetAssetRelativePath(session.Url);
        const existingDocument = relativePath
            ? this._documentsByPath.get(relativePath)
            : null;
        if (existingDocument) {
            this._ReplaceDocumentSession(existingDocument, session);
            return existingDocument;
        }

        document = this._CreateDocument(
            session,
            relativePath,
            relativePath
                ? GetFileName(relativePath)
                : session.Scene.Name,
        );
        if (relativePath && this._fileStore) {
            document.fileHashPromise = this._LoadFileHash(document);
        }
        return document;
    }

    _ReplaceDocumentSession(document, sceneSession) {
        if (document.sceneSession.Scene === sceneSession.Scene) {
            document.sceneSession = sceneSession;
            return;
        }
        const previousScene = document.sceneSession.Scene;
        document.unsubscribeDocument?.();
        document.documentSession.Dispose();
        this._history.ForgetScene(previousScene);

        if (document.relativePath) {
            this._documentsByPath.delete(document.relativePath);
        }

        const relativePath = GetAssetRelativePath(sceneSession.Url);
        document.sceneSession = sceneSession;
        document.relativePath = relativePath;
        document.fileHash = null;
        document.fileHashPromise = Promise.resolve();
        if (relativePath) {
            document.title = GetFileName(relativePath);
            this._documentsByPath.set(relativePath, document);
            if (this._fileStore) {
                document.fileHashPromise = this._LoadFileHash(document);
            }
        } else {
            document.title = sceneSession.Scene.Name;
        }
        document.documentSession = new EditorDocumentSession(
            this._history,
            sceneSession.Scene,
        );
        document.unsubscribeDocument = document.documentSession.Subscribe(() =>
            this._Notify({
                type: "document",
                documentId: document.id,
            }),
        );
    }

    _FindDocumentBySession(sceneSession) {
        if (!sceneSession) {
            return null;
        }
        return (
            [...this._documents.values()].find(
                (document) => document.sceneSession === sceneSession,
            ) ?? null
        );
    }

    _RemoveDocument(document) {
        this._documents.delete(document.id);
        if (
            document.relativePath &&
            this._documentsByPath.get(document.relativePath) === document
        ) {
            this._documentsByPath.delete(document.relativePath);
        }
        document.unsubscribeDocument?.();
        document.documentSession.Dispose();
        this._history.ForgetScene(document.sceneSession.Scene);
    }

    _RequireSceneCanChange() {
        if (this._playSession) {
            throw new Error(PLAY_MODE_SCENE_CHANGE_MESSAGE);
        }
        if (this._history.IsBusy || !this._canChangeActiveScene()) {
            throw new Error("Wait for the current editor action to finish.");
        }
    }

    _RequireNotDisposed() {
        if (this._isDisposed) {
            throw new Error("Editor scene workspace has been disposed.");
        }
    }

    _Notify(change) {
        for (const listener of [...this._listeners]) {
            try {
                listener(this, change);
            } catch (error) {
                this._logger?.Error?.(
                    "Editor scene workspace listener failed.",
                    error,
                );
            }
        }
    }
}
