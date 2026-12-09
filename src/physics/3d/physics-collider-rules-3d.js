import { GetPhysicsColliderGeometry3D } from "./shapes/physics-collider-asset-3d.js";
import { Vector3 } from "../../math/vector3.js";

const colliderSetSnapshots = new WeakSet();

export function MarkColliderSetSnapshot(shapes) {
    colliderSetSnapshots.add(shapes);
}

export function IsColliderSetSnapshot(shapes) {
    return colliderSetSnapshots.has(shapes);
}
// Vector fields can be JSON arrays or Vector3 objects.
function GetVectorValues(value) {
    return value instanceof Vector3 ? value.ToArray() : value;
}

function ValidateVertices(vertices, index, shapeName, minimumCount) {
    if (!Array.isArray(vertices) || vertices.length < minimumCount) {
        throw new TypeError(
            `Collider shape ${index} ${shapeName} needs at least ${minimumCount} vertices.`,
        );
    }
    for (let vertexIndex = 0; vertexIndex < vertices.length; vertexIndex += 1) {
        const vertex = GetVectorValues(vertices[vertexIndex]);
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
    const values = GetVectorValues(value);
    if (!Array.isArray(values) || values.length !== 3) {
        throw new TypeError(
            positive
                ? `Collider shape ${index} ${fieldName} must contain three positive finite numbers.`
                : `Collider shape ${index} ${fieldName} must contain three finite numbers.`,
        );
    }

    for (let axis = 0; axis < 3; axis += 1) {
        const entry = values[axis];
        if (!Number.isFinite(entry) || (positive && entry <= 0)) {
            throw new TypeError(
                positive
                    ? `Collider shape ${index} ${fieldName} must contain three positive finite numbers.`
                    : `Collider shape ${index} ${fieldName} must contain three finite numbers.`,
            );
        }
    }
}

function ValidateColliderTransformProperties(shape, index) {
    if (shape.offset != null) {
        ValidateVector3(shape.offset, index, "offset");
    }
    if (shape.rotation != null) {
        ValidateVector3(shape.rotation, index, "rotation");
    }
}

function ValidateColliderMaterialProperties(shape, index) {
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
}

function ValidateColliderFilterProperties(shape, index) {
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
}

function ValidateColliderProperties(shape, index) {
    ValidateColliderTransformProperties(shape, index);
    ValidateColliderMaterialProperties(shape, index);
    ValidateColliderFilterProperties(shape, index);
}

function ValidateSphereShape(shape, index) {
    if (!Number.isFinite(shape.radius) || shape.radius <= 0) {
        throw new RangeError(
            `Collider shape ${index} radius must be greater than zero.`,
        );
    }
}

function ValidateBoxShape(shape, index) {
    ValidateVector3(shape.halfExtents, index, "half extents", true);
}

function HasCookedGeometryReference(shape) {
    return (
        shape.physicsAssetId !== undefined ||
        shape.geometryIndex !== undefined
    );
}

function ValidateCookedGeometryReference(shape, index, shapeKind) {
    if (
        typeof shape.physicsAssetId !== "string" ||
        shape.physicsAssetId.trim() === "" ||
        !Number.isSafeInteger(shape.geometryIndex) ||
        shape.geometryIndex < 0 ||
        !shape.physicsAssetHandle ||
        shape.physicsAssetHandle.AssetId !== shape.physicsAssetId
    ) {
        throw new TypeError(
            `Collider shape ${index} cooked ${shapeKind} reference is incomplete.`,
        );
    }
}

function ValidateConvexShape(shape, index) {
    if (HasCookedGeometryReference(shape)) {
        ValidateCookedGeometryReference(shape, index, "convex");
        const geometry = GetPhysicsColliderGeometry3D(
            shape.physicsAssetHandle.Current,
            "convex",
            shape.geometryIndex,
        );
        ValidateVertices(geometry.vertices, index, "cooked convex", 4);
        return;
    }
    ValidateVertices(shape.vertices, index, "convex", 4);
}

function ValidateStaticMeshIndices(mesh, index, shapeKind) {
    if (
        !Array.isArray(mesh.indices) ||
        mesh.indices.length < 3 ||
        mesh.indices.length % 3 !== 0 ||
        !mesh.indices.every(
            (vertexIndex) =>
                Number.isSafeInteger(vertexIndex) &&
                vertexIndex >= 0 &&
                vertexIndex < mesh.vertices.length,
        )
    ) {
        throw new TypeError(
            `Collider shape ${index} ${shapeKind} indices must be valid triangles.`,
        );
    }
}

function ValidateStaticMeshShape(shape, index) {
    if (HasCookedGeometryReference(shape)) {
        ValidateCookedGeometryReference(shape, index, "static mesh");
        const geometry = GetPhysicsColliderGeometry3D(
            shape.physicsAssetHandle.Current,
            "staticMesh",
            shape.geometryIndex,
        );
        ValidateVertices(geometry.vertices, index, "cooked static mesh", 3);
        ValidateStaticMeshIndices(geometry, index, "cooked static mesh");
        return;
    }
    ValidateVertices(shape.vertices, index, "static mesh", 3);
    ValidateStaticMeshIndices(shape, index, "static mesh");
}

export function ValidateColliderShape3D(shape, index) {
    if (!shape || typeof shape !== "object" || Array.isArray(shape)) {
        throw new TypeError(`Collider shape ${index} must be an object.`);
    }

    ValidateColliderProperties(shape, index);

    if (shape.shape === "sphere") {
        ValidateSphereShape(shape, index);
        return;
    }

    if (shape.shape === "box") {
        ValidateBoxShape(shape, index);
        return;
    }

    if (shape.shape === "convex") {
        ValidateConvexShape(shape, index);
        return;
    }

    if (shape.shape === "staticMesh") {
        ValidateStaticMeshShape(shape, index);
        return;
    }

    throw new TypeError(
        `Collider shape ${index} must be a sphere or box.`,
    );
}
