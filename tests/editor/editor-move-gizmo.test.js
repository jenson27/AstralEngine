import assert from "node:assert/strict";
import test from "node:test";
import { EditorCamera } from "../../src/editor/viewport/editor-camera.js";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { Transform } from "../../src/components/transform.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";
import { EditorMoveGizmo } from "../../src/editor/viewport/editor-move-gizmo.js";

function CreateFixture({
    position = new Vector3(0, 0, 0),
    camera = new EditorCamera({
        position: new Vector3(0, 0, 10),
        yaw: 0,
        pitch: 0,
    }),
} = {}) {
    let transform = {
        position: position.Clone(),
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
    const canvas = { clientWidth: 800, clientHeight: 600 };
    const cameras = {
        Find(candidateScene) {
            return candidateScene === scene ? camera : null;
        },
    };
    const sceneManager = { ActiveScene: scene };
    const playMode = { State: PlayModeState.Edit };
    const selection = { Current: { scene, entityId: "entity-1" } };
    const gizmo = new EditorMoveGizmo({
        canvas,
        cameras,
        sceneManager,
        playMode,
        selection,
    });

    return {
        camera,
        cameras,
        canvas,
        gizmo,
        playMode,
        scene,
        sceneManager,
        selection,
        setTransform(value) {
            transform = value;
        },
    };
}

function AssertClose(actual, expected, tolerance = 1e-6) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `Expected ${actual} to be close to ${expected}.`,
    );
}

test("draw state follows the selected entity and reuses its object", () => {
    const { camera, gizmo } = CreateFixture();
    const depth = 10;
    const state = gizmo.GetDrawState();

    assert.ok(state);
    assert.strictEqual(gizmo.GetDrawState(), state);
    assert.deepEqual(state.origin.ToArray(), [0, 0, 0]);
    AssertClose(
        state.axisLength,
        100 * camera.GetWorldUnitsPerPixel(depth, 600),
    );
    assert.deepEqual(state.visibleAxes, [true, true, false]);
    assert.equal(state.highlightedAxis, null);
});

test("draw state is hidden when its scene, selection, camera, or viewport is invalid", () => {
    const hiddenCases = [
        ["outside Edit", (fixture) => {
            fixture.playMode.State = PlayModeState.Playing;
        }],
        ["without a selection", (fixture) => {
            fixture.selection.Current = null;
        }],
        ["for a selection in another scene", (fixture) => {
            fixture.selection.Current = {
                scene: {},
                entityId: "entity-1",
            };
        }],
        ["without a Transform", (fixture) => {
            fixture.setTransform(null);
        }],
        ["without a camera", (fixture) => {
            fixture.cameras.Find = () => null;
        }],
        ["with a zero width", (fixture) => {
            fixture.canvas.clientWidth = 0;
        }],
        ["with a zero height", (fixture) => {
            fixture.canvas.clientHeight = 0;
        }],
    ];

    for (const [caseName, prepare] of hiddenCases) {
        const fixture = CreateFixture();
        prepare(fixture);
        assert.equal(fixture.gizmo.GetDrawState(), null, caseName);
    }
});

test("draw state is hidden for an entity behind or too close to the camera", () => {
    for (const z of [11, 9.95]) {
        const fixture = CreateFixture({ position: new Vector3(0, 0, z) });
        assert.equal(fixture.gizmo.GetDrawState(), null);
    }
});

test("constructor checks dependencies by shape", () => {
    const fixture = CreateFixture();
    const dependencies = {
        canvas: fixture.canvas,
        cameras: fixture.cameras,
        sceneManager: fixture.sceneManager,
        playMode: fixture.playMode,
        selection: fixture.selection,
    };
    const invalidDependencies = [
        { ...dependencies, canvas: {} },
        { ...dependencies, cameras: {} },
        { ...dependencies, sceneManager: {} },
        { ...dependencies, playMode: {} },
        { ...dependencies, selection: {} },
    ];

    for (const invalid of invalidDependencies) {
        assert.throws(() => new EditorMoveGizmo(invalid), TypeError);
    }
});

test("HitTest returns the closest visible arrow within the hover tolerance", () => {
    const { camera, gizmo } = CreateFixture();
    const state = gizmo.GetDrawState();
    const originScreen = new Vector2();
    const xTip = new Vector3(
        state.origin.x + state.axisLength,
        state.origin.y,
        state.origin.z,
    );
    const xTipScreen = new Vector2();

    camera.WorldToScreenInto(state.origin, 800, 600, originScreen);
    camera.WorldToScreenInto(xTip, 800, 600, xTipScreen);

    const midX = (originScreen.x + xTipScreen.x) / 2;
    assert.equal(gizmo.HitTest(midX, originScreen.y), 0);
    assert.equal(gizmo.HitTest(midX, originScreen.y + 20), null);
    assert.equal(gizmo.HitTest(originScreen.x + 5, originScreen.y - 3), 0);
    assert.equal(gizmo.HitTest(originScreen.x + 5, originScreen.y - 5), 0);
});

test("hover highlighting accepts only valid axes and skips hidden axes", () => {
    const { gizmo } = CreateFixture();

    gizmo.SetHoveredAxis(0);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 0);
    gizmo.SetHoveredAxis(2);
    assert.equal(gizmo.GetDrawState().highlightedAxis, null);
    gizmo.SetHoveredAxis(null);
    assert.equal(gizmo.GetDrawState().highlightedAxis, null);

    for (const axis of [-1, 3, "0"]) {
        assert.throws(() => gizmo.SetHoveredAxis(axis), RangeError);
    }
});

test("dragging X moves only X and projects back to the pointer", () => {
    const { camera, gizmo } = CreateFixture();
    const screenOrigin = new Vector2();
    const outPosition = new Vector3();
    const outScreen = new Vector2();
    camera.WorldToScreenInto(
        new Vector3(0, 0, 0),
        800,
        600,
        screenOrigin,
    );

    assert.equal(gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y), true);
    const result = gizmo.DragTo(
        screenOrigin.x + 50,
        screenOrigin.y,
        outPosition,
    );

    assert.strictEqual(result, outPosition);
    assert.ok(result.x > 0);
    AssertClose(result.y, 0);
    AssertClose(result.z, 0);
    assert.equal(
        camera.WorldToScreenInto(result, 800, 600, outScreen),
        true,
    );
    AssertClose(outScreen.x, screenOrigin.x + 50, 0.5);
});

test("dragging X snaps only the dragged coordinate", () => {
    const { camera, gizmo } = CreateFixture();
    const screenOrigin = new Vector2();
    const screenTarget = new Vector2();
    const outPosition = new Vector3();
    camera.WorldToScreenInto(new Vector3(0, 0, 0), 800, 600, screenOrigin);
    camera.WorldToScreenInto(new Vector3(1.37, 0, 0), 800, 600, screenTarget);

    assert.equal(gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y), true);
    const result = gizmo.DragTo(
        screenTarget.x,
        screenTarget.y,
        outPosition,
        0.5,
    );

    assert.equal(result.x, 1.5);
    AssertClose(result.y, 0);
    AssertClose(result.z, 0);
});

test("dragging X with a null snap step keeps its unsnapped position", () => {
    const { camera, gizmo } = CreateFixture();
    const screenOrigin = new Vector2();
    const screenTarget = new Vector2();
    const outPosition = new Vector3();
    camera.WorldToScreenInto(new Vector3(0, 0, 0), 800, 600, screenOrigin);
    camera.WorldToScreenInto(new Vector3(1.37, 0, 0), 800, 600, screenTarget);

    assert.equal(gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y), true);
    const result = gizmo.DragTo(
        screenTarget.x,
        screenTarget.y,
        outPosition,
        null,
    );

    AssertClose(result.x, 1.37);
    AssertClose(result.y, 0);
    AssertClose(result.z, 0);
});

test("dragging X uses the snap helper precision", () => {
    const { camera, gizmo } = CreateFixture();
    const screenOrigin = new Vector2();
    const screenTarget = new Vector2();
    const outPosition = new Vector3();
    camera.WorldToScreenInto(new Vector3(0, 0, 0), 800, 600, screenOrigin);
    camera.WorldToScreenInto(new Vector3(0.27, 0, 0), 800, 600, screenTarget);

    assert.equal(gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y), true);
    const result = gizmo.DragTo(
        screenTarget.x,
        screenTarget.y,
        outPosition,
        0.1,
    );

    assert.equal(result.x, 0.3);
    AssertClose(result.y, 0);
    AssertClose(result.z, 0);
});

test("BeginDrag rejects hidden axes and valid starts replace the active axis", () => {
    const { camera, gizmo } = CreateFixture();
    const screenOrigin = new Vector2();
    camera.WorldToScreenInto(
        new Vector3(0, 0, 0),
        800,
        600,
        screenOrigin,
    );
    gizmo.SetHoveredAxis(1);

    assert.equal(gizmo.BeginDrag(2, screenOrigin.x, screenOrigin.y), false);
    assert.equal(gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y), true);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 0);
    assert.equal(gizmo.BeginDrag(2, screenOrigin.x, screenOrigin.y), false);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 0);
    assert.equal(gizmo.BeginDrag(1, screenOrigin.x, screenOrigin.y), true);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 1);

    gizmo.EndDrag();
    assert.equal(gizmo.DragTo(screenOrigin.x + 50, screenOrigin.y, new Vector3()), null);
    assert.equal(gizmo.GetDrawState().highlightedAxis, 1);
});

test("a hidden active axis does not fall back to the hovered axis", () => {
    const { camera, cameras, gizmo } = CreateFixture();
    const screenOrigin = new Vector2();
    camera.WorldToScreenInto(
        new Vector3(0, 0, 0),
        800,
        600,
        screenOrigin,
    );
    assert.equal(gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y), true);
    gizmo.SetHoveredAxis(1);
    cameras.Find = () => new EditorCamera({
        position: new Vector3(10, 0, 0),
        yaw: Math.PI / 2,
        pitch: 0,
    });

    const state = gizmo.GetDrawState();

    assert.equal(state.visibleAxes[0], false);
    assert.equal(state.visibleAxes[1], true);
    assert.equal(state.highlightedAxis, null);
});

test("dragging keeps the camera captured at BeginDrag", () => {
    const { camera, gizmo, sceneManager } = CreateFixture();
    const screenOrigin = new Vector2();
    camera.WorldToScreenInto(
        new Vector3(0, 0, 0),
        800,
        600,
        screenOrigin,
    );
    assert.equal(gizmo.BeginDrag(0, screenOrigin.x, screenOrigin.y), true);

    sceneManager.ActiveScene = {};
    const result = gizmo.DragTo(
        screenOrigin.x + 50,
        screenOrigin.y,
        new Vector3(),
    );

    assert.ok(result);
    assert.ok(result.x > 0);
});
