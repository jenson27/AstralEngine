import assert from "node:assert/strict";
import test from "node:test";
import { Vector2 } from "../../src/math/vector2.js";

test("adds vectors and supports a reusable output vector", () => {
    const left = new Vector2(2, -1);
    const result = left.Add(new Vector2(3, 4));

    assert.deepEqual(result.ToArray(), [5, 3]);
    assert.notEqual(result, left);

    assert.equal(left.AddInto(new Vector2(3, 4), left), left);
    assert.deepEqual(left.ToArray(), [5, 3]);
});

test("linearly interpolates vectors into a reusable output vector", () => {
    const out = new Vector2();

    assert.equal(new Vector2(1, 2).LerpInto(new Vector2(5, 10), 0.25, out), out);
    assert.deepEqual(out.ToArray(), [2, 4]);
});

test("supports scalar operations, lengths, and normalization", () => {
    assert.deepEqual(new Vector2(5, 1).Subtract(new Vector2(2, 3)).ToArray(), [3, -2]);
    assert.deepEqual(new Vector2(2, -3).Scale(0.5).ToArray(), [1, -1.5]);
    assert.equal(new Vector2(1, 2).Dot(new Vector2(3, 4)), 11);
    assert.equal(new Vector2(1, 2).Cross(new Vector2(3, 4)), -2);
    assert.equal(new Vector2(3, 4).LengthSquared(), 25);
    assert.equal(new Vector2(3, 4).Length(), 5);
    assert.deepEqual(new Vector2(3, 4).Normalize().ToArray(), [0.6, 0.8]);
    assert.deepEqual(new Vector2().Normalize().ToArray(), [1, 0]);
    assert.deepEqual(new Vector2().Normalize(new Vector2(0, 1)).ToArray(), [0, 1]);

    const out = new Vector2();
    assert.equal(new Vector2(3, 4).NormalizeInto(out, new Vector2(1, 0)), out);
    assert.deepEqual(out.ToArray(), [0.6, 0.8]);
});

test("normalizes a zero vector into a reusable output vector", () => {
    const out = new Vector2(2, 3);
    const result = new Vector2().NormalizeInto(out);

    assert.equal(result, out);
    assert.deepEqual(out.ToArray(), [1, 0]);
});

test("reads, writes, copies, and clones components", () => {
    const vector = Vector2.FromArray([9, 1, 2], 1);
    assert.deepEqual(vector.ToArray(), [1, 2]);
    assert.equal(vector.GetAxis(1), 2);
    assert.equal(vector.SetAxis(0, 7), vector);
    assert.equal(vector.x, 7);
    assert.throws(() => vector.GetAxis(2), RangeError);

    const clone = vector.Clone();
    assert.notEqual(clone, vector);
    assert.deepEqual(clone, vector);
    assert.deepEqual(new Vector2().CopyFrom(vector).ToArray(), [7, 2]);
});
