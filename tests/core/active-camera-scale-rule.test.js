import assert from "node:assert/strict";
import test from "node:test";
import { FindActiveCameraScaleViolation } from "../../src/core/scene/active-camera-scale-rule.js";
import { Vector3 } from "../../src/math/vector3.js";

test("treats array scales as malformed", () => {
    assert.deepEqual(
        FindActiveCameraScaleViolation(
            "camera",
            () => null,
            () => [1, 1, 1],
        ),
        { entityId: "camera", kind: "malformed-scale" },
    );
});

test("accepts unit scales throughout the camera ancestor chain", () => {
    const scalesByEntityId = new Map([
        ["camera", new Vector3(1, 1, 1)],
        ["parent", new Vector3(1 + 5e-7, 1, 1)],
    ]);
    const parentByChildId = new Map([["camera", "parent"]]);

    assert.equal(
        FindActiveCameraScaleViolation(
            "camera",
            (entityId) => parentByChildId.get(entityId) ?? null,
            (entityId) => scalesByEntityId.get(entityId),
        ),
        null,
    );
});

test("returns the entity with the first non-unit ancestor scale", () => {
    const scalesByEntityId = new Map([
        ["camera", new Vector3(1, 1, 1)],
        ["parent", new Vector3(2, 1, 1)],
        ["root", new Vector3(3, 1, 1)],
    ]);
    const parentByChildId = new Map([
        ["camera", "parent"],
        ["parent", "root"],
    ]);

    assert.deepEqual(
        FindActiveCameraScaleViolation(
            "camera",
            (entityId) => parentByChildId.get(entityId) ?? null,
            (entityId) => scalesByEntityId.get(entityId),
        ),
        { entityId: "parent", kind: "non-unit-scale" },
    );
});

test("classifies malformed scale data separately from non-unit scale", () => {
    const violation = FindActiveCameraScaleViolation(
        "camera",
        () => null,
        () => null,
    );

    assert.deepEqual(violation, {
        entityId: "camera",
        kind: "malformed-scale",
    });
    assert.deepEqual(
        FindActiveCameraScaleViolation(
            "camera",
            () => null,
            () => new Vector3(Number.NaN, 1, 1),
        ),
        { entityId: "camera", kind: "malformed-scale" },
    );
});

test("detects cycles while walking camera ancestors", () => {
    const parentByChildId = new Map([
        ["camera", "parent"],
        ["parent", "camera"],
    ]);

    assert.throws(
        () =>
            FindActiveCameraScaleViolation(
                "camera",
                (entityId) => parentByChildId.get(entityId),
                () => new Vector3(1, 1, 1),
            ),
        /Parent hierarchy contains a cycle/,
    );
});
