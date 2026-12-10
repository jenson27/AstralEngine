import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorSceneGridSettings } from "../../src/editor/state/editor-scene-grid-settings.js";
import { EditorSceneGridControls } from "../../src/editor/ui/editor-scene-grid-controls.js";

class FakeElement {
    constructor(dataset = {}) {
        this.dataset = dataset;
        this.attributes = new Map();
        this.children = [];
        this.listeners = new Map();
        this.disabled = false;
        this.value = "";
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
    const toggleButton = new FakeElement({ role: "scene-grid-toggle" });
    const snapButton = new FakeElement({ role: "scene-snap-toggle" });
    const sizeSelect = new FakeElement({ role: "scene-grid-size" });
    rootElement.append(toggleButton, snapButton, sizeSelect);
    const settings = new EditorSceneGridSettings();
    const playMode = CreateObservable(state);
    const controls = new EditorSceneGridControls({
        rootElement,
        settings,
        playMode,
    });

    return {
        controls,
        playMode,
        rootElement,
        settings,
        sizeSelect,
        snapButton,
        toggleButton,
    };
}

test("mount renders the scene grid settings and enables controls in Edit", () => {
    const harness = CreateHarness();

    harness.controls.Mount();

    assert.equal(harness.toggleButton.getAttribute("aria-pressed"), "true");
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.sizeSelect.value, "1");
    assert.equal(harness.toggleButton.disabled, false);
    assert.equal(harness.snapButton.disabled, false);
    assert.equal(harness.sizeSelect.disabled, false);
});

test("the Grid button toggles scene grid visibility", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.toggleButton.Dispatch("click");
    assert.equal(harness.settings.IsVisible, false);
    assert.equal(harness.toggleButton.getAttribute("aria-pressed"), "false");

    harness.toggleButton.Dispatch("click");
    assert.equal(harness.settings.IsVisible, true);
    assert.equal(harness.toggleButton.getAttribute("aria-pressed"), "true");
});

test("the Snap button toggles grid snapping", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.snapButton.Dispatch("click");
    assert.equal(harness.settings.IsSnapEnabled, true);
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");

    harness.snapButton.Dispatch("click");
    assert.equal(harness.settings.IsSnapEnabled, false);
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "false");
});

test("the grid size select updates the cell size", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.sizeSelect.value = "0.25";

    harness.sizeSelect.Dispatch("change");

    assert.equal(harness.settings.CellSize, 0.25);
});

test("settings changes update the grid size select", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.settings.SetCellSize(5);

    assert.equal(harness.sizeSelect.value, "5");
});

test("settings changes update the Snap button", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    harness.settings.SetSnapEnabled(true);

    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");
});

test("all controls disable outside Edit and enable again in Edit", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.settings.SetVisible(false);
    harness.settings.SetCellSize(5);
    harness.settings.SetSnapEnabled(true);

    for (const state of [
        PlayModeState.Starting,
        PlayModeState.Playing,
        PlayModeState.Paused,
    ]) {
        harness.playMode.SetState(state);
        assert.equal(harness.toggleButton.disabled, true);
        assert.equal(harness.snapButton.disabled, true);
        assert.equal(harness.sizeSelect.disabled, true);
        assert.equal(harness.toggleButton.getAttribute("aria-pressed"), "false");
        assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");
        assert.equal(harness.sizeSelect.value, "5");
    }

    harness.playMode.SetState(PlayModeState.Edit);
    assert.equal(harness.toggleButton.disabled, false);
    assert.equal(harness.snapButton.disabled, false);
    assert.equal(harness.sizeSelect.disabled, false);
    assert.equal(harness.toggleButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "true");
    assert.equal(harness.sizeSelect.value, "5");
});

test("controls stay enabled when no scene is open", () => {
    const harness = CreateHarness();

    harness.controls.Mount();

    assert.equal(harness.toggleButton.disabled, false);
    assert.equal(harness.sizeSelect.disabled, false);
});

test("Dispose removes control listeners and settings subscriptions", () => {
    const harness = CreateHarness();
    harness.controls.Mount();
    harness.controls.Dispose();
    harness.controls.Dispose();

    harness.sizeSelect.value = "0.25";
    harness.toggleButton.Dispatch("click");
    harness.snapButton.Dispatch("click");
    harness.sizeSelect.Dispatch("change");
    assert.equal(harness.settings.IsVisible, true);
    assert.equal(harness.settings.CellSize, 1);
    assert.equal(harness.settings.IsSnapEnabled, false);

    harness.settings.SetVisible(false);
    harness.settings.SetCellSize(5);
    harness.playMode.SetState(PlayModeState.Playing);
    assert.equal(harness.toggleButton.getAttribute("aria-pressed"), "true");
    assert.equal(harness.snapButton.getAttribute("aria-pressed"), "false");
    assert.equal(harness.sizeSelect.value, "0.25");
    assert.equal(harness.toggleButton.disabled, false);
    assert.equal(harness.sizeSelect.disabled, false);
});

test("controls can be mounted only once", () => {
    const harness = CreateHarness();
    harness.controls.Mount();

    assert.throws(() => harness.controls.Mount(), Error);

    harness.controls.Dispose();
    assert.throws(() => harness.controls.Mount(), Error);
});

test("constructor rejects missing controls and invalid dependencies", () => {
    const harness = CreateHarness();
    const valid = {
        rootElement: harness.rootElement,
        settings: harness.settings,
        playMode: harness.playMode,
    };

    assert.throws(
        () => new EditorSceneGridControls({ ...valid, rootElement: null }),
        TypeError,
    );
    const rootWithoutSnap = new FakeElement();
    rootWithoutSnap.append(
        new FakeElement({ role: "scene-grid-toggle" }),
        new FakeElement({ role: "scene-grid-size" }),
    );
    assert.throws(
        () => new EditorSceneGridControls({
            ...valid,
            rootElement: rootWithoutSnap,
        }),
        /Scene grid controls require all controls\./,
    );
    assert.throws(
        () => new EditorSceneGridControls({ ...valid, settings: {} }),
        TypeError,
    );
    assert.throws(
        () => new EditorSceneGridControls({
            ...valid,
            settings: {
                IsVisible: true,
                IsSnapEnabled: false,
                CellSize: 1,
                Subscribe() {},
                SetVisible() {},
                SetCellSize() {},
            },
        }),
        TypeError,
    );
    assert.throws(
        () => new EditorSceneGridControls({
            ...valid,
            settings: {
                IsVisible: true,
                CellSize: 1,
                Subscribe() {},
                SetVisible() {},
                SetSnapEnabled() {},
                SetCellSize() {},
            },
        }),
        TypeError,
    );
    assert.throws(
        () => new EditorSceneGridControls({ ...valid, playMode: {} }),
        TypeError,
    );
});
