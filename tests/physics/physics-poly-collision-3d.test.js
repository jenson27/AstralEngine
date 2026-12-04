import assert from "node:assert/strict";
import test from "node:test";
import {
    FindPolyhedronContact,
    FindSphereTriangleContact,
} from "../../src/physics/3d/collision/physics-poly-collision-3d.js";

const BOX_FACES = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
];

function CreateBox(center, halfExtent = 0.5) {
    return [
        [-1, -1, -1],
        [1, -1, -1],
        [-1, 1, -1],
        [1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [-1, 1, 1],
        [1, 1, 1],
    ].map((vertex) =>
        vertex.map((value, axis) => center[axis] + value * halfExtent),
    );
}

test("finds penetration between convex polyhedra", () => {
    const contact = FindPolyhedronContact(
        CreateBox([0, 0, 0]),
        BOX_FACES,
        CreateBox([0.8, 0, 0]),
        BOX_FACES,
    );

    assert.ok(contact);
    assert.ok(Math.abs(contact.points[0].penetration - 0.2) < 1e-10);
    assert.ok(contact.normal[0] > 0.99);
});

test("finds sphere contact against a triangle and rejects a separated sphere", () => {
    const triangle = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
    const contact = FindSphereTriangleContact([0.2, 0.2, 0.4], 0.5, triangle);

    assert.ok(contact);
    assert.ok(Math.abs(contact.points[0].penetration - 0.1) < 1e-10);
    assert.equal(
        FindSphereTriangleContact([0.2, 0.2, 1], 0.5, triangle),
        null,
    );
});
