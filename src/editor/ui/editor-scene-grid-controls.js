import { PlayModeState } from "../scene/editor-play-mode-controller.js";

function ValidateDependencies({ rootElement, settings, playMode }) {
    if (!rootElement || typeof rootElement.querySelector !== "function") {
        throw new TypeError("Scene grid controls require a root element.");
    }
    if (
        !settings ||
        typeof settings !== "object" ||
        !("IsVisible" in settings) ||
        !("IsSnapEnabled" in settings) ||
        !("CellSize" in settings) ||
        typeof settings.SetVisible !== "function" ||
        typeof settings.SetSnapEnabled !== "function" ||
        typeof settings.SetCellSize !== "function" ||
        typeof settings.Subscribe !== "function"
    ) {
        throw new TypeError("Scene grid controls require valid settings.");
    }
    if (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode) ||
        typeof playMode.Subscribe !== "function"
    ) {
        throw new TypeError("Scene grid controls require valid play mode.");
    }
}

export class EditorSceneGridControls {
    constructor({ rootElement, settings, playMode }) {
        ValidateDependencies({ rootElement, settings, playMode });

        this._toggleButton = rootElement.querySelector(
            '[data-role="scene-grid-toggle"]',
        );
        this._sizeSelect = rootElement.querySelector(
            '[data-role="scene-grid-size"]',
        );
        this._snapButton = rootElement.querySelector(
            '[data-role="scene-snap-toggle"]',
        );
        if (!this._toggleButton || !this._sizeSelect || !this._snapButton) {
            throw new TypeError("Scene grid controls require all controls.");
        }

        this._settings = settings;
        this._playMode = playMode;
        this._unsubscribers = [];
        this._isMounted = false;
        this._isDisposed = false;
        this._onToggleClick = () =>
            this._settings.SetVisible(!this._settings.IsVisible);
        this._onSnapClick = () =>
            this._settings.SetSnapEnabled(!this._settings.IsSnapEnabled);
        this._onSizeChange = () =>
            this._settings.SetCellSize(Number(this._sizeSelect.value));
    }

    Mount() {
        if (this._isMounted || this._isDisposed) {
            throw new Error("Editor scene grid controls can only be mounted once.");
        }

        this._isMounted = true;
        this._toggleButton.addEventListener("click", this._onToggleClick);
        this._snapButton.addEventListener("click", this._onSnapClick);
        this._sizeSelect.addEventListener("change", this._onSizeChange);
        this._unsubscribers = [
            this._settings.Subscribe(() => this._Render()),
            this._playMode.Subscribe(() => this._Render()),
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
        this._toggleButton.removeEventListener("click", this._onToggleClick);
        this._snapButton.removeEventListener("click", this._onSnapClick);
        this._sizeSelect.removeEventListener("change", this._onSizeChange);
    }

    _Render() {
        if (this._isDisposed) {
            return;
        }

        const isEdit = this._playMode.State === PlayModeState.Edit;
        this._toggleButton.setAttribute(
            "aria-pressed",
            String(this._settings.IsVisible),
        );
        this._toggleButton.disabled = !isEdit;
        this._snapButton.setAttribute(
            "aria-pressed",
            String(this._settings.IsSnapEnabled),
        );
        this._snapButton.disabled = !isEdit;
        this._sizeSelect.value = String(this._settings.CellSize);
        this._sizeSelect.disabled = !isEdit;
    }
}
