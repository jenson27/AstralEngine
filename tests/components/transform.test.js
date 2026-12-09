import assert from "node:assert/strict";
import test from "node:test";
import { Transform } from "../../src/components/transform.js";

test("interpolates transforms and follows the shortest quaternion path", () => {
    const transform = new Transform();
    transform.position.Set(0, 2, 4);
    transform.rotation.Set(0, Math.PI - 0.1, 0);
    transform.scale.Set(1, 2, 1);
    transform.CapturePreviousState();

    transform.position.Set(4, 6, 8);
    transform.rotation.Set(0, -Math.PI + 0.1, 0);
    transform.scale.Set(3, 4, 5);

    const state = transform.GetInterpolatedState(0.5);
    const rotationQuaternion = state.rotationQuaternion;

    assert.deepEqual(state.position.ToArray(), [2, 4, 6]);
    assert.deepEqual(state.scale.ToArray(), [2, 3, 3]);
    assert.ok(
        Math.abs(
            Math.hypot(
                rotationQuaternion.x,
                rotationQuaternion.y,
                rotationQuaternion.z,
                rotationQuaternion.w,
            ) - 1,
        ) < 1e-10,
    );
    assert.ok(Math.abs(Math.abs(rotationQuaternion.y) - 1) < 1e-10);
    assert.ok(Math.abs(rotationQuaternion.w) < 1e-10);

    const modelMatrix = transform.GetInterpolatedModelMatrix(0.5);
    assert.deepEqual(
        Array.from(modelMatrix.elements.slice(12, 15)),
        [2, 4, 6],
    );
});

test("snaps interpolation to current values after a discontinuous change", () => {
    const transform = new Transform();
    transform.CapturePreviousState();
    transform.position.Set(10, 3, -2);
    transform.rotation.Set(0.25, 1, 0);
    transform.SnapInterpolationToCurrentState();

    const state = transform.GetInterpolatedState(0.25);

    assert.deepEqual(state.position.ToArray(), [10, 3, -2]);

    const interpolatedMatrix = transform
        .GetInterpolatedModelMatrix(0.25)
        .ToArray();
    const currentMatrix = transform.GetModelMatrix().ToArray();

    for (let index = 0; index < 16; index += 1) {
        assert.ok(
            Math.abs(interpolatedMatrix[index] - currentMatrix[index]) <
                1e-6,
        );
    }
});

test("rejects an interpolation alpha outside the frame interval", () => {
    const transform = new Transform();

    assert.throws(
        () => transform.GetInterpolatedState(1.1),
        /alpha must be between 0 and 1/,
    );
});
