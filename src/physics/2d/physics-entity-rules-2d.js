import { NormalizeColliderShape2D } from "./physics-collider-rules-2d.js";
import { PhysicsBodyType } from "./physics-body-rules-2d.js";
import {
    BuildColliderGeometry2D,
    ComputeMassData2D,
} from "./shapes/physics-geometry-2d.js";

export function ValidatePhysicsBodyColliderSet2D(bodyType, colliders) {
    if (bodyType !== PhysicsBodyType.Dynamic) {
        return;
    }
    if (!Array.isArray(colliders) || colliders.length === 0) {
        throw new TypeError("Physics bodies must have at least one collider.");
    }

    let totalArea = 0;
    for (const [index, definition] of colliders.entries()) {
        const collider = NormalizeColliderShape2D(definition, index);
        if (!collider.isTrigger) {
            totalArea += ComputeMassData2D(
                BuildColliderGeometry2D(collider),
                1,
            ).mass;
        }
    }
    if (totalArea <= 0) {
        throw new RangeError(
            "Dynamic physics bodies need at least one non-trigger collider with positive area.",
        );
    }
}
