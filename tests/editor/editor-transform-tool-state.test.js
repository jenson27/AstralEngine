import assert from "node:assert/strict";
import test from "node:test";
import {
    EditorTransformToolState,
    IsTransformTool,
    TransformTool,
} from "../../src/editor/state/editor-transform-tool-state.js";

test("IsTransformTool recognizes registered tools", () => {
    assert.equal(IsTransformTool("move"), true);
    assert.equal(IsTransformTool("scale"), false);
});

test("transform tool state defaults to Move and notifies on change", () => {
    const state = new EditorTransformToolState();
    const changes = [];
    state.Subscribe((current) => changes.push(current.ActiveTool));

    assert.equal(state.ActiveTool, TransformTool.Move);
    assert.equal(state.SetActiveTool(TransformTool.Rotate), true);
    assert.equal(state.ActiveTool, TransformTool.Rotate);
    assert.deepEqual(changes, [TransformTool.Rotate]);
});

test("setting the active tool to its current value returns false", () => {
    const state = new EditorTransformToolState();
    let notifications = 0;
    state.Subscribe(() => notifications++);

    assert.equal(state.SetActiveTool(TransformTool.Move), false);
    assert.equal(notifications, 0);
});

test("transform tool state rejects an unknown tool", () => {
    const state = new EditorTransformToolState();

    assert.throws(() => state.SetActiveTool("scale"), RangeError);
});
