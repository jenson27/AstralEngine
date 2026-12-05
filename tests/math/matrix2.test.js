import assert from "node:assert/strict";
import test from "node:test";
import { Matrix2 } from "../../src/math/matrix2.js";

test("uses column-major storage for matrix operations", () => {
    const matrix = [4, 2, 7, 6];

    assert.deepEqual(Matrix2.Identity(), [1, 0, 0, 1]);
    assert.deepEqual(Matrix2.TransformVector(matrix, [5, 6]), [62, 46]);
    assert.equal(Matrix2.Determinant(matrix), 10);
    const inverse = Matrix2.Invert(matrix);
    const expectedInverse = [0.6, -0.2, -0.7, 0.4];
    assert.ok(
        inverse.every(
            (value, index) =>
                Math.abs(value - expectedInverse[index]) < 1e-12,
        ),
    );
    assert.deepEqual(Matrix2.Invert([1, 2, 2, 4]), [0, 0, 0, 0]);

    const identity = Matrix2.Identity();
    assert.equal(Matrix2.Multiply(identity, matrix, identity), identity);
    assert.deepEqual(identity, matrix);
});
