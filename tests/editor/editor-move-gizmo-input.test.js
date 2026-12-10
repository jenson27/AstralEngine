import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "../../src/math/vector3.js";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorMoveGizmoInput } from "../../src/editor/viewport/editor-move-gizmo-input.js";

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
        this.ownerDocument = { defaultView: window };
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
    beginError = null,
    updateError = null,
    commitError = null,
    cancelError = null,
    dragResult = new Vector3(8, 9, 10),
    snapSettings = { IsSnapEnabled: false, CellSize: 1 },
} = {}) {
    const window = new EventTargetStub();
    const canvas = new CanvasStub(window);
    const scene = {};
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
    const dragToCalls = [];
    let endDragCount = 0;
    const gizmo = {
        hitAxis,
        hoveredAxes,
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
        DragTo(screenX, screenY, outPosition, snapStep) {
            dragToCalls.push([screenX, screenY, outPosition, snapStep]);
            return outPosition.Set(
                dragResult.x,
                dragResult.y,
                dragResult.z,
            );
        },
        EndDrag() {
            endDragCount += 1;
        },
    };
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
                Update(position) {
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
    const input = new EditorMoveGizmoInput({
        canvas,
        gizmo,
        authoring,
        sceneManager: { ActiveScene: scene },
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
        selection,
        playMode,
        snapSettings,
        playModeListeners,
        selectionListeners,
        gizmo,
        beginDragCalls,
        dragToCalls,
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

    assert.deepEqual(harness.authoring.beginCalls, [[harness.scene, "entity-1"]]);
    assert.deepEqual(harness.beginDragCalls, [[1, 24, 36]]);
    assert.equal(harness.canvas.hasPointerCapture(7), true);
    assert.equal(event.defaultPrevented, true);
    harness.input.Dispose();
});

const rejectedPointerDownCases = [
    ["a hit test miss", { hitAxis: null }],
    ["Alt plus left", { altKey: true }],
    ["the right button", { button: 2 }],
    ["outside Edit", { state: PlayModeState.Playing }],
    ["a selection outside the active scene", { otherScene: true }],
];

for (const [description, options] of rejectedPointerDownCases) {
    test(`a pointer press does not start a drag for ${description}`, () => {
        const harness = CreateHarness({
            state: options.state,
            hitAxis: options.hitAxis,
            selectionCurrent: options.otherScene
                ? { scene: {}, entityId: "entity-1" }
                : undefined,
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
    assert.deepEqual(harness.dragToCalls.map(([x, y]) => [x, y]), [[32, 42]]);
    assert.equal(harness.sessions[0].commits, 1);
    assert.equal(harness.sessions[0].cancels, 0);
    assert.equal(harness.canvas.hasPointerCapture(5), false);
    assert.equal(harness.endDragCount, 1);
    harness.input.Dispose();
});

test("pointermove selects snapping from the setting and Ctrl key", () => {
    const cases = [
        { isSnapEnabled: false, ctrlKey: false, expected: null },
        { isSnapEnabled: false, ctrlKey: true, expected: 1 },
        { isSnapEnabled: true, ctrlKey: false, expected: 1 },
        { isSnapEnabled: true, ctrlKey: true, expected: null },
    ];

    for (const { isSnapEnabled, ctrlKey, expected } of cases) {
        const harness = CreateHarness({
            snapSettings: { IsSnapEnabled: isSnapEnabled, CellSize: 1 },
        });
        StartDrag(harness);
        harness.canvas.Dispatch("pointermove", {
            pointerId: 5,
            buttons: 1,
            offsetX: 30,
            offsetY: 40,
            ctrlKey,
        });

        assert.equal(harness.dragToCalls[0][3], expected);
        harness.input.Dispose();
    }
});

test("pointermove uses the current cell size during a drag", () => {
    const snapSettings = { IsSnapEnabled: false, CellSize: 0.5 };
    const harness = CreateHarness({ snapSettings });
    StartDrag(harness);

    harness.canvas.Dispatch("pointermove", {
        pointerId: 5,
        buttons: 1,
        offsetX: 30,
        offsetY: 40,
        ctrlKey: true,
    });
    snapSettings.CellSize = 0.25;
    harness.canvas.Dispatch("pointermove", {
        pointerId: 5,
        buttons: 1,
        offsetX: 31,
        offsetY: 41,
        ctrlKey: true,
    });

    assert.deepEqual(
        harness.dragToCalls.map(([, , , snapStep]) => snapStep),
        [0.5, 0.25],
    );
    harness.input.Dispose();
});

test("constructor requires snap settings with both expected properties", () => {
    assert.throws(
        () => CreateHarness({ snapSettings: { CellSize: 1 } }),
        /EditorMoveGizmoInput requires snap settings\./,
    );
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
    assert.equal(harness.warnings[0][0], "Move gizmo drag could not start.");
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
    assert.equal(harness.errors[0][0], "Move gizmo drag failed.");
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
            "Move gizmo drag could not finish.",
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
        "Move gizmo pointer capture failed.",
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
        "Move gizmo pointer release failed.",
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
