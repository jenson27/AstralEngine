import assert from "node:assert/strict";
import test from "node:test";

import { NormalizeColliderShape2D } from "../../../src/physics/2d/physics-collider-rules-2d.js";
import {
    CreateAabb2D,
    CreateCastOutput2D,
    CreateShapeProxy2D,
} from "../../../src/physics/2d/physics-types-2d.js";
import {
    BuildColliderGeometry2D,
    ComputeAabbMargin2D,
    ComputeMassData2D,
    ComputeShapeAabb2D,
    ComputeShapeExtent2D,
    MakeBox2D,
    MakeShapeProxy2D,
    PointInShape2D,
    RayCastShape2D,
} from "../../../src/physics/2d/shapes/physics-geometry-2d.js";

const Near = (actual, expected, tolerance = 1e-4) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not near ${expected}`);

test("builds body-local geometry for each authoring collider shape", () => {
    const circle = BuildColliderGeometry2D(NormalizeColliderShape2D({
        shape: "circle",
        radius: 0.5,
        offset: [2, 3],
        rotation: 0.75,
    }));
    assert.deepEqual(circle, { type: "circle", center: { x: 2, y: 3 }, radius: 0.5 });

    const capsule = BuildColliderGeometry2D(NormalizeColliderShape2D({
        shape: "capsule",
        center1: [-1, 0],
        center2: [1, 0],
        radius: 0.25,
        offset: [0, 2],
        rotation: Math.PI / 2,
    }));
    Near(capsule.center1.x, 0);
    Near(capsule.center1.y, 1);
    Near(capsule.center2.x, 0);
    Near(capsule.center2.y, 3);

    const box = BuildColliderGeometry2D(NormalizeColliderShape2D({
        shape: "box",
        halfExtents: [1, 2],
        radius: 0.25,
        offset: [3, -1],
        rotation: Math.PI / 2,
    }));
    assert.equal(box.type, "polygon");
    assert.equal(box.count, 4);
    assert.equal(box.radius, 0.25);
    Near(box.vertices[0].x, 5);
    Near(box.vertices[0].y, -2);

    const polygon = BuildColliderGeometry2D(NormalizeColliderShape2D({
        shape: "polygon",
        vertices: [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]],
        radius: 0.1,
        offset: [5, 6],
    }));
    assert.equal(polygon.count, 4);
    assert.deepEqual(polygon.centroid, { x: 5, y: 6 });

    const segment = BuildColliderGeometry2D(NormalizeColliderShape2D({
        shape: "segment",
        point1: [0, 0],
        point2: [2, 0],
        offset: [1, 1],
        rotation: Math.PI / 2,
    }));
    assert.equal(segment.type, "segment");
    Near(segment.point1.x, 1);
    Near(segment.point1.y, 1);
    Near(segment.point2.x, 1);
    Near(segment.point2.y, 3);
});

test("computes circle, box, capsule, rounded polygon, and segment mass data", () => {
    const circle = ComputeMassData2D({
        type: "circle",
        center: { x: 2, y: -3 },
        radius: 2,
    }, 3);
    Near(circle.mass, 12 * Math.PI, 1e-10);
    assert.deepEqual(circle.center, { x: 2, y: -3 });
    Near(circle.rotationalInertia, circle.mass * 2, 1e-9);

    const box = MakeBox2D(2, 1, { x: 7, y: -4 }, 0, 0);
    const boxMass = ComputeMassData2D(box, 3);
    Near(boxMass.mass, 24);
    Near(boxMass.rotationalInertia, 40);
    const centeredBoxMass = ComputeMassData2D(MakeBox2D(2, 1, { x: 0, y: 0 }, 0, 0), 3);
    Near(boxMass.rotationalInertia, centeredBoxMass.rotationalInertia);

    const capsuleMass = ComputeMassData2D({
        type: "capsule",
        center1: { x: -1, y: 0 },
        center2: { x: 1, y: 0 },
        radius: 1,
    }, 2);
    Near(capsuleMass.mass, 2 * (Math.PI + 4), 1e-10);
    Near(capsuleMass.center.x, 0);
    Near(capsuleMass.center.y, 0);
    const halfLength = 1;
    const circleMass = 2 * Math.PI;
    const boxMassValue = 8;
    const semicircleCenter = 4 / (3 * Math.PI);
    const expectedCapsuleInertia =
        circleMass * (0.5 + halfLength * halfLength + 2 * halfLength * semicircleCenter) +
        boxMassValue * (4 + 4) / 12;
    Near(capsuleMass.rotationalInertia, expectedCapsuleInertia, 1e-9);

    const roundedBox = MakeBox2D(1, 1, { x: 0, y: 0 }, 0, 0.2);
    const roundedMass = ComputeMassData2D(roundedBox, 1);
    const expandedHalfWidth = 1 + 1.412 * 0.2 / Math.sqrt(2);
    const expandedWidth = 2 * expandedHalfWidth;
    const expectedRoundedMass = expandedWidth * expandedWidth;
    Near(roundedMass.mass, expectedRoundedMass, 1e-9);
    Near(roundedMass.rotationalInertia, expectedRoundedMass * 2 * expandedWidth ** 2 / 12, 1e-9);

    assert.deepEqual(ComputeMassData2D({
        type: "segment",
        point1: { x: -1, y: 0 },
        point2: { x: 1, y: 0 },
    }, 5), { mass: 0, center: { x: 0, y: 0 }, rotationalInertia: 0 });
});

test("computes transformed bounds for circle, capsule, rounded polygon, and segment", () => {
    const transform = { p: { x: 1, y: 0 }, q: { c: 0, s: 1 } };
    const out = CreateAabb2D();
    const circleBounds = ComputeShapeAabb2D({
        type: "circle",
        center: { x: 2, y: 1 },
        radius: 0.5,
    }, transform, out);
    assert.strictEqual(circleBounds, out);
    assert.deepEqual(out, {
        lowerBound: { x: -0.5, y: 1.5 },
        upperBound: { x: 0.5, y: 2.5 },
    });

    const capsuleBounds = ComputeShapeAabb2D({
        type: "capsule",
        center1: { x: -1, y: 0 },
        center2: { x: 1, y: 0 },
        radius: 0.5,
    }, { p: { x: 2, y: 1 }, q: { c: 0, s: 1 } }, out);
    assert.strictEqual(capsuleBounds, out);
    assert.deepEqual(out, {
        lowerBound: { x: 1.5, y: -0.5 },
        upperBound: { x: 2.5, y: 2.5 },
    });

    const roundedBox = MakeBox2D(1, 2, { x: 0, y: 0 }, Math.PI / 4, 0.2);
    ComputeShapeAabb2D(roundedBox, transform, out);
    const halfExtent = 3 * Math.SQRT1_2 + 0.2;
    Near(out.lowerBound.x, 1 - halfExtent);
    Near(out.upperBound.x, 1 + halfExtent);
    Near(out.lowerBound.y, -halfExtent);
    Near(out.upperBound.y, halfExtent);

    const segmentBounds = ComputeShapeAabb2D({
        type: "segment",
        point1: { x: -1, y: 0 },
        point2: { x: 1, y: 0 },
    }, { p: { x: 2, y: 1 }, q: { c: 0, s: 1 } }, out);
    assert.strictEqual(segmentBounds, out);
    assert.deepEqual(out, {
        lowerBound: { x: 2, y: 0 },
        upperBound: { x: 2, y: 2 },
    });
});

test("computes capped AABB margins from each geometry extent", () => {
    Near(ComputeAabbMargin2D({ type: "circle", center: { x: 0, y: 0 }, radius: 0.1 }), 0.0125);
    Near(ComputeAabbMargin2D({
        type: "capsule",
        center1: { x: -0.1, y: 0 },
        center2: { x: 0.1, y: 0 },
        radius: 0.1,
    }), 0.025);
    Near(ComputeAabbMargin2D(MakeBox2D(0.1, 0.1, { x: 0, y: 0 }, 0, 0)), 0.125 * Math.SQRT2 * 0.1);
    Near(ComputeAabbMargin2D({
        type: "segment",
        point1: { x: -0.1, y: 0 },
        point2: { x: 0.1, y: 0 },
    }), 0.0125);
});

test("computes minimum and maximum geometry extents from a local center", () => {
    const out = {};
    assert.strictEqual(ComputeShapeExtent2D({
        type: "circle",
        center: { x: 3, y: 4 },
        radius: 1,
    }, { x: 0, y: 0 }, out), out);
    assert.deepEqual(out, { minExtent: 1, maxExtent: 6 });

    ComputeShapeExtent2D({
        type: "capsule",
        center1: { x: -2, y: 0 },
        center2: { x: 1, y: 0 },
        radius: 0.5,
    }, { x: 0, y: 0 }, out);
    assert.deepEqual(out, { minExtent: 0.5, maxExtent: 2.5 });

    ComputeShapeExtent2D(MakeBox2D(2, 1, { x: 0, y: 0 }, 0, 0.2), { x: 1, y: 2 }, out);
    Near(out.minExtent, 1.2);
    Near(out.maxExtent, Math.sqrt(18) + 0.2);

    ComputeShapeExtent2D({
        type: "segment",
        point1: { x: -2, y: 0 },
        point2: { x: 1, y: 0 },
    }, { x: 0, y: 0 }, out);
    assert.deepEqual(out, { minExtent: 0, maxExtent: 2 });
});

test("fills a reused distance proxy for each geometry type", () => {
    const out = CreateShapeProxy2D();
    const points = out.points;
    const firstSlot = points[0];
    const proxy = MakeShapeProxy2D({
        type: "circle",
        center: { x: 2, y: 3 },
        radius: 0.5,
    }, out);
    assert.strictEqual(proxy, out);
    assert.strictEqual(proxy.points, points);
    assert.strictEqual(proxy.points[0], firstSlot);
    assert.equal(proxy.count, 1);
    assert.equal(proxy.radius, 0.5);
    assert.deepEqual(proxy.points[0], { x: 2, y: 3 });

    MakeShapeProxy2D({
        type: "capsule",
        center1: { x: 1, y: 2 },
        center2: { x: 3, y: 4 },
        radius: 0.25,
    }, out);
    assert.equal(proxy.count, 2);
    assert.equal(proxy.radius, 0.25);
    assert.deepEqual(proxy.points.slice(0, 2), [{ x: 1, y: 2 }, { x: 3, y: 4 }]);

    MakeShapeProxy2D(MakeBox2D(1, 2, { x: 0, y: 0 }, 0, 0.1), out);
    assert.equal(proxy.count, 4);
    assert.equal(proxy.radius, 0.1);

    MakeShapeProxy2D({
        type: "segment",
        point1: { x: -1, y: 0 },
        point2: { x: 1, y: 0 },
    }, out);
    assert.equal(proxy.count, 2);
    assert.equal(proxy.radius, 0);
    assert.deepEqual(proxy.points.slice(0, 2), [{ x: -1, y: 0 }, { x: 1, y: 0 }]);
});

test("ray casts circles, capsules, two-sided segments, and polygons", () => {
    const out = CreateCastOutput2D();
    const point = out.point;
    const normal = out.normal;
    assert.strictEqual(RayCastShape2D({
        type: "circle",
        center: { x: 1, y: 0 },
        radius: 1,
    }, { origin: { x: -3, y: 0 }, translation: { x: 4, y: 0 }, maxFraction: 1 }, out), out);
    assert.strictEqual(out.point, point);
    assert.strictEqual(out.normal, normal);
    assert.equal(out.hit, true);
    Near(out.fraction, 0.75);
    assert.deepEqual(out.point, { x: 0, y: 0 });
    Near(out.normal.x, -1);
    Near(out.normal.y, 0);
    assert.equal(out.iterations, 0);

    RayCastShape2D({
        type: "capsule",
        center1: { x: 0, y: 0 },
        center2: { x: 0, y: 2 },
        radius: 0.5,
    }, { origin: { x: -2, y: 1 }, translation: { x: 4, y: 0 }, maxFraction: 1 }, out);
    assert.equal(out.hit, true);
    Near(out.fraction, 0.375);
    Near(out.point.x, -0.5);
    Near(out.normal.x, -1);
    Near(out.normal.y, 0);

    RayCastShape2D({
        type: "capsule",
        center1: { x: 0, y: 0 },
        center2: { x: 0, y: 2 },
        radius: 0.5,
    }, { origin: { x: 0, y: 4 }, translation: { x: 0, y: -4 }, maxFraction: 1 }, out);
    assert.equal(out.hit, true);
    Near(out.fraction, 0.375);
    Near(out.point.y, 2.5);
    Near(out.normal.y, 1);

    const segment = { type: "segment", point1: { x: -1, y: 0 }, point2: { x: 1, y: 0 } };
    RayCastShape2D(segment, {
        origin: { x: 0, y: 2 },
        translation: { x: 0, y: -3 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    Near(out.fraction, 2 / 3);
    Near(out.normal.x, 0);
    Near(out.normal.y, 1);
    RayCastShape2D(segment, {
        origin: { x: 0, y: -2 },
        translation: { x: 0, y: 3 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    Near(out.normal.x, 0);
    Near(out.normal.y, -1);

    const polygon = MakeBox2D(1, 1, { x: 0, y: 0 }, 0, 0);
    RayCastShape2D(polygon, {
        origin: { x: -2, y: 0 },
        translation: { x: 4, y: 0 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    Near(out.fraction, 0.25);
    assert.deepEqual(out.point, { x: -1, y: 0 });
    Near(out.normal.x, -1);
    Near(out.normal.y, 0);

    const roundedPolygon = MakeBox2D(1, 1, { x: 0, y: 0 }, 0, 0.5);
    RayCastShape2D(roundedPolygon, {
        origin: { x: -3, y: 0 },
        translation: { x: 4, y: 0 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    Near(out.fraction, 0.375);
    Near(out.point.x, -1.5);
    Near(out.normal.x, -1);
});

test("tests point inclusion for circles, capsules, polygons, and segments", () => {
    assert.equal(PointInShape2D({
        type: "circle",
        center: { x: 0, y: 0 },
        radius: 1,
    }, { x: 1, y: 0 }), true);
    assert.equal(PointInShape2D({
        type: "capsule",
        center1: { x: -1, y: 1 },
        center2: { x: 1, y: 1 },
        radius: 0.5,
    }, { x: 0, y: 1.4 }), true);
    assert.equal(PointInShape2D({
        type: "capsule",
        center1: { x: -1, y: 1 },
        center2: { x: 1, y: 1 },
        radius: 0.5,
    }, { x: 0, y: 1.6 }), false);

    const roundedPolygon = MakeBox2D(1, 1, { x: 0, y: 0 }, 0, 0.5);
    assert.equal(PointInShape2D(roundedPolygon, { x: 1.3, y: 1.3 }), true);
    assert.equal(PointInShape2D(roundedPolygon, { x: 1.4, y: 1.4 }), false);
    assert.equal(PointInShape2D(MakeBox2D(1, 1, { x: 0, y: 0 }, 0, 0), { x: 0, y: 0 }), true);
    assert.equal(PointInShape2D({
        type: "segment",
        point1: { x: -1, y: 0 },
        point2: { x: 1, y: 0 },
    }, { x: 0, y: 0 }), false);
});

test("reports initial ray overlap with a zero normal and respects max fraction", () => {
    const out = CreateCastOutput2D();
    const circle = { type: "circle", center: { x: 0, y: 0 }, radius: 1 };
    RayCastShape2D(circle, {
        origin: { x: 0, y: 0 },
        translation: { x: 3, y: 0 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    assert.equal(out.fraction, 0);
    assert.deepEqual(out.point, { x: 0, y: 0 });
    Near(out.normal.x, 0);
    Near(out.normal.y, 0);

    RayCastShape2D(circle, {
        origin: { x: -3, y: 0 },
        translation: { x: 4, y: 0 },
        maxFraction: 0.49,
    }, out);
    assert.equal(out.hit, false);

    RayCastShape2D({
        type: "capsule",
        center1: { x: 0, y: -1 },
        center2: { x: 0, y: 1 },
        radius: 0.5,
    }, {
        origin: { x: 0, y: 0 },
        translation: { x: 1, y: 0 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    assert.equal(out.fraction, 0);
    assert.deepEqual(out.point, { x: 0, y: 0 });

    RayCastShape2D(MakeBox2D(1, 1, { x: 0, y: 0 }, 0, 0), {
        origin: { x: 0, y: 0 },
        translation: { x: 1, y: 0 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    assert.equal(out.fraction, 0);
    assert.deepEqual(out.point, { x: 0, y: 0 });
});

test("keeps the segment right normal when the ray starts on its line", () => {
    const out = CreateCastOutput2D();
    RayCastShape2D({
        type: "segment",
        point1: { x: -1, y: 0 },
        point2: { x: 1, y: 0 },
    }, {
        origin: { x: 0, y: 0 },
        translation: { x: 0, y: -1 },
        maxFraction: 1,
    }, out);
    assert.equal(out.hit, true);
    Near(out.fraction, 0);
    Near(out.normal.x, 0);
    Near(out.normal.y, -1);
});
