import { SHA256_HEX_PATTERN } from "../shared/project-constants.js";
import { SpriteAnimationAsset } from "../../graphics/sprite-animation-asset.js";

const MAX_HISTORY = 100;
const EMPTY_TRIGGERS = Object.freeze([]);

function CloneJson(value) {
    return JSON.parse(JSON.stringify(value));
}

function ValidateTextureImage(texture) {
    if (
        !texture?.bitmap ||
        !Number.isSafeInteger(texture.width) ||
        texture.width <= 0 ||
        !Number.isSafeInteger(texture.height) ||
        texture.height <= 0
    ) {
        throw new TypeError("Sprite texture image is invalid.");
    }
}

function GetObjectRecord(value) {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : null;
}

function GetFrameTriggers(frame) {
    return Array.isArray(frame?.triggers) ? frame.triggers : EMPTY_TRIGGERS;
}

function AddFrameTriggers(frames, triggers) {
    for (const trigger of triggers) {
        if (
            Number.isSafeInteger(trigger?.step) &&
            trigger.step >= 0 &&
            trigger.step < frames.length
        ) {
            frames[trigger.step].triggers.push({
                action: trigger.action,
                payload: CloneJson(trigger.payload ?? {}),
            });
        }
    }
}

function GetFrameSequence(definition, clipName) {
    const clip = definition?.clips?.[clipName];
    if (!clip || typeof clip !== "object") {
        return [];
    }
    if (Array.isArray(clip.frames)) {
        return CloneJson(clip.frames);
    }
    if (
        !Number.isSafeInteger(clip.startFrame) ||
        !Number.isSafeInteger(clip.endFrameExclusive) ||
        !Number.isFinite(clip.frameRate) ||
        clip.startFrame < 0 ||
        clip.endFrameExclusive <= clip.startFrame ||
        clip.frameRate <= 0
    ) {
        return [];
    }

    const durationMs = 1000 / clip.frameRate;
    const frames = Array.from(
        { length: clip.endFrameExclusive - clip.startFrame },
        (_, index) => ({
            frame: clip.startFrame + index,
            durationMs,
            triggers: [],
        }),
    );
    if (Array.isArray(clip.triggers)) {
        AddFrameTriggers(frames, clip.triggers);
    }
    return frames;
}

export class SpriteAnimationDocument {
    constructor({
        assetId,
        relativePath,
        content,
        hash,
        texture,
        loadError = null,
        isDraft = false,
        manifestDescriptor = null,
        textureRegistration = null,
        id = null,
        title = null,
    }) {
        if (typeof assetId !== "string" || assetId.trim() === "") {
            throw new TypeError("Sprite animation document requires an asset ID.");
        }
        if (typeof relativePath !== "string" || relativePath.trim() === "") {
            throw new TypeError("Sprite animation document requires a relative path.");
        }
        if (typeof content !== "string") {
            throw new TypeError("Sprite animation document content must be text.");
        }

        this.Id = id ?? `sprite-animation-document:${relativePath}`;
        this.AssetId = assetId;
        this.RelativePath = relativePath;
        this.Title = title ?? relativePath.split("/").at(-1);
        this.Texture = texture ?? null;
        this._hash = hash;
        this._loadError = loadError;
        this._isDraft = isDraft;
        this._manifestDescriptor = manifestDescriptor
            ? CloneJson(manifestDescriptor)
            : null;
        this._texturesByAssetId = new Map();
        this._textureRegistrationsByAssetId = new Map();
        this._listeners = new Set();
        this._undoStack = [];
        this._redoStack = [];
        this._definition = null;
        this._savedDefinition = null;
        this._isDirty = false;
        this._validationError = undefined;
        this._parseError = null;
        this._isDisposed = false;
        this._LoadContent(content);
        if (this._definition?.textureAssetId && this.Texture) {
            this._texturesByAssetId.set(
                this._definition.textureAssetId,
                this.Texture,
            );
            if (textureRegistration) {
                this._textureRegistrationsByAssetId.set(
                    this._definition.textureAssetId,
                    CloneJson(textureRegistration),
                );
            }
        }
    }

    get IsDirty() {
        return Boolean(this._isDraft || this._isDirty);
    }

    get CanUndo() {
        return this._undoStack.length > 0;
    }

    get CanRedo() {
        return this._redoStack.length > 0;
    }

    GetSnapshot() {
        const definition = this._definition
            ? CloneJson(this._definition)
            : null;
        return {
            id: this.Id,
            assetId: this.AssetId,
            title: this.Title,
            relativePath: this.RelativePath,
            isDirty: this.IsDirty,
            definition,
            validationError: this._GetValidationError(),
            parseError: this._parseError,
            canUndo: this.CanUndo,
            canRedo: this.CanRedo,
            isDraft: this._isDraft,
        };
    }

    GetFrameSequence(clipName) {
        return GetFrameSequence(this._definition, clipName);
    }

    GetSelectedTexture() {
        return this.Texture;
    }

    GetManifestDescriptor() {
        return this._manifestDescriptor
            ? CloneJson(this._manifestDescriptor)
            : null;
    }

    GetCurrentTextureRegistration() {
        const assetId = this._definition?.textureAssetId;
        const descriptor = this._textureRegistrationsByAssetId.get(assetId);
        return descriptor ? CloneJson(descriptor) : null;
    }

    RenameDraft(name) {
        if (!this._isDraft) {
            throw new Error("Only a new sprite animation draft can be renamed.");
        }
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name ?? "")) {
            throw new TypeError("Use letters, numbers, underscores, or hyphens for the asset name.");
        }
        this.AssetId = `sprite-animation:${name}`;
        this.RelativePath = `animations/${name}.sprite-animation.json`;
        this.Title = `${name}.sprite-animation.json`;
        this._Notify();
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError("Sprite animation document listener must be a function.");
        }
        this._listeners.add(listener);
        listener(this);
        return () => this._listeners.delete(listener);
    }

    AddClip(name) {
        const clipName = this._RequireNewClipName(name);
        this._ApplyEdit("Add clip", (definition) => {
            if (!GetObjectRecord(definition.clips)) {
                definition.clips = {};
            }
            definition.clips[clipName] = {
                priority: 0,
                loop: false,
                replayOnEvent: false,
                returnToDefault: false,
                frames: [],
            };
            if (!Object.hasOwn(definition.clips, definition.defaultClip)) {
                definition.defaultClip = clipName;
            }
        });
        return clipName;
    }

    RenameClip(previousName, nextName) {
        const name = this._RequireClip(previousName);
        const next = this._RequireNewClipName(nextName, name);
        this._ApplyEdit("Rename clip", (definition) => {
            const clips = {};
            for (const [clipName, clip] of Object.entries(definition.clips)) {
                clips[clipName === name ? next : clipName] = clip;
            }
            definition.clips = clips;
            if (definition.defaultClip === name) {
                definition.defaultClip = next;
            }
            const eventToClip = GetObjectRecord(definition.eventToClip);
            for (const eventName of Object.keys(eventToClip ?? {})) {
                if (eventToClip[eventName] === name) {
                    eventToClip[eventName] = next;
                }
            }
        });
    }

    DeleteClip(name) {
        this._RequireClip(name);
        if (this._definition.defaultClip === name) {
            throw new Error("Choose another default clip before deleting this clip.");
        }
        const mappedEvents = Object.entries(
            GetObjectRecord(this._definition.eventToClip) ?? {},
        )
            .filter(([, clipName]) => clipName === name)
            .map(([eventName]) => eventName);
        if (mappedEvents.length > 0) {
            throw new Error(
                `Reassign events before deleting this clip: ${mappedEvents.join(", ")}.`,
            );
        }
        this._ApplyEdit("Delete clip", (definition) => {
            delete definition.clips[name];
        });
    }

    SetDefaultClip(name) {
        this._RequireClip(name);
        this._ApplyEdit("Set default clip", (definition) => {
            definition.defaultClip = name;
        });
    }

    SetEventClip(eventName, clipName) {
        if (typeof eventName !== "string" || eventName.trim() === "") {
            throw new TypeError("Event name must be a non-empty string.");
        }
        if (clipName !== null) {
            this._RequireClip(clipName);
        }
        this._ApplyEdit("Change event mapping", (definition) => {
            if (!GetObjectRecord(definition.eventToClip)) {
                definition.eventToClip = {};
            }
            if (clipName === null) {
                delete definition.eventToClip[eventName];
            } else {
                definition.eventToClip[eventName] = clipName;
            }
        });
    }

    SetLoop(clipName, loop) {
        this._RequireClip(clipName);
        if (typeof loop !== "boolean") {
            throw new TypeError("Clip loop must be a boolean.");
        }
        this._ApplyEdit("Change clip looping", (definition) => {
            definition.clips[clipName].loop = loop;
        });
    }

    SetGrid(grid) {
        if (!grid || typeof grid !== "object" || Array.isArray(grid)) {
            throw new TypeError("Sprite sheet grid must be an object.");
        }
        this._ApplyEdit("Change sprite sheet grid", (definition) => {
            definition.grid = {
                ...definition.grid,
                ...CloneJson(grid),
            };
        });
    }

    SetTexture(assetId, texture, registration = null) {
        if (typeof assetId !== "string" || assetId.trim() === "") {
            throw new TypeError("Sprite texture asset ID must be a non-empty string.");
        }
        ValidateTextureImage(texture);
        if (!this._definition) {
            throw new Error("Sprite animation JSON must be valid before editing.");
        }
        if (this._definition.textureAssetId === assetId) {
            if (texture !== this.Texture) {
                texture.bitmap.close?.();
            }
            return false;
        }
        if (registration !== null) {
            if (!registration || registration.typeId !== "texture") {
                throw new TypeError("Sprite texture registration is invalid.");
            }
            this._textureRegistrationsByAssetId.set(assetId, CloneJson(registration));
        } else {
            this._textureRegistrationsByAssetId.delete(assetId);
        }
        if (this._definition?.textureAssetId) {
            this._texturesByAssetId.set(this._definition.textureAssetId, this.Texture);
        }
        this._texturesByAssetId.set(assetId, texture);
        this.Texture = texture;
        this._ApplyEdit("Change sprite sheet image", (definition) => {
            definition.textureAssetId = assetId;
        });
        return true;
    }

    AddFrames(clipName, frameIndices, selectedStep = null) {
        this._RequireClip(clipName);
        if (
            !Array.isArray(frameIndices) ||
            !frameIndices.every((frame) => Number.isSafeInteger(frame) && frame >= 0)
        ) {
            throw new TypeError("Added sprite frames must be non-negative integers.");
        }

        const currentFrames = this.GetFrameSequence(clipName);
        const inheritedDuration =
            currentFrames.length === 0
                ? 100
                : currentFrames[
                    Number.isSafeInteger(selectedStep) &&
                    selectedStep >= 0 &&
                    selectedStep < currentFrames.length
                        ? selectedStep
                        : currentFrames.length - 1
                ].durationMs;
        this._ApplyEdit("Add sprite frames", (definition) => {
            const frames = this._MakeExplicitFrames(definition, clipName);
            for (const frame of frameIndices) {
                frames.push({ frame, durationMs: inheritedDuration });
            }
            this._SetExplicitFrames(definition, clipName, frames);
        });
    }

    MoveFrame(clipName, fromIndex, toIndex) {
        const frames = this.GetFrameSequence(clipName);
        if (
            !Number.isSafeInteger(fromIndex) ||
            !Number.isSafeInteger(toIndex) ||
            fromIndex < 0 || fromIndex >= frames.length ||
            toIndex < 0 || toIndex >= frames.length
        ) {
            throw new RangeError("Sprite timeline frame index is invalid.");
        }
        this._ApplyEdit("Reorder sprite frame", (definition) => {
            const steps = this._MakeExplicitFrames(definition, clipName);
            const [frame] = steps.splice(fromIndex, 1);
            steps.splice(toIndex, 0, frame);
            this._SetExplicitFrames(definition, clipName, steps);
        });
    }

    RemoveFrame(clipName, frameIndex, confirmTriggers = false) {
        const frames = this.GetFrameSequence(clipName);
        const frame = frames[frameIndex];
        if (!frame) {
            throw new RangeError("Sprite timeline frame index is invalid.");
        }
        if (GetFrameTriggers(frame).length > 0 && !confirmTriggers) {
            throw new Error("Confirm removal of the frame's gameplay triggers.");
        }
        this._ApplyEdit("Remove sprite frame", (definition) => {
            const steps = this._MakeExplicitFrames(definition, clipName);
            steps.splice(frameIndex, 1);
            this._SetExplicitFrames(definition, clipName, steps);
        });
    }

    SetFrameDuration(clipName, frameIndex, durationMs) {
        const frames = this.GetFrameSequence(clipName);
        if (!Number.isSafeInteger(frameIndex) || !frames[frameIndex]) {
            throw new RangeError("Sprite timeline frame index is invalid.");
        }
        if (!Number.isFinite(durationMs) || durationMs <= 0) {
            throw new RangeError("Frame duration must be a positive number of milliseconds.");
        }
        this._ApplyEdit("Change sprite frame duration", (definition) => {
            const steps = this._MakeExplicitFrames(definition, clipName);
            steps[frameIndex].durationMs = durationMs;
            this._SetExplicitFrames(definition, clipName, steps);
        });
    }

    Undo() {
        const edit = this._undoStack.pop();
        if (!edit) {
            return false;
        }
        this._definition = CloneJson(edit.before);
        this._UpdateDirtyState();
        this._validationError = undefined;
        this._redoStack.push(edit);
        this._SyncTextureToDefinition();
        this._PruneUnusedTextures();
        this._Notify();
        return true;
    }

    Redo() {
        const edit = this._redoStack.pop();
        if (!edit) {
            return false;
        }
        this._definition = CloneJson(edit.after);
        this._UpdateDirtyState();
        this._validationError = undefined;
        this._undoStack.push(edit);
        this._SyncTextureToDefinition();
        this._PruneUnusedTextures();
        this._Notify();
        return true;
    }

    Serialize() {
        if (this._GetValidationError()) {
            throw new Error("Correct sprite animation errors before saving.");
        }
        return JSON.stringify(this._definition, null, 4) + "\n";
    }

    MarkSaved(hash, savedDefinition, manifestDescriptor = this._manifestDescriptor) {
        if (!SHA256_HEX_PATTERN.test(hash ?? "")) {
            throw new TypeError("Saved sprite animation hash is invalid.");
        }
        this._savedDefinition = CloneJson(savedDefinition);
        this._UpdateDirtyState();
        this._hash = hash;
        this._isDraft = false;
        this._manifestDescriptor = manifestDescriptor
            ? CloneJson(manifestDescriptor)
            : null;
        this._textureRegistrationsByAssetId.delete(
            this._definition?.textureAssetId,
        );
        this._Notify();
    }

    GetHash() {
        return this._hash;
    }

    Reload(content, hash, texture = this.Texture, manifestDescriptor = this._manifestDescriptor) {
        this._undoStack.length = 0;
        this._redoStack.length = 0;
        this._hash = hash;
        this._loadError = null;
        this._isDraft = false;
        this._manifestDescriptor = manifestDescriptor
            ? CloneJson(manifestDescriptor)
            : null;
        for (const previousTexture of new Set(this._texturesByAssetId.values())) {
            if (previousTexture !== texture) {
                previousTexture?.bitmap?.close?.();
            }
        }
        if (
            this.Texture !== texture &&
            ![...this._texturesByAssetId.values()].includes(this.Texture)
        ) {
            this.Texture?.bitmap?.close?.();
        }
        this.Texture = texture ?? null;
        this._texturesByAssetId.clear();
        this._textureRegistrationsByAssetId.clear();
        this._LoadContent(content);
        if (this._definition?.textureAssetId && this.Texture) {
            this._texturesByAssetId.set(
                this._definition.textureAssetId,
                this.Texture,
            );
        }
        this._Notify();
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }
        this._isDisposed = true;
        for (const texture of new Set(this._texturesByAssetId.values())) {
            texture?.bitmap?.close?.();
        }
        if (!this._texturesByAssetId.has(this._definition?.textureAssetId)) {
            this.Texture?.bitmap?.close?.();
        }
        this.Texture = null;
        this._texturesByAssetId.clear();
        this._textureRegistrationsByAssetId.clear();
        this._listeners.clear();
    }

    _LoadContent(content) {
        this._validationError = undefined;
        try {
            const definition = JSON.parse(content);
            if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
                throw new TypeError("Animation JSON root must be an object.");
            }
            this._definition = CloneJson(definition);
            this._savedDefinition = CloneJson(definition);
            this._isDirty = false;
            this._parseError = null;
        } catch (error) {
            this._definition = null;
            this._savedDefinition = null;
            this._isDirty = false;
            this._parseError = error.message;
        }
    }

    _GetValidationError() {
        if (this._validationError !== undefined) {
            return this._validationError;
        }
        if (this._loadError) {
            this._validationError = this._loadError;
            return this._validationError;
        }
        if (this._parseError) {
            this._validationError = this._parseError;
            return this._validationError;
        }
        if (!this._definition) {
            this._validationError = "Animation data is unavailable.";
            return this._validationError;
        }
        if (!this.Texture?.bitmap) {
            this._validationError = "Sprite texture is unavailable.";
            return this._validationError;
        }
        try {
            new SpriteAnimationAsset(this._definition, this.Texture);
            this._validationError = null;
        } catch (error) {
            this._validationError = error.message;
        }
        return this._validationError;
    }

    _RequireClip(name) {
        const clips = GetObjectRecord(this._definition?.clips);
        if (
            typeof name !== "string" ||
            !clips || !Object.hasOwn(clips, name)
        ) {
            throw new Error(`Unknown sprite animation clip: ${name}.`);
        }
        return name;
    }

    _RequireNewClipName(name, currentName = null) {
        if (typeof name !== "string" || name.trim() === "") {
            throw new TypeError("Clip name must be a non-empty string.");
        }
        const normalizedName = name.trim();
        const clips = GetObjectRecord(this._definition?.clips);
        if (
            normalizedName !== currentName &&
            clips && Object.hasOwn(clips, normalizedName)
        ) {
            throw new Error(`Clip name already exists: ${normalizedName}.`);
        }
        return normalizedName;
    }

    _MakeExplicitFrames(definition, clipName) {
        const clip = definition.clips[clipName];
        const frames = GetFrameSequence(definition, clipName);
        delete clip.startFrame;
        delete clip.endFrameExclusive;
        delete clip.frameRate;
        delete clip.triggers;
        return frames;
    }

    _SetExplicitFrames(definition, clipName, frames) {
        definition.clips[clipName].frames = frames;
    }

    _SyncTextureToDefinition() {
        const assetId = this._definition?.textureAssetId;
        this.Texture = this._texturesByAssetId.get(assetId) ?? null;
    }

    _PruneUnusedTextures() {
        const retainedAssetIds = new Set();
        const retainDefinitionTexture = (definition) => {
            if (typeof definition?.textureAssetId === "string") {
                retainedAssetIds.add(definition.textureAssetId);
            }
        };
        retainDefinitionTexture(this._definition);
        for (const edit of [...this._undoStack, ...this._redoStack]) {
            retainDefinitionTexture(edit.before);
            retainDefinitionTexture(edit.after);
        }

        for (const [assetId, texture] of this._texturesByAssetId) {
            if (retainedAssetIds.has(assetId)) {
                continue;
            }
            this._texturesByAssetId.delete(assetId);
            this._textureRegistrationsByAssetId.delete(assetId);
            if (![...this._texturesByAssetId.values()].includes(texture)) {
                texture?.bitmap?.close?.();
            }
        }
    }

    _ApplyEdit(label, apply) {
        if (!this._definition) {
            throw new Error("Sprite animation JSON must be valid before editing.");
        }
        const before = this._definition;
        const after = CloneJson(before);
        apply(after);
        if (JSON.stringify(before) === JSON.stringify(after)) {
            return false;
        }
        this._definition = after;
        this._UpdateDirtyState();
        this._validationError = undefined;
        this._undoStack.push({ label, before, after });
        if (this._undoStack.length > MAX_HISTORY) {
            this._undoStack.shift();
        }
        this._redoStack.length = 0;
        this._PruneUnusedTextures();
        this._Notify();
        return true;
    }

    _UpdateDirtyState() {
        this._isDirty = Boolean(
            this._definition &&
            JSON.stringify(this._definition) !==
                JSON.stringify(this._savedDefinition),
        );
    }

    _Notify() {
        for (const listener of [...this._listeners]) {
            listener(this);
        }
    }
}
