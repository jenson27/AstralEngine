import assert from "node:assert/strict";
import test from "node:test";
import { EditorDocumentWorkspace } from "../../src/editor/documents/editor-document-workspace.js";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { EditorSelection } from "../../src/editor/state/editor-selection.js";
import { EditorSceneWorkspace } from "../../src/editor/scene/editor-scene-workspace.js";
import { SpriteAnimationEditorPanel } from "../../src/editor/sprite-animation/sprite-animation-editor-panel.js";
import { SpriteAnimationWorkspace } from "../../src/editor/sprite-animation/sprite-animation-workspace.js";

class FakeElement {
    constructor(tagName, previewDrawCalls) {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.attributes = new Map();
        this.listeners = new Map();
        this.style = { setProperty() {} };
        this.previewDrawCalls = previewDrawCalls;
        this.className = "";
        this.textContent = "";
        this.value = "";
        this.checked = false;
        this.disabled = false;
        this.width = 300;
        this.height = 150;
    }

    append(...elements) {
        for (const element of elements) {
            element.remove();
            element.parentElement = this;
            this.children.push(element);
        }
    }

    prepend(...elements) {
        for (const element of [...elements].reverse()) {
            element.remove();
            element.parentElement = this;
            this.children.unshift(element);
        }
    }

    replaceChildren(...elements) {
        for (const child of this.children) {
            child.parentElement = null;
        }
        this.children = [];
        this.append(...elements);
    }

    remove() {
        if (!this.parentElement) {
            return;
        }
        this.parentElement.children = this.parentElement.children.filter(
            (child) => child !== this,
        );
        this.parentElement = null;
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    addEventListener(name, handler) {
        const handlers = this.listeners.get(name) ?? new Set();
        handlers.add(handler);
        this.listeners.set(name, handlers);
    }

    removeEventListener(name, handler) {
        this.listeners.get(name)?.delete(handler);
    }

    Dispatch(name, event = {}) {
        for (const handler of this.listeners.get(name) ?? []) {
            handler({ target: this, currentTarget: this, ...event });
        }
    }

    closest(selector) {
        for (let element = this; element; element = element.parentElement) {
            if (element.Matches(selector)) {
                return element;
            }
        }
        return null;
    }

    contains(element) {
        return element === this || this.children.some((child) => child.contains(element));
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] ?? null;
    }

    querySelectorAll(selector) {
        const matches = [];
        const visit = (parent) => {
            for (const child of parent.children) {
                if (child.Matches(selector)) {
                    matches.push(child);
                }
                visit(child);
            }
        };
        visit(this);
        return matches;
    }

    Matches(selector) {
        if (selector.startsWith("#")) {
            return this.id === selector.slice(1);
        }
        const match = selector.match(/^\[data-([a-z0-9-]+)(?:=["']([^"']*)["'])?\]$/);
        if (!match) {
            return false;
        }
        const key = match[1].replace(/-([a-z])/g, (_full, letter) =>
            letter.toUpperCase(),
        );
        return this.dataset[key] !== undefined &&
            (match[2] === undefined || this.dataset[key] === match[2]);
    }

    getBoundingClientRect() {
        return { width: 320, height: 200 };
    }

    getContext(type) {
        if (type !== "2d") {
            return null;
        }
        return {
            clearRect() {},
            fillRect() {},
            drawImage: (...args) => {
                this.previewDrawCalls.push({ canvas: this, args });
            },
        };
    }
}

function InstallFakeDom(context, previewDrawCalls) {
    const previous = new Map(
        ["HTMLElement", "document"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    Object.defineProperty(globalThis, "HTMLElement", {
        configurable: true,
        value: FakeElement,
    });
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
            createElement: (tagName) => new FakeElement(tagName, previewDrawCalls),
        },
    });
    context.after(() => {
        for (const [name, descriptor] of previous) {
            if (descriptor) {
                Object.defineProperty(globalThis, name, descriptor);
            } else {
                Reflect.deleteProperty(globalThis, name);
            }
        }
    });
}

function CreateAnimationDefinition() {
    return {
        version: 1,
        textureAssetId: "texture:sprite-sheet",
        grid: {
            frameWidth: 2,
            frameHeight: 2,
            columns: 4,
            margin: [1, 1],
            spacing: [1, 0],
        },
        pixelsPerUnit: 1,
        pivot: [0.5, 0.5],
        defaultClip: "idle",
        eventToClip: {},
        clips: {
            idle: {
                priority: 0,
                loop: true,
                frames: [
                    { frame: 0, durationMs: 100 },
                    { frame: 1, durationMs: 100 },
                ],
            },
            attack: {
                priority: 1,
                loop: false,
                frames: [
                    { frame: 3, durationMs: 100 },
                    { frame: 4, durationMs: 100 },
                ],
            },
        },
    };
}

function CreateDocumentShell(previewDrawCalls) {
    const root = new FakeElement("div", previewDrawCalls);
    const elements = new Map();
    for (const id of [
        "editor-document-tabs",
        "editor-scene-document-view",
        "editor-sprite-animation-workspace",
        "editor-export-scene",
        "editor-import-scene",
    ]) {
        const element = new FakeElement("div", previewDrawCalls);
        element.id = id;
        elements.set(id, element);
        root.append(element);
    }
    const status = new FakeElement("output", previewDrawCalls);
    status.dataset.role = "editor-document-status";
    root.append(status);
    return { root, animationRoot: elements.get("editor-sprite-animation-workspace") };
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

function CreateSceneManager() {
    return {
        ActiveSceneSession: null,
        Subscribe() {
            return () => {};
        },
        async LoadSceneSession() {
            throw new Error("This test does not open scene documents.");
        },
        async LoadSceneDataSession() {
            throw new Error("This test does not open scene documents.");
        },
        ActivateSceneSession() {},
        async DisposeSceneSession() {},
    };
}

function FindAction(root, action, value = null) {
    return root.querySelectorAll("[data-action]").find((element) =>
        element.dataset.action === action &&
        (value === null || element.dataset.clipName === value),
    );
}

function GetLastPreviewDraw(previewDrawCalls) {
    return previewDrawCalls.filter(
        ({ canvas }) => canvas.dataset.role === "animation-preview",
    ).at(-1);
}

test("selecting a clip previews that clip's first sprite-sheet frame", async (context) => {
    const previewDrawCalls = [];
    InstallFakeDom(context, previewDrawCalls);
    const { root, animationRoot } = CreateDocumentShell(previewDrawCalls);
    const sceneWorkspace = new EditorSceneWorkspace({
        sceneManager: CreateSceneManager(),
        commandHistory: new EditorCommandHistory(),
        selection: new EditorSelection(),
    });
    const bitmap = { width: 13, height: 6, close() {} };
    const previousImageBitmap = Object.getOwnPropertyDescriptor(
        globalThis,
        "createImageBitmap",
    );
    Object.defineProperty(globalThis, "createImageBitmap", {
        configurable: true,
        writable: true,
        value: async () => bitmap,
    });
    context.after(() => {
        if (previousImageBitmap) {
            Object.defineProperty(globalThis, "createImageBitmap", previousImageBitmap);
        } else {
            Reflect.deleteProperty(globalThis, "createImageBitmap");
        }
    });

    const animationWorkspace = new SpriteAnimationWorkspace({
        getAssetMetadata: () => CreateAssetCatalog(),
        fileStore: {
            async Read() {
                return {
                    content: JSON.stringify(CreateAnimationDefinition()),
                    hash: "c".repeat(64),
                };
            },
        },
        fetcher: async () => ({ ok: true, blob: async () => ({}) }),
    });
    const documentWorkspace = new EditorDocumentWorkspace({
        rootElement: root,
        sceneWorkspace,
        animationWorkspace,
        onCloseDocument: async () => true,
    });
    let resolveSave;
    let saveStartedResolve;
    let savedContent;
    const saveStarted = new Promise((resolve) => {
        saveStartedResolve = resolve;
    });
    const panel = new SpriteAnimationEditorPanel({
        rootElement: animationRoot,
        workspace: animationWorkspace,
        documentWorkspace,
        fileStore: {
            Save(_relativePath, content) {
                savedContent = content;
                saveStartedResolve();
                return new Promise((resolve) => {
                    resolveSave = resolve;
                });
            },
        },
    });

    try {
        const openedDocument = await panel.OpenAsset(
            "animations/test.sprite-animation.json",
            "sprite-animation:test",
        );
        await documentWorkspace.ActivateDocument(openedDocument.Id);
        const activeDocument = animationWorkspace.GetDocument(
            documentWorkspace.ActiveDocument.id,
        );
        assert.equal(activeDocument.GetSnapshot().validationError, null);
        const idlePreview = GetLastPreviewDraw(previewDrawCalls);
        assert.ok(idlePreview);
        assert.equal(idlePreview.args[1], 1);
        assert.equal(idlePreview.args[2], 1);

        const attackClip = FindAction(animationRoot, "select-clip", "attack");
        assert.ok(attackClip);
        animationRoot.Dispatch("click", { target: attackClip });

        const attackPreview = GetLastPreviewDraw(previewDrawCalls);
        assert.ok(attackPreview);
        assert.equal(attackPreview.args[1], 10);
        assert.equal(attackPreview.args[2], 1);

        activeDocument.SetLoop("idle", false);
        const saveButton = FindAction(animationRoot, "save");
        assert.ok(saveButton);
        animationRoot.Dispatch("click", { target: saveButton });
        await saveStarted;
        activeDocument.SetLoop("idle", true);
        resolveSave({ hash: "d".repeat(64) });
        await new Promise(setImmediate);

        assert.equal(JSON.parse(savedContent).clips.idle.loop, false);
        assert.equal(activeDocument.IsDirty, true);
    } finally {
        panel.Dispose();
        documentWorkspace.Dispose();
        animationWorkspace.Dispose();
        sceneWorkspace.Dispose();
    }
});
