import assert from "node:assert/strict";
import test from "node:test";
import { Matrix2 } from "../../src/math/matrix2.js";
import { Vector2 } from "../../src/math/vector2.js";

test("uses column-major storage for matrix operations", () => {
    const matrix = Matrix2.FromArray([4, 2, 7, 6]);

    assert.deepEqual(Matrix2.Identity().elements, [1, 0, 0, 1]);
    assert.deepEqual(matrix.TransformVector(new Vector2(5, 6)).ToArray(), [62, 46]);
    assert.equal(matrix.Determinant(), 10);
    const inverse = matrix.Invert();
    const expectedInverse = [0.6, -0.2, -0.7, 0.4];
    assert.ok(
        inverse.elements.every(
            (value, index) =>
                Math.abs(value - expectedInverse[index]) < 1e-12,
        ),
    );
    assert.deepEqual(Matrix2.FromArray([1, 2, 2, 4]).Invert().elements, [0, 0, 0, 0]);

    const identity = Matrix2.Identity();
    assert.equal(identity.MultiplyInto(matrix, identity), identity);
    assert.deepEqual(identity.elements, matrix.elements);
});
