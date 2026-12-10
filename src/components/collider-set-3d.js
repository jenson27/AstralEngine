import {
    IsColliderSetSnapshot,
    MarkColliderSetSnapshot,
    NormalizeColliderShape3D,
    ValidateColliderShape3D,
} from "../physics/3d/physics-domain-3d.js";
import { Vector3 } from "../math/vector3.js";

export { IsColliderSetSnapshot, ValidateColliderShape3D };

const DEFAULT_SHAPE = Object.freeze({
    shape: "sphere",
    radius: 0.5,
    offset: Object.freeze(new Vector3(0, 0, 0)),
    rotation: Object.freeze(new Vector3(0, 0, 0)),
    friction: 0.5,
    restitution: 0,
    isTrigger: false,
    layer: 0,
    collisionMask: 0xffffffff,
});

function FreezeColliderShape(shape) {
    Object.freeze(shape.offset);
    Object.freeze(shape.rotation);
    if (shape.halfExtents) {
        Object.freeze(shape.halfExtents);
    }
    if (shape.indices) {
        Object.freeze(shape.indices);
    }
    if (shape.vertices) {
        for (const vertex of shape.vertices) {
            Object.freeze(vertex);
        }
        Object.freeze(shape.vertices);
    }
    return Object.freeze(shape);
}

export class ColliderSet3D {
    static CanBeDisabled = false;

    constructor(shapes = [DEFAULT_SHAPE]) {
        this.SetShapes(shapes);
    }

    get shapes() {
        return this._shapes;
    }

    SetShapes(shapes) {
        if (!Array.isArray(shapes) || shapes.length === 0) {
            throw new TypeError("Collider set must contain at least one shape.");
        }

        const snapshot = Object.freeze(
            shapes.map((shape, index) =>
                FreezeColliderShape(NormalizeColliderShape3D(shape, index)),
            ),
        );
        MarkColliderSetSnapshot(snapshot);
        this._shapes = snapshot;
    }
}
