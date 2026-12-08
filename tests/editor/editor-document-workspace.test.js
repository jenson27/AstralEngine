import assert from "node:assert/strict";
import test from "node:test";
import { AstralLogger } from "../../src/diagnostics/logger.js";
import { EditorDocumentWorkspace } from "../../src/editor/documents/editor-document-workspace.js";

class FakeElement {
    constructor(tagName = "div") {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.attributes = new Map();
        this.listeners = new Map();
        this.selectors = new Map();
        this.className = "";
        this.textContent = "";
    }

    append(...elements) {
        for (const element of elements) {
            element.remove();
            element.parentElement = this;
            this.children.push(element);
        }
    }

    replaceChildren(...elements) {
        for (const child of this.children) child.parentElement = null;
        this.children = [];
        this.append(...elements);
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

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    addEventListener(name, handler) {
        const handlers = this.listeners.get(name) ?? new Set();
        handlers.add(handler);
        this.listeners.set(name, handlers);
    }

    removeEventListener(name, handler) {
        this.listeners.get(name)?.delete(handler);
    }

    closest(selector) {
        const property = selector === "[data-document-tab]"
            ? "documentTab"
            : selector === "[data-document-close]"
              ? "documentClose"
              : null;
        for (let element = this; element && property; element = element.parentElement) {
            if (element.dataset[property] !== undefined) return element;
        }
        return null;
    }

    querySelector(selector) {
        if (this.selectors.has(selector)) return this.selectors.get(selector);
        return null;
    }

    querySelectorAll() {
        return [];
    }

    focus() {
        this.isFocused = true;
    }
}

function InstallFakeDom(context) {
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
        value: { createElement: (tagName) => new FakeElement(tagName) },
    });
    context.after(() => {
        for (const [name, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    });
}

function CreateFixture(context, { includeStatus = true } = {}) {
    InstallFakeDom(context);
    const root = new FakeElement("main");
    for (const selector of [
        "#editor-document-tabs",
        "#editor-scene-document-view",
        "#editor-sprite-animation-workspace",
        '[data-role="editor-document-status"]',
        "#editor-save-scene",
        "#editor-save-scene-as",
        "#editor-file-menu",
    ]) root.selectors.set(selector, new FakeElement("div"));
    if (!includeStatus) {
        root.selectors.set('[data-role="editor-document-status"]', null);
    }

    const sceneDocument = {
        id: "scene-1",
        title: "Scene",
        relativePath: "scenes/scene.scene.json",
        documentSession: { IsDirty: false },
    };
    const animationDocument = {
        Id: "animation-1",
        Title: "Walk",
        RelativePath: "animations/walk.animation.json",
        IsDirty: false,
    };
    const listeners = new Set();
    const sceneWorkspace = {
        ActiveDocument: sceneDocument,
        ActivateDocument() {
            throw new Error("Stop play mode to switch scenes.");
        },
        GetDocument: (id) => id === sceneDocument.id ? sceneDocument : null,
        GetSnapshot: () => ({
            documents: [{
                id: sceneDocument.id,
                title: sceneDocument.title,
                relativePath: sceneDocument.relativePath,
                isDirty: false,
            }],
            activeDocumentId: sceneDocument.id,
        }),
        Subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
    const animationWorkspace = {
        GetDocument: (id) => id === animationDocument.Id ? animationDocument : null,
        GetSnapshot: () => ({
            documents: [{
                id: animationDocument.Id,
                title: animationDocument.Title,
                relativePath: animationDocument.RelativePath,
                isDirty: animationDocument.IsDirty,
            }],
        }),
        Subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
    const loggerCalls = [];
    const originalWarn = AstralLogger.Warn;
    AstralLogger.Warn = (...args) => loggerCalls.push(args);
    context.after(() => {
        AstralLogger.Warn = originalWarn;
    });
    const workspace = new EditorDocumentWorkspace({
        rootElement: root,
        sceneWorkspace,
        animationWorkspace,
        onCloseDocument: async () => true,
    });
    context.after(() => workspace.Dispose());
    return { workspace, sceneWorkspace, root, loggerCalls };
}

test("scene activation errors resolve false and preserve the active document", async (context) => {
    const { workspace, root, loggerCalls } = CreateFixture(context);
    const status = root.querySelector('[data-role="editor-document-status"]');
    await workspace.ActivateDocument("animation-1");
    const result = await workspace.ActivateDocument("scene-1");

    assert.equal(result, false);
    assert.equal(workspace.ActiveDocument.id, "animation-1");
    assert.equal(status.textContent, "Stop play mode to switch scenes.");
    assert.equal(loggerCalls.length, 1);
    assert.equal(loggerCalls[0][0], "Editor document activation was blocked.");
    assert.equal(loggerCalls[0][1].message, "Stop play mode to switch scenes.");
});

test("blocked scene activation returns false when the status element is absent", async (context) => {
    const { workspace } = CreateFixture(context, { includeStatus: false });

    assert.equal(await workspace.ActivateDocument("scene-1"), false);
});

test("ShowStatusMessage writes to the document status element", (context) => {
    const { workspace, root } = CreateFixture(context);
    const status = root.querySelector('[data-role="editor-document-status"]');

    workspace.ShowStatusMessage("Could not open document.");

    assert.equal(status.textContent, "Could not open document.");
});

test("ShowStatusMessage ignores a missing status element", (context) => {
    const { workspace } = CreateFixture(context, { includeStatus: false });

    assert.doesNotThrow(() => workspace.ShowStatusMessage("Ignored."));
});

test("sprite animation documents remain activatable when scene changes are blocked", async (context) => {
    const { workspace } = CreateFixture(context);
    const result = await workspace.ActivateDocument("animation-1");

    assert.equal(result, true);
    assert.equal(workspace.ActiveDocument.id, "animation-1");
    assert.equal(workspace.ActiveDocument.kind, "sprite-animation");
});
