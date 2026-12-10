import assert from "node:assert/strict";
import test from "node:test";
import {
    ClampToHalfExtents,
    FindPolyhedronContact,
    FindSphereTriangleContact,
} from "../../src/physics/3d/collision/physics-poly-collision-3d.js";
import { Vector3 } from "../../src/math/vector3.js";

const BOX_FACES = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
];

function RotateVertex([x, y, z], [rotationX, rotationY, rotationZ]) {
    const cosineX = Math.cos(rotationX);
    const sineX = Math.sin(rotationX);
    const xAfterX = x;
    const yAfterX = y * cosineX - z * sineX;
    const zAfterX = y * sineX + z * cosineX;

    const cosineY = Math.cos(rotationY);
    const sineY = Math.sin(rotationY);
    const xAfterY = xAfterX * cosineY + zAfterX * sineY;
    const yAfterY = yAfterX;
    const zAfterY = -xAfterX * sineY + zAfterX * cosineY;

    const cosineZ = Math.cos(rotationZ);
    const sineZ = Math.sin(rotationZ);
    return [
        xAfterY * cosineZ - yAfterY * sineZ,
        xAfterY * sineZ + yAfterY * cosineZ,
        zAfterY,
    ];
}

function CreateBox(center, halfExtent = 0.5, rotation = [0, 0, 0]) {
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
        Vector3.FromArray(
            RotateVertex(
                vertex.map((value) => value * halfExtent),
                rotation,
            ).map((value, axis) => value + center[axis]),
        ),
    );
}

function AssertClose(actual, expected) {
    assert.ok(
        Math.abs(actual - expected) < 1e-10,
        `Expected ${actual} to be within 1e-10 of ${expected}`,
    );
}

function AssertVectorClose(actual, expected) {
    assert.ok(actual instanceof Vector3);
    const values = actual.ToArray();
    assert.equal(values.length, expected.length);
    for (let index = 0; index < expected.length; index += 1) {
        AssertClose(values[index], expected[index]);
    }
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
    AssertVectorClose(contact.normal, [1, 0, 0]);
});

test("uses edge-edge axes when finding contact between rotated convex polyhedra", () => {
    const contact = FindPolyhedronContact(
        CreateBox([0, 0, 0]),
        BOX_FACES,
        CreateBox([-0.9, -0.9, -0.3], 0.5, [0.35, 0.6, 0.2]),
        BOX_FACES,
    );

    assert.ok(contact);
    AssertVectorClose(contact.normal, [
        -0.36524387113591955,
        -0.9309118726268601,
        0,
    ]);
    AssertClose(contact.points[0].penetration, 0.1525745444836764);
});

test("finds sphere contact against a triangle and rejects a separated sphere", () => {
    const triangle = [
        new Vector3(0, 0, 0),
        new Vector3(1, 0, 0),
        new Vector3(0, 1, 0),
    ];
    const contact = FindSphereTriangleContact(
        new Vector3(0.2, 0.2, 0.4),
        0.5,
        triangle,
    );

    assert.ok(contact);
    assert.ok(Math.abs(contact.points[0].penetration - 0.1) < 1e-10);
    assert.equal(
        FindSphereTriangleContact(new Vector3(0.2, 0.2, 1), 0.5, triangle),
        null,
    );
});

test("finds sphere contacts at all triangle edges and vertices", () => {
    const triangle = [
        new Vector3(0, 0, 0),
        new Vector3(1, 0, 0),
        new Vector3(0, 1, 0),
    ];
    const diagonal = 1 / Math.sqrt(2);
    const vertexPenetration = 0.5 - Math.sqrt(0.08);
    const cases = [
        { center: [0.5, -0.2, 0], normal: [0, 1, 0], penetration: 0.3 },
        { center: [-0.2, 0.5, 0], normal: [1, 0, 0], penetration: 0.3 },
        {
            center: [0.7, 0.7, 0],
            normal: [-diagonal, -diagonal, 0],
            penetration: vertexPenetration,
        },
        {
            center: [-0.2, -0.2, 0],
            normal: [diagonal, diagonal, 0],
            penetration: vertexPenetration,
        },
        {
            center: [1.2, -0.2, 0],
            normal: [-diagonal, diagonal, 0],
            penetration: vertexPenetration,
        },
        {
            center: [-0.2, 1.2, 0],
            normal: [diagonal, -diagonal, 0],
            penetration: vertexPenetration,
        },
    ];

    for (const { center, normal, penetration } of cases) {
        const contact = FindSphereTriangleContact(
            Vector3.FromArray(center),
            0.5,
            triangle,
        );
        assert.ok(contact, `Expected a contact for sphere at ${center}`);
        AssertVectorClose(contact.normal, normal);
        AssertClose(contact.points[0].penetration, penetration);
    }
});

test("clamps points to box half extents without changing inputs", () => {
    const halfExtents = new Vector3(1, 2, 3);
    const outside = new Vector3(2, -3, 4);
    const clamped = ClampToHalfExtents(outside, halfExtents);

    assert.ok(clamped instanceof Vector3);
    assert.notEqual(clamped, outside);
    assert.deepEqual(clamped.ToArray(), [1, -2, 3]);
    assert.deepEqual(outside.ToArray(), [2, -3, 4]);

    const inside = new Vector3(0.5, -1, 2);
    const unchanged = ClampToHalfExtents(inside, halfExtents);

    assert.ok(unchanged instanceof Vector3);
    assert.notEqual(unchanged, inside);
    assert.deepEqual(unchanged.ToArray(), [0.5, -1, 2]);
    assert.deepEqual(inside.ToArray(), [0.5, -1, 2]);
});
