import assert from "node:assert/strict";
import test from "node:test";
import {
    EditorUiStateStore,
    GetBrowserStorage,
} from "../../src/editor/state/editor-ui-state-store.js";

function CreateLogger(warnings) {
    return { Warn: (message) => warnings.push(message) };
}

test("editor UI state store writes and reads JSON", () => {
    const values = new Map();
    const storage = {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
    };
    const store = new EditorUiStateStore(storage);
    const value = { dockSizes: { left: 300 } };

    store.Write("layout.v1", value);

    assert.equal(values.get("astral.editor.layout.v1"), JSON.stringify(value));
    assert.deepEqual(store.Read("layout.v1", null), value);
});

test("editor UI state store returns the fallback for a missing key", () => {
    const store = new EditorUiStateStore({ getItem: () => null });

    assert.deepEqual(store.Read("missing", { default: true }), {
        default: true,
    });
});

test("editor UI state store returns the fallback for invalid JSON", () => {
    const warnings = [];
    const store = new EditorUiStateStore(
        { getItem: () => "{" },
        { logger: CreateLogger(warnings) },
    );

    assert.equal(store.Read("layout.v1", "fallback"), "fallback");
    assert.deepEqual(warnings, []);
});

test("editor UI state store catches storage errors and warns once", () => {
    const warnings = [];
    const storage = {
        getItem() {
            throw new Error("storage read failed");
        },
        setItem() {
            throw new Error("storage write failed");
        },
    };
    const store = new EditorUiStateStore(storage, {
        logger: CreateLogger(warnings),
    });

    assert.equal(store.Read("layout.v1", null), null);
    store.Write("layout.v1", {});
    assert.equal(store.Read("layout.v1", "fallback"), "fallback");
    assert.deepEqual(warnings, [
        "Editor UI state storage is not available. Layout and section states will not be saved.",
    ]);
});

test("editor UI state store handles null storage and warns once", () => {
    const warnings = [];
    const store = new EditorUiStateStore(null, {
        logger: CreateLogger(warnings),
    });

    assert.equal(store.Read("layout.v1", "fallback"), "fallback");
    store.Write("layout.v1", {});
    assert.deepEqual(warnings, [
        "Editor UI state storage is not available. Layout and section states will not be saved.",
    ]);
});

test("GetBrowserStorage returns null when reading localStorage throws", () => {
    const windowObject = Object.defineProperty({}, "localStorage", {
        get() {
            throw new Error("storage unavailable");
        },
    });

    assert.equal(GetBrowserStorage(windowObject), null);
});
