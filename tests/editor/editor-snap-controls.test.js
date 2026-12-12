import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorTransformSnapSettings } from "../../src/editor/state/editor-transform-snap-settings.js";
import { EditorSnapControls } from "../../src/editor/ui/editor-snap-controls.js";

class FakeElement {
    constructor(dataset = {}) {
        this.dataset = dataset;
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

    Dispatch(name) {
        for (const listener of this.listeners.get(name) ?? []) {
            listener({ target: this, currentTarget: this });
        }
    }
}

function CreateObservable(state = PlayModeState.Edit) {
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
                listener(this, { state: nextState });
            }
        },
    };
}

function CreateHarness(state = PlayModeState.Edit) {
    const rootElement = new FakeElement();
    const snapButton = new FakeElement({ role: "scene-snap-toggle" });
    const rotationStepSelect = new FakeElement({
        role: "scene-rotation-step",
    });
    const scaleStepSelect = new FakeElement({
        role: "scene-scale-step",
    });
    rootElement.append(snapButton, rotationStepSelect, scaleStepSelect);
    const snapSettings = new EditorTransformSnapSettings();
    const playMode = CreateObservable(state);
    const controls = new EditorSnapControls({
        rootElement,
        snapSettings,
        playMode,
    });

    return {
        controls,
        playMode,
        rootElement,
        snapSettings,
        snapButton,
        rotationStepSelect,
        scaleStepSelect,
    };
}

test("mount renders snap state and enables the button in Edit", () => {
    const harness = CreateHarness();

    harness.controls.Mount();

    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.snapButton.disabled, false);
    assert.equal(harness.rotationStepSelect.value, "15");
    assert.equal(harness.scaleStepSelect.value, "0.1");
});

test("the Snap button toggles transform snapping", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.snapButton.Dispatch("click");
    assert.equal(harness.snapSettings.IsEnabled, true);
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");

    harness.snapButton.Dispatch("click");
    assert.equal(harness.snapSettings.IsEnabled, false);
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "false");
});

test("settings changes update the Snap button", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.snapSettings.SetEnabled(true);

    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");
});

test("changing the rotation step updates snap settings", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.rotationStepSelect.value = "45";
    harness.rotationStepSelect.Dispatch("change");

    assert.equal(harness.snapSettings.RotationStepDegrees, 45);
});

test("settings changes update the rotation step dropdown", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.snapSettings.SetRotationStepDegrees(30);

    assert.equal(harness.rotationStepSelect.value, "30");
});

test("changing the scale step updates snap settings", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.scaleStepSelect.value = "0.25";
    harness.scaleStepSelect.Dispatch("change");

    assert.equal(harness.snapSettings.ScaleStep, 0.25);
});

test("settings changes update the scale step dropdown", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.snapSettings.SetScaleStep(0.5);

    assert.equal(harness.scaleStepSelect.value, "0.5");
});

test("the Snap button disables outside Edit and enables again in Edit", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.snapSettings.SetEnabled(true);

    for (const state of [
        PlayModeState.Starting,
        PlayModeState.Playing,
        PlayModeState.Paused,
    ]) {
        harness.playMode.SetState(state);
        assert.equal(harness.snapButton.disabled, true);
        assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");
    }

    harness.playMode.SetState(PlayModeState.Edit);
    assert.equal(harness.snapButton.disabled, false);
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");
});

test("the rotation step dropdown disables outside Edit and keeps its value", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.snapSettings.SetRotationStepDegrees(45);

    for (const state of [
        PlayModeState.Starting,
        PlayModeState.Playing,
        PlayModeState.Paused,
    ]) {
        harness.playMode.SetState(state);
        assert.equal(harness.rotationStepSelect.disabled, true);
        assert.equal(harness.rotationStepSelect.value, "45");
    }

    harness.playMode.SetState(PlayModeState.Edit);
    assert.equal(harness.rotationStepSelect.disabled, false);
    assert.equal(harness.rotationStepSelect.value, "45");
});

test("the scale step dropdown disables outside Edit and keeps its value", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.snapSettings.SetScaleStep(0.25);

    for (const state of [
        PlayModeState.Starting,
        PlayModeState.Playing,
        PlayModeState.Paused,
    ]) {
        harness.playMode.SetState(state);
        assert.equal(harness.scaleStepSelect.disabled, true);
        assert.equal(harness.scaleStepSelect.value, "0.25");
    }

    harness.playMode.SetState(PlayModeState.Edit);
    assert.equal(harness.scaleStepSelect.disabled, false);
    assert.equal(harness.scaleStepSelect.value, "0.25");
});

test("Dispose removes the button listener and is safe twice", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.controls.Dispose();
    harness.controls.Dispose();

    harness.snapButton.Dispatch("click");
    assert.equal(harness.snapSettings.IsEnabled, false);
    harness.snapSettings.SetEnabled(true);
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "false");
});

test("Dispose removes the rotation step change listener", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.rotationStepSelect.value = "45";
    harness.rotationStepSelect.Dispatch("change");
    assert.equal(harness.snapSettings.RotationStepDegrees, 45);

    harness.controls.Dispose();
    harness.snapSettings.SetRotationStepDegrees(15);
    harness.rotationStepSelect.value = "30";
    harness.rotationStepSelect.Dispatch("change");

    assert.equal(harness.snapSettings.RotationStepDegrees, 15);
});

test("Dispose removes the scale step change listener", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.controls.Dispose();

    harness.scaleStepSelect.value = "0.25";
    harness.scaleStepSelect.Dispatch("change");

    assert.equal(harness.snapSettings.ScaleStep, 0.1);
});

test("controls can be mounted only once", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    assert.throws(() => harness.controls.Mount(), Error);

    harness.controls.Dispose();
    assert.throws(() => harness.controls.Mount(), Error);
});

test("constructor rejects a missing button and invalid dependencies", () => {
    const harness = CreateHarness();
    const valid = {
        rootElement: harness.rootElement,
        snapSettings: harness.snapSettings,
        playMode: harness.playMode,
    };

    assert.throws(
        () => new EditorSnapControls({ ...valid, rootElement: null }),
        TypeError,
    );
    assert.throws(
        () => new EditorSnapControls({
            ...valid,
            rootElement: new FakeElement(),
        }),
        /Snap controls require all controls\./,
    );
    const rootWithoutRotationStep = new FakeElement();
    rootWithoutRotationStep.append(
        new FakeElement({ role: "scene-snap-toggle" }),
    );
    assert.throws(
        () =>
            new EditorSnapControls({
                ...valid,
                rootElement: rootWithoutRotationStep,
            }),
        /Snap controls require all controls\./,
    );
    const rootWithoutScaleStep = new FakeElement();
    rootWithoutScaleStep.append(
        new FakeElement({ role: "scene-snap-toggle" }),
        new FakeElement({ role: "scene-rotation-step" }),
    );
    assert.throws(
        () =>
            new EditorSnapControls({
                ...valid,
                rootElement: rootWithoutScaleStep,
            }),
        /Snap controls require all controls\./,
    );
    assert.throws(
        () => new EditorSnapControls({ ...valid, snapSettings: {} }),
        TypeError,
    );
    assert.throws(
        () => new EditorSnapControls({ ...valid, playMode: {} }),
        TypeError,
    );
});
