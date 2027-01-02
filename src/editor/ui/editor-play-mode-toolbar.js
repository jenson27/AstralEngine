import { PlayModeState } from "../scene/editor-play-mode-controller.js";

export class EditorPlayModeToolbar {
    constructor({
        rootElement,
        playMode,
        sceneWorkspace,
        documentWorkspace,
        commandHistory,
        canvas = null,
    }) {
        this._root = rootElement;
        this._playMode = playMode;
        this._sceneWorkspace = sceneWorkspace;
        this._documentWorkspace = documentWorkspace;
        this._commandHistory = commandHistory;
        this._canvas = canvas;
        this._playButton = rootElement.querySelector(
            '[data-play-action="play"]',
        );
        this._pauseButton = rootElement.querySelector(
            '[data-play-action="pause"]',
        );
        this._restartButton = rootElement.querySelector(
            '[data-play-action="restart"]',
        );
        this._playStateLabel = rootElement.querySelector(
            '[data-role="play-state"]',
        );
        this._unsubscribers = [];
        this._isMounted = false;
        this._isDisposed = false;
        this._onPlayModeChange = (_playMode, change) => {
            if (change?.type === "error") {
                this._documentWorkspace.ShowStatusMessage(change.message);
            }
            this._Render();
        };
        this._onWorkspaceChange = () => this._Render();
        this._onPlayClick = () => {
            if (this._playMode.State === PlayModeState.Edit) {
                void this._PlayAndFocusCanvas();
                return;
            }
            void this._playMode.Stop();
        };
        this._onPauseClick = () => {
            if (this._playMode.State === PlayModeState.Playing) {
                this._playMode.Pause();
            } else if (this._playMode.State === PlayModeState.Paused) {
                this._playMode.Resume();
            }
        };
        this._onRestartClick = () => void this._RestartAndFocusCanvas();
    }

    Mount() {
        if (this._isMounted || this._isDisposed) {
            throw new Error("Editor play mode toolbar can only be mounted once.");
        }

        this._isMounted = true;
        this._playButton?.addEventListener("click", this._onPlayClick);
        this._pauseButton?.addEventListener("click", this._onPauseClick);
        this._restartButton?.addEventListener("click", this._onRestartClick);
        this._unsubscribers = [
            this._playMode.Subscribe(this._onPlayModeChange),
            this._sceneWorkspace.Subscribe(this._onWorkspaceChange),
            this._documentWorkspace.Subscribe(this._onWorkspaceChange),
            this._commandHistory.Subscribe(this._onWorkspaceChange),
        ];
        this._Render();
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        for (const unsubscribe of this._unsubscribers) {
            unsubscribe();
        }
        this._unsubscribers.length = 0;
        this._playButton?.removeEventListener("click", this._onPlayClick);
        this._pauseButton?.removeEventListener("click", this._onPauseClick);
        this._restartButton?.removeEventListener("click", this._onRestartClick);
    }

    async _PlayAndFocusCanvas() {
        if (await this._playMode.Play()) {
            this._canvas?.focus();
        }
    }

    async _RestartAndFocusCanvas() {
        if (await this._playMode.Restart()) {
            this._canvas?.focus();
        }
    }

    _Render() {
        if (this._isDisposed) {
            return;
        }

        const state = this._playMode.State;
        if (this._playStateLabel) {
            this._playStateLabel.textContent = {
                [PlayModeState.Edit]: "Editing",
                [PlayModeState.Starting]: "Starting",
                [PlayModeState.Playing]: "Playing",
                [PlayModeState.Paused]: "Paused",
            }[state];
        }
        const isActive =
            state === PlayModeState.Playing || state === PlayModeState.Paused;
        const isPaused = state === PlayModeState.Paused;
        const canUse =
            this._documentWorkspace.ActiveDocument?.kind === "scene" &&
            Boolean(this._sceneWorkspace.ActiveDocument) &&
            !this._commandHistory.IsBusy &&
            !this._sceneWorkspace.IsBusy;

        this._root.dataset.playState = state;
        this._RenderPlayButton(state, isActive, canUse);
        this._RenderPauseButton(isActive, isPaused, canUse);
        this._RenderRestartButton(isActive, canUse);
    }

    _RenderPlayButton(state, isActive, canUse) {
        if (!this._playButton) {
            return;
        }

        this._playButton.dataset.icon = isActive ? "stop" : "play";
        this._playButton.textContent = "";
        this._playButton.title = isActive ? "Stop" : "Play";
        this._playButton.setAttribute(
            "aria-label",
            isActive ? "Stop" : "Play",
        );
        this._playButton.setAttribute("aria-pressed", String(isActive));
        this._playButton.disabled = !canUse || state === PlayModeState.Starting;
    }

    _RenderPauseButton(isActive, isPaused, canUse) {
        if (!this._pauseButton) {
            return;
        }

        this._pauseButton.dataset.icon = "pause";
        this._pauseButton.textContent = "";
        this._pauseButton.title = isPaused ? "Resume" : "Pause";
        this._pauseButton.setAttribute(
            "aria-label",
            isPaused ? "Resume" : "Pause",
        );
        this._pauseButton.setAttribute("aria-pressed", String(isPaused));
        this._pauseButton.disabled = !canUse || !isActive;
    }

    _RenderRestartButton(isActive, canUse) {
        if (!this._restartButton) {
            return;
        }

        this._restartButton.dataset.icon = "restart";
        this._restartButton.textContent = "";
        this._restartButton.title = "Restart";
        this._restartButton.setAttribute("aria-label", "Restart");
        this._restartButton.disabled = !canUse || !isActive;
    }
}
