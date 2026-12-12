import { Matrix3 } from "../../math/matrix3.js";
import { Vector2 } from "../../math/vector2.js";
import { Vector3 } from "../../math/vector3.js";

export const GIZMO_SIZE_PIXELS = 100;
export const HOVER_TOLERANCE_PIXELS = 8;
export const MIN_HANDLE_SCREEN_PIXELS =
    GIZMO_SIZE_PIXELS * Math.sin((8 * Math.PI) / 180);
// Shared identity orientation. Never write into it.
export const IDENTITY_ORIENTATION = new Matrix3();
export const WORLD_AXES = Object.freeze([
    Vector3.UnitX,
    Vector3.UnitY,
    Vector3.UnitZ,
]);

export function GetDistanceToSegment(pointX, pointY, start, end) {
    const deltaX = end.x - start.x;
    const deltaY = end.y - start.y;
    const lengthSquared = deltaX * deltaX + deltaY * deltaY;
    if (lengthSquared === 0) {
        return Math.hypot(pointX - start.x, pointY - start.y);
    }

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

// Projects the gizmo origin and one handle tip per axis. Handle directions are
// the orientation columns; IDENTITY_ORIENTATION gives the world axes.
export class AxisHandleLayout {
    constructor(visibleAxes) {
        this.screenOrigin = new Vector2();
        this.screenTips = [new Vector2(), new Vector2(), new Vector2()];
        this._visibleAxes = visibleAxes;
        this._tip = new Vector3();
    }

    // Returns false when the origin does not project.
    Update(camera, width, height, origin, axisLength, orientation) {
        if (
            !camera.WorldToScreenInto(
                origin,
                width,
                height,
                this.screenOrigin,
            )
        ) {
            return false;
        }

        const elements = orientation.elements;
        for (let axis = 0; axis < 3; axis += 1) {
            const column = axis * 3;
            this._tip.Set(
                origin.x + elements[column] * axisLength,
                origin.y + elements[column + 1] * axisLength,
                origin.z + elements[column + 2] * axisLength,
            );

            const screenTip = this.screenTips[axis];
            if (
                !camera.WorldToScreenInto(
                    this._tip,
                    width,
                    height,
                    screenTip,
                )
            ) {
                this._visibleAxes[axis] = false;
                continue;
            }

            this._visibleAxes[axis] = Math.hypot(
                screenTip.x - this.screenOrigin.x,
                screenTip.y - this.screenOrigin.y,
            ) >= MIN_HANDLE_SCREEN_PIXELS;
        }

        return true;
    }

    // Returns the nearest visible handle within HOVER_TOLERANCE_PIXELS, or null.
    FindNearest(x, y) {
        let closestAxis = null;
        let bestDistance = Infinity;
        for (let axis = 0; axis < 3; axis += 1) {
            if (!this._visibleAxes[axis]) {
                continue;
            }

            const distance = GetDistanceToSegment(
                x,
                y,
                this.screenOrigin,
                this.screenTips[axis],
            );
            if (distance < bestDistance) {
                closestAxis = axis;
                bestDistance = distance;
            }
        }

        return bestDistance <= HOVER_TOLERANCE_PIXELS ? closestAxis : null;
    }
}

// The active drag axis wins over hover; a hidden axis is never highlighted.
export function ResolveHighlight(activeAxis, hoveredAxis, visibleAxes) {
    const axis = activeAxis ?? hoveredAxis;
    return axis !== null && visibleAxes[axis] ? axis : null;
}

export function RequireGizmoAxis(
    axis,
    ownerName,
    { allowCenter = false } = {},
) {
    if (
        axis !== null &&
        axis !== 0 &&
        axis !== 1 &&
        axis !== 2 &&
        !(allowCenter && axis === 3)
    ) {
        const allowedAxes = allowCenter
            ? "null, 0, 1, 2, or 3"
            : "null, 0, 1, or 2";
        throw new RangeError(`${ownerName} axis must be ${allowedAxes}.`);
    }
}
