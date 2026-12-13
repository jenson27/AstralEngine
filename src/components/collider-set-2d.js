import {
    DefaultColliderShape2D,
    IsColliderSetSnapshot2D,
    MarkColliderSetSnapshot2D,
    NormalizeColliderShape2D,
    ValidateColliderShape2D,
} from "../physics/2d/physics-collider-rules-2d.js";

export { IsColliderSetSnapshot2D, ValidateColliderShape2D };

export class ColliderSet2D {
    static CanBeDisabled = false;

    constructor(shapes = [DefaultColliderShape2D]) {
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
            Array.from(shapes, (shape, index) =>
                NormalizeColliderShape2D(shape, index),
            ),
        );
        MarkColliderSetSnapshot2D(snapshot);
        this._shapes = snapshot;
    }
}
