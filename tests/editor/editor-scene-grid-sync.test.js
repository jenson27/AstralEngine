import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorSceneGridSettings } from "../../src/editor/state/editor-scene-grid-settings.js";
import { EditorSceneGridSync } from "../../src/editor/scene/editor-scene-grid-sync.js";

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
                listener(this, { state });
            }
        },
    };
}

function CreateHarness({ state = PlayModeState.Edit } = {}) {
    const settings = new EditorSceneGridSettings();
    const playMode = CreatePlayMode(state);
    const calls = [];
    const errors = [];
    const sync = new EditorSceneGridSync({
        settings,
        playMode,
        setGridVisible: (visible) => calls.push(["visible", visible]),
        setGridCellSize: (cellSize) => calls.push(["cellSize", cellSize]),
        logger: { Error: (...args) => errors.push(args) },
    });

    return { calls, errors, playMode, settings, sync };
}

test("scene grid sync applies the visible setting in Edit mode on mount", () => {
    const harness = CreateHarness();

    harness.sync.Mount();

    assert.deepEqual(harness.calls, [
        ["visible", true],
        ["cellSize", 1],
    ]);
});

test("scene grid sync hides the grid outside Edit and restores it in Edit", () => {
    const harness = CreateHarness();
    harness.sync.Mount();

    for (const state of [
        PlayModeState.Starting,
        PlayModeState.Playing,
        PlayModeState.Paused,
    ]) {
        harness.playMode.SetState(state);
        assert.equal(harness.calls.at(-2)[0], "visible");
        assert.equal(harness.calls.at(-2)[1], false);
        assert.equal(harness.settings.IsVisible, true);
    }

    harness.playMode.SetState(PlayModeState.Edit);
    assert.deepEqual(harness.calls.slice(-2), [
        ["visible", true],
        ["cellSize", 1],
    ]);
});

test("scene grid sync preserves a hidden preference across play mode", () => {
    const harness = CreateHarness();
    harness.sync.Mount();
    harness.settings.SetVisible(false);
    harness.playMode.SetState(PlayModeState.Starting);
    harness.playMode.SetState(PlayModeState.Playing);
    harness.playMode.SetState(PlayModeState.Edit);

    assert.equal(harness.settings.IsVisible, false);
    assert.deepEqual(harness.calls.slice(-2), [
        ["visible", false],
        ["cellSize", 1],
    ]);
});

test("scene grid sync forwards cell size changes", () => {
    const harness = CreateHarness();
    harness.sync.Mount();

    harness.settings.SetCellSize(0.25);

    assert.deepEqual(harness.calls.slice(-2), [
        ["visible", true],
        ["cellSize", 0.25],
    ]);
});

test("scene grid sync logs callback errors without throwing", () => {
    const settings = new EditorSceneGridSettings();
    const playMode = CreatePlayMode();
    const error = new Error("Renderer unavailable.");
    const errors = [];
    const sync = new EditorSceneGridSync({
        settings,
        playMode,
        setGridVisible: () => {
            throw error;
        },
        setGridCellSize() {},
        logger: { Error: (...args) => errors.push(args) },
    });

    assert.doesNotThrow(() => sync.Mount());
    assert.deepEqual(errors, [["Scene grid update failed.", error]]);
});

test("scene grid sync unsubscribes from settings and play mode on disposal", () => {
    const harness = CreateHarness();
    harness.sync.Mount();
    harness.sync.Dispose();
    harness.sync.Dispose();
    harness.calls.length = 0;

    harness.settings.SetVisible(false);
    harness.playMode.SetState(PlayModeState.Playing);

    assert.deepEqual(harness.calls, []);
});

test("scene grid sync can be mounted only once, including after disposal", () => {
    const harness = CreateHarness();
    harness.sync.Mount();

    assert.throws(() => harness.sync.Mount(), Error);

    harness.sync.Dispose();
    assert.throws(() => harness.sync.Mount(), Error);
});

test("scene grid sync rejects invalid dependencies", () => {
    const settings = new EditorSceneGridSettings();
    const playMode = CreatePlayMode();
    const setGridVisible = () => {};
    const setGridCellSize = () => {};
    const logger = { Error() {} };
    const dependencies = {
        settings,
        playMode,
        setGridVisible,
        setGridCellSize,
        logger,
    };

    for (const invalid of [
        {},
        { ...dependencies, settings: { IsVisible: true, CellSize: 1 } },
        { ...dependencies, playMode: { Subscribe() {} } },
        { ...dependencies, setGridVisible: null },
        { ...dependencies, setGridCellSize: null },
        { ...dependencies, logger: {} },
    ]) {
        assert.throws(() => new EditorSceneGridSync(invalid), TypeError);
    }

    assert.doesNotThrow(() => new EditorSceneGridSync({
        ...dependencies,
        playMode: { State: "unknown", Subscribe() {} },
    }));
});
