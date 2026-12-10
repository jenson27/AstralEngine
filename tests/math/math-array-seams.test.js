import assert from "node:assert/strict";
import test from "node:test";

import { Matrix2 } from "../../src/math/matrix2.js";
import { Matrix3 } from "../../src/math/matrix3.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";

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

test("math vectors are not iterable", () => {
    assert.throws(() => [...new Vector3()], TypeError);
});
