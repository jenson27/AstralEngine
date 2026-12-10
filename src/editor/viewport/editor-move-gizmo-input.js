import { AstralLogger } from "../../diagnostics/logger.js";
import { Vector3 } from "../../math/vector3.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { GetCanvasWindow, SetEventListeners } from "./viewport-input.js";

function ValidateDependencies({
    canvas,
    gizmo,
    authoring,
    sceneManager,
    selection,
    playMode,
    snapSettings,
    logger,
}) {
    if (
        !canvas ||
        typeof canvas.addEventListener !== "function" ||
        typeof canvas.removeEventListener !== "function"
    ) {
        throw new TypeError(
            "EditorMoveGizmoInput requires a canvas event target.",
        );
    }

    const window = GetCanvasWindow(canvas, "EditorMoveGizmoInput");

    if (
        !snapSettings ||
        typeof snapSettings !== "object" ||
        !("IsSnapEnabled" in snapSettings) ||
        !("CellSize" in snapSettings)
    ) {
        throw new TypeError(
            "EditorMoveGizmoInput requires snap settings.",
        );
    }

    if (
        !gizmo ||
        typeof gizmo.HitTest !== "function" ||
        typeof gizmo.SetHoveredAxis !== "function" ||
        typeof gizmo.BeginDrag !== "function" ||
        typeof gizmo.DragTo !== "function" ||
        typeof gizmo.EndDrag !== "function"
    ) {
        throw new TypeError("EditorMoveGizmoInput requires a move gizmo.");
    }

    if (!authoring || typeof authoring.BeginTransformDrag !== "function") {
        throw new TypeError(
            "EditorMoveGizmoInput requires an authoring controller.",
        );
    }

    if (
        !sceneManager ||
        typeof sceneManager !== "object" ||
        !("ActiveScene" in sceneManager)
    ) {
        throw new TypeError("EditorMoveGizmoInput requires a scene manager.");
    }

    if (
        !selection ||
        typeof selection !== "object" ||
        !("Current" in selection) ||
        typeof selection.Subscribe !== "function"
    ) {
        throw new TypeError("EditorMoveGizmoInput requires a selection.");
    }

    if (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode) ||
        typeof playMode.Subscribe !== "function"
    ) {
        throw new TypeError("EditorMoveGizmoInput requires play mode.");
    }

    if (
        !logger ||
        (typeof logger !== "object" && typeof logger !== "function") ||
        typeof logger.Warn !== "function" ||
        typeof logger.Error !== "function"
    ) {
        throw new TypeError("EditorMoveGizmoInput requires a logger.");
    }

    return window;
}

export class EditorMoveGizmoInput {
    constructor({
        canvas,
        gizmo,
        authoring,
        sceneManager,
        selection,
        playMode,
        snapSettings,
        logger = AstralLogger,
    }) {
        this._window = ValidateDependencies({
            canvas,
            gizmo,
            authoring,
            sceneManager,
            selection,
            playMode,
            snapSettings,
            logger,
        });
        this._canvas = canvas;
        this._gizmo = gizmo;
        this._authoring = authoring;
        this._sceneManager = sceneManager;
        this._selection = selection;
        this._playMode = playMode;
        this._snapSettings = snapSettings;
        this._logger = logger;
        this._dragPosition = new Vector3();
        this._drag = null;
        this._hasMounted = false;
        this._isDisposed = false;
        this._unsubscribePlayMode = null;
        this._unsubscribeSelection = null;

        this._onEditorStateChange = () => {
            this._EndDrag(false);
            this._gizmo.SetHoveredAxis(null);
        };
        this._eventListeners = [
            [canvas, "pointerdown", (event) => this._HandlePointerDown(event)],
            [canvas, "pointermove", (event) => this._HandlePointerMove(event)],
            [canvas, "pointerup", (event) => this._HandlePointerUp(event)],
            [
                canvas,
                "pointercancel",
                (event) => this._HandlePointerCancel(event),
            ],
            [
                canvas,
                "lostpointercapture",
                (event) => this._HandlePointerCancel(event),
            ],
            [canvas, "pointerleave", () => this._HandlePointerLeave()],
            [this._window, "keydown", (event) => this._HandleKeyDown(event)],
            [this._window, "blur", () => this._EndDrag(false)],
        ];
    }

    Mount() {
        if (this._hasMounted || this._isDisposed) {
            throw new Error(
                "EditorMoveGizmoInput can only be mounted once.",
            );
        }

        this._hasMounted = true;
        SetEventListeners(this._eventListeners, true);
        this._unsubscribePlayMode = this._playMode.Subscribe(
            this._onEditorStateChange,
        );
        this._unsubscribeSelection = this._selection.Subscribe(
            this._onEditorStateChange,
        );
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._EndDrag(false);

        if (!this._hasMounted) {
            return;
        }

        SetEventListeners(this._eventListeners, false);
        this._unsubscribePlayMode?.();
        this._unsubscribePlayMode = null;
        this._unsubscribeSelection?.();
        this._unsubscribeSelection = null;
    }

    _HandlePointerDown(event) {
        if (this._drag) {
            if (
                event.pointerId === this._drag.pointerId &&
                event.button === 2
            ) {
                this._EndDrag(false);
            }
            return;
        }

        if (
            this._playMode.State !== PlayModeState.Edit ||
            event.button !== 0 ||
            event.altKey
        ) {
            return;
        }

        const axis = this._gizmo.HitTest(event.offsetX, event.offsetY);
        if (axis === null) {
            return;
        }

        const selection = this._selection.Current;
        const scene = selection?.scene;
        if (!selection || !scene || scene !== this._sceneManager.ActiveScene) {
            return;
        }

        if (!this._gizmo.BeginDrag(axis, event.offsetX, event.offsetY)) {
            return;
        }

        let session;
        try {
            session = this._authoring.BeginTransformDrag(
                scene,
                selection.entityId,
            );
        } catch (error) {
            this._gizmo.EndDrag();
            this._logger.Warn("Move gizmo drag could not start.", error);
            return;
        }

        event.preventDefault();
        try {
            this._canvas.setPointerCapture(event.pointerId);
        } catch (error) {
            this._logger.Warn("Move gizmo pointer capture failed.", error);
        }

        this._drag = { pointerId: event.pointerId, session };
    }

    // Ctrl inverts the Snap toggle for this move.
    _GetSnapStep(event) {
        return this._snapSettings.IsSnapEnabled !== Boolean(event.ctrlKey)
            ? this._snapSettings.CellSize
            : null;
    }

    _HandlePointerMove(event) {
        const drag = this._drag;
        if (!drag) {
            if (
                this._playMode.State === PlayModeState.Edit &&
                event.buttons === 0
            ) {
                this._gizmo.SetHoveredAxis(
                    this._gizmo.HitTest(event.offsetX, event.offsetY),
                );
            }
            return;
        }

        if (drag.pointerId !== event.pointerId) {
            return;
        }

        if (event.buttons & 2) {
            this._EndDrag(false);
            return;
        }

        if ((event.buttons & 1) === 0) {
            this._EndDrag(true);
            return;
        }

        const snapStep = this._GetSnapStep(event);
        const position = this._gizmo.DragTo(
            event.offsetX,
            event.offsetY,
            this._dragPosition,
            snapStep,
        );
        if (position === null) {
            return;
        }

        try {
            drag.session.Update(position);
        } catch (error) {
            this._logger.Error("Move gizmo drag failed.", error);
            this._EndDrag(false);
        }
    }

    _HandlePointerUp(event) {
        if (this._drag?.pointerId === event.pointerId) {
            this._EndDrag(true);
        }
    }

    _HandlePointerCancel(event) {
        if (this._drag?.pointerId === event.pointerId) {
            this._EndDrag(false);
        }
    }

    _HandlePointerLeave() {
        if (!this._drag) {
            this._gizmo.SetHoveredAxis(null);
        }
    }

    _HandleKeyDown(event) {
        if (this._drag && event.code === "Escape") {
            event.preventDefault();
            this._EndDrag(false);
        }
    }

    _EndDrag(shouldCommit) {
        const drag = this._drag;
        if (!drag) {
            return;
        }

        this._drag = null;
        this._gizmo.EndDrag();

        try {
            if (this._canvas.hasPointerCapture(drag.pointerId)) {
                this._canvas.releasePointerCapture(drag.pointerId);
            }
        } catch (error) {
            this._logger.Warn("Move gizmo pointer release failed.", error);
        }

        try {
            if (shouldCommit) {
                drag.session.Commit();
            } else {
                drag.session.Cancel();
            }
        } catch (error) {
            this._logger.Error("Move gizmo drag could not finish.", error);
        }
    }
}
