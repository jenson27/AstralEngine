import assert from "node:assert/strict";
import test from "node:test";
import { Matrix3 } from "../../src/math/matrix3.js";

test("uses column-major storage for matrix operations", () => {
    const matrix = [1, 2, 3, 0, 1, 4, 5, 6, 0];

    assert.deepEqual(
        Matrix3.TransformVector(matrix, [1, 2, 3]),
        [16, 22, 11],
    );
    const inverse = Matrix3.Invert(matrix);
    assert.deepEqual(inverse, [-24, 18, 5, 20, -15, -4, -5, 4, 1]);
    assert.deepEqual(
        Matrix3.Multiply(matrix, inverse),
        [1, 0, 0, 0, 1, 0, 0, 0, 1],
    );
    assert.deepEqual(Matrix3.Invert([1, 2, 3, 2, 4, 6, 0, 0, 0]), new Array(9).fill(0));

    const out = [...matrix];
    assert.equal(Matrix3.Multiply(out, inverse, out), out);
    assert.deepEqual(out, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
});

test("rotates an inertia tensor using column-major matrices", () => {
    const quarterTurn = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
    const inertia = [1, 0, 0, 0, 2, 0, 0, 0, 3];
    const rotated = Matrix3.RotateInertiaTensor(inertia, quarterTurn);

    assert.ok(Math.abs(rotated[0] - 2) < 1e-6);
    assert.ok(Math.abs(rotated[4] - 1) < 1e-6);
    assert.ok(Math.abs(rotated[8] - 3) < 1e-6);
    assert.ok(Math.abs(rotated[1]) < 1e-6);
    assert.ok(Math.abs(rotated[3]) < 1e-6);
});
