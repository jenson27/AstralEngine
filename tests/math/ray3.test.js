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
