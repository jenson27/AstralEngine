import assert from "node:assert/strict";
import test from "node:test";
import { Ray3 } from "../../src/math/ray3.js";
import { Vector3 } from "../../src/math/vector3.js";

function ClosestPointOnLine(ray, lineOrigin, lineDirection) {
    const parameter = ray.ClosestParameterToLine(
        lineOrigin,
        lineDirection,
    );
    return lineOrigin.Add(lineDirection.Scale(parameter));
}

function CreateBounds(minimum, maximum) {
    return {
        minimum: Vector3.FromArray(minimum),
        maximum: Vector3.FromArray(maximum),
    };
}

test("intersects bounds at the entry parameter with zero x and y direction", () => {
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );
    const bounds = {
        minimum: new Vector3(-1, -1, -5),
        maximum: new Vector3(1, 1, -3),
    };

    assert.equal(ray.IntersectBounds(bounds), 3);
});

test("intersects bounds from inside at parameter zero", () => {
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );

    assert.equal(
        ray.IntersectBounds(CreateBounds([-1, -1, -1], [1, 1, 1])),
        0,
    );
});

test("returns null when a ray misses bounds or the bounds are behind it", () => {
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );

    assert.equal(
        ray.IntersectBounds(CreateBounds([2, -1, -5], [3, 1, -3])),
        null,
    );
    assert.equal(
        ray.IntersectBounds(CreateBounds([-1, -1, 1], [1, 1, 2])),
        null,
    );
});

test("intersects a triangle from the front and the back", () => {
    const a = new Vector3(-1, -1, -5);
    const b = new Vector3(1, -1, -5);
    const c = new Vector3(0, 1, -5);
    const frontRay = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );
    const backRay = new Ray3(
        new Vector3(0, 0, -10),
        new Vector3(0, 0, 1),
    );

    assert.equal(frontRay.IntersectTriangle(a, b, c), 5);
    assert.equal(backRay.IntersectTriangle(a, b, c), 5);
});

test("returns null for a triangle miss and a parallel ray", () => {
    const a = new Vector3(-1, -1, -5);
    const b = new Vector3(1, -1, -5);
    const c = new Vector3(0, 1, -5);
    const outsideRay = new Ray3(
        new Vector3(2, 0, 0),
        new Vector3(0, 0, -1),
    );
    const parallelRay = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(1, 0, 0),
    );

    assert.equal(outsideRay.IntersectTriangle(a, b, c), null);
    assert.equal(parallelRay.IntersectTriangle(a, b, c), null);
});

test("scales triangle hit parameter with the ray direction", () => {
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -2),
    );

    assert.equal(
        ray.IntersectTriangle(
            new Vector3(-1, -1, -5),
            new Vector3(1, -1, -5),
            new Vector3(0, 1, -5),
        ),
        2.5,
    );
});

test("hits a shared triangle edge at the same parameter on both triangles", () => {
    const a = new Vector3(-1, -1, -5);
    const b = new Vector3(1, -1, -5);
    const c = new Vector3(1, 1, -5);
    const d = new Vector3(-1, 1, -5);
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );

    assert.equal(ray.IntersectTriangle(a, b, c), 5);
    assert.equal(ray.IntersectTriangle(a, c, d), 5);
});

test("ClosestParameterToLine returns the closest line parameter", () => {
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );

    assert.equal(
        ray.ClosestParameterToLine(
            new Vector3(5, 0, -3),
            new Vector3(1, 0, 0),
        ),
        -5,
    );
});

test("ClosestParameterToLine returns null for parallel directions", () => {
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );

    assert.equal(
        ray.ClosestParameterToLine(
            new Vector3(5, 0, -3),
            new Vector3(0, 0, 2),
        ),
        null,
    );
});

test("Closest point is unchanged when either direction is scaled", () => {
    const lineOrigin = new Vector3(5, 0, -3);
    const expectedPoint = new Vector3(0, 0, -3);
    const lineDirection = new Vector3(1, 0, 0);
    const ray = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );
    const scaledLineDirection = new Vector3(5, 0, 0);
    const scaledRay = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -7),
    );

    assert.deepEqual(
        ClosestPointOnLine(ray, lineOrigin, lineDirection),
        expectedPoint,
    );
    assert.deepEqual(
        ClosestPointOnLine(ray, lineOrigin, scaledLineDirection),
        expectedPoint,
    );
    assert.deepEqual(
        ClosestPointOnLine(scaledRay, lineOrigin, lineDirection),
        expectedPoint,
    );
    assert.equal(
        ray.ClosestParameterToLine(lineOrigin, scaledLineDirection),
        -1,
    );
});
