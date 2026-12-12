import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorViewportSelectInput } from "../../src/editor/viewport/editor-viewport-select-input.js";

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
        this.pointerCaptureCalls = [];
    }

    setPointerCapture(pointerId) {
        this.pointerCaptureCalls.push(pointerId);
    }
}

function CreateHarness({
    state = PlayModeState.Edit,
    pickResult = "entity-1",
    pickError = null,
    selectError = null,
    gizmoHit = false,
    logger = { Error() {} },
} = {}) {
    const window = new EventTargetStub();
    const canvas = new CanvasStub(window);
    const scene = {};
    const sceneManager = { ActiveScene: scene };
    const picks = [];
    const selections = [];
    const clears = [];
    const errors = [];
    let pendingPickError = pickError;
    let pendingSelectError = selectError;
    const picker = {
        Pick(x, y) {
            picks.push([x, y]);
            if (pendingPickError) {
                const error = pendingPickError;
                pendingPickError = null;
                throw error;
            }
            return pickResult;
        },
    };
    const existingSelection = { scene, entityId: "existing-entity" };
    let currentSelection = existingSelection;
    const selection = {
        get Current() {
            return currentSelection;
        },
        Select(...args) {
            if (pendingSelectError) {
                const error = pendingSelectError;
                pendingSelectError = null;
                throw error;
            }
            selections.push(args);
            currentSelection = { scene: args[0], entityId: args[1] };
        },
        Clear() {
            clears.push(currentSelection);
            currentSelection = null;
        },
    };
    const playMode = { State: state };
    const input = new EditorViewportSelectInput({
        canvas,
        picker,
        selection,
        sceneManager,
        playMode,
        hitsGizmo: () => gizmoHit,
        logger: {
            Error(message, error) {
                errors.push([message, error]);
                logger.Error(message, error);
            },
        },
    });
    input.Mount();

    return {
        canvas,
        clears,
        errors,
        input,
        picks,
        scene,
        selection,
        selections,
        existingSelection,
        window,
    };
}

function DispatchClick(canvas, {
    pointerId = 1,
    x = 100,
    y = 100,
    releaseX = x + 2,
    releaseY = y,
    button = 0,
    altKey = false,
} = {}) {
    const press = canvas.Dispatch("pointerdown", {
        pointerId,
        button,
        altKey,
        offsetX: x,
        offsetY: y,
    });
    const release = canvas.Dispatch("pointerup", {
        pointerId,
        button,
        offsetX: releaseX,
        offsetY: releaseY,
    });
    return { press, release };
}

test("a short left click selects the picked entity in the active scene", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());

    const events = DispatchClick(harness.canvas);

    assert.deepEqual(harness.picks, [[102, 100]]);
    assert.deepEqual(harness.selections, [[harness.scene, "entity-1"]]);
    assert.equal(events.press.defaultPrevented, false);
    assert.equal(events.release.defaultPrevented, false);
    assert.deepEqual(harness.canvas.pointerCaptureCalls, []);
});

test("a release more than four pixels away does not select", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());

    DispatchClick(harness.canvas, { releaseX: 106 });

    assert.deepEqual(harness.picks, []);
    assert.deepEqual(harness.selections, []);
    assert.deepEqual(harness.clears, []);
});

test("movement beyond four pixels cancels even if the pointer returns", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 1,
        offsetX: 105,
        offsetY: 100,
    });

    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 101,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
    assert.deepEqual(harness.selections, []);
});

test("a drag over empty space keeps the current selection", (t) => {
    const harness = CreateHarness({ pickResult: null });
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 1,
        offsetX: 105,
        offsetY: 100,
    });

    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 105,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
    assert.strictEqual(harness.selection.Current, harness.existingSelection);
    assert.deepEqual(harness.clears, []);
});

test("movement of exactly four pixels cancels the click", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointermove", {
        pointerId: 1,
        offsetX: 104,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 100,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
});

const ignoredClickCases = [
    ["Alt press", {}, { altKey: true }],
    ["right press", {}, { button: 2 }],
    ["press outside Edit", { state: PlayModeState.Playing }, {}],
    ["press on a gizmo handle", { gizmoHit: true }, {}],
];

for (const [caseName, harnessOptions, clickOptions] of ignoredClickCases) {
    test(`does not pick for ${caseName}`, (t) => {
        const harness = CreateHarness(harnessOptions);
        t.after(() => harness.input.Dispose());
        DispatchClick(harness.canvas, clickOptions);

        assert.deepEqual(harness.picks, []);
        assert.deepEqual(harness.selections, []);
        assert.deepEqual(harness.clears, []);
        assert.strictEqual(harness.selection.Current, harness.existingSelection);
    });
}

test("a miss clears the current selection", (t) => {
    const harness = CreateHarness({ pickResult: null });
    t.after(() => harness.input.Dispose());

    DispatchClick(harness.canvas);

    assert.equal(harness.selection.Current, null);
    assert.deepEqual(harness.clears, [harness.existingSelection]);
    assert.deepEqual(harness.selections, []);
});

test("a throwing picker is logged, keeps selection, and handles the next click", (t) => {
    const error = new Error("pick failed");
    const harness = CreateHarness({ pickError: error });
    t.after(() => harness.input.Dispose());

    DispatchClick(harness.canvas, { pointerId: 1 });

    assert.equal(harness.errors.length, 1);
    assert.equal(harness.errors[0][0], "Viewport selection failed.");
    assert.strictEqual(harness.errors[0][1], error);
    assert.strictEqual(harness.selection.Current, harness.existingSelection);
    assert.deepEqual(harness.clears, []);
    assert.deepEqual(harness.selections, []);

    DispatchClick(harness.canvas, { pointerId: 2 });

    assert.deepEqual(harness.selections, [[harness.scene, "entity-1"]]);
});

test("a throwing selection is logged and the input handles the next click", (t) => {
    const error = new Error("select failed");
    const harness = CreateHarness({ selectError: error });
    t.after(() => harness.input.Dispose());

    DispatchClick(harness.canvas, { pointerId: 1 });
    DispatchClick(harness.canvas, { pointerId: 2 });

    assert.equal(harness.errors.length, 1);
    assert.equal(harness.errors[0][0], "Viewport selection failed.");
    assert.strictEqual(harness.errors[0][1], error);
    assert.deepEqual(harness.selections, [[harness.scene, "entity-1"]]);
});

test("pointercancel clears the pending press", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });

    harness.canvas.Dispatch("pointercancel", { pointerId: 1 });
    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 100,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
    assert.deepEqual(harness.selections, []);
});

test("pointerleave clears the pending press", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });

    harness.canvas.Dispatch("pointerleave", { pointerId: 1 });
    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 102,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
    assert.deepEqual(harness.selections, []);
});

test("pointerleave releases the pointer for the next click", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });

    harness.canvas.Dispatch("pointerleave", { pointerId: 1 });
    DispatchClick(harness.canvas, {
        pointerId: 1,
        x: 103,
        releaseX: 106,
    });

    assert.deepEqual(harness.picks, [[106, 100]]);
    assert.deepEqual(harness.selections, [[harness.scene, "entity-1"]]);
});

test("window blur clears the pending press", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });

    harness.window.Dispatch("blur");
    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 100,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
    assert.deepEqual(harness.selections, []);
});

test("overlapping pointers cancel the pending single-click selection", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 2,
        button: 0,
        altKey: false,
        offsetX: 101,
        offsetY: 100,
    });

    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 102,
        offsetY: 100,
    });
    assert.deepEqual(harness.picks, []);
    harness.canvas.Dispatch("pointerup", {
        pointerId: 2,
        offsetX: 102,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
    assert.deepEqual(harness.selections, []);
});

test("selection resumes on a new click after overlapping pointers are up", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 2,
        button: 0,
        altKey: false,
        offsetX: 101,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 100,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointerup", {
        pointerId: 2,
        offsetX: 101,
        offsetY: 100,
    });

    DispatchClick(harness.canvas, { pointerId: 3 });

    assert.deepEqual(harness.picks, [[102, 100]]);
    assert.deepEqual(harness.selections, [[harness.scene, "entity-1"]]);
});

test("a different pointer release does not finish the pending click", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    harness.canvas.Dispatch("pointerdown", {
        pointerId: 1,
        button: 0,
        altKey: false,
        offsetX: 100,
        offsetY: 100,
    });
    harness.canvas.Dispatch("pointerup", {
        pointerId: 2,
        offsetX: 100,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, []);
    harness.canvas.Dispatch("pointerup", {
        pointerId: 1,
        offsetX: 101,
        offsetY: 100,
    });

    assert.deepEqual(harness.picks, [[101, 100]]);
});

test("Dispose removes listeners, is repeatable, and prevents remount", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());

    assert.equal(harness.canvas.ListenerCount(), 5);
    assert.equal(harness.window.ListenerCount(), 1);
    assert.throws(() => harness.input.Mount(), /mounted once/);

    harness.input.Dispose();
    harness.input.Dispose();

    assert.equal(harness.canvas.ListenerCount(), 0);
    assert.equal(harness.window.ListenerCount(), 0);
    assert.throws(() => harness.input.Mount(), /mounted once/);
});

test("constructor checks its dependencies by shape", (t) => {
    const harness = CreateHarness();
    t.after(() => harness.input.Dispose());
    const dependencies = {
        canvas: harness.canvas,
        picker: { Pick() {} },
        selection: { Select() {}, Clear() {} },
        sceneManager: { ActiveScene: harness.scene },
        playMode: { State: PlayModeState.Edit },
        hitsGizmo() {
            return false;
        },
        logger: { Error() {} },
    };
    const invalidDependencies = [
        { ...dependencies, canvas: {} },
        { ...dependencies, picker: {} },
        { ...dependencies, selection: {} },
        { ...dependencies, selection: { Select() {} } },
        { ...dependencies, sceneManager: {} },
        { ...dependencies, playMode: {} },
        { ...dependencies, hitsGizmo: null },
        { ...dependencies, logger: {} },
    ];

    for (const invalid of invalidDependencies) {
        assert.throws(() => new EditorViewportSelectInput(invalid), TypeError);
    }
});
