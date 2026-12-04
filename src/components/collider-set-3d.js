import { GetPhysicsColliderGeometry3D } from "../physics/3d/shapes/physics-collider-asset-3d.js";

const DEFAULT_SHAPE = Object.freeze({
    shape: "sphere",
    radius: 0.5,
    offset: Object.freeze([0, 0, 0]),
    rotation: Object.freeze([0, 0, 0]),
    friction: 0.5,
    restitution: 0,
    isTrigger: false,
    layer: 0,
    collisionMask: 0xffffffff,
});

const colliderSetSnapshots = new WeakSet();

export function IsColliderSetSnapshot(shapes) {
    return colliderSetSnapshots.has(shapes);
}

function ValidateVertices(vertices, index, shapeName, minimumCount) {
    if (!Array.isArray(vertices) || vertices.length < minimumCount) {
        throw new TypeError(
            `Collider shape ${index} ${shapeName} needs at least ${minimumCount} vertices.`,
        );
    }
    for (let vertexIndex = 0; vertexIndex < vertices.length; vertexIndex += 1) {
        const vertex = vertices[vertexIndex];
        if (
            !Array.isArray(vertex) ||
            vertex.length !== 3 ||
            !vertex.every(Number.isFinite)
        ) {
            throw new TypeError(
                `Collider shape ${index} vertex ${vertexIndex} must contain three finite numbers.`,
            );
        }
    }
}

function ValidateVector3(value, index, fieldName, positive = false) {
    if (!Array.isArray(value) || value.length !== 3) {
        throw new TypeError(
            positive
                ? `Collider shape ${index} ${fieldName} must contain three positive finite numbers.`
                : `Collider shape ${index} ${fieldName} must contain three finite numbers.`,
        );
    }

    for (let axis = 0; axis < 3; axis += 1) {
        const entry = value[axis];
        if (!Number.isFinite(entry) || (positive && entry <= 0)) {
            throw new TypeError(
                positive
                    ? `Collider shape ${index} ${fieldName} must contain three positive finite numbers.`
                    : `Collider shape ${index} ${fieldName} must contain three finite numbers.`,
            );
        }
    }
}

export function ValidateColliderShape3D(shape, index) {
    if (!shape || typeof shape !== "object" || Array.isArray(shape)) {
        throw new TypeError(`Collider shape ${index} must be an object.`);
    }

    if (shape.offset != null) {
        ValidateVector3(shape.offset, index, "offset");
    }
    if (shape.rotation != null) {
        ValidateVector3(shape.rotation, index, "rotation");
    }
    if (
        shape.friction != null &&
        (!Number.isFinite(shape.friction) || shape.friction < 0)
    ) {
        throw new RangeError(
            `Collider shape ${index} friction must be a non-negative finite number.`,
        );
    }
    if (
        shape.restitution != null &&
        (!Number.isFinite(shape.restitution) ||
            shape.restitution < 0 ||
            shape.restitution > 1)
    ) {
        throw new RangeError(
            `Collider shape ${index} restitution must be from zero to one.`,
        );
    }
    if (shape.isTrigger != null && typeof shape.isTrigger !== "boolean") {
        throw new TypeError(
            `Collider shape ${index} isTrigger must be a boolean.`,
        );
    }
    if (
        shape.layer != null &&
        (!Number.isSafeInteger(shape.layer) || shape.layer < 0 || shape.layer > 31)
    ) {
        throw new RangeError(
            `Collider shape ${index} layer must be an integer from 0 to 31.`,
        );
    }
    if (
        shape.collisionMask != null &&
        (!Number.isSafeInteger(shape.collisionMask) ||
            shape.collisionMask < 0 ||
            shape.collisionMask > 0xffffffff)
    ) {
        throw new RangeError(
            `Collider shape ${index} collision mask must be a 32-bit unsigned integer.`,
        );
    }

    if (shape.shape === "sphere") {
        if (!Number.isFinite(shape.radius) || shape.radius <= 0) {
            throw new RangeError(
                `Collider shape ${index} radius must be greater than zero.`,
            );
        }
        return;
    }

    if (shape.shape === "box") {
        ValidateVector3(shape.halfExtents, index, "half extents", true);
        return;
    }

    if (shape.shape === "convex") {
        if (shape.physicsAssetId !== undefined || shape.geometryIndex !== undefined) {
            if (
                typeof shape.physicsAssetId !== "string" ||
                shape.physicsAssetId.trim() === "" ||
                !Number.isSafeInteger(shape.geometryIndex) ||
                shape.geometryIndex < 0 ||
                !shape.physicsAssetHandle ||
                shape.physicsAssetHandle.AssetId !== shape.physicsAssetId
            ) {
                throw new TypeError(
                    `Collider shape ${index} cooked convex reference is incomplete.`,
                );
            }
            const geometry = GetPhysicsColliderGeometry3D(
                shape.physicsAssetHandle.Current,
                "convex",
                shape.geometryIndex,
            );
            ValidateVertices(geometry.vertices, index, "cooked convex", 4);
            return;
        }
        ValidateVertices(shape.vertices, index, "convex", 4);
        return;
    }

    if (shape.shape === "staticMesh") {
        if (shape.physicsAssetId !== undefined || shape.geometryIndex !== undefined) {
            if (
                typeof shape.physicsAssetId !== "string" ||
                shape.physicsAssetId.trim() === "" ||
                !Number.isSafeInteger(shape.geometryIndex) ||
                shape.geometryIndex < 0 ||
                !shape.physicsAssetHandle ||
                shape.physicsAssetHandle.AssetId !== shape.physicsAssetId
            ) {
                throw new TypeError(
                    `Collider shape ${index} cooked static mesh reference is incomplete.`,
                );
            }
            const geometry = GetPhysicsColliderGeometry3D(
                shape.physicsAssetHandle.Current,
                "staticMesh",
                shape.geometryIndex,
            );
            ValidateVertices(geometry.vertices, index, "cooked static mesh", 3);
            if (
                !Array.isArray(geometry.indices) ||
                geometry.indices.length < 3 ||
                geometry.indices.length % 3 !== 0 ||
                !geometry.indices.every(
                    (vertexIndex) =>
                        Number.isSafeInteger(vertexIndex) &&
                        vertexIndex >= 0 &&
                        vertexIndex < geometry.vertices.length,
                )
            ) {
                throw new TypeError(
                    `Collider shape ${index} cooked static mesh indices must be valid triangles.`,
                );
            }
            return;
        }
        ValidateVertices(shape.vertices, index, "static mesh", 3);
        if (
            !Array.isArray(shape.indices) ||
            shape.indices.length < 3 ||
            shape.indices.length % 3 !== 0 ||
            !shape.indices.every(
                (vertexIndex) =>
                    Number.isSafeInteger(vertexIndex) &&
                    vertexIndex >= 0 &&
                    vertexIndex < shape.vertices.length,
            )
        ) {
            throw new TypeError(
                `Collider shape ${index} static mesh indices must be valid triangles.`,
            );
        }
        return;
    }

    throw new TypeError(
        `Collider shape ${index} must be a sphere or box.`,
    );
}

function NormalizeShape(shape, index) {
    ValidateColliderShape3D(shape, index);
    const offset = [...(shape.offset ?? [0, 0, 0])];
    const rotation = [...(shape.rotation ?? [0, 0, 0])];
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
            halfExtents: [...shape.halfExtents],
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
            vertices: shape.vertices.map((vertex) => [...vertex]),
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
        vertices: shape.vertices.map((vertex) => [...vertex]),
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
        colliderSetSnapshots.add(snapshot);
        this._shapes = snapshot;
    }
}
