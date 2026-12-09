import assert from "node:assert/strict";
import test from "node:test";

import { Matrix2 } from "../../src/math/matrix2.js";
import { Matrix3 } from "../../src/math/matrix3.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";

const MATH_VALUES = [
    ["Vector2", () => new Vector2(1, 2)],
    ["Vector3", () => new Vector3(1, 2, 3)],
    ["Quaternion", () => new Quaternion()],
    ["Matrix2", () => new Matrix2()],
    ["Matrix3", () => new Matrix3()],
    ["Matrix4", () => new Matrix4()],
];

test("rejects array-style index reads, index writes, and length", () => {
    for (const [typeName, Create] of MATH_VALUES) {
        const value = Create();
        const message = new RegExp(`${typeName} is not an array`);

        assert.throws(() => value[0], message);
        assert.throws(() => value[1], message);
        assert.throws(() => value.length, message);
        assert.throws(() => {
            value[0] = 5;
        }, TypeError);
    }
});

test("rejects spreading and destructuring", () => {
    const vector = new Vector3(1, 2, 3);

    assert.throws(() => [...vector], TypeError);
    assert.throws(() => Math.hypot(...vector), TypeError);
    assert.throws(() => {
        const [x] = vector;
        return x;
    }, TypeError);
});

test("rejects a typed-array copy that would copy nothing", () => {
    const buffer = new Float32Array(48);

    assert.throws(() => buffer.set(new Vector3(1, 2, 3), 32), /not an array/);
    assert.throws(() => buffer.set(new Matrix4(), 0), /not an array/);
});

test("writes vectors and matrices into a GPU buffer", () => {
    const buffer = new Float32Array(48);
    const matrix = Matrix4.FromArray([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
    ]);

    assert.equal(matrix.WriteTo(buffer, 16), buffer);
    assert.equal(new Vector3(7, 8, 9).WriteTo(buffer, 40), buffer);
    assert.equal(new Quaternion(1, 2, 3, 4).WriteTo(buffer, 44), buffer);

    assert.deepEqual(Array.from(buffer.subarray(16, 32)), matrix.ToArray());
    assert.deepEqual(Array.from(buffer.subarray(40, 48)), [7, 8, 9, 0, 1, 2, 3, 4]);
});

test("writes arrays when serialized to JSON", () => {
    const text = JSON.stringify({
        position: new Vector3(1, 2, 3),
        rotation: new Quaternion(),
        offset: new Vector2(4, 5),
    });

    assert.equal(
        text,
        '{"position":[1,2,3],"rotation":[0,0,0,1],"offset":[4,5]}',
    );
});

test("frozen values reject writes", () => {
    const frozen = Object.freeze(new Vector3(1, 0, 0));

    assert.throws(() => frozen.Set(0, 1, 0), TypeError);
    assert.throws(() => frozen.SetAxis(0, 2), TypeError);
    assert.throws(() => new Vector3(0, 1, 0).NormalizeInto(frozen, frozen), TypeError);
    assert.deepEqual(frozen.ToArray(), [1, 0, 0]);
});
