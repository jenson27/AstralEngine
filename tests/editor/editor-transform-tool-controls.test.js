import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import {
    EditorTransformToolState,
    TransformTool,
} from "../../src/editor/state/editor-transform-tool-state.js";
import { EditorTransformToolControls } from "../../src/editor/ui/editor-transform-tool-controls.js";

class FakeElement {
    constructor(role = null) {
        this.dataset = role === null ? {} : { role };
        this.attributes = new Map();
        this.children = [];
        this.listeners = new Map();
        this.disabled = false;
    }

    append(...elements) {
        this.children.push(...elements);
    }

    querySelector(selector) {
        const role = selector.match(/^\[data-role="([^"]+)"\]$/)?.[1];
        return this.children.find((child) => child.dataset.role === role) ?? null;
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    addEventListener(name, listener) {
        const listeners = this.listeners.get(name) ?? new Set();
        listeners.add(listener);
        this.listeners.set(name, listeners);
    }

    removeEventListener(name, listener) {
        this.listeners.get(name)?.delete(listener);
    }

    Dispatch(name, event = {}) {
        const dispatchedEvent = {
            target: this,
            currentTarget: this,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            },
            ...event,
        };
        for (const listener of this.listeners.get(name) ?? []) {
            listener(dispatchedEvent);
        }
        return dispatchedEvent;
    }
}

function CreatePlayMode(state = PlayModeState.Edit) {
    const listeners = new Set();
    return {
        get State() {
            return state;
        },
        Subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        SetState(nextState) {
            state = nextState;
            for (const listener of [...listeners]) {
                listener(this);
            }
        },
    };
}

function CreateHarness({ state = PlayModeState.Edit } = {}) {
    const window = new FakeElement();
    const canvas = new FakeElement();
    const document = { defaultView: window, activeElement: canvas };
    canvas.ownerDocument = document;
    const rootElement = new FakeElement();
    const moveButton = new FakeElement("scene-tool-move");
    const rotateButton = new FakeElement("scene-tool-rotate");
    const scaleButton = new FakeElement("scene-tool-scale");
    rootElement.append(moveButton, rotateButton, scaleButton);
    const toolState = new EditorTransformToolState();
    const playMode = CreatePlayMode(state);
    let inputBusy = false;
    const controls = new EditorTransformToolControls({
        rootElement,
        toolState,
        playMode,
        canvas,
        isInputBusy: () => inputBusy,
    });

    return {
        controls,
        moveButton,
        playMode,
        rotateButton,
        scaleButton,
        rootElement,
        toolState,
        canvas,
        window,
        setCanvasFocused(isFocused) {
            document.activeElement = isFocused ? canvas : null;
        },
        setInputBusy(value) {
            inputBusy = value;
        },
    };
}

test("constructor requires a button for every transform tool", () => {
    const window = new FakeElement();
    const canvas = new FakeElement();
    canvas.ownerDocument = { defaultView: window, activeElement: canvas };
    const rootElement = new FakeElement();
    rootElement.append(new FakeElement("scene-tool-move"));

    assert.throws(
        () =>
            new EditorTransformToolControls({
                rootElement,
                toolState: new EditorTransformToolState(),
                playMode: CreatePlayMode(),
                canvas,
                isInputBusy: () => false,
            }),
        {
            name: "TypeError",
            message:
                "Editor transform tool controls require a button for every tool.",
        },
    );
});

test("mount renders the active tool and enables all buttons in Edit", () => {
    const harness = CreateHarness();

    harness.controls.Mount();

    assert.equal(harness.moveButton.getAttribute("aria-pressed"), "true");
    assert.equal(harness.rotateButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.scaleButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.moveButton.disabled, false);
    assert.equal(harness.rotateButton.disabled, false);
    assert.equal(harness.scaleButton.disabled, false);
});

test("button clicks change the active tool and pressed state", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.rotateButton.Dispatch("click");
    assert.equal(harness.toolState.ActiveTool, TransformTool.Rotate);
    assert.equal(harness.moveButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.rotateButton.getAttribute("aria-pressed"), "true");
    assert.equal(harness.scaleButton.getAttribute("aria-pressed"), "false");

    harness.scaleButton.Dispatch("click");
    assert.equal(harness.toolState.ActiveTool, TransformTool.Scale);
    assert.equal(harness.moveButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.rotateButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.scaleButton.getAttribute("aria-pressed"), "true");

    harness.moveButton.Dispatch("click");
    assert.equal(harness.toolState.ActiveTool, TransformTool.Move);
    assert.equal(harness.moveButton.getAttribute("aria-pressed"), "true");
    assert.equal(harness.rotateButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.scaleButton.getAttribute("aria-pressed"), "false");
});

test("W, E, and R select tools in focused Edit mode and prevent default", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.toolState.SetActiveTool(TransformTool.Rotate);

    const moveEvent = harness.window.Dispatch("keydown", { code: "KeyW" });
    assert.equal(harness.toolState.ActiveTool, TransformTool.Move);
    assert.equal(moveEvent.defaultPrevented, true);

    const rotateEvent = harness.window.Dispatch("keydown", { code: "KeyE" });
    assert.equal(harness.toolState.ActiveTool, TransformTool.Rotate);
    assert.equal(rotateEvent.defaultPrevented, true);

    const scaleEvent = harness.window.Dispatch("keydown", { code: "KeyR" });
    assert.equal(harness.toolState.ActiveTool, TransformTool.Scale);
    assert.equal(scaleEvent.defaultPrevented, true);
    assert.equal(harness.moveButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.rotateButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.scaleButton.getAttribute("aria-pressed"), "true");
    harness.controls.Dispose();
});

for (const [description, options] of [
    ["canvas focus is absent", { focused: false }],
    ["play mode is outside Edit", { state: PlayModeState.Playing }],
    ["the key event is repeated", { repeat: true }],
    ["Ctrl is held", { ctrlKey: true }],
    ["Meta is held", { metaKey: true }],
    ["Alt is held", { altKey: true }],
    ["input is busy", { inputBusy: true, keyCode: "KeyR" }],
]) {
    test(`W/E/R shortcuts are ignored when ${description}`, () => {
        const harness = CreateHarness({ state: options.state });
        harness.controls.Mount();
        if (options.focused === false) {
            harness.setCanvasFocused(false);
        }
        harness.setInputBusy(options.inputBusy ?? false);

        const event = harness.window.Dispatch("keydown", {
            code: options.keyCode ?? "KeyE",
            repeat: options.repeat ?? false,
            ctrlKey: options.ctrlKey ?? false,
            metaKey: options.metaKey ?? false,
            altKey: options.altKey ?? false,
        });

        assert.equal(event.defaultPrevented, false);
        assert.equal(harness.toolState.ActiveTool, TransformTool.Move);
        harness.controls.Dispose();
    });
}

test("Dispose removes the keydown listener", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.controls.Dispose();

    const event = harness.window.Dispatch("keydown", { code: "KeyE" });
    assert.equal(event.defaultPrevented, false);
    assert.equal(harness.toolState.ActiveTool, TransformTool.Move);
});

test("all tool buttons disable outside Edit and enable again in Edit", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.playMode.SetState(PlayModeState.Playing);
    assert.equal(harness.moveButton.disabled, true);
    assert.equal(harness.rotateButton.disabled, true);
    assert.equal(harness.scaleButton.disabled, true);

    harness.playMode.SetState(PlayModeState.Edit);
    assert.equal(harness.moveButton.disabled, false);
    assert.equal(harness.rotateButton.disabled, false);
    assert.equal(harness.scaleButton.disabled, false);
});

test("Dispose removes click handlers and is safe twice", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.controls.Dispose();
    harness.controls.Dispose();

    harness.rotateButton.Dispatch("click");
    assert.equal(harness.toolState.ActiveTool, TransformTool.Move);
});

test("tool controls can be mounted only once", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    assert.throws(() => harness.controls.Mount(), Error);
    harness.controls.Dispose();
    assert.throws(() => harness.controls.Mount(), Error);
});
