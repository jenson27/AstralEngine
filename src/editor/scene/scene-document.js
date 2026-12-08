import { EditorDocumentSession } from "../documents/editor-document-session.js";
import {
    GetAssetRelativePath,
    GetFileName,
} from "../shared/asset-file-url.js";

export {
    GetAssetRelativePath as GetSceneDocumentRelativePath,
    GetFileName as GetSceneDocumentTitle,
};

export class SceneDocument {
    constructor({
        id,
        title,
        relativePath,
        fileHash = null,
        sceneSession,
        history,
        fileStore = null,
        logger,
        onDocumentChange,
        onPathIndexChange,
    }) {
        this._id = id;
        this._title = title;
        this._relativePath = relativePath;
        this._fileHash = fileHash;
        this._fileHashPromise = Promise.resolve();
        this._sceneSession = sceneSession;
        this._history = history;
        this._fileStore = fileStore;
        this._logger = logger;
        this._onDocumentChange = onDocumentChange;
        this._onPathIndexChange = onPathIndexChange;
        this._documentSession = new EditorDocumentSession(
            history,
            sceneSession.Scene,
        );
        this._unsubscribeDocument = null;
    }

    get id() {
        return this._id;
    }

    get title() {
        return this._title;
    }

    get relativePath() {
        return this._relativePath;
    }

    get fileHash() {
        return this._fileHash;
    }

    get fileHashPromise() {
        return this._fileHashPromise;
    }

    get sceneSession() {
        return this._sceneSession;
    }

    get documentSession() {
        return this._documentSession;
    }

    SubscribeToDocumentChanges() {
        this._SubscribeToDocumentChanges();
    }

    StartFileHashLoad(fileStore = this._fileStore, logger = this._logger) {
        this._fileHashPromise = this._LoadFileHash(fileStore, logger);
        return this._fileHashPromise;
    }

    SetSessionUrl(sceneSession) {
        this._sceneSession = sceneSession;
    }

    ReplaceSession(sceneSession) {
        if (this._sceneSession.Scene === sceneSession.Scene) {
            this.SetSessionUrl(sceneSession);
            return;
        }

        const previousScene = this._sceneSession.Scene;
        this._unsubscribeDocument?.();
        this._documentSession.Dispose();
        this._history.ForgetScene(previousScene);

        if (this._relativePath) {
            this._onPathIndexChange(this, this._relativePath, null);
        }

        const relativePath = GetAssetRelativePath(sceneSession.Url);
        this._sceneSession = sceneSession;
        this._relativePath = relativePath;
        this._fileHash = null;
        this._fileHashPromise = Promise.resolve();
        if (relativePath) {
            this._title = GetFileName(relativePath, "Scene");
            this._onPathIndexChange(this, null, relativePath);
            if (this._fileStore) {
                this.StartFileHashLoad();
            }
        } else {
            this._title = sceneSession.Scene.Name;
        }
        this._documentSession = new EditorDocumentSession(
            this._history,
            sceneSession.Scene,
        );
        this._SubscribeToDocumentChanges();
    }

    MarkSavedAt(relativePath, fileHash, savedRevision) {
        if (this._relativePath) {
            this._onPathIndexChange(this, this._relativePath, null);
        }
        this._relativePath = relativePath;
        this._title = GetFileName(relativePath, "Scene");
        this._fileHash = fileHash;
        this._fileHashPromise = Promise.resolve();
        this._onPathIndexChange(this, null, relativePath);
        this._documentSession.MarkSaved(
            this._sceneSession.Scene,
            savedRevision,
        );
    }

    Dispose() {
        this._unsubscribeDocument?.();
        this._documentSession.Dispose();
        this._history.ForgetScene(this._sceneSession.Scene);
    }

    _SubscribeToDocumentChanges() {
        this._unsubscribeDocument = this._documentSession.Subscribe(
            this._onDocumentChange,
        );
    }

    async _LoadFileHash(fileStore, logger) {
        try {
            const fileData = await fileStore.Read(this._relativePath);
            this._fileHash = fileData.hash;
        } catch (error) {
            logger?.Warn?.("Could not read the scene save hash.", error);
        }
    }
}
