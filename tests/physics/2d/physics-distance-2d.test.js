import assert from "node:assert/strict";
import test from "node:test";

import {
    MakeProxy2D,
    SegmentDistance2D,
    ShapeCast2D,
    ShapeDistance2D,
} from "../../../src/physics/2d/collision/physics-distance-2d.js";
import {
    CreateCastOutput2D,
    CreateDistanceInput2D,
    CreateDistanceOutput2D,
    CreateShapeProxy2D,
    CreateShapeCastPairInput2D,
    CreateSimplexCache2D,
    CreateSegmentDistanceResult2D,
} from "../../../src/physics/2d/physics-types-2d.js";

const Near = (actual, expected, tolerance = 1e-9) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not near ${expected}`);

function CreateProxy(points, radius = 0) {
    const proxy = CreateShapeProxy2D();
    return MakeProxy2D(points, points.length, radius, proxy);
}

test("copies at most eight points into a shape proxy", () => {
    const points = Array.from({ length: 9 }, (_, index) => ({ x: index, y: index + 2 }));
    const proxy = CreateShapeProxy2D();

    assert.strictEqual(MakeProxy2D(points, points.length, 0.25, proxy), proxy);
    assert.equal(proxy.count, 8);
    assert.equal(proxy.radius, 0.25);
    assert.deepEqual(proxy.points[0], { x: 0, y: 2 });
    assert.deepEqual(proxy.points[7], { x: 7, y: 9 });
});

test("computes closest points for parallel, crossing, and endpoint segment pairs", () => {
    const result = CreateSegmentDistanceResult2D();

    SegmentDistance2D(
        { x: 0, y: 0 }, { x: 4, y: 0 },
        { x: 1, y: 2 }, { x: 3, y: 2 },
        result,
    );
    assert.deepEqual(result.closest1, { x: 1, y: 0 });
    assert.deepEqual(result.closest2, { x: 1, y: 2 });
    assert.equal(result.distanceSquared, 4);

    SegmentDistance2D(
        { x: 0, y: 0 }, { x: 4, y: 0 },
        { x: 2, y: -1 }, { x: 2, y: 1 },
        result,
    );
    assert.deepEqual(result.closest1, { x: 2, y: 0 });
    assert.deepEqual(result.closest2, { x: 2, y: 0 });
    assert.equal(result.distanceSquared, 0);

    SegmentDistance2D(
        { x: 0, y: 0 }, { x: 1, y: 0 },
        { x: 2, y: 1 }, { x: 2, y: 0 },
        result,
    );
    assert.deepEqual(result.closest1, { x: 1, y: 0 });
    assert.deepEqual(result.closest2, { x: 2, y: 0 });
    assert.equal(result.fraction1, 1);
    assert.equal(result.fraction2, 1);
    assert.equal(result.distanceSquared, 1);
});

test("computes analytic distance and surface points between two circles", () => {
    const input = CreateDistanceInput2D();
    input.proxyA = CreateProxy([{ x: 0, y: 0 }], 0.75);
    input.proxyB = CreateProxy([{ x: 0, y: 0 }], 0.25);
    input.transform.p.x = 4;
    input.transform.q.c = 1;
    input.useRadii = true;
    const cache = CreateSimplexCache2D();
    const output = CreateDistanceOutput2D();

    assert.strictEqual(ShapeDistance2D(input, cache, output), output);
    Near(output.distance, 3);
    Near(output.pointA.x, 0.75);
    Near(output.pointA.y, 0);
    Near(output.pointB.x, 3.75);
    Near(output.pointB.y, 0);
    Near(output.normal.x, 1);
    Near(output.normal.y, 0);
    assert.equal(output.simplexCount, 0);
});

test("computes the gap between separated boxes", () => {
    const boxPoints = [
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
    ];
    const input = CreateDistanceInput2D();
    input.proxyA = CreateProxy(boxPoints);
    input.proxyB = CreateProxy(boxPoints);
    input.transform.p.x = 3;
    input.transform.q.c = 1;
    const output = CreateDistanceOutput2D();

    ShapeDistance2D(input, CreateSimplexCache2D(), output);
    Near(output.distance, 1);
    Near(output.pointA.x, 1);
    Near(output.pointB.x, 2);
    Near(output.normal.x, 1);
    Near(output.normal.y, 0);
});

test("computes analytic distance from a capsule to a polygon face", () => {
    const polygonPoints = [
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
    ];
    const input = CreateDistanceInput2D();
    input.proxyA = CreateProxy([{ x: 0, y: -1 }, { x: 0, y: 1 }], 0.5);
    input.proxyB = CreateProxy(polygonPoints);
    input.transform.p.x = 3;
    input.transform.q.c = 1;
    input.useRadii = true;
    const output = CreateDistanceOutput2D();

    ShapeDistance2D(input, CreateSimplexCache2D(), output);
    Near(output.distance, 1.5);
    Near(output.pointA.x, 0.5);
    Near(output.pointB.x, 2);
    Near(output.normal.x, 1);
});

test("returns zero distance for overlapping boxes", () => {
    const boxPoints = [
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
    ];
    const input = CreateDistanceInput2D();
    input.proxyA = CreateProxy(boxPoints);
    input.proxyB = CreateProxy(boxPoints);
    input.transform.p.x = 1.5;
    input.transform.q.c = 1;
    const output = CreateDistanceOutput2D();

    ShapeDistance2D(input, CreateSimplexCache2D(), output);
    assert.equal(output.distance, 0);
});

test("warm simplex cache preserves distance with no more iterations", () => {
    const boxPoints = [
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
    ];
    const input = CreateDistanceInput2D();
    input.proxyA = CreateProxy(boxPoints);
    input.proxyB = CreateProxy(boxPoints);
    input.transform.p.x = 3;
    input.transform.q.c = 1;
    const cache = CreateSimplexCache2D();
    const coldOutput = CreateDistanceOutput2D();
    const warmOutput = CreateDistanceOutput2D();

    ShapeDistance2D(input, cache, coldOutput);
    ShapeDistance2D(input, cache, warmOutput);
    Near(warmOutput.distance, coldOutput.distance);
    assert.ok(warmOutput.iterations <= coldOutput.iterations);
});

test("casts a circle toward a box at the analytic gap fraction", () => {
    const input = CreateShapeCastPairInput2D();
    input.proxyA = CreateProxy([
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
    ]);
    input.proxyB = CreateProxy([{ x: 0, y: 0 }], 0.5);
    input.transform.p.x = -52;
    input.transform.q.c = 1;
    input.translationB.x = 101;
    input.maxFraction = 1;
    const output = CreateCastOutput2D();

    ShapeCast2D(input, output);
    assert.equal(output.hit, true);
    Near(output.fraction, 0.5, 1e-4);
    Near(output.normal.x, -1);
    Near(output.normal.y, 0);
});

test("reports no hit when a circle cast moves away from a box", () => {
    const input = CreateShapeCastPairInput2D();
    input.proxyA = CreateProxy([
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
    ]);
    input.proxyB = CreateProxy([{ x: 0, y: 0 }], 0.5);
    input.transform.p.x = -52;
    input.transform.q.c = 1;
    input.translationB.x = -101;
    input.maxFraction = 1;
    const output = CreateCastOutput2D();
    output.hit = true;
    output.fraction = 1;

    ShapeCast2D(input, output);
    assert.equal(output.hit, false);
    assert.equal(output.fraction, 0);
});
