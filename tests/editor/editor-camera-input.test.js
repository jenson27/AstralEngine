import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { Transform } from "../../src/components/transform.js";
import { MeshRenderer } from "../../src/components/graphics/mesh-renderer.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector3 } from "../../src/math/vector3.js";
import { CreateCubeMesh } from "../../src/graphics/primitives/cube.js";
import { EditorCamera } from "../../src/editor/viewport/editor-camera.js";
import { EditorCameraInput } from "../../src/editor/viewport/editor-camera-input.js";

class EventTargetStub {
    constructor() {
        this._listeners = new Map();
    }

    addEventListener(type, listener) {
        const listeners = this._listeners.get(type) ?? new Set();
        listeners.add(listener);
        this._listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
        this._listeners.get(type)?.delete(listener);
    }

    Dispatch(type, event = {}) {
        for (const listener of [...(this._listeners.get(type) ?? [])]) {
            listener(event);
        }
    }

    ListenerCount() {
        let count = 0;
        for (const listeners of this._listeners.values()) {
            count += listeners.size;
        }
        return count;
    }
}

class CanvasStub extends EventTargetStub {
    constructor(window) {
        super();
        this.ownerDocument = { defaultView: window, activeElement: null };
        this.clientHeight = 100;
        this._capturedPointers = new Set();
    }

    setPointerCapture(pointerId) {
        this._capturedPointers.add(pointerId);
    }

    releasePointerCapture(pointerId) {
        if (this._capturedPointers.delete(pointerId)) {
            this.Dispatch("lostpointercapture", { pointerId });
        }
    }

    hasPointerCapture(pointerId) {
        return this._capturedPointers.has(pointerId);
    }
}

function CreateAnimationFrameScheduler() {
    let nextId = 1;
    const callbacks = new Map();
    const canceledIds = [];

    return {
        Request(callback) {
            const requestId = nextId++;
            callbacks.set(requestId, callback);
            return requestId;
        },
        Cancel(requestId) {
            canceledIds.push(requestId);
            callbacks.delete(requestId);
        },
        RunNextFrame(timestamp) {
            const next = callbacks.entries().next();
            assert.equal(next.done, false, "Expected a pending animation frame.");
            const [requestId, callback] = next.value;
            callbacks.delete(requestId);
            callback(timestamp);
        },
        get PendingCount() {
            return callbacks.size;
        },
        get CanceledCount() {
            return canceledIds.length;
        },
    };
}

function CreateEvent(properties = {}) {
    return {
        ...properties,
        defaultPrevented: false,
        preventDefault() {
            this.defaultPrevented = true;
        },
    };
}

function CreateHarness({
    state = PlayModeState.Edit,
    selectionCurrent = null,
    logger,
    canvasOverrides = {},
} = {}) {
    const window = new EventTargetStub();
    const canvas = Object.assign(new CanvasStub(window), canvasOverrides);
    const scene = {
        IsEntityActiveInHierarchy: () => true,
        EntityManager: {
            GetComponent: () => null,
            HasComponent: () => false,
            IsComponentEnabled: () => true,
        },
    };
    const frameScheduler = CreateAnimationFrameScheduler();
    const camera = new EditorCamera({
        position: new Vector3(1, 2, 3),
        yaw: 0.2,
        pitch: -0.1,
        focusDistance: 10,
    });
    let currentState = state;
    const playModeListeners = new Set();
    const playMode = {
        get State() {
            return currentState;
        },
        Subscribe(listener) {
            playModeListeners.add(listener);
            return () => playModeListeners.delete(listener);
        },
        SetState(nextState) {
            currentState = nextState;
            for (const listener of [...playModeListeners]) {
                listener(playMode, { type: "state", state: nextState });
            }
        },
    };
    const cameras = {
        Find(candidateScene) {
            return candidateScene === scene ? camera : null;
        },
    };
    const sceneManager = { ActiveScene: scene };
    const selection = { Current: selectionCurrent };
    window.requestAnimationFrame = (callback) =>
        frameScheduler.Request(callback);
    window.cancelAnimationFrame = (requestId) =>
        frameScheduler.Cancel(requestId);
    const input = new EditorCameraInput({
        canvas,
        cameras,
        sceneManager,
        playMode,
        selection,
        requestAnimationFrame: window.requestAnimationFrame,
        cancelAnimationFrame: window.cancelAnimationFrame,
        logger,
    });

    return {
        input,
        canvas,
        window,
        camera,
        scene,
        sceneManager,
        selection,
        frameScheduler,
        playMode,
        playModeListeners,
    };
}

function StartRightDrag({ canvas }) {
    canvas.Dispatch(
        "pointerdown",
        CreateEvent({ button: 2, pointerId: 7 }),
    );
}

function MoveRightDrag({ canvas }, movementX = 10) {
    canvas.Dispatch(
        "pointermove",
        CreateEvent({
            pointerId: 7,
            buttons: 2,
            movementX,
            movementY: -5,
        }),
    );
}

function RunFramesForHalfSecond(frameScheduler, startTimestamp = 1000) {
    frameScheduler.RunNextFrame(startTimestamp);
    for (let step = 1; step <= 5; step += 1) {
        frameScheduler.RunNextFrame(startTimestamp + step * 100);
    }
}

function GetDisplacement(camera, startPosition) {
    return camera.Position.Subtract(startPosition);
}

function ConfigureFrameSelection(
    harness,
    { scene = harness.scene, transform, components = new Map() },
) {
    harness.selection.Current = { scene, entityId: "selected-entity" };
    if (scene !== harness.scene) {
        return;
    }

    const componentsByType = new Map(components);
    if (transform) {
        componentsByType.set(Transform, transform);
    }
    harness.scene.IsEntityActiveInHierarchy = (entityId) => {
        assert.equal(entityId, "selected-entity");
        return true;
    };
    harness.scene.EntityManager.HasComponent = (entityId, componentType) => {
        assert.equal(entityId, "selected-entity");
        return componentsByType.has(componentType);
    };
    harness.scene.EntityManager.IsComponentEnabled = (entityId) => {
        assert.equal(entityId, "selected-entity");
        return true;
    };
    harness.scene.EntityManager.GetComponent = (entityId, componentType) => {
        assert.equal(entityId, "selected-entity");
        return componentsByType.get(componentType) ?? null;
    };
}

test("constructor rejects a logger without Warn", () => {
    assert.throws(() => CreateHarness({ logger: {} }), TypeError);
});

test("right drag continues when pointer capture fails", () => {
    const captureError = new Error("capture failed");
    const warnings = [];
    const harness = CreateHarness({
        logger: {
            Warn: (...args) => warnings.push(args),
        },
        canvasOverrides: {
            setPointerCapture() {
                throw captureError;
            },
        },
    });
    const { camera, input } = harness;
    input.Mount();

    StartRightDrag(harness);
    MoveRightDrag(harness);

    assert.notEqual(camera.Yaw, 0.2);
    assert.deepEqual(warnings, [[
        "Editor camera pointer capture failed.",
        captureError,
    ]]);
    input.Dispose();
});

test("drag ends and logs when pointer release fails", () => {
    const releaseError = new Error("release failed");
    const warnings = [];
    const harness = CreateHarness({
        logger: {
            Warn: (...args) => warnings.push(args),
        },
        canvasOverrides: {
            releasePointerCapture() {
                throw releaseError;
            },
        },
    });
    const { camera, canvas, input } = harness;
    input.Mount();
    StartRightDrag(harness);

    canvas.Dispatch(
        "pointerup",
        CreateEvent({ pointerId: 7 }),
    );
    const yaw = camera.Yaw;
    MoveRightDrag(harness, 50);

    assert.equal(camera.Yaw, yaw);
    assert.deepEqual(warnings, [[
        "Editor camera pointer release failed.",
        releaseError,
    ]]);
    input.Dispose();
});

test("right drag looks and keeps the camera position", () => {
    const harness = CreateHarness();
    const { camera, canvas, input } = harness;
    input.Mount();
    const position = camera.Position;

    StartRightDrag(harness);
    MoveRightDrag(harness);

    assert.notEqual(camera.Yaw, 0.2);
    assert.notEqual(camera.Pitch, -0.1);
    assert.deepEqual(camera.Position, position);
    input.Dispose();
});

test("IsLooking follows the right-button camera look lifecycle", () => {
    const { canvas, input } = CreateHarness();

    assert.equal(input.IsLooking, false);
    input.Mount();
    StartRightDrag({ canvas });
    assert.equal(input.IsLooking, true);

    canvas.Dispatch("pointerup", CreateEvent({ pointerId: 7 }));
    assert.equal(input.IsLooking, false);

    input.Dispose();
    assert.equal(input.IsLooking, false);
});

test("IsDragActive follows the camera drag lifecycle", () => {
    const { canvas, input } = CreateHarness();

    assert.equal(input.IsDragActive, false);
    input.Mount();
    StartRightDrag({ canvas });
    assert.equal(input.IsDragActive, true);

    canvas.Dispatch("pointerup", CreateEvent({ pointerId: 7 }));
    assert.equal(input.IsDragActive, false);
    input.Dispose();
});

test("middle drag pans the camera pivot", () => {
    const { camera, canvas, input } = CreateHarness();
    input.Mount();
    const pivot = camera.Pivot;

    canvas.Dispatch(
        "pointerdown",
        CreateEvent({ button: 1, pointerId: 7 }),
    );
    canvas.Dispatch(
        "pointermove",
        CreateEvent({
            pointerId: 7,
            buttons: 4,
            movementX: 10,
            movementY: 6,
        }),
    );

    assert.notDeepEqual(camera.Pivot, pivot);
    input.Dispose();
});

test("Alt and left drag orbits around the focus point", () => {
    const { camera, canvas, input } = CreateHarness();
    input.Mount();
    const pivot = camera.Pivot;
    const focusDistance = camera.FocusDistance;

    canvas.Dispatch(
        "pointerdown",
        CreateEvent({ button: 0, altKey: true, pointerId: 7 }),
    );
    canvas.Dispatch(
        "pointermove",
        CreateEvent({
            pointerId: 7,
            buttons: 1,
            movementX: 10,
            movementY: -5,
        }),
    );

    assert.deepEqual(camera.Pivot, pivot);
    assert.equal(camera.FocusDistance, focusDistance);
    input.Dispose();
});

test("left drag without Alt does nothing", () => {
    const { camera, canvas, input } = CreateHarness();
    input.Mount();
    const position = camera.Position;
    const pivot = camera.Pivot;
    const yaw = camera.Yaw;
    const pitch = camera.Pitch;

    const downEvent = CreateEvent({ button: 0, altKey: false, pointerId: 7 });
    canvas.Dispatch("pointerdown", downEvent);
    canvas.Dispatch(
        "pointermove",
        CreateEvent({
            pointerId: 7,
            buttons: 1,
            movementX: 10,
            movementY: 10,
        }),
    );

    assert.equal(downEvent.defaultPrevented, false);
    assert.deepEqual(camera.Position, position);
    assert.deepEqual(camera.Pivot, pivot);
    assert.equal(camera.Yaw, yaw);
    assert.equal(camera.Pitch, pitch);
    input.Dispose();
});

const dragEndCases = [
    ["pointerup", (harness) =>
        harness.canvas.Dispatch(
            "pointerup",
            CreateEvent({ pointerId: 7 }),
        )],
    ["window blur", (harness) => harness.window.Dispatch("blur")],
    ["released button", (harness) =>
        harness.canvas.Dispatch(
            "pointermove",
            CreateEvent({
                pointerId: 7,
                buttons: 0,
                movementX: 20,
                movementY: 20,
            }),
        )],
    ["play mode change", (harness) =>
        harness.playMode.SetState(PlayModeState.Playing)],
];

for (const [name, endDrag] of dragEndCases) {
    test(`right drag ends on ${name}`, () => {
        const harness = CreateHarness();
        harness.input.Mount();
        StartRightDrag(harness);
        endDrag(harness);
        const yaw = harness.camera.Yaw;
        const pitch = harness.camera.Pitch;

        MoveRightDrag(harness, 50);

        assert.equal(harness.camera.Yaw, yaw);
        assert.equal(harness.camera.Pitch, pitch);
        harness.input.Dispose();
    });
}

test("wheel zoom prevents the default and moves away by one dolly step", () => {
    const { camera, canvas, input } = CreateHarness();
    input.Mount();
    const distance = camera.FocusDistance;
    const event = CreateEvent({ deltaMode: 0, deltaY: 100 });

    canvas.Dispatch("wheel", event);

    assert.equal(event.defaultPrevented, true);
    assert.equal(camera.FocusDistance, distance * 1.1);
    input.Dispose();
});

test("wheel during a right drag changes fly speed using the horizontal delta", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    StartRightDrag(harness);
    const initialSpeed = harness.camera.FlySpeed;
    const initialDistance = harness.camera.FocusDistance;
    const verticalWheelEvent = CreateEvent({ deltaMode: 0, deltaY: 100 });

    harness.canvas.Dispatch("wheel", verticalWheelEvent);

    assert.equal(verticalWheelEvent.defaultPrevented, true);
    assert.equal(harness.camera.FlySpeed, initialSpeed / 1.1);
    assert.equal(harness.camera.FocusDistance, initialDistance);

    const horizontalWheelEvent = CreateEvent({
        deltaMode: 0,
        deltaX: 100,
        deltaY: 0,
    });
    harness.canvas.Dispatch("wheel", horizontalWheelEvent);

    assert.equal(horizontalWheelEvent.defaultPrevented, true);
    assert.equal(harness.camera.FlySpeed, initialSpeed / 1.1 / 1.1);
    assert.equal(harness.camera.FocusDistance, initialDistance);
    harness.input.Dispose();
});

test("pointer and wheel input do nothing outside Edit mode", () => {
    const { camera, canvas, input } = CreateHarness({
        state: PlayModeState.Playing,
    });
    input.Mount();
    const position = camera.Position;
    const pivot = camera.Pivot;
    const distance = camera.FocusDistance;
    const downEvent = CreateEvent({ button: 2, pointerId: 7 });
    const wheelEvent = CreateEvent({ deltaMode: 0, deltaY: 100 });

    canvas.Dispatch("pointerdown", downEvent);
    canvas.Dispatch("wheel", wheelEvent);
    canvas.Dispatch(
        "pointermove",
        CreateEvent({
            pointerId: 7,
            buttons: 2,
            movementX: 10,
            movementY: 10,
        }),
    );

    assert.equal(downEvent.defaultPrevented, false);
    assert.equal(wheelEvent.defaultPrevented, false);
    assert.deepEqual(camera.Position, position);
    assert.deepEqual(camera.Pivot, pivot);
    assert.equal(camera.FocusDistance, distance);
    input.Dispose();
});

test("canvas context menu is always prevented", () => {
    const { canvas, input } = CreateHarness({
        state: PlayModeState.Playing,
    });
    input.Mount();
    const event = CreateEvent();

    canvas.Dispatch("contextmenu", event);

    assert.equal(event.defaultPrevented, true);
    input.Dispose();
});

test("Dispose removes listeners, ends a drag, and is safe twice", () => {
    const harness = CreateHarness();
    const { canvas, input, playModeListeners, window } = harness;
    input.Mount();
    StartRightDrag(harness);

    input.Dispose();
    input.Dispose();

    assert.equal(canvas.ListenerCount(), 0);
    assert.equal(window.ListenerCount(), 0);
    assert.equal(playModeListeners.size, 0);
    assert.equal(canvas.hasPointerCapture(7), false);
    assert.equal(harness.frameScheduler.PendingCount, 0);
    assert.equal(harness.frameScheduler.CanceledCount, 1);

    const yaw = harness.camera.Yaw;
    const distance = harness.camera.FocusDistance;
    MoveRightDrag(harness, 50);
    canvas.Dispatch("wheel", CreateEvent({ deltaY: 100 }));
    assert.equal(harness.camera.Yaw, yaw);
    assert.equal(harness.camera.FocusDistance, distance);
});

test("Mount rejects a second call", () => {
    const { input } = CreateHarness();
    input.Mount();

    assert.throws(() => input.Mount(), /only be mounted once/);
    input.Dispose();
});

test("right drag with W held flies forward for the elapsed frame time", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    const start = harness.camera.Position;
    const forward = harness.camera.Forward;

    StartRightDrag(harness);
    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyW" }));
    harness.frameScheduler.RunNextFrame(1000);
    for (const timestamp of [1100, 1200, 1300, 1400, 1500]) {
        harness.frameScheduler.RunNextFrame(timestamp);
    }

    const displacement = harness.camera.Position.Subtract(start);
    const expected = forward.Scale(harness.camera.FlySpeed * 0.5);
    assert.ok(displacement.Subtract(expected).Length() < 1e-6);
    harness.input.Dispose();
});

test("R makes forward flight three times faster", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    const start = harness.camera.Position;
    const forward = harness.camera.Forward;

    StartRightDrag(harness);
    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyW" }));
    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyR" }));
    RunFramesForHalfSecond(harness.frameScheduler);

    const displacement = GetDisplacement(harness.camera, start);
    const expected = forward.Scale(harness.camera.FlySpeed * 0.5 * 3);
    assert.ok(displacement.Subtract(expected).Length() < 1e-6);
    harness.input.Dispose();
});

for (const [code, direction] of [
    ["Space", 1],
    ["ShiftLeft", -1],
    ["ShiftRight", -1],
]) {
    test(`${code} flies along world Y`, () => {
        const harness = CreateHarness();
        harness.input.Mount();
        const start = harness.camera.Position;

        StartRightDrag(harness);
        harness.window.Dispatch("keydown", CreateEvent({ code }));
        RunFramesForHalfSecond(harness.frameScheduler);

        const displacement = GetDisplacement(harness.camera, start);
        assert.ok(Math.abs(displacement.x) < 1e-6);
        assert.ok(
            Math.abs(
                displacement.y -
                    direction * harness.camera.FlySpeed * 0.5,
            ) < 1e-6,
        );
        assert.ok(Math.abs(displacement.z) < 1e-6);
        harness.input.Dispose();
    });
}

test("Space and either Shift key cancel vertical flight", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    const start = harness.camera.Position;

    StartRightDrag(harness);
    harness.window.Dispatch("keydown", CreateEvent({ code: "Space" }));
    harness.window.Dispatch("keydown", CreateEvent({ code: "ShiftLeft" }));
    RunFramesForHalfSecond(harness.frameScheduler);

    assert.ok(GetDisplacement(harness.camera, start).Length() < 1e-6);
    harness.window.Dispatch("keyup", CreateEvent({ code: "ShiftLeft" }));
    harness.window.Dispatch("keydown", CreateEvent({ code: "ShiftRight" }));
    RunFramesForHalfSecond(harness.frameScheduler, 2000);
    assert.ok(GetDisplacement(harness.camera, start).Length() < 1e-6);
    harness.input.Dispose();
});

test("tracked keys prevent defaults only during a right drag", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    const withoutDrag = CreateEvent({ code: "Space" });

    harness.window.Dispatch("keydown", withoutDrag);

    assert.equal(withoutDrag.defaultPrevented, false);

    StartRightDrag(harness);
    const duringDrag = CreateEvent({ code: "Space" });
    harness.window.Dispatch("keydown", duringDrag);

    assert.equal(duringDrag.defaultPrevented, true);
    harness.input.Dispose();
});

test("keys outside a right drag are ignored and ending the drag clears them", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    const start = harness.camera.Position;

    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyW" }));
    StartRightDrag(harness);
    RunFramesForHalfSecond(harness.frameScheduler);
    assert.ok(GetDisplacement(harness.camera, start).Length() < 1e-6);

    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyW" }));
    RunFramesForHalfSecond(harness.frameScheduler, 2000);
    assert.ok(GetDisplacement(harness.camera, start).Length() > 0);

    harness.canvas.Dispatch(
        "pointermove",
        CreateEvent({ pointerId: 7, buttons: 0, movementX: 0, movementY: 0 }),
    );
    assert.equal(harness.frameScheduler.PendingCount, 0);
    assert.equal(harness.frameScheduler.CanceledCount, 1);

    const afterFirstDrag = harness.camera.Position;
    StartRightDrag(harness);
    RunFramesForHalfSecond(harness.frameScheduler, 3000);
    assert.ok(
        GetDisplacement(harness.camera, afterFirstDrag).Length() < 1e-6,
    );
    harness.input.Dispose();
});

test("keyup stops flight while the right drag stays active", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    StartRightDrag(harness);
    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyW" }));
    harness.frameScheduler.RunNextFrame(1000);
    harness.frameScheduler.RunNextFrame(1100);
    const positionAfterFlight = harness.camera.Position;

    harness.window.Dispatch("keyup", CreateEvent({ code: "KeyW" }));
    for (const timestamp of [1200, 1300, 1400, 1500]) {
        harness.frameScheduler.RunNextFrame(timestamp);
    }

    assert.ok(
        GetDisplacement(harness.camera, positionAfterFlight).Length() < 1e-6,
    );
    harness.input.Dispose();
});

test("F frames the selected entity in the active scene", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    harness.canvas.ownerDocument.activeElement = harness.canvas;
    const worldMatrix = Matrix4.FromTRS(
        new Vector3(8, -3, 12),
        new Vector3(0, 0, 0),
        new Vector3(1, 1, 1),
    );
    ConfigureFrameSelection(harness, { transform: { WorldMatrix: worldMatrix } });

    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyF" }));

    assert.deepEqual(harness.camera.Pivot, new Vector3(8, -3, 12));
    assert.equal(harness.camera.FocusDistance, 5);
    harness.input.Dispose();
});

test("F frames a 4-unit cube using the corrected radius distance", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    harness.canvas.ownerDocument.activeElement = harness.canvas;
    const worldMatrix = Matrix4.FromTRS(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, 0),
        new Vector3(1, 1, 1),
    );
    ConfigureFrameSelection(harness, {
        transform: { WorldMatrix: worldMatrix },
        components: new Map([
            [MeshRenderer, { mesh: CreateCubeMesh(4) }],
        ]),
    });

    harness.window.Dispatch("keydown", CreateEvent({ code: "KeyF" }));

    assert.ok(
        Math.abs(harness.camera.FocusDistance - 4 * Math.sqrt(3)) < 1e-9,
    );
    harness.input.Dispose();
});

const frameKeyRejectionCases = [
    ["Ctrl", { ctrlKey: true }],
    ["Meta", { metaKey: true }],
    ["Alt", { altKey: true }],
    ["a repeated keydown", { repeat: true }],
    ["without canvas focus", { focused: false }],
    ["outside Edit mode", { state: PlayModeState.Playing }],
    ["without a selection", { selected: false }],
    ["a selection in another scene", { selectedSceneMatches: false }],
    ["without a Transform", { hasTransform: false }],
];

for (const [name, options] of frameKeyRejectionCases) {
    test(`F does nothing ${name}`, () => {
        const harness = CreateHarness({ state: options.state });
        harness.input.Mount();
        if (options.focused !== false) {
            harness.canvas.ownerDocument.activeElement = harness.canvas;
        }

        const worldMatrix = Matrix4.FromTRS(
            new Vector3(8, -3, 12),
            new Vector3(0, 0, 0),
            new Vector3(1, 1, 1),
        );
        if (options.selected !== false) {
            ConfigureFrameSelection(harness, {
                scene: options.selectedSceneMatches === false
                    ? {}
                    : harness.scene,
                transform: options.hasTransform === false
                    ? null
                    : { WorldMatrix: worldMatrix },
            });
        }

        const pivot = harness.camera.Pivot;
        const distance = harness.camera.FocusDistance;
        harness.window.Dispatch(
            "keydown",
            CreateEvent({ code: "KeyF", ...options }),
        );

        assert.deepEqual(harness.camera.Pivot, pivot);
        assert.equal(harness.camera.FocusDistance, distance);
        harness.input.Dispose();
    });
}
