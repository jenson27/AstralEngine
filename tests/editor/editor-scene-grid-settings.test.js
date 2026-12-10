import assert from "node:assert/strict";
import test from "node:test";
import { EditorSceneGridSettings } from "../../src/editor/state/editor-scene-grid-settings.js";

test("scene grid settings start visible with a one unit cell size", () => {
    const settings = new EditorSceneGridSettings();

    assert.equal(settings.IsVisible, true);
    assert.equal(settings.CellSize, 1);
    assert.equal(settings.IsSnapEnabled, false);
});

test("scene grid settings notify listeners when a value changes", () => {
    const settings = new EditorSceneGridSettings();
    const changes = [];
    settings.Subscribe((current) => changes.push(current));

    assert.equal(settings.SetVisible(false), true);
    assert.equal(settings.SetCellSize(0.5), true);
    assert.deepEqual(changes, [settings, settings]);
    assert.equal(settings.IsVisible, false);
    assert.equal(settings.CellSize, 0.5);
});

test("scene grid settings do not notify when a value stays the same", () => {
    const settings = new EditorSceneGridSettings();
    let calls = 0;
    settings.Subscribe(() => calls++);

    assert.equal(settings.SetVisible(true), false);
    assert.equal(settings.SetCellSize(1), false);
    assert.equal(calls, 0);
});

test("scene snap settings notify only when the value changes", () => {
    const settings = new EditorSceneGridSettings();
    let calls = 0;
    settings.Subscribe(() => calls++);

    assert.equal(settings.SetSnapEnabled(true), true);
    assert.equal(settings.IsSnapEnabled, true);
    assert.equal(settings.SetSnapEnabled(true), false);
    assert.equal(calls, 1);
});

test("scene snap settings reject non-boolean values", () => {
    const settings = new EditorSceneGridSettings();

    assert.throws(
        () => settings.SetSnapEnabled("true"),
        /Scene snap setting must be a boolean\./,
    );
});

test("scene grid settings reject invalid values", () => {
    const settings = new EditorSceneGridSettings();

    assert.throws(() => settings.SetVisible("true"), TypeError);
    for (const cellSize of [0, -1, NaN, Infinity, "1"]) {
        assert.throws(() => settings.SetCellSize(cellSize), RangeError);
    }
    assert.throws(() => settings.Subscribe(null), TypeError);
});

test("scene grid settings stop notifying after unsubscribe", () => {
    const settings = new EditorSceneGridSettings();
    let calls = 0;
    const unsubscribe = settings.Subscribe(() => calls++);

    unsubscribe();
    settings.SetVisible(false);

    assert.equal(calls, 0);
});
