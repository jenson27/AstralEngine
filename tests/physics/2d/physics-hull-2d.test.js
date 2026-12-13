import assert from "node:assert/strict";
import test from "node:test";

import {
    ComputeHull2D,
    ValidateHull2D,
} from "../../../src/physics/2d/shapes/physics-hull-2d.js";

test("computes a counterclockwise square hull and removes interior and collinear points", () => {
    const hull = ComputeHull2D([
        { x: -1, y: -1 },
        { x: 0, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
        { x: 0, y: 0 },
    ]);

    assert.equal(hull.count, 4);
    assert.deepEqual(hull.points, [
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
    ]);
});

test("validates convex counterclockwise hulls and rejects malformed winding", () => {
    assert.equal(ValidateHull2D({
        count: 4,
        points: [
            { x: -1, y: -1 },
            { x: 1, y: -1 },
            { x: 1, y: 1 },
            { x: -1, y: 1 },
        ],
    }), true);
    assert.equal(ValidateHull2D({
        count: 4,
        points: [
            { x: -1, y: -1 },
            { x: -1, y: 1 },
            { x: 1, y: 1 },
            { x: 1, y: -1 },
        ],
    }), false);
    assert.equal(ValidateHull2D({ count: 2, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }), false);
    assert.equal(ValidateHull2D({
        count: 4,
        points: [
            { x: 0, y: 0 },
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
        ],
    }), false);
});
