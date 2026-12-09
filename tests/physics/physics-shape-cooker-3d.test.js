import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "../../src/math/vector3.js";
import {
    CookConvexCollider3D,
    CookStaticMeshCollider3D,
    QueryStaticMeshTriangles,
} from "../../src/physics/3d/shapes/physics-shape-cooker-3d.js";

test("cooks a convex hull and removes duplicate and interior points", () => {
    const cooked = CookConvexCollider3D([
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [0.1, 0.1, 0.1],
        [1, 0, 0],
    ]);

    assert.equal(cooked.vertices.length, 4);
    assert.equal(cooked.faces.length, 4);
    assert.ok(Math.abs(cooked.volume - 1 / 6) < 1e-10);
});

test("cooks a static mesh BVH and returns only intersecting triangles", () => {
    const vertices = [];
    const indices = [];
    for (let triangle = 0; triangle < 16; triangle += 1) {
        const x = triangle * 3;
        vertices.push([x, 0, 0], [x + 1, 0, 0], [x, 1, 0]);
        const firstVertex = triangle * 3;
        indices.push(firstVertex, firstVertex + 1, firstVertex + 2);
    }
    const cooked = CookStaticMeshCollider3D(vertices, indices);

    assert.equal(cooked.triangleCount, 16);
    assert.deepEqual(
        QueryStaticMeshTriangles(cooked, {
            minimum: new Vector3(8.5, 0, -1),
            maximum: new Vector3(10, 1, 1),
        }),
        [3],
    );
});

test("rejects degenerate convex hulls and invalid mesh indices", () => {
    assert.throws(
        () =>
            CookConvexCollider3D([
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [1, 1, 0],
            ]),
        /coplanar/,
    );
    assert.throws(
        () =>
            CookStaticMeshCollider3D(
                [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
                [0, 1, 3],
            ),
        /valid triangles/,
    );
});
