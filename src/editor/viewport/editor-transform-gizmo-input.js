import { AstralLogger } from "../../diagnostics/logger.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { TransformTool } from "../state/editor-transform-tool-state.js";
import { GetCanvasWindow, SetEventListeners } from "./viewport-input.js";

function IsValidGizmo(gizmo) {
    return (
        gizmo &&
        typeof gizmo.GetDrawState === "function" &&
        typeof gizmo.HitTest === "function" &&
        typeof gizmo.SetHoveredAxis === "function" &&
        typeof gizmo.BeginDrag === "function" &&
        typeof gizmo.UpdateDrag === "function" &&
        typeof gizmo.EditLabel === "string" &&
        gizmo.EditLabel.length > 0 &&
        typeof gizmo.EndDrag === "function"
    );
}

function ValidateDependencies({
    canvas,
    gizmos,
    toolState,
    authoring,
    target,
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
            "EditorTransformGizmoInput requires a canvas event target.",
        );
    }

    const window = GetCanvasWindow(canvas, "EditorTransformGizmoInput");

    if (
        !snapSettings ||
        typeof snapSettings !== "object" ||
        !("IsEnabled" in snapSettings)
    ) {
        throw new TypeError(
            "EditorTransformGizmoInput requires snap settings.",
        );
    }

    if (
        !gizmos ||
        typeof gizmos !== "object" ||
        !Object.values(TransformTool).every((tool) =>
            IsValidGizmo(gizmos[tool]),
        )
    ) {
        throw new TypeError(
            "EditorTransformGizmoInput requires a gizmo for every transform tool.",
        );
    }

    if (
        !toolState ||
        typeof toolState !== "object" ||
        !("ActiveTool" in toolState) ||
        typeof toolState.SetActiveTool !== "function" ||
        typeof toolState.Subscribe !== "function"
    ) {
        throw new TypeError(
            "EditorTransformGizmoInput requires transform tool state.",
        );
    }

    if (!authoring || typeof authoring.BeginTransformDrag !== "function") {
        throw new TypeError(
            "EditorTransformGizmoInput requires an authoring controller.",
        );
    }

    if (!target || typeof target.Resolve !== "function") {
        throw new TypeError(
            "EditorTransformGizmoInput requires a gizmo target.",
        );
    }

    if (
        !selection ||
        typeof selection.Subscribe !== "function"
    ) {
        throw new TypeError("EditorTransformGizmoInput requires a selection.");
    }

    if (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode) ||
        typeof playMode.Subscribe !== "function"
    ) {
        throw new TypeError("EditorTransformGizmoInput requires play mode.");
    }

    if (
        !logger ||
        (typeof logger !== "object" && typeof logger !== "function") ||
        typeof logger.Warn !== "function" ||
        typeof logger.Error !== "function"
    ) {
        throw new TypeError("EditorTransformGizmoInput requires a logger.");
    }

    return window;
}

export class EditorTransformGizmoInput {
    constructor({
        canvas,
        gizmos,
        toolState,
        authoring,
        target,
        selection,
        playMode,
        snapSettings,
        logger = AstralLogger,
    }) {
        this._window = ValidateDependencies({
            canvas,
            gizmos,
            toolState,
            authoring,
            target,
            selection,
            playMode,
            snapSettings,
            logger,
        });
        this._canvas = canvas;
        this._gizmos = gizmos;
        this._allGizmos = Object.values(gizmos);
        this._toolState = toolState;
        this._authoring = authoring;
        this._target = target;
        this._selection = selection;
        this._playMode = playMode;
        this._snapSettings = snapSettings;
        this._logger = logger;
        this._drag = null;
        this._hasMounted = false;
        this._isDisposed = false;
        this._unsubscribePlayMode = null;
        this._unsubscribeSelection = null;
        this._unsubscribeToolState = null;

        this._onEditorStateChange = () => {
            this._EndDrag(false);
            for (const gizmo of this._allGizmos) {
                gizmo.SetHoveredAxis(null);
            }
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

    get IsDragActive() {
        return this._drag !== null;
    }

    Mount() {
        if (this._hasMounted || this._isDisposed) {
            throw new Error(
                "EditorTransformGizmoInput can only be mounted once.",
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
        this._unsubscribeToolState = this._toolState.Subscribe(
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
        this._unsubscribeToolState?.();
        this._unsubscribeToolState = null;
    }

    _ActiveGizmo() {
        return this._gizmos[this._toolState.ActiveTool];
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

        const gizmo = this._ActiveGizmo();

        if (
            this._playMode.State !== PlayModeState.Edit ||
            event.button !== 0 ||
            event.altKey
        ) {
            return;
        }

        const axis = gizmo.HitTest(event.offsetX, event.offsetY);
        if (axis === null) {
            return;
        }

        const targetResult = this._target.Resolve();
        if (!targetResult) {
            return;
        }
        const { scene, entityId } = targetResult;

        if (!gizmo.BeginDrag(axis, event.offsetX, event.offsetY)) {
            return;
        }

        let session;
        try {
            session = this._authoring.BeginTransformDrag(
                scene,
                entityId,
                gizmo.EditLabel,
            );
        } catch (error) {
            gizmo.EndDrag();
            this._logger.Warn("Transform gizmo drag could not start.", error);
            return;
        }

        event.preventDefault();
        try {
            this._canvas.setPointerCapture(event.pointerId);
        } catch (error) {
            this._logger.Warn("Transform gizmo pointer capture failed.", error);
        }

        this._drag = { pointerId: event.pointerId, session, gizmo };
    }

    // Ctrl inverts the Snap toggle for this move.
    _IsSnapping(event) {
        return this._snapSettings.IsEnabled !== Boolean(event.ctrlKey);
    }

    _HandlePointerMove(event) {
        const drag = this._drag;
        if (!drag) {
            if (
                this._playMode.State === PlayModeState.Edit &&
                event.buttons === 0
            ) {
                const gizmo = this._ActiveGizmo();
                gizmo.SetHoveredAxis(
                    gizmo.HitTest(event.offsetX, event.offsetY),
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

        try {
            drag.gizmo.UpdateDrag(
                drag.session,
                event.offsetX,
                event.offsetY,
                this._IsSnapping(event),
            );
        } catch (error) {
            this._logger.Error("Transform gizmo drag failed.", error);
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
            this._ActiveGizmo().SetHoveredAxis(null);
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
        drag.gizmo.EndDrag();

        try {
            if (this._canvas.hasPointerCapture(drag.pointerId)) {
                this._canvas.releasePointerCapture(drag.pointerId);
            }
        } catch (error) {
            this._logger.Warn("Transform gizmo pointer release failed.", error);
        }

        try {
            if (shouldCommit) {
                drag.session.Commit();
            } else {
                drag.session.Cancel();
            }
        } catch (error) {
            this._logger.Error("Transform gizmo drag could not finish.", error);
        }
    }
}
