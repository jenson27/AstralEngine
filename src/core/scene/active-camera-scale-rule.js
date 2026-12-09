import { Vector3 } from "../../math/vector3.js";

const unitScaleTolerance = 1e-6;

export function FindActiveCameraScaleViolation(
    cameraEntityId,
    getParentEntityId,
    getScale,
) {
    const visitedEntityIds = new Set();
    let entityId = cameraEntityId;

    while (entityId !== null && entityId !== undefined) {
        if (visitedEntityIds.has(entityId)) {
            throw new Error("Parent hierarchy contains a cycle.");
        }
        visitedEntityIds.add(entityId);

        // Scene documents give arrays; runtime Transforms give Vector3.
        const scaleValue = getScale(entityId);
        const scale = scaleValue instanceof Vector3
            ? scaleValue.ToArray()
            : scaleValue;
        if (
            !Array.isArray(scale) ||
            scale.length !== 3 ||
            !scale.every(Number.isFinite)
        ) {
            return { entityId, kind: "malformed-scale" };
        }

        if (scale.some((value) => Math.abs(value - 1) > unitScaleTolerance)) {
            return { entityId, kind: "non-unit-scale" };
        }

        entityId = getParentEntityId(entityId);
    }

    return null;
}
