import assert from "node:assert/strict";
import test from "node:test";

import { Bounds3 } from "../../src/math/bounds3.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector3 } from "../../src/math/vector3.js";

function CreateBounds(minimum, maximum) {
    return {
        minimum: Vector3.FromArray(minimum),
        maximum: Vector3.FromArray(maximum),
    };
}

test("gets the minimum and maximum corners from points", () => {
    const points = [[2, -1, 5], [-3, 4, 0], [1, 2, 8]].map((point) =>
        Vector3.FromArray(point),
    );

    assert.deepEqual(
        Bounds3.FromPoints(points),
        CreateBounds([-3, -1, 0], [2, 4, 8]),
    );
});

test("unions two bounds without changing their inputs", () => {
    const left = CreateBounds([-2, 0, 1], [1, 3, 4]);
    const right = CreateBounds([0, -1, 2], [5, 2, 8]);

    assert.deepEqual(
        Bounds3.Union(left, right),
        CreateBounds([-2, -1, 1], [5, 3, 8]),
    );
    assert.deepEqual(left, CreateBounds([-2, 0, 1], [1, 3, 4]));
});

test("treats bounds that touch as overlapping", () => {
    const left = CreateBounds([0, 0, 0], [1, 1, 1]);
    const touching = CreateBounds([1, 0, 0], [2, 1, 1]);
    const separated = CreateBounds([1.01, 0, 0], [2, 1, 1]);

    assert.equal(Bounds3.Overlaps(left, touching), true);
    assert.equal(Bounds3.Overlaps(left, separated), false);
});

test("gets the eight corners in stable axis order", () => {
    const bounds = CreateBounds([0, 1, 2], [3, 4, 5]);

    assert.deepEqual(Bounds3.GetCorners(bounds).map((corner) => corner.ToArray()), [
        [0, 1, 2], [0, 1, 5], [0, 4, 2], [0, 4, 5],
        [3, 1, 2], [3, 1, 5], [3, 4, 2], [3, 4, 5],
    ]);
});

test("transforms a unit box into bounds around its rotated corners", () => {
    const bounds = CreateBounds([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]);
    const matrix = Matrix4.FromTRS(
        new Vector3(),
        new Vector3(0, Math.PI / 4, 0),
        new Vector3(1, 1, 1),
    );

    const transformed = Bounds3.Transform(bounds, matrix);

    assert.ok(Math.abs(transformed.minimum.x + Math.SQRT1_2) < 1e-6);
    assert.ok(Math.abs(transformed.maximum.x - Math.SQRT1_2) < 1e-6);
    assert.ok(Math.abs(transformed.minimum.z + Math.SQRT1_2) < 1e-6);
    assert.ok(Math.abs(transformed.maximum.z - Math.SQRT1_2) < 1e-6);
});
