import assert from "node:assert/strict";
import test from "node:test";

import { RemoveFloatNoise, SnapToStep } from "../../src/math/snap.js";

test("RemoveFloatNoise removes insignificant floating-point noise", () => {
    assert.equal(RemoveFloatNoise(0.1 + 0.2), 0.3);
});

test("SnapToStep removes floating-point noise", () => {
    assert.equal(SnapToStep(0.27, 0.1), 0.3);
});

test("SnapToStep rounds to the nearest fractional step", () => {
    assert.equal(SnapToStep(0.34, 0.25), 0.25);
    assert.equal(SnapToStep(0.38, 0.25), 0.5);
});

test("SnapToStep rounds negative and whole-step values", () => {
    assert.equal(SnapToStep(-1.26, 0.5), -1.5);
    assert.equal(SnapToStep(7.4, 1), 7);
});

test("SnapToStep returns positive zero near zero", () => {
    const result = SnapToStep(-0.04, 0.1);

    assert.equal(Object.is(result, 0), true);
});

test("SnapToStep rounds larger values", () => {
    assert.equal(SnapToStep(123.45, 10), 120);
});

test("SnapToStep rejects invalid steps", () => {
    for (const step of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(() => SnapToStep(0.27, step), RangeError);
    }
});

test("SnapToStep rejects non-finite values", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(() => SnapToStep(value, 0.1), RangeError);
    }
});
