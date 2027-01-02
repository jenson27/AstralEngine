import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorPlayModeToolbar } from "../../src/editor/ui/editor-play-mode-toolbar.js";

class FakeElement {
    constructor(dataset = {}) {
        this.dataset = dataset;
        this.attributes = new Map();
        this.children = [];
        this.listeners = new Map();
        this.disabled = false;
        this.textContent = "";
        this.title = "";
    }

    append(...elements) {
        this.children.push(...elements);
    }

    querySelector(selector) {
        const playAction = selector.match(/^\[data-play-action="([^"]+)"\]$/)?.[1];
        const role = selector.match(/^\[data-role="([^"]+)"\]$/)?.[1];
        return this.children.find(
            (child) =>
                (playAction !== undefined &&
                    child.dataset.playAction === playAction) ||
                (role !== undefined && child.dataset.role === role),
        ) ?? null;
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    addEventListener(name, listener) {
        const listeners = this.listeners.get(name) ?? new Set();
        listeners.add(listener);
        this.listeners.set(name, listeners);
    }

    removeEventListener(name, listener) {
        this.listeners.get(name)?.delete(listener);
    }

    Dispatch(name, event = {}) {
        let result;
        for (const listener of this.listeners.get(name) ?? []) {
            result = listener({ target: this, currentTarget: this, ...event });
        }
        return result;
    }

    focus() {
        this.isFocused = true;
    }
}

function CreateObservable(value) {
    const listeners = new Set();
    value.listeners = listeners;
    value.Subscribe = function (listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };
    value.Notify = function (change = null) {
        for (const listener of [...listeners]) {
            listener(this, change);
        }
    };
    return value;
}

function CreateHarness(
    state = PlayModeState.Edit,
    documentKind = "scene",
    includePlayStateLabel = true,
) {
    let currentState = state;
    const calls = [];
    const playMode = CreateObservable({
        get State() {
            return currentState;
        },
        Play: async () => {
            calls.push("Play");
            return true;
        },
        Pause() {
            calls.push("Pause");
        },
        Resume() {
            calls.push("Resume");
        },
        Stop() {
            calls.push("Stop");
        },
        Restart: async () => {
            calls.push("Restart");
            return true;
        },
        SetState(nextState) {
            currentState = nextState;
            this.Notify({ type: "state", state: nextState });
        },
        ReportError(message) {
            this.Notify({ type: "error", message });
        },
    });
    const sceneWorkspace = CreateObservable({
        ActiveDocument: { id: "scene-1" },
        IsBusy: false,
    });
    const documentWorkspace = CreateObservable({
        ActiveDocument: { kind: documentKind },
    });
    const commandHistory = CreateObservable({ IsBusy: false });
    const rootElement = new FakeElement();
    const buttons = Object.fromEntries(
        ["play", "pause", "restart"].map((action) => [
            action,
            new FakeElement({ playAction: action }),
        ]),
    );
    const status = new FakeElement({ role: "editor-document-status" });
    const playStateLabel = includePlayStateLabel
        ? new FakeElement({ role: "play-state" })
        : null;
    documentWorkspace.ShowStatusMessage = (message) => {
        status.textContent = message;
    };
    rootElement.append(
        buttons.play,
        buttons.pause,
        buttons.restart,
        ...(playStateLabel ? [playStateLabel] : []),
        status,
    );
    const canvas = new FakeElement();
    const toolbar = new EditorPlayModeToolbar({
        rootElement,
        playMode,
        sceneWorkspace,
        documentWorkspace,
        commandHistory,
        canvas,
    });
    toolbar.Mount();

    return {
        buttons,
        canvas,
        calls,
        commandHistory,
        documentWorkspace,
        playMode,
        playStateLabel,
        rootElement,
        sceneWorkspace,
        status,
        toolbar,
    };
}

test("renders the correct controls in every play mode state", () => {
    const states = [
        PlayModeState.Edit,
        PlayModeState.Starting,
        PlayModeState.Playing,
        PlayModeState.Paused,
    ];

    for (const state of states) {
        const harness = CreateHarness(state);
        const { play, pause, restart } = harness.buttons;
        const isActive =
            state === PlayModeState.Playing || state === PlayModeState.Paused;
        const isStarting = state === PlayModeState.Starting;
        const isPaused = state === PlayModeState.Paused;

        assert.equal(harness.rootElement.dataset.playState, state);
        assert.equal(
            harness.playStateLabel.textContent,
            {
                [PlayModeState.Edit]: "Editing",
                [PlayModeState.Starting]: "Starting",
                [PlayModeState.Playing]: "Playing",
                [PlayModeState.Paused]: "Paused",
            }[state],
        );
        assert.equal(play.dataset.icon, isActive ? "stop" : "play");
        assert.equal(play.textContent, "");
        assert.equal(play.title, isActive ? "Stop" : "Play");
        assert.equal(play.getAttribute("aria-label"), isActive ? "Stop" : "Play");
        assert.equal(play.getAttribute("aria-pressed"), String(isActive));
        assert.equal(play.disabled, isStarting);

        assert.equal(pause.dataset.icon, "pause");
        assert.equal(pause.textContent, "");
        assert.equal(pause.title, isPaused ? "Resume" : "Pause");
        assert.equal(
            pause.getAttribute("aria-label"),
            isPaused ? "Resume" : "Pause",
        );
        assert.equal(pause.getAttribute("aria-pressed"), String(isPaused));
        assert.equal(pause.disabled, !isActive || isStarting);

        assert.equal(restart.dataset.icon, "restart");
        assert.equal(restart.textContent, "");
        assert.equal(restart.title, "Restart");
        assert.equal(restart.getAttribute("aria-label"), "Restart");
        assert.equal(restart.disabled, !isActive || isStarting);
        harness.toolbar.Dispose();
    }
});

test("renders when the play-state label is missing", () => {
    const harness = CreateHarness(PlayModeState.Starting, "scene", false);

    assert.doesNotThrow(() => harness.playMode.SetState(PlayModeState.Playing));
    assert.equal(harness.rootElement.dataset.playState, PlayModeState.Playing);
    harness.toolbar.Dispose();
});

test("rerenders when play mode, active document, or editor work changes", () => {
    const harness = CreateHarness();
    const { play, pause, restart } = harness.buttons;
    harness.playMode.SetState(PlayModeState.Playing);
    assert.equal(harness.rootElement.dataset.playState, PlayModeState.Playing);
    assert.equal(pause.disabled, false);

    harness.commandHistory.IsBusy = true;
    harness.commandHistory.Notify({ type: "busy" });
    assert.equal(play.disabled, true);
    assert.equal(pause.disabled, true);
    assert.equal(restart.disabled, true);

    harness.commandHistory.IsBusy = false;
    harness.commandHistory.Notify({ type: "idle" });
    harness.sceneWorkspace.IsBusy = true;
    harness.sceneWorkspace.Notify({ type: "open-queued" });
    assert.equal(play.disabled, true);
    assert.equal(pause.disabled, true);
    assert.equal(restart.disabled, true);

    harness.sceneWorkspace.IsBusy = false;
    harness.sceneWorkspace.Notify({ type: "open-finished" });
    harness.documentWorkspace.ActiveDocument = {
        kind: "sprite-animation",
    };
    harness.documentWorkspace.Notify({ type: "active-document" });
    assert.equal(play.disabled, true);
    assert.equal(pause.disabled, true);
    assert.equal(restart.disabled, true);

    harness.documentWorkspace.ActiveDocument = { kind: "scene" };
    harness.documentWorkspace.Notify({ type: "active-document" });
    assert.equal(play.disabled, false);
    assert.equal(pause.disabled, false);
    assert.equal(restart.disabled, false);
    harness.toolbar.Dispose();
});

test("disables all controls while a sprite animation tab is active", () => {
    for (const state of Object.values(PlayModeState)) {
        const harness = CreateHarness(state, "sprite-animation");
        assert.equal(harness.buttons.play.disabled, true);
        assert.equal(harness.buttons.pause.disabled, true);
        assert.equal(harness.buttons.restart.disabled, true);
        harness.toolbar.Dispose();
    }
});

test("routes button clicks to the matching play mode command", async () => {
    const cases = [
        [PlayModeState.Edit, ["Play", "Restart"]],
        [PlayModeState.Starting, ["Stop", "Restart"]],
        [PlayModeState.Playing, ["Stop", "Pause", "Restart"]],
        [PlayModeState.Paused, ["Stop", "Resume", "Restart"]],
    ];

    for (const [state, expectedCalls] of cases) {
        const harness = CreateHarness(state);
        await harness.buttons.play.Dispatch("click");
        await harness.buttons.pause.Dispatch("click");
        await harness.buttons.restart.Dispatch("click");
        assert.deepEqual(harness.calls, expectedCalls);
        harness.toolbar.Dispose();
    }
});

test("focuses the canvas after Play and Restart succeed", async () => {
    const playHarness = CreateHarness(PlayModeState.Edit);
    await playHarness.buttons.play.Dispatch("click");
    await Promise.resolve();
    assert.equal(playHarness.canvas.isFocused, true);
    playHarness.toolbar.Dispose();

    const restartHarness = CreateHarness(PlayModeState.Playing);
    await restartHarness.buttons.restart.Dispatch("click");
    await Promise.resolve();
    assert.equal(restartHarness.canvas.isFocused, true);
    restartHarness.toolbar.Dispose();
});

test("does not focus the canvas when Play fails", async () => {
    const harness = CreateHarness();
    harness.playMode.Play = async () => false;

    await harness.buttons.play.Dispatch("click");
    await Promise.resolve();

    assert.equal(harness.canvas.isFocused, undefined);
    harness.toolbar.Dispose();
});

test("shows controller error messages in the document status", () => {
    const harness = CreateHarness();
    harness.playMode.ReportError("Could not start play mode: invalid scene.");
    assert.equal(
        harness.status.textContent,
        "Could not start play mode: invalid scene.",
    );
    harness.toolbar.Dispose();
});

test("Dispose removes click listeners and all workspace subscriptions", () => {
    const harness = CreateHarness();
    harness.toolbar.Dispose();

    for (const button of Object.values(harness.buttons)) {
        assert.equal(button.listeners.get("click")?.size ?? 0, 0);
    }
    assert.equal(harness.playMode.listeners.size, 0);
    assert.equal(harness.sceneWorkspace.listeners.size, 0);
    assert.equal(harness.documentWorkspace.listeners.size, 0);
    assert.equal(harness.commandHistory.listeners.size, 0);

    harness.buttons.play.Dispatch("click");
    harness.playMode.ReportError("Ignored after disposal.");
    assert.deepEqual(harness.calls, []);
    assert.equal(harness.status.textContent, "");
});
