import {
    IsColliderSetSnapshot,
    MarkColliderSetSnapshot,
    ValidateColliderShape3D,
} from "../physics/3d/physics-domain-3d.js";
import { Vector3 } from "../math/vector3.js";
import { ReadVector3 } from "../math/vector-input.js";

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

function NormalizeShape(shape, index) {
    ValidateColliderShape3D(shape, index);
    const offset = ReadVector3(shape.offset ?? [0, 0, 0], "Collider offset");
    const rotation = ReadVector3(shape.rotation ?? [0, 0, 0], "Collider rotation");
    const friction = shape.friction ?? 0.5;
    const restitution = shape.restitution ?? 0;
    const isTrigger = shape.isTrigger ?? false;
    const layer = shape.layer ?? 0;
    const collisionMask = shape.collisionMask ?? 0xffffffff;
    const common = {
        offset,
        rotation,
        friction,
        restitution,
        isTrigger,
        layer,
        collisionMask,
    };

    if (shape.shape === "sphere") {
        return {
            shape: "sphere",
            radius: shape.radius,
            offset,
            rotation,
            friction,
            restitution,
            isTrigger,
            layer,
            collisionMask,
        };
    }

    if (shape.shape === "box") {
        return {
            shape: "box",
            halfExtents: ReadVector3(shape.halfExtents, "Collider half extents"),
            offset,
            rotation,
            friction,
            restitution,
            isTrigger,
            layer,
            collisionMask,
        };
    }

    if (shape.shape === "convex") {
        if (shape.physicsAssetId !== undefined) {
            return {
                ...common,
                shape: "convex",
                physicsAssetId: shape.physicsAssetId,
                geometryIndex: shape.geometryIndex,
                physicsAssetHandle: shape.physicsAssetHandle,
            };
        }
        return {
            shape: "convex",
            vertices: shape.vertices.map((vertex) =>
                ReadVector3(vertex, "Collider vertex"),
            ),
            offset,
            rotation,
            friction,
            restitution,
            isTrigger,
            layer,
            collisionMask,
        };
    }

    if (shape.physicsAssetId !== undefined) {
        return {
            ...common,
            shape: "staticMesh",
            physicsAssetId: shape.physicsAssetId,
            geometryIndex: shape.geometryIndex,
            physicsAssetHandle: shape.physicsAssetHandle,
        };
    }

    return {
        shape: "staticMesh",
        vertices: shape.vertices.map((vertex) =>
            ReadVector3(vertex, "Collider vertex"),
        ),
        indices: [...shape.indices],
        offset,
        rotation,
        friction,
        restitution,
        isTrigger,
        layer,
        collisionMask,
    };
}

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
                FreezeColliderShape(NormalizeShape(shape, index)),
            ),
        );
        MarkColliderSetSnapshot(snapshot);
        this._shapes = snapshot;
    }
}
