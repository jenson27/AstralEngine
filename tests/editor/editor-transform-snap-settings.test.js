import assert from "node:assert/strict";
import test from "node:test";
import { EditorTransformSnapSettings } from "../../src/editor/state/editor-transform-snap-settings.js";

test("transform snap settings start disabled and notify only on changes", () => {
    const settings = new EditorTransformSnapSettings();
    const changes = [];
    settings.Subscribe((current) => changes.push(current));

    assert.equal(settings.IsEnabled, false);
    assert.equal(settings.SetEnabled(false), false);
    assert.equal(settings.SetEnabled(true), true);
    assert.equal(settings.IsEnabled, true);
    assert.equal(settings.SetEnabled(true), false);
    assert.deepEqual(changes, [settings]);
});

test("rotation snap step defaults to 15 and notifies on changes", () => {
    const settings = new EditorTransformSnapSettings();
    const changes = [];
    settings.Subscribe((current) => changes.push(current.RotationStepDegrees));

    assert.equal(settings.RotationStepDegrees, 15);
    assert.equal(settings.SetRotationStepDegrees(30), true);
    assert.equal(settings.RotationStepDegrees, 30);
    assert.equal(settings.SetRotationStepDegrees(30), false);
    assert.deepEqual(changes, [30]);
});

test("rotation snap step rejects non-positive and non-finite values", () => {
    const settings = new EditorTransformSnapSettings();

    for (const degrees of [0, -1, NaN, Infinity]) {
        assert.throws(
            () => settings.SetRotationStepDegrees(degrees),
            RangeError,
        );
    }
});

test("scale snap step defaults to 0.1 and notifies only when it changes", () => {
    const settings = new EditorTransformSnapSettings();
    const changes = [];
    settings.Subscribe((current) => changes.push(current.ScaleStep));

    assert.equal(settings.ScaleStep, 0.1);
    assert.equal(settings.SetScaleStep(0.25), true);
    assert.equal(settings.ScaleStep, 0.25);
    assert.equal(settings.SetScaleStep(0.25), false);
    assert.deepEqual(changes, [0.25]);
});

test("scale snap step rejects non-positive and non-finite values", () => {
    const settings = new EditorTransformSnapSettings();

    for (const step of [0, -1, NaN]) {
        assert.throws(
            () => settings.SetScaleStep(step),
            {
                name: "RangeError",
                message: "Scale snap step must be a positive finite number.",
            },
        );
    }
});

test("transform snap settings reject invalid values and listeners", () => {
    const settings = new EditorTransformSnapSettings();

    assert.throws(
        () => settings.SetEnabled("true"),
        /Scene snap setting must be a boolean\./,
    );
    assert.throws(() => settings.Subscribe(null), TypeError);
});

test("transform snap settings stop notifying after unsubscribe", () => {
    const settings = new EditorTransformSnapSettings();
    let calls = 0;
    const unsubscribe = settings.Subscribe(() => calls++);

    unsubscribe();
    settings.SetEnabled(true);

    assert.equal(calls, 0);
});
