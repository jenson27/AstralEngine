import { Vector3 } from "../../math/vector3.js";

export const GIZMO_SIZE_PIXELS = 100;
export const HOVER_TOLERANCE_PIXELS = 8;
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

export function RequireGizmoAxis(axis, ownerName) {
    if (axis !== null && axis !== 0 && axis !== 1 && axis !== 2) {
        throw new RangeError(
            `${ownerName} axis must be null, 0, 1, or 2.`,
        );
    }
}
