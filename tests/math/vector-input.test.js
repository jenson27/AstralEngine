import assert from "node:assert/strict";
import test from "node:test";

import {
    GetVector3Values,
    ReadColor3,
    ReadVector2,
    ReadVector2Array,
    ReadVector3,
    ReadVector3Array,
    ReadVector4,
} from "../../src/math/vector-input.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";

test("ReadVector2 and ReadVector2Array copy arrays and Vector2 values", () => {
    const source = [4, 7];
    const arrayResult = ReadVector2Array(source, "Position");
    assert.deepEqual(arrayResult, [4, 7]);
    assert.notStrictEqual(arrayResult, source);
    assert.deepEqual(ReadVector2(source, "Position"), new Vector2(4, 7));

    const vector = new Vector2(-2, 5);
    const vectorResult = ReadVector2(vector, "Velocity");
    assert.deepEqual(vectorResult, vector);
    assert.notStrictEqual(vectorResult, vector);
    assert.deepEqual(ReadVector2Array(vector, "Velocity"), [-2, 5]);
});

test("ReadVector2 and ReadVector2Array reject non-finite or wrong-size values", () => {
    for (const value of [[1], [1, 2, 3], [1, Number.NaN], [1, Number.POSITIVE_INFINITY]]) {
        assert.throws(
            () => ReadVector2(value, "Position"),
            { name: "TypeError", message: "Position must contain two finite numbers." },
        );
        assert.throws(
            () => ReadVector2Array(value, "Position"),
            { name: "TypeError", message: "Position must contain two finite numbers." },
        );
    }
    assert.throws(
        () => ReadVector2(new Float32Array([1, 2]), "Position"),
        { name: "TypeError", message: "Position must contain two finite numbers." },
    );
});

test("ReadVector3Array returns a plain array copy", () => {
    const value = [1, 2, 3];
    const result = ReadVector3Array(value, "Position");

    assert.equal(Array.isArray(result), true);
    assert.deepEqual(result, [1, 2, 3]);
    assert.notStrictEqual(result, value);
});

test("ReadVector3Array accepts a Vector3", () => {
    assert.deepEqual(
        ReadVector3Array(new Vector3(4, 5, 6), "Position"),
        [4, 5, 6],
    );
});

test("ReadVector3Array rejects the same inputs as ReadVector3", () => {
    const invalidValues = [
        [1, 2],
        [1, Number.NaN, 3],
        new Float32Array([1, 2, 3]),
        new Vector3(1, Number.NaN, 3),
    ];

    for (const value of invalidValues) {
        let vectorError;
        assert.throws(
            () => ReadVector3(value, "Position"),
            (error) => {
                vectorError = error;
                return true;
            },
        );
        assert.throws(
            () => ReadVector3Array(value, "Position"),
            (error) => {
                assert.equal(error.name, vectorError.name);
                assert.equal(error.message, vectorError.message);
                return true;
            },
        );
    }
});

test("ReadVector3Array applies the non-negative option", () => {
    assert.deepEqual(
        ReadVector3Array([0, 1, 2], "Scale", { nonNegative: true }),
        [0, 1, 2],
    );
    assert.throws(
        () => ReadVector3Array([0, -1, 2], "Scale", { nonNegative: true }),
        /Scale must contain three finite numbers/,
    );
});

test("GetVector3Values returns a new array for a Vector3", () => {
    const value = new Vector3(1, 2, 3);
    const result = GetVector3Values(value);

    assert.deepEqual(result, [1, 2, 3]);
    assert.notStrictEqual(result, value);
});

test("GetVector3Values returns an array unchanged", () => {
    const value = [1, 2, 3];

    assert.strictEqual(GetVector3Values(value), value);
});

test("GetVector3Values returns other values unchanged", () => {
    for (const value of [undefined, null, { x: 1 }]) {
        assert.strictEqual(GetVector3Values(value), value);
    }
});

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
