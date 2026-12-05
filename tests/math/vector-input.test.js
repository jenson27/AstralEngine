import assert from "node:assert/strict";
import test from "node:test";

import {
    ReadVector3,
    ReadVector4,
} from "../../src/math/vector-input.js";

test("ReadVector3 returns a copy of three finite values", () => {
    const value = [1, 2, 3];

    const result = ReadVector3(value, "Position");

    assert.deepEqual(result, [1, 2, 3]);
    assert.notStrictEqual(result, value);
});

test("ReadVector3 rejects invalid dimensions and non-finite values", () => {
    assert.throws(
        () => ReadVector3([1, 2], "Position"),
        /Position must contain three finite numbers/,
    );
    assert.throws(
        () => ReadVector3([1, Number.NaN, 3], "Position"),
        /Position must contain three finite numbers/,
    );
    assert.throws(
        () => ReadVector3(new Float32Array([1, 2, 3]), "Position"),
        /Position must contain three finite numbers/,
    );
});

test("ReadVector3 can require non-negative values", () => {
    assert.deepEqual(
        ReadVector3([0, 1, 2], "Color", { nonNegative: true }),
        [0, 1, 2],
    );
    assert.throws(
        () => ReadVector3([0, -1, 2], "Color", { nonNegative: true }),
        /Color must contain three finite numbers/,
    );
});

test("ReadVector4 returns a copy of four finite values", () => {
    const value = [0.25, 0.5, 0.75, 1];

    const result = ReadVector4(value, "Tint");

    assert.deepEqual(result, [0.25, 0.5, 0.75, 1]);
    assert.notStrictEqual(result, value);
    assert.throws(
        () => ReadVector4([0, 0, 0, Number.POSITIVE_INFINITY], "Tint"),
        /Tint must contain four finite numbers/,
    );
});
