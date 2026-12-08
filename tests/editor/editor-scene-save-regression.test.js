import assert from "node:assert/strict";
import test from "node:test";
import { EditorSceneChangePolicy } from "../../src/editor/scene/editor-scene-change-policy.js";
import { EditorSceneDocumentController } from "../../src/editor/scene/editor-scene-document-controller.js";

class FakeElement {
    constructor() {
        this.disabled = false;
        this.hidden = false;
        this.open = false;
        this.textContent = "";
        this.value = "";
        this.listeners = new Map();
        this.selectors = new Map();
    }

    querySelector(selector) {
        return this.selectors.get(selector) ?? null;
    }

    addEventListener(name, handler) {
        this.listeners.set(name, handler);
    }

    removeEventListener(name, handler) {
        if (this.listeners.get(name) === handler) this.listeners.delete(name);
    }

    showModal() {
        this.open = true;
    }

    close() {
        this.open = false;
    }
}

class FakeInputElement extends FakeElement {}
class FakeTextAreaElement extends FakeElement {}
class FakeSelectElement extends FakeElement {}

test("Ctrl+S saves a scene through the document adapter", async (context) => {
    const names = [
        "HTMLElement",
        "HTMLInputElement",
        "HTMLTextAreaElement",
        "HTMLSelectElement",
        "window",
    ];
    const previous = new Map(
        names.map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const fakeWindow = {
        listeners: new Map(),
        addEventListener(name, handler) {
            this.listeners.set(name, handler);
        },
        removeEventListener(name, handler) {
            if (this.listeners.get(name) === handler) this.listeners.delete(name);
        },
        dispatchEvent() {},
    };
    for (const [name, value] of [
        ["HTMLElement", FakeElement],
        ["HTMLInputElement", FakeInputElement],
        ["HTMLTextAreaElement", FakeTextAreaElement],
        ["HTMLSelectElement", FakeSelectElement],
        ["window", fakeWindow],
    ]) {
        Object.defineProperty(globalThis, name, { configurable: true, value });
    }

    const documentStatus = new FakeElement();
    const saveButton = new FakeElement();
    const saveAsButton = new FakeElement();
    const createSceneButton = new FakeElement();
    const saveAsDialog = new FakeElement();
    saveAsDialog.selectors.set(
        '[data-role="scene-save-path"]',
        new FakeInputElement(),
    );
    saveAsDialog.selectors.set(
        '[data-role="scene-save-message"]',
        new FakeElement(),
    );
    const unsavedCloseDialog = new FakeElement();
    const unsavedCloseMessage = new FakeElement();
    const ownerDocument = {
        getElementById(id) {
            return new Map([
                ["editor-unsaved-close-dialog", unsavedCloseDialog],
                ["editor-unsaved-close-message", unsavedCloseMessage],
                ["editor-save-scene-as-dialog", saveAsDialog],
            ]).get(id) ?? null;
        },
    };
    const root = new FakeElement();
    root.ownerDocument = ownerDocument;
    for (const [selector, element] of [
        ["#engine-status", new FakeElement()],
        ['[data-role="editor-document-status"]', documentStatus],
        ['[data-role="empty-scene"]', new FakeElement()],
        ["#editor-save-scene", saveButton],
        ["#editor-save-scene-as", saveAsButton],
        ["#editor-create-scene", createSceneButton],
    ]) {
        root.selectors.set(selector, element);
    }

    let saveCount = 0;
    const sceneRecord = {
        id: "scene-1",
        title: "Level",
        relativePath: "scenes/level.scene.json",
        fileHash: "a".repeat(64),
        fileHashPromise: Promise.resolve(),
        sceneSession: { Scene: { Name: "Level" } },
        documentSession: { Revision: 0, IsDirty: false },
    };
    const workspace = {
        ActiveDocument: sceneRecord,
        Subscribe: () => () => {},
        OpenAssetScene() {},
        GetDocument: () => sceneRecord,
        CloseDocument() {},
        ActivateDocument() {},
        SetDocumentPath() {},
    };
    const documentWorkspace = {
        ActiveDocument: { ...sceneRecord, kind: "scene" },
        Subscribe: () => () => {},
        ShowStatusMessage: (message) => {
            documentStatus.textContent = message;
        },
    };
    const sceneChangePolicy = new EditorSceneChangePolicy({
        isHistoryBusy: () => false,
        isAuthoringBusy: () => false,
        isWorkspaceBusy: () => false,
        isPlayModeActive: () => false,
        subscribeToPlayMode: () => () => {},
    });
    const controller = new EditorSceneDocumentController({
        rootElement: root,
        workspace,
        documentWorkspace,
        documentAdapter: { Serialize: (scene) => ({ name: scene.Name }) },
        fileStore: {
            Save() {
                saveCount++;
                return { hash: "b".repeat(64) };
            },
            Create() {
                return { hash: "b".repeat(64) };
            },
        },
        sceneChangePolicy,
        logger: { Error() {}, Warn() {} },
    });
    controller.Mount();
    context.after(() => {
        controller.Dispose();
        for (const [name, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    });

    fakeWindow.listeners.get("keydown")({
        target: root,
        key: "s",
        ctrlKey: true,
        metaKey: false,
        preventDefault() {},
    });
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(saveCount, 1);
    assert.equal(documentStatus.textContent, "Saved scenes/level.scene.json.");
});
