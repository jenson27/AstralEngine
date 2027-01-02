import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState as sharedPlayModeState } from "../../src/editor/shared/play-mode-state.js";
import { PlayModeState as controllerPlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";

test("controller keeps the shared play-mode state export", () => {
    assert.equal(controllerPlayModeState, sharedPlayModeState);
});
