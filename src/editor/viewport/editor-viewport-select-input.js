import { AstralLogger } from "../../diagnostics/logger.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { GetCanvasWindow, SetEventListeners } from "./viewport-input.js";

const CLICK_TOLERANCE_PIXELS = 4;

function IsWithinClickTolerance(press, x, y) {
    return Math.hypot(x - press.x, y - press.y) < CLICK_TOLERANCE_PIXELS;
}

function ValidateSelectionDependencies({
    picker,
    selection,
    sceneManager,
    playMode,
}) {
    if (!picker || typeof picker.Pick !== "function") {
        throw new TypeError("EditorViewportSelectInput requires a picker.");
    }
    if (
        !selection ||
        typeof selection.Select !== "function" ||
        typeof selection.Clear !== "function"
    ) {
        throw new TypeError("EditorViewportSelectInput requires a selection.");
    }
    if (
        !sceneManager ||
        typeof sceneManager !== "object" ||
        !("ActiveScene" in sceneManager)
    ) {
        throw new TypeError(
            "EditorViewportSelectInput requires a scene manager with ActiveScene.",
        );
    }
    if (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode)
    ) {
        throw new TypeError(
            "EditorViewportSelectInput requires play mode with State.",
        );
    }
}

function ValidateDependencies({
    canvas,
    picker,
    selection,
    sceneManager,
    playMode,
    hitsGizmo,
    logger,
}) {
    if (
        !canvas ||
        typeof canvas.addEventListener !== "function" ||
        typeof canvas.removeEventListener !== "function"
    ) {
        throw new TypeError(
            "EditorViewportSelectInput requires a canvas event target.",
        );
    }

    const window = GetCanvasWindow(canvas, "EditorViewportSelectInput");

    ValidateSelectionDependencies({
        picker,
        selection,
        sceneManager,
        playMode,
    });

    if (typeof hitsGizmo !== "function") {
        throw new TypeError(
            "EditorViewportSelectInput requires a gizmo hit test.",
        );
    }
    if (
        !logger ||
        (typeof logger !== "object" && typeof logger !== "function") ||
        typeof logger.Error !== "function"
    ) {
        throw new TypeError("EditorViewportSelectInput requires a logger.");
    }

    return window;
}

export class EditorViewportSelectInput {
    constructor({
        canvas,
        picker,
        selection,
        sceneManager,
        playMode,
        hitsGizmo,
        logger = AstralLogger,
    }) {
        this._window = ValidateDependencies({
            canvas,
            picker,
            selection,
            sceneManager,
            playMode,
            hitsGizmo,
            logger,
        });
        this._canvas = canvas;
        this._picker = picker;
        this._selection = selection;
        this._sceneManager = sceneManager;
        this._playMode = playMode;
        this._hitsGizmo = hitsGizmo;
        this._logger = logger;
        this._press = null;
        this._activePointerIds = new Set();
        this._isMultiPointerGesture = false;
        this._hasMounted = false;
        this._isDisposed = false;
        this._eventListeners = [
            [canvas, "pointerdown", (event) => this._HandlePointerDown(event)],
            [canvas, "pointermove", (event) => this._HandlePointerMove(event)],
            [canvas, "pointerup", (event) => this._HandlePointerUp(event)],
            [
                canvas,
                "pointercancel",
                (event) => this._HandlePointerCancel(event),
            ],
            [canvas, "pointerleave", (event) => this._HandlePointerCancel(event)],
            [this._window, "blur", () => this._HandleBlur()],
        ];
    }

    Mount() {
        if (this._hasMounted || this._isDisposed) {
            throw new Error(
                "EditorViewportSelectInput can only be mounted once.",
            );
        }

        this._hasMounted = true;
        SetEventListeners(this._eventListeners, true);
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._HandleBlur();
        if (!this._hasMounted) {
            return;
        }

        SetEventListeners(this._eventListeners, false);
    }

    _HandlePointerDown(event) {
        if (
            this._playMode.State !== PlayModeState.Edit ||
            event.button !== 0 ||
            event.altKey ||
            this._hitsGizmo(event.offsetX, event.offsetY)
        ) {
            return;
        }

        if (this._activePointerIds.has(event.pointerId)) {
            return;
        }

        if (
            this._activePointerIds.size > 0 ||
            this._isMultiPointerGesture
        ) {
            this._activePointerIds.add(event.pointerId);
            this._isMultiPointerGesture = true;
            this._press = null;
            return;
        }

        this._activePointerIds.add(event.pointerId);
        this._press = {
            pointerId: event.pointerId,
            x: event.offsetX,
            y: event.offsetY,
        };
    }

    _HandlePointerMove(event) {
        const press = this._press;
        if (!press || press.pointerId !== event.pointerId) {
            return;
        }

        if (!IsWithinClickTolerance(press, event.offsetX, event.offsetY)) {
            this._press = null;
        }
    }

    _HandlePointerUp(event) {
        const press = this._press;
        const matchesPress = press?.pointerId === event.pointerId;
        this._activePointerIds.delete(event.pointerId);

        if (matchesPress) {
            this._press = null;
            if (
                !this._isMultiPointerGesture &&
                IsWithinClickTolerance(press, event.offsetX, event.offsetY)
            ) {
                this._SelectAt(event.offsetX, event.offsetY);
            }
        }

        this._ResetMultiPointerGestureIfIdle();
    }

    _SelectAt(x, y) {
        try {
            const entityId = this._picker.Pick(x, y);
            if (entityId !== null) {
                this._selection.Select(
                    this._sceneManager.ActiveScene,
                    entityId,
                );
            } else {
                this._selection.Clear();
            }
        } catch (error) {
            this._logger.Error("Viewport selection failed.", error);
        }
    }

    // Also runs on pointerleave: the canvas does not capture the pointer, so a release outside it never arrives.
    _HandlePointerCancel(event) {
        this._press = null;
        this._activePointerIds.delete(event.pointerId);
        this._ResetMultiPointerGestureIfIdle();
    }

    _HandleBlur() {
        this._press = null;
        this._activePointerIds.clear();
        this._isMultiPointerGesture = false;
    }

    _ResetMultiPointerGestureIfIdle() {
        if (this._activePointerIds.size === 0) {
            this._isMultiPointerGesture = false;
        }
    }
}
