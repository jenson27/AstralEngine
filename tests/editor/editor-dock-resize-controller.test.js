import assert from "node:assert/strict";
import test from "node:test";
import { EditorDockResizeController } from "../../src/editor/ui/editor-dock-resize-controller.js";

class FakeResizeTarget {
    constructor(rect = {}) {
        this.dataset = {};
        this.listeners = new Map();
        this.attributes = new Map();
        this.styleValues = new Map();
        this.rect = { width: 1200, height: 800, ...rect };
        this.style = {
            setProperty: (name, value) => this.styleValues.set(name, value),
        };
    }

    addEventListener(name, handler) {
        const handlers = this.listeners.get(name) ?? new Set();
        handlers.add(handler);
        this.listeners.set(name, handlers);
    }

    removeEventListener(name, handler) {
        this.listeners.get(name)?.delete(handler);
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getBoundingClientRect() {
        return this.rect;
    }

    setPointerCapture() {}

    Dispatch(name, event = {}) {
        for (const handler of this.listeners.get(name) ?? []) {
            handler({
                currentTarget: this,
                preventDefault() {},
                ...event,
            });
        }
    }
}

function CreateController(testContext, options = {}) {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    const fakeWindow = {
        listeners: new Map(),
        matchMedia: () => ({ matches: false }),
        addEventListener(name, handler) {
            this.listeners.set(name, handler);
        },
        removeEventListener(name) {
            this.listeners.delete(name);
        },
        Dispatch(name) {
            this.listeners.get(name)?.();
        },
    };
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: fakeWindow,
    });
    testContext.after(() => {
        if (previousWindow) {
            Object.defineProperty(globalThis, "window", previousWindow);
        } else {
            Reflect.deleteProperty(globalThis, "window");
        }
    });

    const root = new FakeResizeTarget({ height: 1000 });
    const workspace = new FakeResizeTarget();
    const leftDock = new FakeResizeTarget({ width: 272 });
    const rightDock = new FakeResizeTarget({ width: 320 });
    const bottomDock = new FakeResizeTarget({ height: 320 });
    const toolbar = new FakeResizeTarget({ height: 44 });
    const leftSplitter = new FakeResizeTarget();
    const rightSplitter = new FakeResizeTarget();
    const bottomSplitter = new FakeResizeTarget();
    leftSplitter.dataset.editorSplitter = "left";
    rightSplitter.dataset.editorSplitter = "right";
    bottomSplitter.dataset.editorSplitter = "bottom";
    root.querySelector = (selector) =>
        selector === ".editor-bottom-dock"
            ? bottomDock
            : selector === ".editor-toolbar"
              ? toolbar
              : null;
    const controller = new EditorDockResizeController({
        rootElement: root,
        workspaceElement: workspace,
        docks: new Map([
            ["left", leftDock],
            ["right", rightDock],
            ["bottom", bottomDock],
        ]),
        splitters: new Map([
            ["left", leftSplitter],
            ["right", rightSplitter],
            ["bottom", bottomSplitter],
        ]),
        ...options,
    });
    controller.Mount();

    return { controller, fakeWindow, leftSplitter, root, workspace };
}

test("resize controller clamps initial dock sizes", (context) => {
    const { root, workspace } = CreateController(context, {
        initialSizes: { left: 1000, right: 100, bottom: 1000 },
    });

    assert.equal(workspace.styleValues.get("--editor-left-dock-width"), "480px");
    assert.equal(root.styleValues.get("--editor-right-dock-width"), "224px");
    assert.equal(root.styleValues.get("--editor-bottom-dock-height"), "600px");
});

test("resize controller reports sizes after pointer resize ends", (context) => {
    const resizeEnds = [];
    const { leftSplitter } = CreateController(context, {
        onResizeEnd: (sizes) => resizeEnds.push(sizes),
    });

    leftSplitter.Dispatch("pointerdown", {
        button: 0,
        pointerId: 7,
        clientX: 100,
    });
    leftSplitter.Dispatch("pointermove", { pointerId: 7, clientX: 124 });
    leftSplitter.Dispatch("pointerup", { pointerId: 7 });

    assert.deepEqual(resizeEnds, [
        { left: 296, right: 320, bottom: 320 },
    ]);
});

test("resize controller reports keyboard changes but not window clamps", (context) => {
    const resizeEnds = [];
    const { controller, fakeWindow, leftSplitter } = CreateController(context, {
        onResizeEnd: (sizes) => resizeEnds.push(sizes),
    });

    leftSplitter.Dispatch("keydown", { key: "ArrowRight" });
    assert.deepEqual(resizeEnds, [
        { left: 288, right: 320, bottom: 320 },
    ]);

    fakeWindow.Dispatch("resize");
    assert.equal(resizeEnds.length, 1);
    controller.Dispose();
});
