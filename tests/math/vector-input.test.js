import assert from "node:assert/strict";
import test from "node:test";

import {
    ReadColor3,
    ReadVector3,
    ReadVector4,
} from "../../src/math/vector-input.js";
import { Vector3 } from "../../src/math/vector3.js";

test("ReadVector3 returns a new Vector3 from an array or a Vector3", () => {
    const fromArray = ReadVector3([1, 2, 3], "Position");
    assert.deepEqual(fromArray, new Vector3(1, 2, 3));

    const source = new Vector3(4, 5, 6);
    const fromVector = ReadVector3(source, "Position");
    assert.deepEqual(fromVector, new Vector3(4, 5, 6));
    assert.notStrictEqual(fromVector, source);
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
    assert.throws(
        () => ReadVector3(new Vector3(1, Number.NaN, 3), "Position"),
        /Position must contain three finite numbers/,
    );
});

test("ReadVector3 can require non-negative values", () => {
    assert.deepEqual(
        ReadVector3([0, 1, 2], "Scale", { nonNegative: true }),
        new Vector3(0, 1, 2),
    );
    assert.throws(
        () => ReadVector3([0, -1, 2], "Scale", { nonNegative: true }),
        /Scale must contain three finite numbers/,
    );
});

test("ReadColor3 returns a copy of three finite values as an array", () => {
    const value = [0, 1, 2];

    const result = ReadColor3(value, "Color", { nonNegative: true });

    assert.deepEqual(result, [0, 1, 2]);
    assert.notStrictEqual(result, value);
    assert.throws(
        () => ReadColor3([0, -1, 2], "Color", { nonNegative: true }),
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
