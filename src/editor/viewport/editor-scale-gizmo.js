import { Parent } from "../../components/parent.js";
import { Transform } from "../../components/transform.js";
import { Matrix3 } from "../../math/matrix3.js";
import { SnapToStep } from "../../math/snap.js";
import { Vector3 } from "../../math/vector3.js";
import {
    GIZMO_SIZE_PIXELS,
    AxisHandleLayout,
    RequireGizmoAxis,
    ResolveHighlight,
} from "./gizmo-shared.js";

const CENTER_INDEX = 3;
const CENTER_HIT_PIXELS = 10;
const MIN_SCALE = 0.01;
const CENTER_DRAG_X = Math.SQRT1_2;
const CENTER_DRAG_Y = -Math.SQRT1_2;

// Keeps a mirrored axis mirrored and never crosses zero.
function ScaleValue(start, factor, snapStep) {
    let magnitude = Math.abs(start) * factor;
    if (snapStep !== null) {
        magnitude = SnapToStep(magnitude, snapStep);
    }
    magnitude = Math.max(magnitude, MIN_SCALE);
    return start < 0 ? -magnitude : magnitude;
}

function IsActiveCameraChainEntity(scene, entityId) {
    let currentEntityId = scene.ActiveCameraEntityId;
    while (currentEntityId !== null) {
        if (currentEntityId === entityId) {
            return true;
        }

        currentEntityId =
            scene.EntityManager.GetComponent(currentEntityId, Parent)
                ?.ParentEntityId ?? null;
    }

    return false;
}

export class EditorScaleGizmo {
    constructor({ target, getSnapStep }) {
        if (!target || typeof target.Resolve !== "function") {
            throw new TypeError(
                "EditorScaleGizmo requires a target with Resolve().",
            );
        }
        if (typeof getSnapStep !== "function") {
            throw new TypeError(
                "EditorScaleGizmo requires a snap step function.",
            );
        }

        this._target = target;
        this._getSnapStep = getSnapStep;
        this._drawState = {
            shape: "scale",
            origin: new Vector3(),
            axisLength: 0,
            orientation: new Matrix3(),
            visibleAxes: [false, false, false, true],
            highlightedAxis: null,
        };
        this._layout = new AxisHandleLayout(this._drawState.visibleAxes);
        this._startScale = new Vector3();
        this._scale = new Vector3();
        this._hoveredAxis = null;
        this._activeAxis = null;
        this._dragStartX = null;
        this._dragStartY = null;
        this._dragDirectionX = null;
        this._dragDirectionY = null;
        this._dragLength = 0;
    }

    get EditLabel() {
        return "Scale Transform";
    }

    _Resolve() {
        const result = this._target.Resolve();
        if (
            !result ||
            IsActiveCameraChainEntity(result.scene, result.entityId)
        ) {
            return null;
        }

        const origin = this._drawState.origin;
        origin.CopyFrom(result.origin);
        Matrix3.FromQuaternionInto(
            result.worldRotation,
            this._drawState.orientation,
        );

        const axisLength = GIZMO_SIZE_PIXELS * result.worldUnitsPerPixel;
        this._drawState.axisLength = axisLength;

        if (
            !this._layout.Update(
                result.camera,
                result.width,
                result.height,
                origin,
                axisLength,
                this._drawState.orientation,
            )
        ) {
            return null;
        }

        this._drawState.highlightedAxis = ResolveHighlight(
            this._activeAxis,
            this._hoveredAxis,
            this._drawState.visibleAxes,
        );
        return result;
    }

    GetDrawState() {
        return this._Resolve() ? this._drawState : null;
    }

    HitTest(x, y) {
        if (!this._Resolve()) {
            return null;
        }

        if (
            Math.hypot(
                x - this._layout.screenOrigin.x,
                y - this._layout.screenOrigin.y,
            ) <= CENTER_HIT_PIXELS
        ) {
            return CENTER_INDEX;
        }

        return this._layout.FindNearest(x, y);
    }

    SetHoveredAxis(axis) {
        RequireGizmoAxis(axis, "Editor scale gizmo", {
            allowCenter: true,
        });
        this._hoveredAxis = axis;
    }

    BeginDrag(handle, x, y) {
        const result = this._Resolve();
        if (!result || !this._drawState.visibleAxes[handle]) {
            return false;
        }

        const transform = result.scene.EntityManager.GetComponent(
            result.entityId,
            Transform,
        );
        this._startScale.CopyFrom(transform.scale);

        if (handle === CENTER_INDEX) {
            this._dragDirectionX = CENTER_DRAG_X;
            this._dragDirectionY = CENTER_DRAG_Y;
            this._dragLength = GIZMO_SIZE_PIXELS;
        } else {
            const tip = this._layout.screenTips[handle];
            const directionX = tip.x - this._layout.screenOrigin.x;
            const directionY = tip.y - this._layout.screenOrigin.y;
            this._dragLength = Math.hypot(directionX, directionY);
            this._dragDirectionX = directionX / this._dragLength;
            this._dragDirectionY = directionY / this._dragLength;
        }

        this._dragStartX = x;
        this._dragStartY = y;
        this._activeAxis = handle;
        return true;
    }

    DragScaleInto(x, y, isSnapping, out) {
        if (this._activeAxis === null) {
            return null;
        }

        const factor =
            1 +
            ((x - this._dragStartX) * this._dragDirectionX +
                (y - this._dragStartY) * this._dragDirectionY) /
                this._dragLength;
        const step = isSnapping ? this._getSnapStep() : null;

        if (this._activeAxis === CENTER_INDEX) {
            const centerFactor =
                step === null ? factor : SnapToStep(factor, step);
            for (let axis = 0; axis < 3; axis += 1) {
                out.SetAxis(
                    axis,
                    ScaleValue(
                        this._startScale.GetAxis(axis),
                        centerFactor,
                        null,
                    ),
                );
            }
            return out;
        }

        const axis = this._activeAxis;
        out.CopyFrom(this._startScale);
        out.SetAxis(
            axis,
            ScaleValue(
                this._startScale.GetAxis(axis),
                factor,
                step,
            ),
        );
        return out;
    }

    UpdateDrag(session, x, y, isSnapping) {
        if (this._activeAxis === null) {
            return;
        }

        session.UpdateScale(
            this.DragScaleInto(x, y, isSnapping, this._scale),
        );
    }

    EndDrag() {
        this._dragStartX = null;
        this._dragStartY = null;
        this._dragDirectionX = null;
        this._dragDirectionY = null;
        this._dragLength = 0;
        this._activeAxis = null;
    }
}
