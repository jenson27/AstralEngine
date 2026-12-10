import { Transform } from "../../components/transform.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { Ray3 } from "../../math/ray3.js";
import { Vector2 } from "../../math/vector2.js";
import { Vector3 } from "../../math/vector3.js";
import { SnapToStep } from "../../math/snap.js";
import { ReadEntityWorldPositionInto } from "../scene/entity-world-position.js";

const GIZMO_SIZE_PIXELS = 100;
const HOVER_TOLERANCE_PIXELS = 8;
const MIN_ARROW_SCREEN_PIXELS =
    GIZMO_SIZE_PIXELS * Math.sin((8 * Math.PI) / 180);
const MIN_VIEW_DEPTH = 0.1;
const WORLD_AXES = Object.freeze([Vector3.UnitX, Vector3.UnitY, Vector3.UnitZ]);

function ValidateDependencies({
    canvas,
    cameras,
    sceneManager,
    playMode,
    selection,
}) {
    if (
        !canvas ||
        typeof canvas !== "object" ||
        !("clientWidth" in canvas) ||
        !("clientHeight" in canvas)
    ) {
        throw new TypeError(
            "EditorMoveGizmo requires a canvas with clientWidth and clientHeight.",
        );
    }
    if (!cameras || typeof cameras.Find !== "function") {
        throw new TypeError("EditorMoveGizmo requires cameras with Find().");
    }
    if (
        !sceneManager ||
        typeof sceneManager !== "object" ||
        !("ActiveScene" in sceneManager)
    ) {
        throw new TypeError(
            "EditorMoveGizmo requires a scene manager with ActiveScene.",
        );
    }
    if (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode)
    ) {
        throw new TypeError("EditorMoveGizmo requires play mode with State.");
    }
    if (
        !selection ||
        typeof selection !== "object" ||
        !("Current" in selection)
    ) {
        throw new TypeError(
            "EditorMoveGizmo requires selection with Current.",
        );
    }
}

function GetDistanceToSegment(pointX, pointY, start, end) {
    const deltaX = end.x - start.x;
    const deltaY = end.y - start.y;
    const lengthSquared = deltaX * deltaX + deltaY * deltaY;
    const offsetX = pointX - start.x;
    const offsetY = pointY - start.y;
    const parameter = Math.max(
        0,
        Math.min(1, (offsetX * deltaX + offsetY * deltaY) / lengthSquared),
    );

    return Math.hypot(
        pointX - (start.x + deltaX * parameter),
        pointY - (start.y + deltaY * parameter),
    );
}

export class EditorMoveGizmo {
    constructor({ canvas, cameras, sceneManager, playMode, selection }) {
        ValidateDependencies({ canvas, cameras, sceneManager, playMode, selection });

        this._canvas = canvas;
        this._cameras = cameras;
        this._sceneManager = sceneManager;
        this._playMode = playMode;
        this._selection = selection;

        this._drawState = {
            origin: new Vector3(),
            axisLength: 0,
            visibleAxes: [false, false, false],
            highlightedAxis: null,
        };
        this._screenOrigin = new Vector2();
        this._screenTips = [new Vector2(), new Vector2(), new Vector2()];
        this._tip = new Vector3();
        this._ray = new Ray3();
        this._hoveredAxis = null;
        this._activeAxis = null;
        this._dragStartOrigin = new Vector3();
        this._dragStartParameter = null;
        this._dragCamera = null;
    }

    _FindTargetCamera() {
        if (this._playMode.State !== PlayModeState.Edit) {
            return null;
        }

        const selection = this._selection.Current;
        const scene = selection?.scene;
        if (!scene || scene !== this._sceneManager.ActiveScene) {
            return null;
        }

        const transform = scene.EntityManager.GetComponent(
            selection.entityId,
            Transform,
        );
        if (!transform) {
            return null;
        }

        const camera = this._cameras.Find(scene);
        if (!camera) {
            return null;
        }

        const width = this._canvas.clientWidth;
        const height = this._canvas.clientHeight;
        if (!(width > 0) || !(height > 0)) {
            return null;
        }

        ReadEntityWorldPositionInto(
            scene.EntityManager,
            selection.entityId,
            transform,
            this._drawState.origin,
        );
        if (camera.GetViewDepth(this._drawState.origin) < MIN_VIEW_DEPTH) {
            return null;
        }

        return camera;
    }

    _UpdateArrowLayout(camera, width, height) {
        const origin = this._drawState.origin;
        const depth = camera.GetViewDepth(origin);
        const axisLength =
            GIZMO_SIZE_PIXELS * camera.GetWorldUnitsPerPixel(depth, height);
        this._drawState.axisLength = axisLength;
        if (!camera.WorldToScreenInto(origin, width, height, this._screenOrigin)) {
            return false;
        }

        for (let axis = 0; axis < 3; axis += 1) {
            const direction = WORLD_AXES[axis];
            this._tip.Set(
                origin.x + direction.x * axisLength,
                origin.y + direction.y * axisLength,
                origin.z + direction.z * axisLength,
            );
            const screenTip = this._screenTips[axis];
            if (!camera.WorldToScreenInto(this._tip, width, height, screenTip)) {
                this._drawState.visibleAxes[axis] = false;
                continue;
            }

            this._drawState.visibleAxes[axis] = Math.hypot(
                screenTip.x - this._screenOrigin.x,
                screenTip.y - this._screenOrigin.y,
            ) >= MIN_ARROW_SCREEN_PIXELS;
        }

        const highlightedAxis = this._activeAxis ?? this._hoveredAxis;
        this._drawState.highlightedAxis =
            highlightedAxis !== null &&
            this._drawState.visibleAxes[highlightedAxis]
                ? highlightedAxis
                : null;
        return true;
    }

    _Resolve() {
        const camera = this._FindTargetCamera();
        if (!camera) {
            return null;
        }

        return this._UpdateArrowLayout(
            camera,
            this._canvas.clientWidth,
            this._canvas.clientHeight,
        )
            ? camera
            : null;
    }

    GetDrawState() {
        return this._Resolve() ? this._drawState : null;
    }

    HitTest(screenX, screenY) {
        if (!this._Resolve()) {
            return null;
        }

        let closestAxis = null;
        let bestDistance = Infinity;
        for (let axis = 0; axis < 3; axis += 1) {
            if (!this._drawState.visibleAxes[axis]) {
                continue;
            }

            const distance = GetDistanceToSegment(
                screenX,
                screenY,
                this._screenOrigin,
                this._screenTips[axis],
            );
            if (distance < bestDistance) {
                closestAxis = axis;
                bestDistance = distance;
            }
        }

        return bestDistance <= HOVER_TOLERANCE_PIXELS ? closestAxis : null;
    }

    SetHoveredAxis(axis) {
        if (axis !== null && axis !== 0 && axis !== 1 && axis !== 2) {
            throw new RangeError(
                "Editor move gizmo axis must be null, 0, 1, or 2.",
            );
        }
        this._hoveredAxis = axis;
    }

    BeginDrag(axis, screenX, screenY) {
        const camera = this._Resolve();
        if (!camera || !this._drawState.visibleAxes[axis]) {
            return false;
        }

        camera.ScreenPointToRayInto(
            screenX,
            screenY,
            this._canvas.clientWidth,
            this._canvas.clientHeight,
            this._ray,
        );
        const startParameter = this._ray.ClosestParameterToLine(
            this._drawState.origin,
            WORLD_AXES[axis],
        );
        if (startParameter === null) {
            return false;
        }

        this._dragStartOrigin.CopyFrom(this._drawState.origin);
        this._dragStartParameter = startParameter;
        this._dragCamera = camera;
        this._activeAxis = axis;
        return true;
    }

    DragTo(screenX, screenY, outPosition, snapStep = null) {
        if (this._activeAxis === null) {
            return null;
        }

        this._dragCamera.ScreenPointToRayInto(
            screenX,
            screenY,
            this._canvas.clientWidth,
            this._canvas.clientHeight,
            this._ray,
        );
        const direction = WORLD_AXES[this._activeAxis];
        const parameter = this._ray.ClosestParameterToLine(
            this._dragStartOrigin,
            direction,
        );
        if (parameter === null) {
            return null;
        }

        const distance = parameter - this._dragStartParameter;
        outPosition.Set(
            this._dragStartOrigin.x + direction.x * distance,
            this._dragStartOrigin.y + direction.y * distance,
            this._dragStartOrigin.z + direction.z * distance,
        );
        // Snapping rounds only the dragged axis.
        if (snapStep !== null) {
            outPosition.SetAxis(
                this._activeAxis,
                SnapToStep(
                    outPosition.GetAxis(this._activeAxis),
                    snapStep,
                ),
            );
        }
        return outPosition;
    }

    EndDrag() {
        this._dragStartParameter = null;
        this._dragCamera = null;
        this._activeAxis = null;
    }
}
