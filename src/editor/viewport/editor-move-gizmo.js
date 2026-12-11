import { Ray3 } from "../../math/ray3.js";
import { Vector2 } from "../../math/vector2.js";
import { Vector3 } from "../../math/vector3.js";
import { SnapToStep } from "../../math/snap.js";
import {
    GIZMO_SIZE_PIXELS,
    HOVER_TOLERANCE_PIXELS,
    WORLD_AXES,
    GetDistanceToSegment,
    RequireGizmoAxis,
} from "./gizmo-shared.js";

const MIN_ARROW_SCREEN_PIXELS =
    GIZMO_SIZE_PIXELS * Math.sin((8 * Math.PI) / 180);

export class EditorMoveGizmo {
    constructor({ target, getSnapStep }) {
        if (!target || typeof target.Resolve !== "function") {
            throw new TypeError(
                "EditorMoveGizmo requires a target with Resolve().",
            );
        }
        if (typeof getSnapStep !== "function") {
            throw new TypeError(
                "EditorMoveGizmo requires a snap step function.",
            );
        }

        this._target = target;
        this._getSnapStep = getSnapStep;

        this._drawState = {
            shape: "arrow",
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
        this._dragPosition = new Vector3();
        this._lastResolvedWidth = 0;
        this._lastResolvedHeight = 0;
    }

    get EditLabel() {
        return "Move Transform";
    }

    _UpdateArrowLayout(result) {
        const { camera, width, height } = result;
        const origin = this._drawState.origin;
        const axisLength = GIZMO_SIZE_PIXELS * result.worldUnitsPerPixel;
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
        const result = this._target.Resolve();
        if (!result) {
            return null;
        }

        this._drawState.origin.CopyFrom(result.origin);
        this._lastResolvedWidth = result.width;
        this._lastResolvedHeight = result.height;
        return this._UpdateArrowLayout(result)
            ? result.camera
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
        RequireGizmoAxis(axis, "Editor move gizmo");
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
            this._lastResolvedWidth,
            this._lastResolvedHeight,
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
            this._lastResolvedWidth,
            this._lastResolvedHeight,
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

    UpdateDrag(session, screenX, screenY, isSnapping) {
        const position = this.DragTo(
            screenX,
            screenY,
            this._dragPosition,
            isSnapping ? this._getSnapStep() : null,
        );
        if (position !== null) {
            session.UpdatePosition(position);
        }
    }

    EndDrag() {
        this._dragStartParameter = null;
        this._dragCamera = null;
        this._activeAxis = null;
    }
}
