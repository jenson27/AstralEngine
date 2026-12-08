import assert from "node:assert/strict";
import test from "node:test";
import { EditorSceneChangePolicy } from "../../src/editor/scene/editor-scene-change-policy.js";
import { EditorSceneDocumentController } from "../../src/editor/scene/editor-scene-document-controller.js";

class FakeElement {
    constructor(tagName = "div") {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.attributes = new Map();
        this.listeners = new Map();
        this.selectors = new Map();
        this.textContent = "";
        this.value = "";
        this.disabled = false;
        this.hidden = false;
        this.open = false;
    }

    append(...elements) {
        for (const element of elements) {
            element.parentElement = this;
            this.children.push(element);
        }
    }

    remove() {
        if (!this.parentElement) return;
        this.parentElement.children = this.parentElement.children.filter(
            (element) => element !== this,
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
            handler({
                target: this,
                currentTarget: this,
                preventDefault() {},
                ...event,
            });
        }
    }

    closest(selector) {
        const property = selector === "[data-scene-save-action]"
            ? "sceneSaveAction"
            : null;
        for (let element = this; element && property; element = element.parentElement) {
            if (element.dataset[property] !== undefined) return element;
        }
        return null;
    }

    contains(element) {
        return element === this || this.children.some((child) => child.contains(element));
    }

    querySelector(selector) {
        if (this.selectors.has(selector)) return this.selectors.get(selector);
        for (const child of this.children) {
            const match = child.querySelector(selector);
            if (match) return match;
        }
        return null;
    }

    querySelectorAll(selector) {
        return [];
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

function InstallFakeDom() {
    const previous = new Map(
        ["HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "window"].map(
            (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)],
        ),
    );
    const fakeWindow = {
        listeners: new Map(),
        addEventListener(name, handler) {
            const handlers = this.listeners.get(name) ?? new Set();
            handlers.add(handler);
            this.listeners.set(name, handlers);
        },
        removeEventListener(name, handler) {
            this.listeners.get(name)?.delete(handler);
        },
        Dispatch(name, event) {
            for (const handler of this.listeners.get(name) ?? []) handler(event);
        },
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
    return () => {
        for (const [name, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    };
}

function CreateFixture(context, { isPlayModeActive = true, isAuthoringBusy = false } = {}) {
    const restoreFakeDom = InstallFakeDom();
    const fakeWindow = globalThis.window;
    const documentStatus = new FakeElement("output");
    const engineStatus = new FakeElement("output");
    const saveButton = new FakeElement("button");
    const saveAsButton = new FakeElement("button");
    const createSceneButton = new FakeElement("button");
    const saveAsInput = new FakeInputElement("input");
    const saveAsMessage = new FakeElement("p");
    const saveAsDialog = new FakeElement("dialog");
    const saveAsAction = new FakeElement("button");
    saveAsAction.dataset.sceneSaveAction = "save";
    saveAsDialog.append(saveAsAction);
    saveAsDialog.selectors.set('[data-role="scene-save-path"]', saveAsInput);
    saveAsDialog.selectors.set('[data-role="scene-save-message"]', saveAsMessage);
    const unsavedCloseDialog = new FakeElement("dialog");
    const unsavedCloseMessage = new FakeElement("p");
    const ownerDocument = {
        getElementById(id) {
            return new Map([
                ["editor-unsaved-close-dialog", unsavedCloseDialog],
                ["editor-unsaved-close-message", unsavedCloseMessage],
                ["editor-save-scene-as-dialog", saveAsDialog],
            ]).get(id) ?? null;
        },
    };
    const root = new FakeElement("main");
    root.ownerDocument = ownerDocument;
    for (const [selector, element] of [
        ["#engine-status", engineStatus],
        ['[data-role="editor-document-status"]', documentStatus],
        ['[data-role="empty-scene"]', new FakeElement("div")],
        ["#editor-save-scene", saveButton],
        ["#editor-save-scene-as", saveAsButton],
        ["#editor-create-scene", createSceneButton],
    ]) root.selectors.set(selector, element);

    const sceneRecord = {
        id: "scene-1",
        title: "Level",
        relativePath: "scenes/level.scene.json",
        fileHash: "a".repeat(64),
        fileHashPromise: Promise.resolve(),
        sceneSession: { Scene: { Name: "Level" } },
        documentSession: { Revision: 0, IsDirty: false },
    };
    const workspaceCalls = { create: 0, open: 0, close: 0, activate: 0 };
    const workspace = {
        ActiveDocument: sceneRecord,
        Subscribe: () => () => {},
        GetDocument: (id) => id === sceneRecord.id ? sceneRecord : null,
        CreateScene() {
            workspaceCalls.create++;
        },
        OpenAssetScene() {
            workspaceCalls.open++;
        },
        CloseDocument() {
            workspaceCalls.close++;
        },
        ActivateDocument() {
            workspaceCalls.activate++;
        },
    };
    const listeners = new Set();
    const playMode = {
        IsActive: isPlayModeActive,
        Subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        SetActive(value) {
            this.IsActive = value;
            for (const listener of [...listeners]) listener();
        },
    };
    const sceneChangePolicy = new EditorSceneChangePolicy({
        isHistoryBusy: () => false,
        isAuthoringBusy: () => isAuthoringBusy,
        isWorkspaceBusy: () => false,
        isPlayModeActive: () => playMode.IsActive,
        subscribeToPlayMode: (listener) => playMode.Subscribe(listener),
    });
    const saveCalls = { save: 0, create: 0 };
    const controller = new EditorSceneDocumentController({
        rootElement: root,
        workspace,
        documentWorkspace: {
            ActiveDocument: { ...sceneRecord, kind: "scene" },
            Subscribe: () => () => {},
            ShowStatusMessage: (message) => {
                documentStatus.textContent = message;
            },
        },
        documentAdapter: { Serialize: () => ({}) },
        fileStore: {
            Save() { saveCalls.save++; return { hash: "b".repeat(64) }; },
            Create() { saveCalls.create++; return { hash: "b".repeat(64) }; },
        },
        sceneChangePolicy,
        logger: { Error() {}, Warn() {} },
    });
    controller.Mount();
    context.after(() => {
        controller.Dispose();
        restoreFakeDom();
    });
    return {
        controller,
        playMode,
        fakeWindow,
        documentStatus,
        saveButton,
        saveAsButton,
        createSceneButton,
        saveAsDialog,
        saveAsAction,
        workspaceCalls,
        saveCalls,
    };
}

test("play mode disables scene actions and Stop enables them again", (context) => {
    const fixture = CreateFixture(context);
    assert.equal(fixture.saveButton.disabled, true);
    assert.equal(fixture.saveAsButton.disabled, true);
    assert.equal(fixture.createSceneButton.disabled, true);

    fixture.playMode.SetActive(false);
    assert.equal(fixture.saveButton.disabled, false);
    assert.equal(fixture.saveAsButton.disabled, false);
    assert.equal(fixture.createSceneButton.disabled, false);
});

test("play mode blocks Ctrl+S, Save As menu and dialog actions with feedback", async (context) => {
    const fixture = CreateFixture(context);
    fixture.fakeWindow.Dispatch("keydown", {
        target: new FakeElement("main"),
        key: "s",
        ctrlKey: true,
        preventDefault() {},
    });
    await Promise.resolve();
    assert.equal(fixture.saveCalls.save, 0);
    assert.equal(fixture.documentStatus.textContent, "Stop play mode to save the scene.");

    fixture.saveAsButton.Dispatch("click");
    assert.equal(fixture.documentStatus.textContent, "Stop play mode to save the scene.");
    assert.equal(fixture.saveAsDialog.open, false);

    fixture.saveAsDialog.Dispatch("click", { target: fixture.saveAsAction });
    assert.equal(fixture.saveCalls.create, 0);
    assert.equal(fixture.documentStatus.textContent, "Stop play mode to save the scene.");
});

test("play mode blocks scene creation and asset opening with feedback", async (context) => {
    const fixture = CreateFixture(context);
    assert.equal(await fixture.controller.CreateScene(), null);
    assert.equal(fixture.workspaceCalls.create, 0);
    assert.equal(fixture.documentStatus.textContent, "Stop play mode to create a scene.");

    await fixture.controller.OpenAssetScene("level.scene.json", "scenes/level.scene.json");
    assert.equal(fixture.workspaceCalls.open, 0);
    assert.equal(fixture.documentStatus.textContent, "Stop play mode to open another scene.");
});

test("play mode explains blocked scene close and activation", async (context) => {
    const fixture = CreateFixture(context, { isAuthoringBusy: true });
    assert.equal(await fixture.controller.CloseDocument("scene-1"), false);
    assert.equal(fixture.workspaceCalls.close, 0);
    assert.equal(fixture.documentStatus.textContent, "Stop play mode to close this scene.");

    fixture.controller._ActivateEditorScene("scene-1");
    assert.equal(fixture.workspaceCalls.activate, 0);
    assert.equal(fixture.documentStatus.textContent, "Stop play mode to switch scenes.");
});
