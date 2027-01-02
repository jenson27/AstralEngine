import { PlayModeState } from "../scene/editor-play-mode-controller.js";

function IsValidSnapSettings(snapSettings) {
    if (!snapSettings || typeof snapSettings !== "object") {
        return false;
    }

    return (
        "IsEnabled" in snapSettings &&
        "RotationStepDegrees" in snapSettings &&
        "ScaleStep" in snapSettings &&
        typeof snapSettings.SetEnabled === "function" &&
        typeof snapSettings.SetRotationStepDegrees === "function" &&
        typeof snapSettings.SetScaleStep === "function" &&
        typeof snapSettings.Subscribe === "function"
    );
}

function IsValidPlayMode(playMode) {
    if (!playMode || typeof playMode !== "object") {
        return false;
    }

    return (
        "State" in playMode &&
        typeof playMode.Subscribe === "function"
    );
}

function ValidateDependencies({ rootElement, snapSettings, playMode }) {
    if (!rootElement || typeof rootElement.querySelector !== "function") {
        throw new TypeError("Editor snap controls require a root element.");
    }
    if (!IsValidSnapSettings(snapSettings)) {
        throw new TypeError(
            "Editor snap controls require valid snap settings.",
        );
    }
    if (!IsValidPlayMode(playMode)) {
        throw new TypeError("Editor snap controls require valid play mode.");
    }
}

export class EditorSnapControls {
    constructor({ rootElement, snapSettings, playMode }) {
        ValidateDependencies({ rootElement, snapSettings, playMode });

        this._snapButton = rootElement.querySelector(
            '[data-role="scene-snap-toggle"]',
        );
        this._rotationStepSelect = rootElement.querySelector(
            '[data-role="scene-rotation-step"]',
        );
        this._scaleStepSelect = rootElement.querySelector(
            '[data-role="scene-scale-step"]',
        );
        if (
            !this._snapButton ||
            !this._rotationStepSelect ||
            !this._scaleStepSelect
        ) {
            throw new TypeError("Snap controls require all controls.");
        }

        this._snapSettings = snapSettings;
        this._playMode = playMode;
        this._unsubscribers = [];
        this._isMounted = false;
        this._isDisposed = false;
        this._onSnapClick = () =>
            this._snapSettings.SetEnabled(!this._snapSettings.IsEnabled);
        this._onRotationStepChange = () =>
            this._snapSettings.SetRotationStepDegrees(
                Number(this._rotationStepSelect.value),
            );
        this._onScaleStepChange = () =>
            this._snapSettings.SetScaleStep(Number(this._scaleStepSelect.value));
    }

    Mount() {
        if (this._isMounted || this._isDisposed) {
            throw new Error("Editor snap controls can only be mounted once.");
        }

        this._isMounted = true;
        this._snapButton.addEventListener("click", this._onSnapClick);
        this._rotationStepSelect.addEventListener(
            "change",
            this._onRotationStepChange,
        );
        this._scaleStepSelect.addEventListener(
            "change",
            this._onScaleStepChange,
        );
        this._unsubscribers = [
            this._snapSettings.Subscribe(() => this._Render()),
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
        this._snapButton.removeEventListener("click", this._onSnapClick);
        this._rotationStepSelect.removeEventListener(
            "change",
            this._onRotationStepChange,
        );
        this._scaleStepSelect.removeEventListener(
            "change",
            this._onScaleStepChange,
        );
    }

    _Render() {
        if (this._isDisposed) {
            return;
        }

        const isEdit = this._playMode.State === PlayModeState.Edit;
        this._snapButton.setAttribute(
            "aria-pressed",
            String(this._snapSettings.IsEnabled),
        );
        this._snapButton.disabled = !isEdit;
        this._rotationStepSelect.value = String(
            this._snapSettings.RotationStepDegrees,
        );
        this._rotationStepSelect.disabled = !isEdit;
        this._scaleStepSelect.value = String(this._snapSettings.ScaleStep);
        this._scaleStepSelect.disabled = !isEdit;
    }
}
