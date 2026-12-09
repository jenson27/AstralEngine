import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "../../src/math/vector3.js";

test("adds vectors and supports a reusable output vector", () => {
    const left = new Vector3(2, -1, 5);
    const result = left.Add(new Vector3(3, 4, -2));

    assert.deepEqual(result.ToArray(), [5, 3, 3]);
    assert.notEqual(result, left);
    assert.deepEqual(left.ToArray(), [2, -1, 5]);

    assert.equal(left.AddInto(new Vector3(3, 4, -2), left), left);
    assert.deepEqual(left.ToArray(), [5, 3, 3]);
});

test("linearly interpolates vectors and supports extrapolation", () => {
    const start = new Vector3(1, 2, 3);
    const end = new Vector3(5, 10, 7);

    assert.deepEqual(start.Lerp(end, 0.5).ToArray(), [3, 6, 5]);
    assert.deepEqual(start.Lerp(end, 1.5).ToArray(), [7, 14, 9]);
});

test("supports vector operations, lengths, and normalization", () => {
    assert.deepEqual(
        new Vector3(5, 1, 3).Subtract(new Vector3(2, 3, -1)).ToArray(),
        [3, -2, 4],
    );
    assert.deepEqual(new Vector3(2, -3, 4).Scale(0.5).ToArray(), [1, -1.5, 2]);
    assert.equal(new Vector3(1, 2, 3).Dot(new Vector3(4, -2, 1)), 3);
    assert.deepEqual(
        new Vector3(1, 0, 0).Cross(new Vector3(0, 1, 0)).ToArray(),
        [0, 0, 1],
    );
    assert.equal(new Vector3(2, 3, 6).LengthSquared(), 49);
    assert.equal(new Vector3(2, 3, 6).Length(), 7);
    assert.deepEqual(new Vector3(0, 3, 4).Normalize().ToArray(), [0, 0.6, 0.8]);
    assert.deepEqual(new Vector3().Normalize().ToArray(), [1, 0, 0]);

    const fallback = new Vector3(0, 1, 0);
    const result = new Vector3().Normalize(fallback);
    assert.deepEqual(result.ToArray(), [0, 1, 0]);
    assert.notEqual(result, fallback);

    const out = new Vector3();
    assert.equal(new Vector3(0, 3, 4).NormalizeInto(fallback, out), out);
    assert.deepEqual(out.ToArray(), [0, 0.6, 0.8]);
});

test("reads, writes, copies, and clones components", () => {
    const vector = Vector3.FromArray([9, 1, 2, 3], 1);
    assert.deepEqual(vector.ToArray(), [1, 2, 3]);
    assert.equal(vector.GetAxis(2), 3);
    assert.equal(vector.SetAxis(0, 7), vector);
    assert.equal(vector.x, 7);
    assert.throws(() => vector.GetAxis(3), RangeError);
    assert.throws(() => vector.SetAxis(-1, 0), RangeError);

    const clone = vector.Clone();
    assert.notEqual(clone, vector);
    assert.deepEqual(clone, vector);

    const target = new Vector3();
    assert.equal(target.CopyFrom(vector), target);
    assert.deepEqual(target.ToArray(), [7, 2, 3]);
    assert.equal(target.Set(4, 5, 6), target);
    assert.deepEqual(target.ToArray(), [4, 5, 6]);
});
