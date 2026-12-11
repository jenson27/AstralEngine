import assert from "node:assert/strict";
import test from "node:test";
import { Transform } from "../../src/components/transform.js";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorCamera } from "../../src/editor/viewport/editor-camera.js";
import { EditorGizmoTarget } from "../../src/editor/viewport/editor-gizmo-target.js";
import { EditorRotateGizmo } from "../../src/editor/viewport/editor-rotate-gizmo.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";

const VIEWPORT_WIDTH = 800;
const VIEWPORT_HEIGHT = 600;
const RING_SAMPLES = 64;

function CreateFixture({
    camera = new EditorCamera({
        position: new Vector3(0, 0, 10),
        yaw: 0,
        pitch: 0,
    }),
    getSnapStepDegrees = () => 15,
} = {}) {
    const position = new Vector3();
    const transform = {
        position,
        WorldMatrix: Matrix4.FromTRS(
            position,
            new Vector3(),
            new Vector3(1, 1, 1),
        ),
    };
    const scene = {
        EntityManager: {
            GetComponent(_entityId, componentType) {
                return componentType === Transform ? transform : null;
            },
        },
    };
    const canvas = {
        clientWidth: VIEWPORT_WIDTH,
        clientHeight: VIEWPORT_HEIGHT,
    };
    const cameras = {
        Find(candidateScene) {
            return candidateScene === scene ? camera : null;
        },
    };
    const sceneManager = { ActiveScene: scene };
    const playMode = { State: PlayModeState.Edit };
    const selection = { Current: { scene, entityId: "entity-1" } };
    const target = new EditorGizmoTarget({
        canvas,
        cameras,
        sceneManager,
        playMode,
        selection,
    });

    return {
        camera,
        target,
        gizmo: new EditorRotateGizmo({ target, getSnapStepDegrees }),
    };
}

function ScreenPoint(camera, point) {
    const screen = new Vector2();
    assert.equal(
        camera.WorldToScreenInto(
            point,
            VIEWPORT_WIDTH,
            VIEWPORT_HEIGHT,
            screen,
        ),
        true,
    );
    return screen;
}

function GetZRingStartAndTangent({ camera, gizmo }) {
    const axisLength = gizmo.GetDrawState().axisLength;
    const angle = (2 * Math.PI) / RING_SAMPLES;
    const start = ScreenPoint(
        camera,
        new Vector3(axisLength, 0, 0),
    );
    const next = ScreenPoint(
        camera,
        new Vector3(
            axisLength * Math.cos(angle),
            axisLength * Math.sin(angle),
            0,
        ),
    );
    const tangentX = next.x - start.x;
    const tangentY = next.y - start.y;
    const tangentLength = Math.hypot(tangentX, tangentY);

    return {
        start,
        tangentX: tangentX / tangentLength,
        tangentY: tangentY / tangentLength,
    };
}

function AssertClose(actual, expected, tolerance = 1e-9) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `Expected ${actual} to be close to ${expected}.`,
    );
}

test("constructor validates dependencies and identifies rotate edits", () => {
    const { target } = CreateFixture();

    assert.throws(
        () =>
            new EditorRotateGizmo({
                target: {},
                getSnapStepDegrees: () => 15,
            }),
        TypeError,
    );
    assert.throws(
        () => new EditorRotateGizmo({ target }),
        TypeError,
    );

    const gizmo = new EditorRotateGizmo({
        target,
        getSnapStepDegrees: () => 15,
    });
    assert.equal(gizmo.EditLabel, "Rotate Transform");
});

test("draw state is a reused ring state with all axes visible", () => {
    const { gizmo } = CreateFixture();
    const state = gizmo.GetDrawState();

    assert.equal(state.shape, "ring");
    assert.deepEqual(state.visibleAxes, [true, true, true]);
    assert.strictEqual(gizmo.GetDrawState(), state);
});

test("HitTest returns Z at the shared +X point", () => {
    const { camera, gizmo } = CreateFixture();
    const axisLength = gizmo.GetDrawState().axisLength;
    const point = ScreenPoint(camera, new Vector3(axisLength, 0, 0));

    assert.equal(gizmo.HitTest(point.x, point.y), 2);
});

test("HitTest rejects a point 20 pixels beyond the rings", () => {
    const { camera, gizmo } = CreateFixture();
    const axisLength = gizmo.GetDrawState().axisLength;
    const point = ScreenPoint(
        camera,
        new Vector3(axisLength * 1.2, 0, 0),
    );

    assert.equal(gizmo.HitTest(point.x, point.y), null);
});

test("HitTest ignores the back half of the Y ring", () => {
    const camera = new EditorCamera({
        position: new Vector3(0, 5, 10),
        yaw: 0,
        pitch: -Math.atan2(5, 10),
    });
    const { gizmo } = CreateFixture({ camera });
    const axisLength = gizmo.GetDrawState().axisLength;
    const angle = (3 * Math.PI) / 4;
    const backWorldPoint = new Vector3(
        axisLength * Math.sin(angle),
        0,
        axisLength * Math.cos(angle),
    );
    const backScreenPoint = ScreenPoint(camera, backWorldPoint);

    assert.ok(backWorldPoint.z < 0);
    assert.equal(
        gizmo.HitTest(backScreenPoint.x, backScreenPoint.y),
        null,
    );
});

test("BeginDrag measures tangent distance as radians", () => {
    const fixture = CreateFixture();
    const { gizmo } = fixture;
    const { start, tangentX, tangentY } =
        GetZRingStartAndTangent(fixture);

    assert.equal(gizmo.BeginDrag(2, start.x, start.y), true);
    AssertClose(
        gizmo.DragAngle(
            start.x + 100 * tangentX,
            start.y + 100 * tangentY,
            false,
        ),
        1,
    );
    AssertClose(
        gizmo.DragAngle(
            start.x - 100 * tangentY,
            start.y + 100 * tangentX,
            false,
        ),
        0,
    );
});

test("DragAngle snaps in degrees and returns radians", () => {
    const fixture = CreateFixture();
    const { gizmo } = fixture;
    const { start, tangentX, tangentY } =
        GetZRingStartAndTangent(fixture);

    assert.equal(gizmo.BeginDrag(2, start.x, start.y), true);
    AssertClose(
        gizmo.DragAngle(
            start.x + 100 * tangentX,
            start.y + 100 * tangentY,
            true,
        ),
        Math.PI / 3,
    );
});

test("DragAngle returns null while idle", () => {
    const { gizmo } = CreateFixture();

    assert.equal(gizmo.DragAngle(100, 100, false), null);
});

test("UpdateDrag sends the active axis and angle to the session", () => {
    const fixture = CreateFixture();
    const { gizmo } = fixture;
    const { start, tangentX, tangentY } =
        GetZRingStartAndTangent(fixture);
    const updates = [];
    const session = {
        UpdateRotation(axis, angle) {
            updates.push({ axis, angle });
        },
    };

    assert.equal(gizmo.BeginDrag(2, start.x, start.y), true);
    gizmo.UpdateDrag(
        session,
        start.x + 100 * tangentX,
        start.y + 100 * tangentY,
        false,
    );

    assert.equal(updates.length, 1);
    assert.strictEqual(updates[0].axis, Vector3.UnitZ);
    AssertClose(updates[0].angle, 1);
});

test("UpdateDrag does nothing without an active drag", () => {
    const { gizmo } = CreateFixture();
    let updateCount = 0;

    gizmo.UpdateDrag(
        {
            UpdateRotation() {
                updateCount += 1;
            },
        },
        100,
        100,
        false,
    );

    assert.equal(updateCount, 0);
});

test("hover and active axes control the highlight", () => {
    const fixture = CreateFixture();
    const { gizmo } = fixture;
    const { start } = GetZRingStartAndTangent(fixture);

    gizmo.SetHoveredAxis(1);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 1);

    assert.equal(gizmo.BeginDrag(2, start.x, start.y), true);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 2);

    gizmo.SetHoveredAxis(0);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 2);

    gizmo.EndDrag();
    assert.equal(gizmo.GetDrawState().highlightedAxis, 0);

    gizmo.SetHoveredAxis(null);
    assert.equal(gizmo.GetDrawState().highlightedAxis, null);
    assert.throws(() => gizmo.SetHoveredAxis(3), RangeError);
});
