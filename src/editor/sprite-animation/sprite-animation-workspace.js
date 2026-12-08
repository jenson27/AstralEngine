import { AstralLogger } from "../../diagnostics/logger.js";
import { GetAssetFileUrl } from "../shared/asset-file-url.js";
import { SpriteAnimationDocument } from "./sprite-animation-document.js";

function GetFileName(path) {
    return path.split("/").filter(Boolean).at(-1) ?? "Sprite Animation";
}

function ValidateDraftInputs(name, texturePath) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name ?? "")) {
        throw new TypeError("Use letters, numbers, underscores, or hyphens for the asset name.");
    }
    if (typeof texturePath !== "string" || texturePath.trim() === "") {
        throw new TypeError("Choose a sprite sheet image before creating the animation.");
    }
}

function CreateTextureDescriptor(assetId, url) {
    return {
        id: assetId,
        typeId: "texture",
        loaderId: "image:texture",
        source: { kind: "image", url },
        version: 1,
        dependencies: [],
    };
}

function CreateAnimationDescriptor(document, definition) {
    return {
        id: document.AssetId,
        typeId: "sprite-animation",
        loaderId: "sprite:animation",
        source: {
            kind: "sprite-animation",
            url: GetAssetFileUrl(document.RelativePath),
            textureAssetId: definition.textureAssetId,
        },
        version: 1,
        dependencies: [definition.textureAssetId],
    };
}

export class SpriteAnimationWorkspace {
    constructor({
        getAssetMetadata,
        fileStore,
        fetcher = globalThis.fetch?.bind(globalThis),
        logger = AstralLogger,
    }) {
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
        this._openingByPath = new Map();
        this._reloadVersions = new Map();
        this._listeners = new Set();
        this._logger = logger;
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
            return existing;
        }

        const pending = this._openingByPath.get(relativePath);
        if (pending) {
            return pending;
        }

        const opening = this._LoadAssetDocument(relativePath, assetId).finally(() => {
            if (this._openingByPath.get(relativePath) === opening) {
                this._openingByPath.delete(relativePath);
            }
        });
        this._openingByPath.set(relativePath, opening);
        return opening;
    }

    async _LoadAssetDocument(relativePath, assetId) {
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

        if (this._isDisposed) {
            throw new Error("SpriteAnimationWorkspace has been disposed.");
        }

        let texture = null;
        if (!loadError) {
            try {
                texture = await this._LoadTexture(descriptor.source.textureAssetId, catalog);
            } catch (error) {
                loadError = error.message;
            }
        }

        if (this._isDisposed) {
            texture?.bitmap?.close?.();
            throw new Error("SpriteAnimationWorkspace has been disposed.");
        }

        const openedDocument = this._documentsByPath.get(relativePath);
        if (openedDocument) {
            texture?.bitmap?.close?.();
            return openedDocument;
        }

        const document = new SpriteAnimationDocument({
            assetId,
            relativePath,
            content: fileData.content,
            hash: fileData.hash,
            texture,
            loadError,
            manifestDescriptor: descriptor,
        });
        this._documents.set(document.Id, document);
        this._documentsByPath.set(relativePath, document);
        document.Subscribe(() => this._Notify({
            type: "document",
            documentId: document.Id,
        }));
        return document;
    }

    async CreateDraft({ name, texturePath, grid }) {
        this._RequireNotDisposed();
        ValidateDraftInputs(name, texturePath);
        const relativePath = `animations/${name}.sprite-animation.json`;
        if (this._documentsByPath.has(relativePath)) {
            throw new Error("An editor tab already uses this animation name. Choose another name.");
        }
        if (typeof globalThis.crypto?.randomUUID !== "function") {
            throw new Error("This browser cannot create a sprite animation draft ID.");
        }

        const catalog = this._getAssetMetadata();
        const assetId = `sprite-animation:${name}`;
        if (catalog?.Get?.(assetId)) {
            throw new Error(`Asset ID already exists: ${assetId}. Choose a different name.`);
        }
        if (
            typeof this._fileStore.Exists === "function" &&
            await this._fileStore.Exists(relativePath)
        ) {
            throw new Error(`Animation file already exists: ${relativePath}. Choose a different name.`);
        }
        const url = GetAssetFileUrl(texturePath);
        const registeredTexture = this._FindRegisteredTexture(url, catalog);
        const textureAssetId = registeredTexture?.id ?? `texture:${texturePath}`;
        if (!registeredTexture && catalog?.Get?.(textureAssetId)) {
            throw new Error(`Texture asset ID collision: ${textureAssetId}. Choose a different image.`);
        }
        const texture = await this._LoadImage(url);
        if (this._isDisposed) {
            texture.bitmap.close?.();
            throw new Error("SpriteAnimationWorkspace has been disposed.");
        }
        const textureRegistration = registeredTexture
            ? null
            : CreateTextureDescriptor(textureAssetId, url);
        const definition = {
            version: 1,
            textureAssetId,
            grid: {
                frameWidth: Number(grid?.frameWidth),
                frameHeight: Number(grid?.frameHeight),
                columns: Number(grid?.columns),
                margin: [0, 0],
                spacing: [0, 0],
            },
            pixelsPerUnit: Number(grid?.frameHeight) || 64,
            pivot: [0.5, 0],
            defaultClip: "idle",
            eventToClip: {},
            clips: {
                idle: {
                    priority: 0,
                    loop: true,
                    replayOnEvent: false,
                    returnToDefault: false,
                    frames: [{ frame: 0, durationMs: 100, triggers: [] }],
                },
            },
        };
        const document = new SpriteAnimationDocument({
            assetId,
            relativePath,
            content: JSON.stringify(definition, null, 4) + "\n",
            hash: null,
            texture,
            isDraft: true,
            textureRegistration,
            id: `sprite-animation-document:draft:${globalThis.crypto.randomUUID()}`,
            title: `${name}.sprite-animation.json`,
        });
        this._documents.set(document.Id, document);
        this._documentsByPath.set(relativePath, document);
        document.Subscribe(() => this._Notify({
            type: "document",
            documentId: document.Id,
        }));
        return document;
    }

    async RenameDraft(documentId, name) {
        const document = this._documents.get(documentId);
        if (!document?.GetSnapshot().isDraft) {
            throw new Error("Only a new sprite animation draft can be renamed.");
        }
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name ?? "")) {
            throw new TypeError("Use letters, numbers, underscores, or hyphens for the asset name.");
        }
        const nextRelativePath = `animations/${name}.sprite-animation.json`;
        const nextAssetId = `sprite-animation:${name}`;
        const sameDocumentPath = document.RelativePath === nextRelativePath;
        const openDocument = this._documentsByPath.get(nextRelativePath);
        if (openDocument && openDocument !== document) {
            throw new Error("An editor tab already uses that animation name.");
        }
        if (this._getAssetMetadata()?.Get?.(nextAssetId)) {
            throw new Error(`Asset ID already exists: ${nextAssetId}. Choose a different name.`);
        }
        if (
            !sameDocumentPath &&
            typeof this._fileStore.Exists === "function" &&
            await this._fileStore.Exists(nextRelativePath)
        ) {
            throw new Error(`Animation file already exists: ${nextRelativePath}. Choose a different name.`);
        }
        this._documentsByPath.delete(document.RelativePath);
        document.RenameDraft(name);
        this._documentsByPath.set(document.RelativePath, document);
        this._Notify({ type: "document", documentId });
        return document;
    }

    async ChangeTexture(documentId, texturePath) {
        this._RequireNotDisposed();
        const document = this._documents.get(documentId);
        if (!document) {
            throw new Error("Sprite animation document is no longer open.");
        }
        if (typeof texturePath !== "string" || texturePath.trim() === "") {
            throw new TypeError("Choose a sprite sheet image.");
        }
        const catalog = this._getAssetMetadata();
        const url = GetAssetFileUrl(texturePath);
        const registeredTexture = this._FindRegisteredTexture(url, catalog);
        const textureAssetId = registeredTexture?.id ?? `texture:${texturePath}`;
        if (!registeredTexture && catalog?.Get?.(textureAssetId)) {
            throw new Error(`Texture asset ID collision: ${textureAssetId}. Choose a different image.`);
        }
        const texture = await this._LoadImage(url);
        if (this._isDisposed || this._documents.get(documentId) !== document) {
            texture.bitmap.close?.();
            throw new Error("Sprite animation document closed while loading its image.");
        }
        const registration = registeredTexture
            ? null
            : CreateTextureDescriptor(textureAssetId, url);
        document.SetTexture(textureAssetId, texture, registration);
        this._Notify({ type: "document", documentId });
        return document;
    }

    async SaveDocument(documentId, { expectedHash = undefined } = {}) {
        const document = this._documents.get(documentId);
        if (!document) {
            throw new Error("Sprite animation document is no longer open.");
        }
        if (typeof this._fileStore.SaveAssetTransaction !== "function") {
            throw new Error("Project asset transactions are unavailable.");
        }
        const content = document.Serialize();
        const definition = JSON.parse(content);
        const animationDescriptor = CreateAnimationDescriptor(document, definition);
        const manifestUpserts = [];
        const textureRegistration = document.GetCurrentTextureRegistration();
        if (textureRegistration) {
            manifestUpserts.push({
                id: textureRegistration.id,
                expectedDescriptor: null,
                descriptor: textureRegistration,
            });
        }
        manifestUpserts.push({
            id: document.AssetId,
            expectedDescriptor: document.GetManifestDescriptor(),
            descriptor: animationDescriptor,
        });
        const result = await this._fileStore.SaveAssetTransaction({
            files: [{
                path: document.RelativePath,
                content,
                expectedHash: expectedHash ?? document.GetHash(),
            }],
            manifestUpserts,
        });
        document.MarkSaved(
            result.files[0].hash,
            definition,
            animationDescriptor,
        );
        this._Notify({ type: "assets-saved", documentId, result });
        return result;
    }

    CloseDocument(documentId) {
        const document = this._documents.get(documentId);
        if (!document) {
            return false;
        }
        this._documents.delete(documentId);
        this._documentsByPath.delete(document.RelativePath);
        this._reloadVersions.delete(documentId);
        document.Dispose();
        this._Notify({ type: "closed-document", documentId });
        return true;
    }

    async ReloadDocument(documentId) {
        this._RequireNotDisposed();
        const document = this._documents.get(documentId);
        if (!document) {
            return false;
        }
        const version = (this._reloadVersions.get(documentId) ?? 0) + 1;
        this._reloadVersions.set(documentId, version);
        const isCurrent = () =>
            !this._isDisposed &&
            this._documents.get(documentId) === document &&
            this._reloadVersions.get(documentId) === version;
        const fileData = await this._fileStore.Read(document.RelativePath);
        if (!isCurrent()) {
            return false;
        }
        const catalog = this._getAssetMetadata();
        const descriptor = catalog.GetRequired(document.AssetId);
        const texture = await this._LoadTexture(
            descriptor.source.textureAssetId,
            catalog,
        );
        if (!isCurrent()) {
            texture?.bitmap?.close?.();
            return false;
        }
        document.Reload(fileData.content, fileData.hash, texture, descriptor);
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
        this._openingByPath.clear();
        this._reloadVersions.clear();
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
        return this._LoadImage(descriptor.source.url);
    }

    _FindRegisteredTexture(url, catalog) {
        const assetIds = catalog?.GetAssetIdsBySourcePath?.(url) ?? [];
        for (const assetId of assetIds) {
            const descriptor = catalog.GetRequired(assetId);
            if (descriptor.typeId === "texture" && descriptor.source?.kind === "image") {
                return descriptor;
            }
        }
        return null;
    }

    async _LoadImage(url) {
        const response = await this._fetcher(url, { cache: "no-store" });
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
            try {
                listener(this, change);
            } catch (error) {
                this._logger?.Error?.(
                    "Sprite animation workspace listener failed.",
                    error,
                );
            }
        }
    }
}
