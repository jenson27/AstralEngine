import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "../../src/math/vector3.js";

test("adds vectors and supports a reusable output array", () => {
    const left = [2, -1, 5];
    const result = Vector3.Add(left, [3, 4, -2]);

    assert.deepEqual(result, [5, 3, 3]);
    assert.notEqual(result, left);

    assert.equal(Vector3.Add(left, [3, 4, -2], left), left);
    assert.deepEqual(left, [5, 3, 3]);
});

test("linearly interpolates vectors and supports extrapolation", () => {
    assert.deepEqual(Vector3.Lerp([1, 2, 3], [5, 10, 7], 0.5), [3, 6, 5]);
    assert.deepEqual(Vector3.Lerp([1, 2, 3], [5, 10, 7], 1.5), [7, 14, 9]);
});

test("supports vector operations, lengths, and normalization", () => {
    assert.deepEqual(Vector3.Subtract([5, 1, 3], [2, 3, -1]), [3, -2, 4]);
    assert.deepEqual(Vector3.Scale([2, -3, 4], 0.5), [1, -1.5, 2]);
    assert.equal(Vector3.Dot([1, 2, 3], [4, -2, 1]), 3);
    assert.deepEqual(Vector3.Cross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
    assert.equal(Vector3.LengthSquared([2, 3, 6]), 49);
    assert.equal(Vector3.Length([2, 3, 6]), 7);
    assert.deepEqual(Vector3.Normalize([0, 3, 4]), [0, 0.6, 0.8]);
    assert.deepEqual(Vector3.Normalize([0, 0, 0]), [1, 0, 0]);
    assert.deepEqual(Vector3.Normalize([0, 0, 0], [0, 1, 0]), [0, 1, 0]);

    const out = new Float32Array(3);
    assert.equal(Vector3.Normalize([0, 3, 4], undefined, out), out);
    assert.ok(Math.abs(out[1] - 0.6) < 1e-6);
    assert.ok(Math.abs(out[2] - 0.8) < 1e-6);
});
