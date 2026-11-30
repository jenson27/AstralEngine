import assert from "node:assert/strict";
import test from "node:test";
import { SpriteAnimationWorkspace } from "../../src/editor/sprite-animation/sprite-animation-workspace.js";

function CreateAnimationDefinition() {
    return {
        version: 1,
        textureAssetId: "texture:sprite-sheet",
        grid: { frameWidth: 1, frameHeight: 1, columns: 2 },
        pixelsPerUnit: 1,
        pivot: [0.5, 0.5],
        defaultClip: "idle",
        eventToClip: {},
        clips: {
            idle: {
                priority: 0,
                loop: true,
                frames: [{ frame: 0, durationMs: 100 }],
            },
        },
    };
}

function InstallImageBitmap(context, bitmapOrFactory) {
    const previous = Object.getOwnPropertyDescriptor(
        globalThis,
        "createImageBitmap",
    );
    Object.defineProperty(globalThis, "createImageBitmap", {
        configurable: true,
        writable: true,
        value: async (...args) => typeof bitmapOrFactory === "function"
            ? bitmapOrFactory(...args)
            : bitmapOrFactory,
    });
    context.after(() => {
        if (previous) {
            Object.defineProperty(globalThis, "createImageBitmap", previous);
        } else {
            Reflect.deleteProperty(globalThis, "createImageBitmap");
        }
    });
}

function CreateAssetCatalog() {
    const descriptors = new Map([
        ["sprite-animation:test", {
            id: "sprite-animation:test",
            typeId: "sprite-animation",
            source: {
                kind: "sprite-animation",
                textureAssetId: "texture:sprite-sheet",
            },
        }],
        ["texture:sprite-sheet", {
            id: "texture:sprite-sheet",
            typeId: "texture",
            source: { kind: "image", url: "/assets/textures/sheet.png" },
        }],
    ]);
    return {
        GetRequired(assetId) {
            const descriptor = descriptors.get(assetId);
            if (!descriptor) {
                throw new Error(`Unknown asset ID: ${assetId}`);
            }
            return descriptor;
        },
    };
}

test("opening the same animation path reuses its loaded document and texture", async (context) => {
    const bitmap = { width: 2, height: 1, close() {} };
    InstallImageBitmap(context, bitmap);
    const catalog = CreateAssetCatalog();
    let fileReadCount = 0;
    let textureRequestCount = 0;
    const workspace = new SpriteAnimationWorkspace({
        getAssetMetadata: () => catalog,
        fileStore: {
            async Read(relativePath) {
                assert.equal(relativePath, "animations/test.sprite-animation.json");
                fileReadCount += 1;
                return {
                    content: JSON.stringify(CreateAnimationDefinition()),
                    hash: "b".repeat(64),
                };
            },
        },
        fetcher: async (url) => {
            assert.equal(url, "/assets/textures/sheet.png");
            textureRequestCount += 1;
            return { ok: true, blob: async () => ({}) };
        },
    });

    const first = await workspace.OpenAsset(
        "animations/test.sprite-animation.json",
        "sprite-animation:test",
    );
    const second = await workspace.OpenAsset(
        "animations/test.sprite-animation.json",
        "sprite-animation:test",
    );

    assert.strictEqual(second, first);
    assert.strictEqual(first.GetSelectedTexture().bitmap, bitmap);
    assert.equal(workspace.GetSnapshot().documents.length, 1);
    assert.equal(fileReadCount, 1);
    assert.equal(textureRequestCount, 1);

    workspace.Dispose();
});

test("a missing animation file remains inspectable with a load error", async () => {
    const workspace = new SpriteAnimationWorkspace({
        getAssetMetadata: () => CreateAssetCatalog(),
        fileStore: {
            async Read() {
                throw new Error("Animation file is unavailable.");
            },
        },
        fetcher: async () => {
            throw new Error("Texture loading should not run after a file error.");
        },
    });

    const document = await workspace.OpenAsset(
        "animations/missing.sprite-animation.json",
        "sprite-animation:test",
    );

    assert.ok(document);
    assert.equal(
        document.GetSnapshot().validationError,
        "Animation file is unavailable.",
    );
    assert.equal(workspace.GetSnapshot().documents.length, 1);
    workspace.Dispose();
});

test("a texture that finishes loading after its document closes is released", async (context) => {
    const initialBitmap = { width: 2, height: 1, close() {} };
    const loadedBitmap = {
        width: 2,
        height: 1,
        closed: false,
        close() {
            this.closed = true;
        },
    };
    let bitmapRequestCount = 0;
    let notifyDelayedLoadStarted;
    let resolveDelayedBitmap;
    const delayedLoadStarted = new Promise((resolve) => {
        notifyDelayedLoadStarted = resolve;
    });
    const delayedBitmap = new Promise((resolve) => {
        resolveDelayedBitmap = resolve;
    });
    InstallImageBitmap(context, () => {
        bitmapRequestCount += 1;
        if (bitmapRequestCount === 1) {
            return initialBitmap;
        }
        notifyDelayedLoadStarted();
        return delayedBitmap;
    });

    const workspace = new SpriteAnimationWorkspace({
        getAssetMetadata: () => CreateAssetCatalog(),
        fileStore: {
            async Read() {
                return {
                    content: JSON.stringify(CreateAnimationDefinition()),
                    hash: "b".repeat(64),
                };
            },
        },
        fetcher: async () => ({ ok: true, blob: async () => ({}) }),
    });
    const document = await workspace.OpenAsset(
        "animations/test.sprite-animation.json",
        "sprite-animation:test",
    );
    const changePromise = workspace.ChangeTexture(document.Id, "textures/other.png");

    await delayedLoadStarted;
    workspace.CloseDocument(document.Id);
    resolveDelayedBitmap(loadedBitmap);

    await assert.rejects(changePromise, /closed while loading its image/);
    assert.equal(loadedBitmap.closed, true);
    workspace.Dispose();
});
