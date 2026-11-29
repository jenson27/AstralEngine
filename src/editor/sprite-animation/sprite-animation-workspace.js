import { SpriteAnimationDocument } from "./sprite-animation-document.js";

function GetFileName(path) {
    return path.split("/").filter(Boolean).at(-1) ?? "Sprite Animation";
}

export class SpriteAnimationWorkspace {
    constructor({ getAssetMetadata, fileStore, fetcher = globalThis.fetch?.bind(globalThis) }) {
        if (typeof getAssetMetadata !== "function") {
            throw new TypeError("SpriteAnimationWorkspace requires asset metadata.");
        }
        if (!fileStore || typeof fileStore.Read !== "function") {
            throw new TypeError("SpriteAnimationWorkspace requires a project JSON file store.");
        }
        if (typeof fetcher !== "function") {
            throw new TypeError("SpriteAnimationWorkspace requires a fetch function.");
        }
        this._getAssetMetadata = getAssetMetadata;
        this._fileStore = fileStore;
        this._fetcher = fetcher;
        this._documents = new Map();
        this._documentsByPath = new Map();
        this._activeDocumentId = null;
        this._listeners = new Set();
        this._isDisposed = false;
    }

    GetDocument(documentId) {
        return this._documents.get(documentId) ?? null;
    }

    GetSnapshot() {
        return {
            documents: [...this._documents.values()].map((document) => ({
                id: document.Id,
                title: document.Title,
                relativePath: document.RelativePath,
                isDirty: document.IsDirty,
            })),
            activeDocumentId: this._activeDocumentId,
        };
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError("SpriteAnimationWorkspace listener must be a function.");
        }
        this._listeners.add(listener);
        listener(this, null);
        return () => this._listeners.delete(listener);
    }

    async OpenAsset(relativePath, assetId) {
        this._RequireNotDisposed();
        const existing = this._documentsByPath.get(relativePath);
        if (existing) {
            this.ActivateDocument(existing.Id);
            return existing;
        }

        const catalog = this._getAssetMetadata();
        const descriptor = catalog?.GetRequired?.(assetId);
        if (
            !descriptor ||
            descriptor.typeId !== "sprite-animation" ||
            descriptor.source?.kind !== "sprite-animation"
        ) {
            throw new Error(`Asset "${assetId}" is not a registered sprite animation.`);
        }

        let fileData;
        let loadError = null;
        try {
            fileData = await this._fileStore.Read(relativePath);
        } catch (error) {
            loadError = error.message;
            fileData = { content: "", hash: null };
        }

        let texture = null;
        if (!loadError) {
            try {
                texture = await this._LoadTexture(descriptor.source.textureAssetId, catalog);
            } catch (error) {
                loadError = error.message;
            }
        }

        const document = new SpriteAnimationDocument({
            assetId,
            relativePath,
            content: fileData.content,
            hash: fileData.hash,
            texture,
            loadError,
        });
        this._documents.set(document.Id, document);
        this._documentsByPath.set(relativePath, document);
        document.Subscribe(() => this._Notify({
            type: "document",
            documentId: document.Id,
        }));
        this.ActivateDocument(document.Id);
        return document;
    }

    ActivateDocument(documentId) {
        if (!this._documents.has(documentId)) {
            return false;
        }
        if (this._activeDocumentId === documentId) {
            return false;
        }
        this._activeDocumentId = documentId;
        this._Notify({ type: "active-document", documentId });
        return true;
    }

    CloseDocument(documentId) {
        const document = this._documents.get(documentId);
        if (!document) {
            return false;
        }
        this._documents.delete(documentId);
        this._documentsByPath.delete(document.RelativePath);
        document.Dispose();
        if (this._activeDocumentId === documentId) {
            this._activeDocumentId = null;
        }
        this._Notify({ type: "closed-document", documentId });
        return true;
    }

    async ReloadDocument(documentId) {
        const document = this._documents.get(documentId);
        if (!document) {
            return false;
        }
        const fileData = await this._fileStore.Read(document.RelativePath);
        const catalog = this._getAssetMetadata();
        const descriptor = catalog.GetRequired(document.AssetId);
        const texture = await this._LoadTexture(
            descriptor.source.textureAssetId,
            catalog,
        );
        document.Reload(fileData.content, fileData.hash, texture);
        return true;
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }
        this._isDisposed = true;
        for (const document of this._documents.values()) {
            document.Dispose();
        }
        this._documents.clear();
        this._documentsByPath.clear();
        this._listeners.clear();
    }

    async _LoadTexture(assetId, catalog) {
        const descriptor = catalog.GetRequired(assetId);
        if (
            descriptor.typeId !== "texture" ||
            descriptor.source?.kind !== "image" ||
            typeof descriptor.source.url !== "string"
        ) {
            throw new Error(`Asset "${assetId}" is not an image texture.`);
        }
        const response = await this._fetcher(descriptor.source.url, {
            cache: "no-store",
        });
        if (!response.ok) {
            throw new Error(`Could not load sprite texture. HTTP ${response.status}.`);
        }
        if (typeof globalThis.createImageBitmap !== "function") {
            throw new Error("This browser cannot create a sprite preview image.");
        }
        const bitmap = await globalThis.createImageBitmap(await response.blob());
        return { bitmap, width: bitmap.width, height: bitmap.height };
    }

    _RequireNotDisposed() {
        if (this._isDisposed) {
            throw new Error("SpriteAnimationWorkspace has been disposed.");
        }
    }

    _Notify(change) {
        for (const listener of [...this._listeners]) {
            listener(this, change);
        }
    }
}
