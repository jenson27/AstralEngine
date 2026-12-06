import assert from "node:assert/strict";
import test from "node:test";
import { Vector2 } from "../../src/math/vector2.js";

test("adds vectors and supports a reusable output array", () => {
    const left = [2, -1];
    const result = Vector2.Add(left, [3, 4]);

    assert.deepEqual(result, [5, 3]);
    assert.notEqual(result, left);

    assert.equal(Vector2.Add(left, [3, 4], left), left);
    assert.deepEqual(left, [5, 3]);
});

test("linearly interpolates vectors into a reusable output array", () => {
    const out = [0, 0];

    assert.equal(Vector2.Lerp([1, 2], [5, 10], 0.25, out), out);
    assert.deepEqual(out, [2, 4]);
});

test("supports scalar operations, lengths, and normalization", () => {
    assert.deepEqual(Vector2.Subtract([5, 1], [2, 3]), [3, -2]);
    assert.deepEqual(Vector2.Scale([2, -3], 0.5), [1, -1.5]);
    assert.equal(Vector2.Dot([1, 2], [3, 4]), 11);
    assert.equal(Vector2.Cross([1, 2], [3, 4]), -2);
    assert.equal(Vector2.LengthSquared([3, 4]), 25);
    assert.equal(Vector2.Length([3, 4]), 5);
    assert.deepEqual(Vector2.Normalize([3, 4]), [0.6, 0.8]);
    assert.deepEqual(Vector2.Normalize([0, 0]), [1, 0]);
    assert.deepEqual(Vector2.Normalize([0, 0], [0, 1]), [0, 1]);

    const out = [0, 0];
    assert.equal(Vector2.Normalize([3, 4], [1, 0], out), out);
    assert.deepEqual(out, [0.6, 0.8]);
});
