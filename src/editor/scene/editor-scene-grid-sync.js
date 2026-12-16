import { AstralLogger } from "../../diagnostics/logger.js";
import { PlayModeState } from "./editor-play-mode-controller.js";

function IsInvalidSettings(settings) {
    return (
        !settings ||
        typeof settings !== "object" ||
        !("IsVisible" in settings) ||
        !("CellSize" in settings) ||
        typeof settings.Subscribe !== "function"
    );
}

function IsInvalidPlayMode(playMode) {
    return (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode) ||
        typeof playMode.Subscribe !== "function"
    );
}

function IsInvalidLogger(logger) {
    return (
        !logger ||
        (typeof logger !== "object" && typeof logger !== "function") ||
        typeof logger.Error !== "function"
    );
}

function ValidateDependencies({
    settings,
    playMode,
    setGridVisible,
    setGridCellSize,
    logger,
}) {
    if (IsInvalidSettings(settings)) {
        throw new TypeError("Scene grid sync requires valid settings.");
    }
    if (IsInvalidPlayMode(playMode)) {
        throw new TypeError("Scene grid sync requires valid play mode.");
    }
    if (typeof setGridVisible !== "function") {
        throw new TypeError("Scene grid visibility callback must be a function.");
    }
    if (typeof setGridCellSize !== "function") {
        throw new TypeError("Scene grid cell size callback must be a function.");
    }
    if (IsInvalidLogger(logger)) {
        throw new TypeError("Scene grid sync requires a logger.");
    }
}

export class EditorSceneGridSync {
    constructor({
        settings,
        playMode,
        setGridVisible,
        setGridCellSize,
        logger = AstralLogger,
    }) {
        ValidateDependencies({
            settings,
            playMode,
            setGridVisible,
            setGridCellSize,
            logger,
        });

        this._settings = settings;
        this._playMode = playMode;
        this._setGridVisible = setGridVisible;
        this._setGridCellSize = setGridCellSize;
        this._logger = logger;
        this._unsubscribeSettings = null;
        this._unsubscribePlayMode = null;
        this._isMounted = false;
        this._isDisposed = false;
    }

    Mount() {
        if (this._isMounted || this._isDisposed) {
            throw new Error("Editor scene grid sync can only be mounted once.");
        }

        this._isMounted = true;
        this._unsubscribeSettings = this._settings.Subscribe(() =>
            this._Apply(),
        );
        this._unsubscribePlayMode = this._playMode.Subscribe(() =>
            this._Apply(),
        );
        this._Apply();
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._unsubscribeSettings?.();
        this._unsubscribeSettings = null;
        this._unsubscribePlayMode?.();
        this._unsubscribePlayMode = null;
    }

    _Apply() {
        if (this._isDisposed) {
            return;
        }

        try {
            this._setGridVisible(
                this._settings.IsVisible &&
                    this._playMode.State === PlayModeState.Edit,
            );
            this._setGridCellSize(this._settings.CellSize);
        } catch (error) {
            this._logger.Error("Scene grid update failed.", error);
        }
    }
}
