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

        // getScale returns a Vector3, or null when the scale data is missing or malformed.
        const scale = getScale(entityId);
        const values = scale ? [scale.x, scale.y, scale.z] : null;
        if (!values || !values.every(Number.isFinite)) {
            return { entityId, kind: "malformed-scale" };
        }
        if (values.some((value) => Math.abs(value - 1) > unitScaleTolerance)) {
            return { entityId, kind: "non-unit-scale" };
        }

        entityId = getParentEntityId(entityId);
    }

    return null;
}
