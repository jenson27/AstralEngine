import assert from "node:assert/strict";
import test from "node:test";

import { SpeculativeDistance2D } from "../../../src/physics/2d/physics-constants-2d.js";
import {
    CollideShapes2D,
    GetContactOrder2D,
} from "../../../src/physics/2d/collision/physics-manifold-2d.js";
import { CreateLocalManifold2D } from "../../../src/physics/2d/physics-types-2d.js";

function MakeSquare(radius = 0) {
    return {
        type: "polygon",
        count: 4,
        vertices: [
            { x: -1, y: -1 },
            { x: 1, y: -1 },
            { x: 1, y: 1 },
            { x: -1, y: 1 },
        ],
        normals: [
            { x: 0, y: -1 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
            { x: -1, y: 0 },
        ],
        centroid: { x: 0, y: 0 },
        radius,
    };
}

test("computes an overlapping circle contact in frame A", () => {
    const geometryA = { type: "circle", center: { x: 0, y: 0 }, radius: 1 };
    const geometryB = { type: "circle", center: { x: 0, y: 0 }, radius: 1 };
    const transformBInA = {
        p: { x: 1.5, y: 0 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    assert.strictEqual(CollideShapes2D(geometryA, geometryB, transformBInA, out), out);
    assert.deepEqual(out.normal, { x: 1, y: 0 });
    assert.equal(out.pointCount, 1);
    assert.deepEqual(out.points[0], {
        point: { x: 0.75, y: 0 },
        separation: -0.5,
        id: 0,
    });
});

test("matches the Box2D contact order table", () => {
    const expected = [
        ["circle", "circle", 1],
        ["circle", "capsule", -1],
        ["circle", "segment", -1],
        ["circle", "polygon", -1],
        ["capsule", "circle", 1],
        ["capsule", "capsule", 1],
        ["capsule", "segment", -1],
        ["capsule", "polygon", -1],
        ["segment", "circle", 1],
        ["segment", "capsule", 1],
        ["segment", "segment", 0],
        ["segment", "polygon", 1],
        ["polygon", "circle", 1],
        ["polygon", "capsule", 1],
        ["polygon", "segment", -1],
        ["polygon", "polygon", 1],
    ];

    for (const [typeA, typeB, order] of expected) {
        assert.equal(GetContactOrder2D(typeA, typeB), order);
    }
    assert.equal(GetContactOrder2D("unknown", "circle"), 0);
    assert.equal(GetContactOrder2D("circle", "toString"), 0);
});

test("includes speculative circle gaps through the distance limit", () => {
    const geometryA = { type: "circle", center: { x: 0, y: 0 }, radius: 1 };
    const geometryB = { type: "circle", center: { x: 0, y: 0 }, radius: 1 };
    const transformBInA = {
        p: { x: 2 + 0.5 * SpeculativeDistance2D, y: 0 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 1);
    assert.ok(Math.abs(out.points[0].separation - 0.5 * SpeculativeDistance2D) < 1e-12);

    transformBInA.p.x = 2 + SpeculativeDistance2D + 0.001;
    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 0);
    assert.deepEqual(out.normal, { x: 0, y: 0 });
});

test("requires the primary A/B order for manifold generation", () => {
    assert.throws(() => CollideShapes2D(
        { type: "circle" },
        { type: "capsule" },
        { p: { x: 0, y: 0 }, q: { c: 1, s: 0 } },
        CreateLocalManifold2D(),
    ), TypeError);
});

test("computes a capsule-circle contact from the capsule side", () => {
    const geometryA = {
        type: "capsule",
        center1: { x: 0, y: -1 },
        center2: { x: 0, y: 1 },
        radius: 0.5,
    };
    const geometryB = { type: "circle", center: { x: 0, y: 0 }, radius: 0.25 };
    const transformBInA = {
        p: { x: 0.7, y: 0 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 1);
    assert.deepEqual(out.normal, { x: 1, y: 0 });
    assert.ok(Math.abs(out.points[0].separation + 0.05) < 1e-12);
    assert.deepEqual(out.points[0].point, { x: 0.475, y: 0 });
    assert.equal(out.points[0].id, 0);
});

test("computes a segment-circle contact from the segment interior", () => {
    const geometryA = {
        type: "segment",
        point1: { x: -1, y: 0 },
        point2: { x: 1, y: 0 },
    };
    const geometryB = { type: "circle", center: { x: 0, y: 0 }, radius: 0.25 };
    const transformBInA = {
        p: { x: 0, y: 0.2 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 1);
    assert.deepEqual(out.normal, { x: 0, y: 1 });
    assert.ok(Math.abs(out.points[0].separation + 0.05) < 1e-12);
    assert.equal(out.points[0].point.x, 0);
    assert.ok(Math.abs(out.points[0].point.y + 0.025) < 1e-12);
    assert.equal(out.points[0].id, 0);
});

test("computes two contacts for parallel capsules", () => {
    const geometryA = {
        type: "capsule",
        center1: { x: -1, y: 0 },
        center2: { x: 1, y: 0 },
        radius: 0.25,
    };
    const geometryB = {
        type: "capsule",
        center1: { x: -1, y: 0 },
        center2: { x: 1, y: 0 },
        radius: 0.25,
    };
    const transformBInA = {
        p: { x: 0, y: 0.4 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 2);
    assert.ok(out.normal.x === 0);
    assert.equal(out.normal.y, 1);
    assert.deepEqual(out.points[0].point, { x: -1, y: 0.2 });
    assert.deepEqual(out.points[1].point, { x: 1, y: 0.2 });
    assert.ok(Math.abs(out.points[0].separation + 0.1) < 1e-12);
    assert.ok(Math.abs(out.points[1].separation + 0.1) < 1e-12);
    assert.equal(out.points[0].id, 0);
    assert.equal(out.points[1].id, 1);
});

test("computes a polygon-circle contact from a face region", () => {
    const geometryA = MakeSquare();
    const geometryB = { type: "circle", center: { x: 0, y: 0 }, radius: 0.25 };
    const transformBInA = {
        p: { x: 1.2, y: 0 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 1);
    assert.deepEqual(out.normal, { x: 1, y: 0 });
    assert.ok(Math.abs(out.points[0].separation + 0.05) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.x - 0.975) < 1e-12);
    assert.equal(out.points[0].point.y, 0);
    assert.equal(out.points[0].id, 0);
});

test("computes a polygon-circle contact from a vertex region", () => {
    const geometryA = MakeSquare();
    const geometryB = { type: "circle", center: { x: 0, y: 0 }, radius: 0.3 };
    const transformBInA = {
        p: { x: 1.2, y: 1.2 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();
    const diagonal = Math.SQRT1_2;

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 1);
    assert.ok(Math.abs(out.normal.x - diagonal) < 1e-12);
    assert.ok(Math.abs(out.normal.y - diagonal) < 1e-12);
    assert.ok(Math.abs(out.points[0].separation - (Math.sqrt(0.08) - 0.3)) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.x - (1.1 - 0.15 * diagonal)) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.y - (1.1 - 0.15 * diagonal)) < 1e-12);
    assert.equal(out.points[0].id, 0);
});

test("includes a rounded polygon radius in polygon-circle separation", () => {
    const geometryA = MakeSquare(0.1);
    const geometryB = { type: "circle", center: { x: 0, y: 0 }, radius: 0.1 };
    const transformBInA = {
        p: { x: 1.21, y: 0 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 1);
    assert.deepEqual(out.normal, { x: 1, y: 0 });
    assert.ok(Math.abs(out.points[0].separation - 0.01) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.x - 1.105) < 1e-12);
    assert.equal(out.points[0].id, 0);
});

test("keeps two box contacts and their feature ids stable after a sideways move", () => {
    const geometryA = MakeSquare();
    const geometryB = MakeSquare();
    const transformBInA = {
        p: { x: 0, y: 1.9 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 2);
    assert.ok(out.normal.x === 0);
    assert.equal(out.normal.y, 1);
    assert.equal(out.points[0].id, 513);
    assert.equal(out.points[1].id, 768);
    assert.ok(Math.abs(out.points[0].point.x - 1) < 1e-12);
    assert.ok(Math.abs(out.points[1].point.x + 1) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.y - 0.95) < 1e-12);
    assert.ok(Math.abs(out.points[1].point.y - 0.95) < 1e-12);
    assert.ok(Math.abs(out.points[0].separation + 0.1) < 1e-12);
    assert.ok(Math.abs(out.points[1].separation + 0.1) < 1e-12);
    const ids = [out.points[0].id, out.points[1].id];

    transformBInA.p.x = 0.01;
    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 2);
    assert.deepEqual([out.points[0].id, out.points[1].id], ids);
});

test("computes one contact for a rotated box corner", () => {
    const geometryA = MakeSquare();
    const geometryB = MakeSquare();
    const separation = Math.sqrt(0.001 * 0.001 + 0.01 * 0.01);
    const normalX = 0.001 / separation;
    const normalY = 0.01 / separation;
    const transformBInA = {
        p: { x: 1.001, y: 1 + Math.sqrt(2) + 0.01 },
        q: { c: Math.SQRT1_2, s: Math.SQRT1_2 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 1);
    assert.ok(Math.abs(out.normal.x - normalX) < 1e-12);
    assert.ok(Math.abs(out.normal.y - normalY) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.x - 1.0005) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.y - 1.005) < 1e-12);
    assert.ok(Math.abs(out.points[0].separation - separation) < 1e-12);
    assert.equal(out.points[0].id, 512);
});

test("computes two capsule contacts on a box", () => {
    const geometryA = MakeSquare();
    const geometryB = {
        type: "capsule",
        center1: { x: -0.5, y: 0 },
        center2: { x: 0.5, y: 0 },
        radius: 0.25,
    };
    const transformBInA = {
        p: { x: 0, y: 1.2 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 2);
    assert.ok(out.normal.x === 0);
    assert.equal(out.normal.y, 1);
    assert.ok(Math.abs(out.points[0].point.x - 0.5) < 1e-12);
    assert.ok(Math.abs(out.points[1].point.x + 0.5) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.y - 0.975) < 1e-12);
    assert.ok(Math.abs(out.points[1].point.y - 0.975) < 1e-12);
    assert.ok(Math.abs(out.points[0].separation + 0.05) < 1e-12);
    assert.ok(Math.abs(out.points[1].separation + 0.05) < 1e-12);
    assert.equal(out.points[0].id, 513);
    assert.equal(out.points[1].id, 768);
});

test("computes segment-polygon speculative contacts", () => {
    const geometryA = {
        type: "segment",
        point1: { x: -0.5, y: 1.01 },
        point2: { x: 0.5, y: 1.01 },
    };
    const geometryB = MakeSquare();
    const transformBInA = {
        p: { x: 0, y: 0 },
        q: { c: 1, s: 0 },
    };
    const out = CreateLocalManifold2D();

    CollideShapes2D(geometryA, geometryB, transformBInA, out);
    assert.equal(out.pointCount, 2);
    assert.ok(out.normal.x === 0);
    assert.equal(out.normal.y, -1);
    assert.ok(Math.abs(out.points[0].point.x + 0.5) < 1e-12);
    assert.ok(Math.abs(out.points[1].point.x - 0.5) < 1e-12);
    assert.ok(Math.abs(out.points[0].point.y - 1.005) < 1e-12);
    assert.ok(Math.abs(out.points[1].point.y - 1.005) < 1e-12);
    assert.ok(Math.abs(out.points[0].separation - 0.01) < 1e-12);
    assert.ok(Math.abs(out.points[1].separation - 0.01) < 1e-12);
});
