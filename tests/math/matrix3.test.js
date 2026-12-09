import assert from "node:assert/strict";
import test from "node:test";
import { Matrix3 } from "../../src/math/matrix3.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";

test("uses column-major storage for matrix operations", () => {
    const matrix = Matrix3.FromArray([1, 2, 3, 0, 1, 4, 5, 6, 0]);

    assert.deepEqual(
        matrix.TransformVector(new Vector3(1, 2, 3)).ToArray(),
        [16, 22, 11],
    );
    const inverse = matrix.Invert();
    assert.deepEqual(inverse.elements, [-24, 18, 5, 20, -15, -4, -5, 4, 1]);
    assert.deepEqual(
        matrix.Multiply(inverse).elements,
        [1, 0, 0, 0, 1, 0, 0, 0, 1],
    );
    assert.deepEqual(
        Matrix3.FromArray([1, 2, 3, 2, 4, 6, 0, 0, 0]).Invert().elements,
        Matrix3.Zero().elements,
    );
    assert.deepEqual(Matrix3.Zero().elements, new Array(9).fill(0));

    const out = matrix.Clone();
    assert.equal(out.MultiplyInto(inverse, out), out);
    assert.deepEqual(out.elements, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
});

test("rotates an inertia tensor using column-major matrices", () => {
    const quarterTurn = new Quaternion(0, 0, Math.SQRT1_2, Math.SQRT1_2);
    const inertia = Matrix3.FromArray([1, 0, 0, 0, 2, 0, 0, 0, 3]);
    const rotated = inertia.RotateInertiaTensor(quarterTurn).elements;

    assert.ok(Math.abs(rotated[0] - 2) < 1e-6);
    assert.ok(Math.abs(rotated[4] - 1) < 1e-6);
    assert.ok(Math.abs(rotated[8] - 3) < 1e-6);
    assert.ok(Math.abs(rotated[1]) < 1e-6);
    assert.ok(Math.abs(rotated[3]) < 1e-6);

    assert.equal(inertia.RotateInertiaTensorInto(quarterTurn, inertia), inertia);
    assert.deepEqual(inertia.elements, rotated);
});
