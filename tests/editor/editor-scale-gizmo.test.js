import assert from "node:assert/strict";
import test from "node:test";
import { Parent } from "../../src/components/parent.js";
import { Transform } from "../../src/components/transform.js";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorCamera } from "../../src/editor/viewport/editor-camera.js";
import { EditorGizmoTarget } from "../../src/editor/viewport/editor-gizmo-target.js";
import { EditorScaleGizmo } from "../../src/editor/viewport/editor-scale-gizmo.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";

const VIEWPORT_WIDTH = 800;
const VIEWPORT_HEIGHT = 600;
const ENTITY_ID = "11111111-1111-4111-8111-111111111111";
const ACTIVE_CAMERA_ID = "22222222-2222-4222-8222-222222222222";

function CreateFixture({
    position = new Vector3(),
    rotation = new Vector3(),
    scale = new Vector3(1, 1, 1),
    camera = new EditorCamera({
        position: new Vector3(0, 0, 10),
        yaw: 0,
        pitch: 0,
    }),
    getSnapStep = () => 0.1,
} = {}) {
    const transform = new Transform();
    transform.position.CopyFrom(position);
    transform.rotation.CopyFrom(rotation);
    transform.scale.CopyFrom(scale);

    const transforms = new Map([[ENTITY_ID, transform]]);
    const parents = new Map();
    const scene = {
        ActiveCameraEntityId: null,
        EntityManager: {
            GetComponent(entityId, componentType) {
                if (componentType === Transform) {
                    return transforms.get(entityId) ?? null;
                }
                if (componentType === Parent) {
                    return parents.get(entityId) ?? null;
                }
                return null;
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
    const selection = { Current: { scene, entityId: ENTITY_ID } };
    const target = new EditorGizmoTarget({
        canvas,
        cameras,
        sceneManager,
        playMode,
        selection,
    });
    const gizmo = new EditorScaleGizmo({ target, getSnapStep });

    return {
        camera,
        gizmo,
        scene,
        target,
        setParent(entityId, parentEntityId) {
            parents.set(entityId, new Parent(parentEntityId));
        },
    };
}

function Project(camera, point) {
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

function GetAxisTip(state, axis) {
    const elements = state.orientation.elements;
    const column = axis * 3;
    return new Vector3(
        state.origin.x + elements[column] * state.axisLength,
        state.origin.y + elements[column + 1] * state.axisLength,
        state.origin.z + elements[column + 2] * state.axisLength,
    );
}

function BeginAxisDrag(gizmo, camera, axis = 0) {
    const state = gizmo.GetDrawState();
    const screenOrigin = Project(camera, state.origin);
    const screenTip = Project(camera, GetAxisTip(state, axis));

    assert.equal(
        gizmo.BeginDrag(axis, screenOrigin.x, screenOrigin.y),
        true,
    );
    return { screenOrigin, screenTip };
}

test("constructor validates dependencies and identifies scale edits", () => {
    const fixture = CreateFixture();

    assert.throws(
        () => new EditorScaleGizmo({ target: {}, getSnapStep: () => 0.1 }),
        TypeError,
    );
    assert.throws(
        () => new EditorScaleGizmo({ target: fixture.target }),
        TypeError,
    );
    assert.throws(
        () =>
            new EditorScaleGizmo({
                target: fixture.target,
                getSnapStep: 0.1,
            }),
        TypeError,
    );
    assert.equal(fixture.gizmo.EditLabel, "Scale Transform");
});

test("draw state has the scale shape, local orientation, and visible center", () => {
    const { camera, gizmo } = CreateFixture();
    const state = gizmo.GetDrawState();

    assert.ok(state);
    assert.strictEqual(gizmo.GetDrawState(), state);
    assert.equal(state.shape, "scale");
    assert.deepEqual(state.origin.ToArray(), [0, 0, 0]);
    assert.deepEqual(state.orientation.elements, [
        1, 0, 0,
        0, 1, 0,
        0, 0, 1,
    ]);
    assert.deepEqual(state.visibleAxes, [true, true, false, true]);
    assert.ok(
        Math.abs(
            state.axisLength -
                100 * camera.GetWorldUnitsPerPixel(10, VIEWPORT_HEIGHT),
        ) <= 1e-6,
    );
});

test("rotated local X follows column zero of the world rotation", () => {
    const { gizmo } = CreateFixture({
        rotation: new Vector3(0, Math.PI / 2, 0),
    });
    const state = gizmo.GetDrawState();
    const elements = state.orientation.elements;

    assert.ok(Math.abs(elements[0]) <= 1e-6);
    assert.ok(Math.abs(elements[1]) <= 1e-6);
    assert.ok(Math.abs(elements[2] + 1) <= 1e-6);
    assert.equal(state.visibleAxes[0], false);
});

test("hit testing gives the center priority and selects visible axis segments", () => {
    const { camera, gizmo } = CreateFixture();
    const state = gizmo.GetDrawState();
    const screenOrigin = Project(camera, state.origin);
    const screenTip = Project(camera, GetAxisTip(state, 0));
    const midpointX = (screenOrigin.x + screenTip.x) / 2;
    const midpointY = (screenOrigin.y + screenTip.y) / 2;

    assert.equal(gizmo.HitTest(screenOrigin.x, screenOrigin.y), 3);
    assert.equal(gizmo.HitTest(midpointX, midpointY), 0);
    assert.equal(gizmo.HitTest(midpointX, midpointY + 20), null);
});

test("the selected active camera is hidden", () => {
    const { gizmo, scene } = CreateFixture();
    scene.ActiveCameraEntityId = ENTITY_ID;

    assert.equal(gizmo.GetDrawState(), null);
});

test("the selected parent of the active camera is hidden", () => {
    const { gizmo, scene, setParent } = CreateFixture();
    scene.ActiveCameraEntityId = ACTIVE_CAMERA_ID;
    setParent(ACTIVE_CAMERA_ID, ENTITY_ID);

    assert.equal(gizmo.GetDrawState(), null);
});

test("axis drag scales outward and inward by the handle length", () => {
    const { camera, gizmo } = CreateFixture();
    const { screenOrigin, screenTip } = BeginAxisDrag(gizmo, camera);
    const deltaX = screenTip.x - screenOrigin.x;
    const deltaY = screenTip.y - screenOrigin.y;
    const out = new Vector3();

    assert.strictEqual(
        gizmo.DragScaleInto(screenTip.x, screenTip.y, false, out),
        out,
    );
    assert.deepEqual(out.ToArray(), [2, 1, 1]);

    gizmo.DragScaleInto(
        screenOrigin.x - deltaX * 0.5,
        screenOrigin.y - deltaY * 0.5,
        false,
        out,
    );
    assert.deepEqual(out.ToArray(), [0.5, 1, 1]);
});

test("axis drag clamps scale magnitude to 0.01", () => {
    const { camera, gizmo } = CreateFixture();
    const { screenOrigin, screenTip } = BeginAxisDrag(gizmo, camera);
    const deltaX = screenTip.x - screenOrigin.x;
    const deltaY = screenTip.y - screenOrigin.y;
    const out = new Vector3();

    gizmo.DragScaleInto(
        screenOrigin.x - deltaX * 2,
        screenOrigin.y - deltaY * 2,
        false,
        out,
    );

    assert.deepEqual(out.ToArray(), [0.01, 1, 1]);
});

test("axis snapping rounds the resulting scale value", () => {
    const { camera, gizmo } = CreateFixture();
    const { screenOrigin, screenTip } = BeginAxisDrag(gizmo, camera);
    const out = new Vector3();

    gizmo.DragScaleInto(
        screenOrigin.x + (screenTip.x - screenOrigin.x) * 0.37,
        screenOrigin.y + (screenTip.y - screenOrigin.y) * 0.37,
        true,
        out,
    );

    assert.deepEqual(out.ToArray(), [1.4, 1, 1]);
});

test("axis drag keeps a negative starting scale negative", () => {
    const { camera, gizmo } = CreateFixture({
        scale: new Vector3(-2, 1, 1),
    });
    const { screenOrigin, screenTip } = BeginAxisDrag(gizmo, camera);
    const out = new Vector3();

    gizmo.DragScaleInto(
        screenOrigin.x + (screenTip.x - screenOrigin.x) * 0.5,
        screenOrigin.y + (screenTip.y - screenOrigin.y) * 0.5,
        false,
        out,
    );

    assert.deepEqual(out.ToArray(), [-3, 1, 1]);
});

test("center drag applies one factor to every axis", () => {
    const { camera, gizmo } = CreateFixture({
        scale: new Vector3(2, 1, 0.5),
    });
    const state = gizmo.GetDrawState();
    const screenOrigin = Project(camera, state.origin);
    const out = new Vector3();

    assert.equal(
        gizmo.BeginDrag(3, screenOrigin.x, screenOrigin.y),
        true,
    );
    gizmo.DragScaleInto(
        screenOrigin.x + 100 * Math.SQRT1_2,
        screenOrigin.y - 100 * Math.SQRT1_2,
        false,
        out,
    );

    assert.deepEqual(out.ToArray(), [4, 2, 1]);
});

test("center snapping rounds the shared scale factor", () => {
    const { camera, gizmo } = CreateFixture({
        scale: new Vector3(2, 1, 0.5),
    });
    const state = gizmo.GetDrawState();
    const screenOrigin = Project(camera, state.origin);
    const out = new Vector3();

    assert.equal(
        gizmo.BeginDrag(3, screenOrigin.x, screenOrigin.y),
        true,
    );
    gizmo.DragScaleInto(
        screenOrigin.x + 37 * Math.SQRT1_2,
        screenOrigin.y - 37 * Math.SQRT1_2,
        true,
        out,
    );

    assert.deepEqual(out.ToArray(), [2.8, 1.4, 0.7]);
});

test("hover state accepts the center and drag state takes priority", () => {
    const { camera, gizmo } = CreateFixture();
    const state = gizmo.GetDrawState();
    const screenOrigin = Project(camera, state.origin);

    gizmo.SetHoveredAxis(3);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 3);

    assert.equal(
        gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y),
        true,
    );
    assert.equal(gizmo.GetDrawState().highlightedAxis, 0);

    gizmo.EndDrag();
    assert.equal(gizmo.GetDrawState().highlightedAxis, 3);

    gizmo.SetHoveredAxis(null);
    assert.equal(gizmo.GetDrawState().highlightedAxis, null);
    assert.throws(() => gizmo.SetHoveredAxis(4), RangeError);
});

test("UpdateDrag sends the calculated scale to the session", () => {
    const { camera, gizmo } = CreateFixture();
    const { screenOrigin, screenTip } = BeginAxisDrag(gizmo, camera);
    const updates = [];
    const session = {
        UpdateScale(scale) {
            updates.push(scale.Clone());
        },
    };

    gizmo.UpdateDrag(
        session,
        screenOrigin.x + (screenTip.x - screenOrigin.x) * 0.5,
        screenOrigin.y + (screenTip.y - screenOrigin.y) * 0.5,
        false,
    );

    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].ToArray(), [1.5, 1, 1]);
});

test("UpdateDrag does nothing when no drag is active", () => {
    const { gizmo } = CreateFixture();
    let updateCount = 0;

    gizmo.UpdateDrag(
        {
            UpdateScale() {
                updateCount += 1;
            },
        },
        100,
        100,
        false,
    );

    assert.equal(updateCount, 0);
    assert.equal(
        gizmo.DragScaleInto(100, 100, false, new Vector3()),
        null,
    );
});

test("BeginDrag rejects a hidden axis", () => {
    const { camera, gizmo } = CreateFixture();
    const screenOrigin = Project(camera, gizmo.GetDrawState().origin);

    assert.equal(gizmo.BeginDrag(2, screenOrigin.x, screenOrigin.y), false);
});
