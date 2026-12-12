import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "../../src/math/vector3.js";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import {
    EditorTransformToolState,
    TransformTool,
} from "../../src/editor/state/editor-transform-tool-state.js";
import { EditorTransformGizmoInput } from "../../src/editor/viewport/editor-transform-gizmo-input.js";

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
        const dispatchedEvent = {
            ...event,
            type,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            },
        };
        for (const listener of [...(this._listeners.get(type) ?? [])]) {
            listener(dispatchedEvent);
        }
        return dispatchedEvent;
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
        this.ownerDocument = { defaultView: window, activeElement: this };
        this._capturedPointers = new Set();
    }

    setPointerCapture(pointerId) {
        this._capturedPointers.add(pointerId);
    }

    hasPointerCapture(pointerId) {
        return this._capturedPointers.has(pointerId);
    }

    releasePointerCapture(pointerId) {
        if (this._capturedPointers.delete(pointerId)) {
            this.Dispatch("lostpointercapture", { pointerId });
        }
    }
}

function CreateHarness({
    state = PlayModeState.Edit,
    hitAxis = 1,
    beginDragResult = true,
    selectionCurrent = undefined,
    targetResult = undefined,
    targetOverride = undefined,
    beginError = null,
    updateError = null,
    commitError = null,
    cancelError = null,
    dragResult = new Vector3(8, 9, 10),
    snapSettings = { IsEnabled: false },
    gizmoOverrides = {},
} = {}) {
    const window = new EventTargetStub();
    const canvas = new CanvasStub(window);
    const scene = {};
    const target = targetOverride === undefined
        ? {
            Resolve() {
                return targetResult === undefined
                    ? { scene, entityId: "entity-1" }
                    : targetResult;
            },
        }
        : targetOverride;
    let currentState = state;
    let currentSelection =
        selectionCurrent === undefined
            ? { scene, entityId: "entity-1" }
            : selectionCurrent;
    const playModeListeners = new Set();
    const selectionListeners = new Set();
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
                listener(nextState);
            }
        },
    };
    const selection = {
        get Current() {
            return currentSelection;
        },
        Subscribe(listener) {
            selectionListeners.add(listener);
            return () => selectionListeners.delete(listener);
        },
        SetCurrent(nextSelection) {
            currentSelection = nextSelection;
            for (const listener of [...selectionListeners]) {
                listener(nextSelection);
            }
        },
    };
    const hoveredAxes = [];
    const beginDragCalls = [];
    const updateDragCalls = [];
    let endDragCount = 0;
    const gizmo = {
        hitAxis,
        hoveredAxes,
        GetDrawState() {
            return null;
        },
        HitTest(screenX, screenY) {
            this.hitTests.push([screenX, screenY]);
            return this.hitAxis;
        },
        hitTests: [],
        SetHoveredAxis(axis) {
            hoveredAxes.push(axis);
        },
        BeginDrag(...args) {
            beginDragCalls.push(args);
            return beginDragResult;
        },
        EditLabel: "Fake Gizmo",
        UpdateDrag(session, screenX, screenY, isSnapping) {
            updateDragCalls.push([session, screenX, screenY, isSnapping]);
            session.UpdatePosition(new Vector3(
                dragResult.x,
                dragResult.y,
                dragResult.z,
            ));
        },
        EndDrag() {
            endDragCount += 1;
        },
    };
    Object.assign(gizmo, gizmoOverrides);
    const rotateHoveredAxes = [];
    const rotateBeginDragCalls = [];
    const rotateUpdateDragCalls = [];
    let rotateEndDragCount = 0;
    const rotateGizmo = {
        hitAxis,
        hitTests: [],
        GetDrawState() {
            return null;
        },
        HitTest(screenX, screenY) {
            this.hitTests.push([screenX, screenY]);
            return this.hitAxis;
        },
        SetHoveredAxis(axis) {
            rotateHoveredAxes.push(axis);
        },
        BeginDrag(...args) {
            rotateBeginDragCalls.push(args);
            return beginDragResult;
        },
        EditLabel: "Fake Rotate Gizmo",
        UpdateDrag(...args) {
            rotateUpdateDragCalls.push(args);
        },
        EndDrag() {
            rotateEndDragCount += 1;
        },
    };
    const scaleHoveredAxes = [];
    const scaleBeginDragCalls = [];
    const scaleUpdateDragCalls = [];
    let scaleEndDragCount = 0;
    const scaleGizmo = {
        hitAxis,
        hitTests: [],
        GetDrawState() {
            return null;
        },
        HitTest(screenX, screenY) {
            this.hitTests.push([screenX, screenY]);
            return this.hitAxis;
        },
        SetHoveredAxis(axis) {
            scaleHoveredAxes.push(axis);
        },
        BeginDrag(...args) {
            scaleBeginDragCalls.push(args);
            return beginDragResult;
        },
        EditLabel: "Fake Scale Gizmo",
        UpdateDrag(...args) {
            scaleUpdateDragCalls.push(args);
        },
        EndDrag() {
            scaleEndDragCount += 1;
        },
    };
    const gizmos = {
        [TransformTool.Move]: gizmo,
        [TransformTool.Rotate]: rotateGizmo,
        [TransformTool.Scale]: scaleGizmo,
    };
    const toolState = new EditorTransformToolState();
    const sessions = [];
    const warnings = [];
    const errors = [];
    const authoring = {
        BeginTransformDrag(...args) {
            this.beginCalls.push(args);
            if (beginError) {
                throw beginError;
            }
            const session = {
                updates: [],
                commits: 0,
                cancels: 0,
                UpdatePosition(position) {
                    if (updateError) {
                        throw updateError;
                    }
                    this.updates.push(position);
                },
                Commit() {
                    this.commits += 1;
                    if (commitError) {
                        throw commitError;
                    }
                },
                Cancel() {
                    this.cancels += 1;
                    if (cancelError) {
                        throw cancelError;
                    }
                },
            };
            sessions.push(session);
            return session;
        },
        beginCalls: [],
    };
    const input = new EditorTransformGizmoInput({
        canvas,
        gizmos,
        toolState,
        authoring,
        target,
        selection,
        playMode,
        snapSettings,
        logger: {
            Warn: (...args) => warnings.push(args),
            Error: (...args) => errors.push(args),
        },
    });

    return {
        input,
        canvas,
        window,
        scene,
        target,
        selection,
        playMode,
        snapSettings,
        playModeListeners,
        selectionListeners,
        gizmo,
        gizmos,
        rotateGizmo,
        scaleGizmo,
        toolState,
        beginDragCalls,
        updateDragCalls,
        rotateBeginDragCalls,
        rotateUpdateDragCalls,
        rotateHoveredAxes,
        scaleBeginDragCalls,
        scaleUpdateDragCalls,
        scaleHoveredAxes,
        get rotateEndDragCount() {
            return rotateEndDragCount;
        },
        get scaleEndDragCount() {
            return scaleEndDragCount;
        },
        get endDragCount() {
            return endDragCount;
        },
        hoveredAxes,
        sessions,
        authoring,
        warnings,
        errors,
    };
}

test("pointer movement hovers only with no buttons held and pointerleave clears it", () => {
    const harness = CreateHarness();
    harness.input.Mount();

    harness.canvas.Dispatch("pointermove", {
        buttons: 0,
        offsetX: 14,
        offsetY: 25,
    });
    harness.gizmo.hitAxis = 2;
    harness.canvas.Dispatch("pointermove", {
        buttons: 1,
        offsetX: 20,
        offsetY: 30,
    });
    harness.canvas.Dispatch("pointerleave");

    assert.deepEqual(harness.hoveredAxes, [1, null]);
    harness.input.Dispose();
});

test("pointer events route to the active Rotate gizmo", () => {
    const harness = CreateHarness();
    harness.toolState.SetActiveTool(TransformTool.Rotate);
    harness.input.Mount();

    harness.canvas.Dispatch("pointermove", {
        buttons: 0,
        offsetX: 14,
        offsetY: 25,
    });
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 4,
        button: 0,
        altKey: false,
        offsetX: 14,
        offsetY: 25,
    });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 4,
        buttons: 1,
        offsetX: 18,
        offsetY: 27,
    });

    assert.deepEqual(harness.rotateGizmo.hitTests, [[14, 25], [14, 25]]);
    assert.deepEqual(harness.rotateBeginDragCalls, [[1, 14, 25]]);
    assert.equal(harness.authoring.beginCalls[0][2], "Fake Rotate Gizmo");
    assert.equal(harness.rotateUpdateDragCalls.length, 1);
    assert.equal(harness.updateDragCalls.length, 0);
    harness.input.Dispose();
});

test("pointer events route to the active Scale gizmo", () => {
    const harness = CreateHarness();
    harness.toolState.SetActiveTool(TransformTool.Scale);
    harness.input.Mount();

    harness.canvas.Dispatch("pointermove", {
        buttons: 0,
        offsetX: 14,
        offsetY: 25,
    });
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 4,
        button: 0,
        altKey: false,
        offsetX: 14,
        offsetY: 25,
    });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 4,
        buttons: 1,
        offsetX: 18,
        offsetY: 27,
    });

    assert.deepEqual(harness.scaleGizmo.hitTests, [[14, 25], [14, 25]]);
    assert.deepEqual(harness.scaleBeginDragCalls, [[1, 14, 25]]);
    assert.equal(harness.authoring.beginCalls[0][2], "Fake Scale Gizmo");
    assert.equal(harness.scaleUpdateDragCalls.length, 1);
    assert.equal(harness.updateDragCalls.length, 0);
    harness.input.Dispose();
});

test("a tool change cancels the drag and clears hover on all gizmos", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    harness.canvas.Dispatch("pointermove", {
        buttons: 0,
        offsetX: 14,
        offsetY: 25,
    });
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 8,
        button: 0,
        altKey: false,
        offsetX: 14,
        offsetY: 25,
    });

    harness.toolState.SetActiveTool(TransformTool.Rotate);

    assert.equal(harness.sessions[0].cancels, 1);
    assert.equal(harness.sessions[0].commits, 0);
    assert.equal(harness.endDragCount, 1);
    assert.deepEqual(harness.hoveredAxes, [1, null]);
    assert.deepEqual(harness.rotateHoveredAxes, [null]);
    assert.deepEqual(harness.scaleHoveredAxes, [null]);
    harness.input.Dispose();
});

test("W, E, and R shortcuts are not handled by gizmo input", () => {
    const harness = CreateHarness();
    harness.input.Mount();

    for (const code of ["KeyW", "KeyE", "KeyR"]) {
        const event = harness.window.Dispatch("keydown", {
            code,
            target: harness.canvas,
        });
        assert.equal(event.defaultPrevented, false);
        assert.equal(harness.toolState.ActiveTool, TransformTool.Move);
    }
    harness.input.Dispose();
});

test("hover is ignored outside Edit and editor state changes clear it", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    harness.canvas.Dispatch("pointermove", {
        buttons: 0,
        offsetX: 14,
        offsetY: 25,
    });

    harness.playMode.SetState(PlayModeState.Playing);
    harness.canvas.Dispatch("pointermove", {
        buttons: 0,
        offsetX: 18,
        offsetY: 27,
    });
    harness.selection.SetCurrent(null);

    assert.deepEqual(harness.hoveredAxes, [1, null, null]);
    harness.input.Dispose();
});

test("a left press on a hit axis starts a session and captures the pointer", () => {
    const harness = CreateHarness();
    harness.input.Mount();

    const event = harness.canvas.Dispatch("pointerdown", {
        pointerId: 7,
        button: 0,
        altKey: false,
        offsetX: 24,
        offsetY: 36,
    });

    assert.deepEqual(harness.authoring.beginCalls, [
        [harness.scene, "entity-1", "Fake Gizmo"],
    ]);
    assert.deepEqual(harness.beginDragCalls, [[1, 24, 36]]);
    assert.equal(harness.canvas.hasPointerCapture(7), true);
    assert.equal(event.defaultPrevented, true);
    harness.input.Dispose();
});

test("pointerdown uses the resolved target values before BeginDrag", () => {
    const targetScene = {};
    const changedTargetScene = {};
    const targetResult = {
        scene: targetScene,
        entityId: "target-entity",
    };
    const harness = CreateHarness({ targetResult });
    harness.selection.SetCurrent({
        scene: harness.scene,
        entityId: "selection-entity",
    });
    harness.gizmo.BeginDrag = (...args) => {
        harness.beginDragCalls.push(args);
        targetResult.scene = changedTargetScene;
        targetResult.entityId = "changed-entity";
        return true;
    };
    harness.input.Mount();

    harness.canvas.Dispatch("pointerdown", {
        pointerId: 7,
        button: 0,
        altKey: false,
        offsetX: 24,
        offsetY: 36,
    });

    assert.deepEqual(harness.authoring.beginCalls, [
        [targetScene, "target-entity", "Fake Gizmo"],
    ]);
    harness.input.Dispose();
});

const rejectedPointerDownCases = [
    ["a hit test miss", { hitAxis: null }],
    ["Alt plus left", { altKey: true }],
    ["the right button", { button: 2 }],
    ["outside Edit", { state: PlayModeState.Playing }],
    ["a selection outside the active scene", { targetResult: null }],
];

for (const [description, options] of rejectedPointerDownCases) {
    test(`a pointer press does not start a drag for ${description}`, () => {
        const harness = CreateHarness({
            state: options.state,
            hitAxis: options.hitAxis,
            targetResult: options.targetResult,
        });
        harness.input.Mount();

        harness.canvas.Dispatch("pointerdown", {
            pointerId: 3,
            button: options.button ?? 0,
            altKey: options.altKey ?? false,
            offsetX: 10,
            offsetY: 12,
        });

        assert.equal(harness.authoring.beginCalls.length, 0);
        assert.equal(harness.beginDragCalls.length, 0);
        assert.equal(harness.canvas.hasPointerCapture(3), false);
        harness.input.Dispose();
    });
}

test("drag movement updates the session and pointerup commits once", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 5,
        button: 0,
        altKey: false,
        offsetX: 10,
        offsetY: 20,
    });

    harness.canvas.Dispatch("pointermove", {
        pointerId: 99,
        buttons: 1,
        offsetX: 30,
        offsetY: 40,
    });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 5,
        buttons: 1,
        offsetX: 32,
        offsetY: 42,
    });
    harness.canvas.Dispatch("pointerup", { pointerId: 5 });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 5,
        buttons: 1,
        offsetX: 40,
        offsetY: 50,
    });

    assert.equal(harness.sessions[0].updates.length, 1);
    assert.deepEqual(harness.sessions[0].updates[0], new Vector3(8, 9, 10));
    assert.deepEqual(
        harness.updateDragCalls.map(([, x, y]) => [x, y]),
        [[32, 42]],
    );
    assert.equal(harness.sessions[0].commits, 1);
    assert.equal(harness.sessions[0].cancels, 0);
    assert.equal(harness.canvas.hasPointerCapture(5), false);
    assert.equal(harness.endDragCount, 1);
    harness.input.Dispose();
});

test("pointermove sends snapping state from transform settings and Ctrl", () => {
    const cases = [
        { isEnabled: false, ctrlKey: false, expected: false },
        { isEnabled: false, ctrlKey: true, expected: true },
        { isEnabled: true, ctrlKey: false, expected: true },
        { isEnabled: true, ctrlKey: true, expected: false },
    ];

    for (const { isEnabled, ctrlKey, expected } of cases) {
        const harness = CreateHarness({
            snapSettings: { IsEnabled: isEnabled },
        });
        StartDrag(harness);
        harness.canvas.Dispatch("pointermove", {
            pointerId: 5,
            buttons: 1,
            offsetX: 30,
            offsetY: 40,
            ctrlKey,
        });

        assert.equal(harness.updateDragCalls[0][3], expected);
        harness.input.Dispose();
    }
});

test("constructor requires snap settings", () => {
    assert.throws(
        () => CreateHarness({ snapSettings: {} }),
        /EditorTransformGizmoInput requires snap settings\./,
    );
});

test("constructor requires a gizmo target with Resolve", () => {
    assert.throws(
        () => CreateHarness({ targetOverride: {} }),
        (error) => {
            assert.ok(error instanceof TypeError);
            assert.equal(
                error.message,
                "EditorTransformGizmoInput requires a gizmo target.",
            );
            return true;
        },
    );
});

test("constructor requires the shared gizmo drag interface", () => {
    for (const gizmoOverrides of [
        { UpdateDrag: undefined },
        { EditLabel: undefined },
        { EditLabel: "" },
    ]) {
        assert.throws(
            () => CreateHarness({ gizmoOverrides }),
            /EditorTransformGizmoInput requires a gizmo for every transform tool\./,
        );
    }
});

test("pointerdown passes the gizmo edit label to authoring", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 9,
        button: 0,
        altKey: false,
        offsetX: 12,
        offsetY: 14,
    });

    assert.deepEqual(harness.authoring.beginCalls[0], [
        harness.scene,
        "entity-1",
        "Fake Gizmo",
    ]);
    harness.input.Dispose();
});

test("a move that reports the left button released commits the drag", () => {
    const harness = CreateHarness();
    harness.input.Mount();
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 2,
        button: 0,
        altKey: false,
        offsetX: 10,
        offsetY: 20,
    });

    harness.canvas.Dispatch("pointermove", {
        pointerId: 2,
        buttons: 0,
        offsetX: 15,
        offsetY: 24,
    });

    assert.equal(harness.sessions[0].commits, 1);
    assert.equal(harness.sessions[0].cancels, 0);
    harness.input.Dispose();
});

function StartDrag(harness, pointerId = 5) {
    harness.input.Mount();
    harness.canvas.Dispatch("pointerdown", {
        pointerId,
        button: 0,
        altKey: false,
        offsetX: 20,
        offsetY: 30,
    });
}

test("IsDragActive follows the gizmo drag lifecycle", () => {
    const harness = CreateHarness();

    assert.equal(harness.input.IsDragActive, false);
    StartDrag(harness);
    assert.equal(harness.input.IsDragActive, true);

    harness.canvas.Dispatch("pointerup", { pointerId: 5 });
    assert.equal(harness.input.IsDragActive, false);
    harness.input.Dispose();
});

function AssertCanceled(harness, pointerId = 5) {
    assert.equal(harness.sessions[0].commits, 0);
    assert.equal(harness.sessions[0].cancels, 1);
    assert.equal(harness.endDragCount, 1);
    assert.equal(harness.canvas.hasPointerCapture(pointerId), false);
}

test("a chorded right-button move cancels even when the pointer did not move", () => {
    const harness = CreateHarness();
    StartDrag(harness);

    harness.canvas.Dispatch("pointermove", {
        pointerId: 5,
        buttons: 1,
        offsetX: 20,
        offsetY: 30,
    });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 5,
        button: 2,
        buttons: 3,
        offsetX: 20,
        offsetY: 30,
    });

    assert.equal(harness.sessions[0].updates.length, 1);
    AssertCanceled(harness);
    harness.input.Dispose();
});

const dragCancelCases = [
    ["Escape", (harness) => harness.window.Dispatch("keydown", { code: "Escape" })],
    ["window blur", (harness) => harness.window.Dispatch("blur")],
    ["play state change", (harness) => harness.playMode.SetState(PlayModeState.Playing)],
    ["selection change", (harness) => harness.selection.SetCurrent(null)],
    ["pointercancel", (harness) => harness.canvas.Dispatch("pointercancel", { pointerId: 5 })],
    ["lost pointer capture", (harness) => harness.canvas.Dispatch("lostpointercapture", { pointerId: 5 })],
];

for (const [description, cancel] of dragCancelCases) {
    test(`${description} cancels an active drag`, () => {
        const harness = CreateHarness();
        StartDrag(harness);

        cancel(harness);

        AssertCanceled(harness);
        harness.input.Dispose();
    });
}

test("Escape prevents the default action", () => {
    const harness = CreateHarness();
    StartDrag(harness);

    const event = harness.window.Dispatch("keydown", { code: "Escape" });

    assert.equal(event.defaultPrevented, true);
    AssertCanceled(harness);
    harness.input.Dispose();
});

test("a right-button pointerdown for the active pointer cancels the drag", () => {
    const harness = CreateHarness();
    StartDrag(harness);

    harness.canvas.Dispatch("pointerdown", {
        pointerId: 5,
        button: 2,
        buttons: 3,
    });

    AssertCanceled(harness);
    harness.input.Dispose();
});

test("a failed authoring start logs a warning and does not capture the pointer", () => {
    const error = new Error("start failed");
    const harness = CreateHarness({ beginError: error });
    harness.input.Mount();

    harness.canvas.Dispatch("pointerdown", {
        pointerId: 4,
        button: 0,
        altKey: false,
        offsetX: 10,
        offsetY: 12,
    });

    assert.equal(harness.warnings.length, 1);
    assert.equal(
        harness.warnings[0][0],
        "Transform gizmo drag could not start.",
    );
    assert.equal(harness.warnings[0][1], error);
    assert.equal(harness.canvas.hasPointerCapture(4), false);
    assert.equal(harness.endDragCount, 1);
    harness.input.Dispose();
});

test("a gizmo that cannot begin the drag does not start a session", () => {
    const harness = CreateHarness({ beginDragResult: false });
    harness.input.Mount();

    const event = harness.canvas.Dispatch("pointerdown", {
        pointerId: 4,
        button: 0,
        altKey: false,
        offsetX: 10,
        offsetY: 12,
    });

    assert.equal(harness.authoring.beginCalls.length, 0);
    assert.equal(harness.sessions.length, 0);
    assert.equal(harness.canvas.hasPointerCapture(4), false);
    assert.equal(event.defaultPrevented, false);
    harness.input.Dispose();
});

test("a failed session update logs an error and cancels the drag", () => {
    const error = new Error("update failed");
    const harness = CreateHarness({ updateError: error });
    StartDrag(harness);

    harness.canvas.Dispatch("pointermove", {
        pointerId: 5,
        buttons: 1,
        offsetX: 25,
        offsetY: 35,
    });

    assert.equal(harness.errors.length, 1);
    assert.equal(harness.errors[0][0], "Transform gizmo drag failed.");
    assert.equal(harness.errors[0][1], error);
    AssertCanceled(harness);
    harness.input.Dispose();
});

for (const [description, options, endDrag] of [
    [
        "commit",
        { commitError: new Error("commit failed") },
        (harness) => harness.canvas.Dispatch("pointerup", { pointerId: 5 }),
    ],
    [
        "cancel",
        { cancelError: new Error("cancel failed") },
        (harness) => harness.window.Dispatch("blur"),
    ],
]) {
    test(`a failed session ${description} is logged`, () => {
        const harness = CreateHarness(options);
        StartDrag(harness);

        endDrag(harness);

        assert.equal(harness.errors.length, 1);
        assert.equal(
            harness.errors[0][0],
            "Transform gizmo drag could not finish.",
        );
        assert.equal(harness.errors[0][1], options[
            description === "commit" ? "commitError" : "cancelError"
        ]);
        assert.equal(harness.endDragCount, 1);
        harness.input.Dispose();
    });
}

test("Dispose cancels the drag, removes listeners and subscriptions, and is safe twice", () => {
    const harness = CreateHarness();
    StartDrag(harness);
    assert.equal(harness.canvas.ListenerCount(), 6);
    assert.equal(harness.window.ListenerCount(), 2);
    assert.throws(() => harness.input.Mount(), /can only be mounted once/);
    assert.equal(harness.canvas.ListenerCount(), 6);
    assert.equal(harness.window.ListenerCount(), 2);

    harness.input.Dispose();
    harness.input.Dispose();

    AssertCanceled(harness);
    assert.equal(harness.canvas.ListenerCount(), 0);
    assert.equal(harness.window.ListenerCount(), 0);
    assert.equal(harness.playModeListeners.size, 0);
    assert.equal(harness.selectionListeners.size, 0);
    assert.throws(() => harness.input.Mount(), /can only be mounted once/);
});

test("capture failures warn and do not prevent drag completion", () => {
    const captureError = new Error("capture failed");
    const harness = CreateHarness();
    harness.canvas.setPointerCapture = () => {
        throw captureError;
    };
    StartDrag(harness);
    harness.canvas.Dispatch("pointerup", { pointerId: 5 });

    assert.equal(harness.warnings.length, 1);
    assert.equal(
        harness.warnings[0][0],
        "Transform gizmo pointer capture failed.",
    );
    assert.equal(harness.warnings[0][1], captureError);
    assert.equal(harness.sessions[0].commits, 1);
    harness.input.Dispose();
});

test("a pointer release failure warns and still commits", () => {
    const releaseError = new Error("release failed");
    const harness = CreateHarness();
    harness.canvas.hasPointerCapture = () => true;
    harness.canvas.releasePointerCapture = () => {
        throw releaseError;
    };
    StartDrag(harness);
    harness.canvas.Dispatch("pointerup", { pointerId: 5 });

    assert.equal(harness.warnings.length, 1);
    assert.equal(
        harness.warnings[0][0],
        "Transform gizmo pointer release failed.",
    );
    assert.equal(harness.warnings[0][1], releaseError);
    assert.equal(harness.sessions[0].commits, 1);
    harness.input.Dispose();
});

test("a pointerleave does not clear hover during a drag", () => {
    const harness = CreateHarness();
    StartDrag(harness);

    harness.canvas.Dispatch("pointerleave");

    assert.deepEqual(harness.hoveredAxes, []);
    harness.input.Dispose();
});

test("pointer events from another pointer do not end the active drag", () => {
    const harness = CreateHarness();
    StartDrag(harness);

    harness.canvas.Dispatch("pointercancel", { pointerId: 99 });
    harness.canvas.Dispatch("pointerup", { pointerId: 99 });

    assert.equal(harness.sessions[0].cancels, 0);
    assert.equal(harness.sessions[0].commits, 0);
    harness.input.Dispose();
    assert.equal(harness.sessions[0].cancels, 1);
});
