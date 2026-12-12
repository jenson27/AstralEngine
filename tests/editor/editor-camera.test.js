import assert from "node:assert/strict";
import test from "node:test";
import { Camera } from "../../src/components/graphics/camera.js";
import { EditorCamera } from "../../src/editor/viewport/editor-camera.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Ray3 } from "../../src/math/ray3.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";

const MAX_PITCH = Math.PI / 2 - 0.01;

function CreateCamera(overrides = {}) {
    return new EditorCamera({
        position: new Vector3(0, 0, 0),
        yaw: 0,
        pitch: 0,
        ...overrides,
    });
}

function AssertVectorClose(actual, expected, tolerance = 1e-6) {
    assert.ok(
        Math.abs(actual.x - expected.x) <= tolerance,
        `Expected ${actual.x} to be close to ${expected.x}.`,
    );
    assert.ok(
        Math.abs(actual.y - expected.y) <= tolerance,
        `Expected ${actual.y} to be close to ${expected.y}.`,
    );
    assert.ok(
        Math.abs(actual.z - expected.z) <= tolerance,
        `Expected ${actual.z} to be close to ${expected.z}.`,
    );
}

function AssertMatrixClose(actual, expected, tolerance = 1e-6) {
    const actualElements = actual.elements;
    const expectedElements = expected.elements;
    assert.equal(actualElements.length, expectedElements.length);
    for (let index = 0; index < expectedElements.length; index += 1) {
        assert.ok(
            Math.abs(actualElements[index] - expectedElements[index]) <= tolerance,
            `Expected matrix value ${actualElements[index]} to be close to ${expectedElements[index]}.`,
        );
    }
}

function AssertVector2Close(actual, expected, tolerance = 1e-6) {
    assert.ok(
        Math.abs(actual.x - expected.x) <= tolerance,
    );
    assert.ok(
        Math.abs(actual.y - expected.y) <= tolerance,
    );
}

function AssertWorldMatrixMatchesCamera(camera) {
    const worldMatrix = camera.GetView().worldMatrix;

    AssertVectorClose(Vector3.FromArray(worldMatrix.elements, 12), camera.Position);
    AssertVectorClose(
        new Vector3(
            -worldMatrix.elements[8],
            -worldMatrix.elements[9],
            -worldMatrix.elements[10],
        ),
        camera.Forward,
    );
}

test("FromWorldMatrix restores the position, angles, and world matrix", () => {
    const worldMatrix = Matrix4.FromTRS(
        new Vector3(1, 2, 3),
        new Vector3(0.3, 1.2, 0),
        new Vector3(1, 1, 1),
    );

    const camera = EditorCamera.FromWorldMatrix(worldMatrix);

    AssertVectorClose(camera.Position, new Vector3(1, 2, 3));
    assert.ok(Math.abs(camera.Pitch - 0.3) <= 1e-6);
    assert.ok(Math.abs(camera.Yaw - 1.2) <= 1e-6);
    AssertMatrixClose(camera.GetView().worldMatrix, worldMatrix);
});

test("FromWorldMatrix derives its orientation from the forward column and drops roll", () => {
    const position = new Vector3(2, -1, 4);
    const sourceMatrix = Matrix4.FromTRS(
        position,
        new Vector3(0.3, 1.2, 0.8),
        new Vector3(1, 1, 1),
    );
    const forwardLength = Math.hypot(
        sourceMatrix.elements[8],
        sourceMatrix.elements[9],
        sourceMatrix.elements[10],
    );
    const forward = [
        -sourceMatrix.elements[8] / forwardLength,
        -sourceMatrix.elements[9] / forwardLength,
        -sourceMatrix.elements[10] / forwardLength,
    ];
    const pitch = Math.asin(Math.max(-1, Math.min(1, forward[1])));
    const yaw = Math.atan2(-forward[0], -forward[2]);
    const expectedWorldMatrix = Matrix4.FromTRS(
        position,
        new Vector3(pitch, yaw, 0),
        new Vector3(1, 1, 1),
    );

    const camera = EditorCamera.FromWorldMatrix(sourceMatrix);

    assert.ok(Math.abs(camera.Pitch - pitch) <= 1e-6);
    assert.ok(Math.abs(camera.Yaw - yaw) <= 1e-6);
    AssertMatrixClose(camera.GetView().worldMatrix, expectedWorldMatrix);
});

test("the negated world matrix forward column equals Forward", () => {
    const camera = EditorCamera.FromWorldMatrix(
        Matrix4.FromTRS(
            new Vector3(0, 0, 0),
            new Vector3(0.7, -0.25, 0),
            new Vector3(1, 1, 1),
        ),
    );
    const worldMatrix = camera.GetView().worldMatrix;

    AssertVectorClose(
        new Vector3(
            -worldMatrix.elements[8],
            -worldMatrix.elements[9],
            -worldMatrix.elements[10],
        ),
        camera.Forward,
    );
});

test("Look keeps position and Orbit keeps pivot and distance", () => {
    const camera = CreateCamera();
    const position = camera.Position;

    camera.Look(100, 20);

    AssertVectorClose(camera.Position, position);

    const pivot = camera.Pivot;
    const focusDistance = camera.FocusDistance;
    const positionBeforeOrbit = camera.Position;

    camera.Orbit(-30, 15);

    AssertVectorClose(camera.Pivot, pivot);
    assert.equal(camera.FocusDistance, focusDistance);
    assert.notDeepEqual(camera.Position, positionBeforeOrbit);
});

test("Look clamps pitch to both limits", () => {
    const camera = CreateCamera();

    camera.Look(0, -10000);
    assert.equal(camera.Pitch, MAX_PITCH);

    camera.Look(0, 20000);
    assert.equal(camera.Pitch, -MAX_PITCH);
});

test("Pan moves the pivot along right and up using the perspective field of view", () => {
    const camera = CreateCamera();
    const pivot = camera.Pivot;
    const unitsPerPixel =
        (2 * camera.FocusDistance * Math.tan(Math.PI / 6)) / 100;

    camera.Pan(4, 3, 100);

    AssertVectorClose(
        camera.Pivot,
        new Vector3(
            pivot.x - 4 * unitsPerPixel,
            pivot.y + 3 * unitsPerPixel,
            pivot.z,
        ),
    );
});

test("Pan rejects a viewport height that is not greater than zero", () => {
    const camera = CreateCamera();

    assert.throws(() => camera.Pan(0, 0, 0), RangeError);
});

test("Dolly scales focus distance and clamps it to both limits", () => {
    const camera = CreateCamera();
    const pivot = camera.Pivot;

    camera.Dolly(1);
    assert.equal(camera.FocusDistance, 11);
    AssertVectorClose(camera.Pivot, pivot);

    const nearCamera = CreateCamera({ focusDistance: 0.2 });
    nearCamera.Dolly(-10000);
    assert.equal(nearCamera.FocusDistance, 0.1);

    const farCamera = CreateCamera({ focusDistance: 10 });
    farCamera.Dolly(10000);
    assert.equal(farCamera.FocusDistance, 1000);
});

test("Fly moves position and pivot together and triples fast movement", () => {
    const normalCamera = CreateCamera();
    const fastCamera = CreateCamera();
    const positionBefore = normalCamera.Position;
    const pivotBefore = normalCamera.Pivot;

    normalCamera.Fly(
        { forward: 1, right: 0, up: 0 },
        1,
        false,
    );
    fastCamera.Fly(
        { forward: 1, right: 0, up: 0 },
        1,
        true,
    );

    const positionDelta = normalCamera.Position.Subtract(positionBefore);
    const pivotDelta = normalCamera.Pivot.Subtract(pivotBefore);
    const fastDelta = fastCamera.Position.Subtract(positionBefore);

    AssertVectorClose(positionDelta, pivotDelta);
    AssertVectorClose(fastDelta, positionDelta.Scale(3));
});

test("Fly normalizes diagonal input", () => {
    const camera = CreateCamera();

    camera.Fly(
        { forward: 1, right: 1, up: 0 },
        1,
        false,
    );

    const component = 5 / Math.sqrt(2);
    AssertVectorClose(camera.Position, new Vector3(component, 0, -component));
    assert.ok(Math.abs(camera.Position.Length() - 5) <= 1e-6);
});

test("ChangeFlySpeed raises speed for a negative step and clamps both limits", () => {
    const camera = CreateCamera();

    camera.ChangeFlySpeed(-1);
    assert.equal(camera.FlySpeed, 5.5);

    camera.ChangeFlySpeed(-10000);
    assert.equal(camera.FlySpeed, 100);

    camera.ChangeFlySpeed(10000);
    assert.equal(camera.FlySpeed, 0.1);
});

test("Frame copies the point, sets the frame distance, and keeps the angles", () => {
    const camera = CreateCamera({
        yaw: 0.6,
        pitch: -0.2,
        focusDistance: 20,
    });
    const point = new Vector3(3, 4, 5);
    const yaw = camera.Yaw;
    const pitch = camera.Pitch;

    camera.Frame(point);
    point.x = 100;

    AssertVectorClose(camera.Pivot, new Vector3(3, 4, 5));
    assert.equal(camera.FocusDistance, 5);
    assert.equal(camera.Yaw, yaw);
    assert.equal(camera.Pitch, pitch);
});

test("Frame uses the supplied radius and the camera field of view", () => {
    const camera = CreateCamera();

    camera.Frame(new Vector3(1, 2, 3), 1);

    assert.ok(Math.abs(camera.FocusDistance - 2) < 1e-12);
});

test("Frame uses the default distance for a zero radius", () => {
    const camera = CreateCamera();

    camera.Frame(new Vector3(1, 2, 3), 0);

    assert.equal(camera.FocusDistance, 5);
});

test("Frame rejects a non-finite radius", () => {
    const camera = CreateCamera();

    assert.throws(
        () => camera.Frame(new Vector3(1, 2, 3), Infinity),
        TypeError,
    );
});

test("Frame rejects a plain-array point with TypeError", () => {
    const camera = CreateCamera();

    assert.throws(
        () => camera.Frame([1, 2, 3]),
        {
            name: "TypeError",
            message: "Editor camera frame point must be a Vector3.",
        },
    );
});

test("GetView returns one frozen view object with a configured Camera", () => {
    const camera = CreateCamera();
    const view = camera.GetView();

    assert.strictEqual(camera.GetView(), view);
    assert.equal(Object.isFrozen(view), true);
    assert.ok(view.camera instanceof Camera);
    assert.equal(view.camera.projectionType, "perspective");
    assert.equal(view.camera.fieldOfView, Math.PI / 3);
    assert.equal(view.camera.orthographicSize, 5);
    assert.equal(view.camera.nearPlane, 0.1);
    assert.equal(view.camera.farPlane, 1000);
});

test("Position, Pivot, and Forward getters return independent copies", () => {
    const camera = CreateCamera({ yaw: 0.4, pitch: 0.2 });
    const position = camera.Position;
    const pivot = camera.Pivot;
    const forward = camera.Forward;

    position.x = 100;
    pivot.y = 100;
    forward.z = 100;

    assert.notEqual(camera.Position.x, 100);
    assert.notEqual(camera.Pivot.y, 100);
    assert.notEqual(camera.Forward.z, 100);
    assert.notStrictEqual(camera.Position, position);
    assert.notStrictEqual(camera.Pivot, pivot);
    assert.notStrictEqual(camera.Forward, forward);
});

test("CopyPositionInto writes to and returns the supplied vector", () => {
    const camera = CreateCamera({
        position: new Vector3(1, 2, 3),
    });
    const out = new Vector3();

    assert.strictEqual(camera.CopyPositionInto(out), out);
    AssertVectorClose(out, new Vector3(1, 2, 3));
    assert.strictEqual(camera.CopyPositionInto(out), out);
});

test("the constructor clamps pitch and focus distance", () => {
    const camera = CreateCamera({
        pitch: Math.PI,
        focusDistance: 2000,
    });

    assert.equal(camera.Pitch, MAX_PITCH);
    assert.equal(camera.FocusDistance, 1000);
});

test("the constructor rejects non-finite values with RangeError", () => {
    const invalidConfigurations = [
        { position: new Vector3(NaN, 0, 0), yaw: 0, pitch: 0 },
        { position: new Vector3(0, Infinity, 0), yaw: 0, pitch: 0 },
        { position: new Vector3(0, 0, -Infinity), yaw: 0, pitch: 0 },
        { position: new Vector3(0, 0, 0), yaw: NaN, pitch: 0 },
        { position: new Vector3(0, 0, 0), yaw: 0, pitch: Infinity },
        {
            position: new Vector3(0, 0, 0),
            yaw: 0,
            pitch: 0,
            focusDistance: -Infinity,
        },
    ];

    for (const configuration of invalidConfigurations) {
        assert.throws(
            () => new EditorCamera(configuration),
            RangeError,
        );
    }
});

test("the constructor rejects a plain-array position with TypeError", () => {
    assert.throws(
        () => new EditorCamera({ position: [0, 0, 0], yaw: 0, pitch: 0 }),
        {
            name: "TypeError",
            message: "Editor camera position must be a Vector3.",
        },
    );
});

test("pose changes update the cached world matrix in place", () => {
    const camera = CreateCamera();
    const view = camera.GetView();
    const worldMatrix = view.worldMatrix;
    const poseChanges = [
        () => camera.Look(1, 2),
        () => camera.Orbit(2, -1),
        () => camera.Pan(1, 2, 100),
        () => camera.Dolly(1),
        () => camera.Fly({ forward: 1, right: 0, up: 1 }, 0.1, false),
        () => camera.Frame(new Vector3(1, 2, 3)),
    ];

    for (const poseChange of poseChanges) {
        poseChange();

        assert.strictEqual(camera.GetView(), view);
        assert.strictEqual(view.worldMatrix, worldMatrix);
        AssertWorldMatrixMatchesCamera(camera);
    }
});

test("ScreenPointToRayInto maps the center and corner pixels", () => {
    const camera = CreateCamera({
        position: new Vector3(1, 2, 3),
        yaw: 0.4,
        pitch: -0.2,
    });
    const ray = new Ray3();

    assert.strictEqual(
        camera.ScreenPointToRayInto(400, 300, 800, 600, ray),
        ray,
    );
    AssertVectorClose(ray.origin, camera.Position);
    AssertVectorClose(ray.direction, camera.Forward);

    camera.ScreenPointToRayInto(0, 0, 800, 600, ray);

    const right = new Vector3(
        Math.cos(camera.Yaw),
        0,
        -Math.sin(camera.Yaw),
    );
    const up = right.Cross(camera.Forward);
    const tanHalf = Math.tan(Math.PI / 6);
    const expectedDirection = camera.Forward
        .Add(right.Scale(-tanHalf * (800 / 600)))
        .Add(up.Scale(tanHalf))
        .Normalize();

    AssertVectorClose(ray.direction, expectedDirection);
});

test("WorldToScreenInto projects forward points and round-trips screen rays", () => {
    const camera = CreateCamera({
        position: new Vector3(1, 2, 3),
        yaw: 0.4,
        pitch: -0.2,
    });
    const screen = new Vector2();
    const forwardPoint = camera.Position.Add(
        camera.Forward.Scale(10),
    );

    assert.equal(
        camera.WorldToScreenInto(forwardPoint, 800, 600, screen),
        true,
    );
    AssertVector2Close(screen, new Vector2(400, 300));
    assert.ok(
        Math.abs(camera.GetViewDepth(forwardPoint) - 10) <= 1e-6,
    );

    const ray = new Ray3();
    camera.ScreenPointToRayInto(123, 456, 800, 600, ray);
    const pointOnRay = ray.origin.Add(ray.direction.Scale(7));

    assert.equal(
        camera.WorldToScreenInto(pointOnRay, 800, 600, screen),
        true,
    );
    AssertVector2Close(screen, new Vector2(123, 456));
});

test("WorldToScreenInto rejects points behind the near plane", () => {
    const camera = CreateCamera({
        position: new Vector3(1, 2, 3),
        yaw: 0.4,
        pitch: -0.2,
    });
    const position = camera.Position;
    const forward = camera.Forward;
    const screen = new Vector2();

    assert.equal(
        camera.WorldToScreenInto(
            position.Subtract(forward),
            800,
            600,
            screen,
        ),
        false,
    );
    assert.equal(
        camera.WorldToScreenInto(
            position.Add(forward.Scale(0.05)),
            800,
            600,
            screen,
        ),
        false,
    );
});

test("GetWorldUnitsPerPixel uses the perspective field of view", () => {
    const camera = CreateCamera();
    const expected = (2 * 10 * Math.tan(Math.PI / 6)) / 600;

    assert.equal(camera.GetWorldUnitsPerPixel(10, 600), expected);
});

test("projection helpers reject invalid viewport sizes", () => {
    const camera = CreateCamera();
    const ray = new Ray3();
    const screen = new Vector2();
    const point = new Vector3(0, 0, -10);
    const error = {
        name: "RangeError",
        message: "Viewport size must be greater than zero.",
    };

    for (const [width, height] of [[0, 600], [800, 0]]) {
        assert.throws(
            () => camera.ScreenPointToRayInto(
                0,
                0,
                width,
                height,
                ray,
            ),
            error,
        );
        assert.throws(
            () => camera.WorldToScreenInto(
                point,
                width,
                height,
                screen,
            ),
            error,
        );
    }

    assert.throws(
        () => camera.GetWorldUnitsPerPixel(10, 0),
        error,
    );
});

test("projection helpers leave the camera pose and world matrix unchanged", () => {
    const camera = CreateCamera({
        position: new Vector3(1, 2, 3),
        yaw: 0.4,
        pitch: -0.2,
    });
    const view = camera.GetView();
    const worldMatrix = view.worldMatrix;
    const matrixBefore = Array.from(worldMatrix.elements);
    const positionBefore = camera.Position;
    const pivotBefore = camera.Pivot;
    const forwardBefore = camera.Forward;
    const ray = new Ray3();
    const screen = new Vector2();

    camera.ScreenPointToRayInto(123, 456, 800, 600, ray);
    camera.GetViewDepth(
        positionBefore.Add(forwardBefore.Scale(10)),
    );
    camera.GetWorldUnitsPerPixel(10, 600);
    camera.WorldToScreenInto(
        positionBefore.Add(forwardBefore.Scale(10)),
        800,
        600,
        screen,
    );

    assert.strictEqual(camera.GetView(), view);
    assert.strictEqual(view.worldMatrix, worldMatrix);
    assert.deepEqual(Array.from(worldMatrix.elements), matrixBefore);
    AssertVectorClose(camera.Position, positionBefore);
    AssertVectorClose(camera.Pivot, pivotBefore);
    AssertVectorClose(camera.Forward, forwardBefore);
});
