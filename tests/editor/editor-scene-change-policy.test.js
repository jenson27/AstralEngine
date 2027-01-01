import assert from "node:assert/strict";
import test from "node:test";
import {
    EditorSceneChangePolicy,
    SceneAction,
} from "../../src/editor/scene/editor-scene-change-policy.js";

function CreatePolicy(overrides = {}) {
    return new EditorSceneChangePolicy({
        isHistoryBusy: () => false,
        isAuthoringBusy: () => false,
        isWorkspaceBusy: () => false,
        isPlayModeActive: () => false,
        subscribeToPlayMode: () => () => {},
        ...overrides,
    });
}

test("CanChangeScene checks authoring before play mode", () => {
    let isAuthoringBusy = false;
    let isPlayModeActive = false;
    const calls = [];
    const policy = CreatePolicy({
        isAuthoringBusy: () => {
            calls.push("authoring");
            return isAuthoringBusy;
        },
        isPlayModeActive: () => {
            calls.push("playMode");
            return isPlayModeActive;
        },
    });

    assert.equal(policy.CanChangeScene(), true);
    assert.deepEqual(calls, ["authoring", "playMode"]);

    calls.length = 0;
    isAuthoringBusy = true;
    assert.equal(policy.CanChangeScene(), false);
    assert.deepEqual(calls, ["authoring"]);

    calls.length = 0;
    isAuthoringBusy = false;
    isPlayModeActive = true;
    assert.equal(policy.CanChangeScene(), false);
    assert.deepEqual(calls, ["authoring", "playMode"]);
});

test("CanStartPlayMode checks busy state in order", () => {
    let isHistoryBusy = false;
    let isAuthoringBusy = false;
    let isWorkspaceBusy = false;
    const calls = [];
    const policy = CreatePolicy({
        isHistoryBusy: () => {
            calls.push("history");
            return isHistoryBusy;
        },
        isAuthoringBusy: () => {
            calls.push("authoring");
            return isAuthoringBusy;
        },
        isWorkspaceBusy: () => {
            calls.push("workspace");
            return isWorkspaceBusy;
        },
    });

    assert.equal(policy.CanStartPlayMode(), true);
    assert.deepEqual(calls, ["history", "authoring", "workspace"]);

    calls.length = 0;
    isHistoryBusy = true;
    assert.equal(policy.CanStartPlayMode(), false);
    assert.deepEqual(calls, ["history"]);

    calls.length = 0;
    isHistoryBusy = false;
    isAuthoringBusy = true;
    assert.equal(policy.CanStartPlayMode(), false);
    assert.deepEqual(calls, ["history", "authoring"]);

    calls.length = 0;
    isAuthoringBusy = false;
    isWorkspaceBusy = true;
    assert.equal(policy.CanStartPlayMode(), false);
    assert.deepEqual(calls, ["history", "authoring", "workspace"]);
});

test("IsPlayModeActive reads the current play-mode state", () => {
    let isPlayModeActive = false;
    const policy = CreatePolicy({
        isPlayModeActive: () => isPlayModeActive,
    });

    assert.equal(policy.IsPlayModeActive, false);
    isPlayModeActive = true;
    assert.equal(policy.IsPlayModeActive, true);
});

test("GetPlayModeBlockMessage returns each action message only in play mode", () => {
    const messages = new Map([
        [SceneAction.Save, "Stop play mode to save the scene."],
        [SceneAction.Create, "Stop play mode to create a scene."],
        [SceneAction.Open, "Stop play mode to open another scene."],
        [SceneAction.Close, "Stop play mode to close this scene."],
        [SceneAction.Switch, "Stop play mode to switch scenes."],
        [SceneAction.SavePrefab, "Stop play mode to save a prefab."],
        [SceneAction.PlacePrefab, "Stop play mode to place a prefab."],
    ]);
    let isPlayModeActive = false;
    const policy = CreatePolicy({
        isPlayModeActive: () => isPlayModeActive,
    });

    for (const [action, message] of messages) {
        assert.equal(policy.GetPlayModeBlockMessage(action), null);
    }

    isPlayModeActive = true;
    for (const [action, message] of messages) {
        assert.equal(policy.GetPlayModeBlockMessage(action), message);
    }
    assert.equal(policy.GetPlayModeBlockMessage("unknown"), null);
});

test("Subscribe delegates to the play-mode subscription", () => {
    const listener = () => {};
    const unsubscribe = () => {};
    let subscribedListener = null;
    const policy = CreatePolicy({
        subscribeToPlayMode: (value) => {
            subscribedListener = value;
            return unsubscribe;
        },
    });

    assert.equal(policy.Subscribe(listener), unsubscribe);
    assert.equal(subscribedListener, listener);
});
