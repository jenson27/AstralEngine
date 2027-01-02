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
        this.isConnected = true;
        this.scrollLeft = 0;
        this.scrollWidth = 600;
        this.clientWidth = 300;
    }

    append(...elements) {
        for (const element of elements) {
            element.remove();
            element.parentElement = this;
            element.isConnected = this.isConnected;
            this.children.push(element);
        }
    }

    prepend(...elements) {
        for (const element of [...elements].reverse()) {
            element.remove();
            element.parentElement = this;
            element.isConnected = this.isConnected;
            this.children.unshift(element);
        }
    }

    replaceChildren(...elements) {
        for (const child of this.children) {
            child.parentElement = null;
            child.isConnected = false;
        }
        this.children = [];
        this.append(...elements);
    }

    remove() {
        if (!this.parentElement) {
            this.isConnected = false;
            return;
        }
        this.parentElement.children = this.parentElement.children.filter(
            (child) => child !== this,
        );
        this.parentElement = null;
        this.isConnected = false;
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    removeAttribute(name) {
        this.attributes.delete(name);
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

    matches(selector) {
        return this.Matches(selector);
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
        if (selector.includes(",")) {
            return selector.split(",").some((part) => this.Matches(part.trim()));
        }
        if (selector.startsWith("#")) {
            return this.id === selector.slice(1);
        }
        const tagName = selector.match(/^[a-z][a-z0-9-]*/i)?.[0];
        if (tagName && this.tagName !== tagName.toUpperCase()) {
            return false;
        }
        for (const [, className] of selector.matchAll(/\.([a-z0-9_-]+)/gi)) {
            if (!this.className.split(/\s+/).includes(className)) {
                return false;
            }
        }
        for (const [, name, quotedValue, bareValue] of selector.matchAll(
            /\[([a-z0-9-]+)(?:=(?:"([^"]*)"|'([^']*)'))?\]/gi,
        )) {
            const value = quotedValue ?? bareValue;
            if (name.startsWith("data-")) {
                const key = name.slice(5).replace(/-([a-z])/g, (_full, letter) =>
                    letter.toUpperCase(),
                );
                if (this.dataset[key] === undefined ||
                    (value !== undefined && this.dataset[key] !== value)) {
                    return false;
                }
            } else if (
                !this.attributes.has(name) ||
                (value !== undefined && this.attributes.get(name) !== value)
            ) {
                return false;
            }
        }
        return true;
    }

    replaceWith(element) {
        const parent = this.parentElement;
        if (!parent) {
            return;
        }
        element.remove();
        const index = parent.children.indexOf(this);
        this.parentElement = null;
        this.isConnected = false;
        element.parentElement = parent;
        element.isConnected = parent.isConnected;
        parent.children.splice(index, 1, element);
    }

    insertAdjacentElement(position, element) {
        if (position !== "afterend" || !this.parentElement) {
            return null;
        }
        element.remove();
        const parent = this.parentElement;
        const index = parent.children.indexOf(this);
        element.parentElement = parent;
        element.isConnected = parent.isConnected;
        parent.children.splice(index + 1, 0, element);
        return element;
    }

    focus() {}

    select() {}

    blur() {
        for (let element = this.parentElement; element; element = element.parentElement) {
            if (element.listeners.has("focusout")) {
                element.Dispatch("focusout", { target: this });
                return;
            }
        }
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
        [
            "HTMLElement",
            "HTMLInputElement",
            "HTMLTextAreaElement",
            "HTMLSelectElement",
            "document",
        ].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    Object.defineProperty(globalThis, "HTMLElement", {
        configurable: true,
        value: FakeElement,
    });
    for (const name of ["HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement"]) {
        Object.defineProperty(globalThis, name, {
            configurable: true,
            value: class {},
        });
    }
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

function CreateAnimationDefinition({ withAction = false } = {}) {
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
                    {
                        frame: 0,
                        durationMs: 100,
                        ...(withAction ? { triggers: [{ action: "attackImpact" }] } : {}),
                    },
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

function FindFrameAction(root, action, stepIndex) {
    return root.querySelectorAll("[data-action]").find((element) =>
        element.dataset.action === action &&
        Number(element.dataset.stepIndex) === stepIndex,
    );
}

async function CreateEditorHarness(context, { withAction = false, onSave = null } = {}) {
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
                    content: JSON.stringify(CreateAnimationDefinition({ withAction })),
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
    const saves = [];
    const panel = new SpriteAnimationEditorPanel({
        rootElement: animationRoot,
        workspace: animationWorkspace,
        documentWorkspace,
        fileStore: {
            Save(relativePath, content, expectedHash) {
                saves.push({ relativePath, content, expectedHash });
                return onSave
                    ? onSave(relativePath, content, expectedHash)
                    : Promise.resolve({ hash: "d".repeat(64) });
            },
        },
    });
    context.after(() => {
        panel.Dispose();
        documentWorkspace.Dispose();
        animationWorkspace.Dispose();
        sceneWorkspace.Dispose();
    });

    const openedDocument = await panel.OpenAsset(
        "animations/test.sprite-animation.json",
        "sprite-animation:test",
    );
    await documentWorkspace.ActivateDocument(openedDocument.Id);
    const activeDocument = animationWorkspace.GetDocument(
        documentWorkspace.ActiveDocument.id,
    );
    return { animationRoot, activeDocument, panel, previewDrawCalls, saves };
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

test("timeline drop target follows drag-over and clears on drop or drag end", async (context) => {
    const { animationRoot } = await CreateEditorHarness(context);
    const firstFrame = FindFrameAction(
        animationRoot,
        "select-timeline-frame",
        0,
    ).parentElement;
    const secondFrame = FindFrameAction(
        animationRoot,
        "select-timeline-frame",
        1,
    ).parentElement;
    const dispatchDragOver = (target) =>
        animationRoot.Dispatch("dragover", {
            target,
            preventDefault() {},
        });

    dispatchDragOver(firstFrame);
    assert.equal(firstFrame.dataset.dropTarget, "true");

    dispatchDragOver(secondFrame);
    assert.equal(firstFrame.dataset.dropTarget, undefined);
    assert.equal(secondFrame.dataset.dropTarget, "true");

    animationRoot.Dispatch("drop", {
        target: secondFrame,
        preventDefault() {},
    });
    assert.equal(secondFrame.dataset.dropTarget, undefined);

    dispatchDragOver(firstFrame);
    animationRoot.Dispatch("dragend", { target: firstFrame });
    assert.equal(firstFrame.dataset.dropTarget, undefined);
});
test("deleting another frame preserves the selected frame", async (context) => {
    const harness = await CreateEditorHarness(context);
    const { activeDocument, animationRoot } = harness;
    const selectedFrame = FindFrameAction(animationRoot, "select-timeline-frame", 1);
    animationRoot.Dispatch("click", { target: selectedFrame });

    const removeFirstFrame = FindFrameAction(animationRoot, "delete-frame", 0);
    animationRoot.Dispatch("click", { target: removeFirstFrame });

    const selectedAfterRemoval = animationRoot.querySelectorAll(
        '[data-action="select-timeline-frame"]',
    ).find((button) => button.getAttribute("aria-pressed") === "true");
    assert.equal(activeDocument.GetFrameSequence("idle")[0].frame, 1);
    assert.equal(selectedAfterRemoval.dataset.stepIndex, "0");
    assert.equal(selectedAfterRemoval.querySelector("canvas").dataset.frameIndex, "1");
});

test("canceling an action-bearing frame removal keeps playback running", async (context) => {
    const harness = await CreateEditorHarness(context, { withAction: true });
    const previousConfirm = Object.getOwnPropertyDescriptor(globalThis, "confirm");
    Object.defineProperty(globalThis, "confirm", {
        configurable: true,
        value: () => false,
    });
    context.after(() => {
        if (previousConfirm) {
            Object.defineProperty(globalThis, "confirm", previousConfirm);
        } else {
            Reflect.deleteProperty(globalThis, "confirm");
        }
    });

    const play = FindAction(harness.animationRoot, "preview-toggle");
    harness.animationRoot.Dispatch("click", { target: play });
    assert.equal(play.getAttribute("aria-pressed"), "true");

    const removeActionFrame = FindFrameAction(harness.animationRoot, "delete-frame", 0);
    harness.animationRoot.Dispatch("click", { target: removeActionFrame });

    assert.equal(
        FindAction(harness.animationRoot, "preview-toggle").getAttribute("aria-pressed"),
        "true",
    );
    assert.equal(harness.activeDocument.GetFrameSequence("idle").length, 2);
});

test("invalid inline duration blocks saving until corrected or canceled", async (context) => {
    const harness = await CreateEditorHarness(context);
    const { activeDocument, animationRoot, saves } = harness;
    activeDocument.SetLoop("idle", false);

    animationRoot.Dispatch("click", {
        target: FindFrameAction(animationRoot, "edit-frame-duration", 0),
    });
    let input = animationRoot.querySelector('[data-role="timeline-frame-duration"]');
    input.value = "0";
    animationRoot.Dispatch("focusout", { target: input });

    assert.equal(input.getAttribute("aria-invalid"), "true");
    assert.equal(FindAction(animationRoot, "save").disabled, true);
    assert.match(
        animationRoot.querySelector(".sprite-animation-duration-error").textContent,
        /greater than 0/,
    );

    animationRoot.Dispatch("keydown", {
        target: animationRoot,
        ctrlKey: true,
        key: "s",
        preventDefault() {},
    });
    await new Promise(setImmediate);
    assert.equal(saves.length, 0);
    input = animationRoot.querySelector('[data-role="timeline-frame-duration"]');
    assert.equal(input.value, "0");

    animationRoot.Dispatch("keydown", {
        target: input,
        key: "Escape",
        preventDefault() {},
    });
    assert.equal(animationRoot.querySelector('[data-role="timeline-frame-duration"]'), null);
    assert.equal(FindAction(animationRoot, "save").disabled, false);

    animationRoot.Dispatch("click", {
        target: FindFrameAction(animationRoot, "edit-frame-duration", 0),
    });
    input = animationRoot.querySelector('[data-role="timeline-frame-duration"]');
    input.value = "0";
    animationRoot.Dispatch("focusout", { target: input });
    input.value = "250";
    animationRoot.Dispatch("focusout", { target: input });

    assert.equal(activeDocument.GetFrameSequence("idle")[0].durationMs, 250);
    assert.equal(animationRoot.querySelector(".sprite-animation-duration-error"), null);
    assert.equal(FindAction(animationRoot, "save").disabled, false);
});

test("timeline playback advances, pauses, and stops at the first frame", async (context) => {
    const previousRequest = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame");
    const previousCancel = Object.getOwnPropertyDescriptor(globalThis, "cancelAnimationFrame");
    let nextFrameId = 0;
    const callbacks = new Map();
    Object.defineProperty(globalThis, "requestAnimationFrame", {
        configurable: true,
        value: (callback) => {
            nextFrameId += 1;
            callbacks.set(nextFrameId, callback);
            return nextFrameId;
        },
    });
    Object.defineProperty(globalThis, "cancelAnimationFrame", {
        configurable: true,
        value: (frameId) => callbacks.delete(frameId),
    });
    context.after(() => {
        for (const [name, descriptor] of [
            ["requestAnimationFrame", previousRequest],
            ["cancelAnimationFrame", previousCancel],
        ]) {
            if (descriptor) {
                Object.defineProperty(globalThis, name, descriptor);
            } else {
                Reflect.deleteProperty(globalThis, name);
            }
        }
    });

    const harness = await CreateEditorHarness(context);
    const { animationRoot } = harness;
    const previewToggle = FindAction(animationRoot, "preview-toggle");
    const previewStop = FindAction(animationRoot, "preview-stop");
    assert.equal(previewToggle.dataset.icon, "play");
    assert.equal(previewToggle.textContent, "");
    assert.equal(previewStop.dataset.icon, "stop");
    assert.equal(previewStop.textContent, "");
    const scrollLeft = FindAction(animationRoot, "timeline-scroll-left");
    const scrollRight = FindAction(animationRoot, "timeline-scroll-right");
    assert.equal(scrollLeft.getAttribute("aria-label"), "Scroll timeline left");
    assert.equal(scrollLeft.title, "Scroll timeline left");
    assert.equal(scrollRight.getAttribute("aria-label"), "Scroll timeline right");
    assert.equal(scrollRight.title, "Scroll timeline right");
    animationRoot.Dispatch("click", { target: previewToggle });
    const tick = (timestamp) => {
        const [frameId, callback] = callbacks.entries().next().value;
        callbacks.delete(frameId);
        callback(timestamp);
    };
    tick(0);
    tick(150);
    assert.equal(previewToggle.dataset.icon, "pause");
    assert.equal(previewToggle.textContent, "");

    assert.match(
        animationRoot.querySelector('[data-role="preview-status"]').textContent,
        /Playing · Frame 2 of 2/,
    );
    animationRoot.Dispatch("click", { target: previewToggle });
    assert.equal(previewToggle.dataset.icon, "play");
    assert.equal(previewToggle.textContent, "");
    assert.match(
        animationRoot.querySelector('[data-role="preview-status"]').textContent,
        /Paused · Frame 2 of 2/,
    );
    animationRoot.Dispatch("click", {
        target: FindAction(animationRoot, "preview-stop"),
    });
    assert.match(
        animationRoot.querySelector('[data-role="preview-status"]').textContent,
        /Frame 1 of 2/,
    );
});
