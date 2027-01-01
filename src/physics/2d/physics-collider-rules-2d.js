// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { ReadVector2Array } from "../../math/vector-input.js";
import {
    DefaultFriction2D,
    LinearSlop2D,
    MaxPolygonVertices2D,
} from "./physics-constants-2d.js";
import { ComputeHull2D } from "./shapes/physics-hull-2d.js";

const colliderSetSnapshots = new WeakSet();
const commonFields = new Set([
    "shape",
    "offset",
    "rotation",
    "friction",
    "restitution",
    "isTrigger",
    "layer",
    "collisionMask",
]);
const shapeFields = {
    circle: new Set(["radius"]),
    capsule: new Set(["center1", "center2", "radius"]),
    box: new Set(["halfExtents", "radius"]),
    polygon: new Set(["vertices", "radius"]),
    segment: new Set(["point1", "point2"]),
};

function ReadColliderVector(value, index, fieldName) {
    return ReadVector2Array(value, `Collider shape ${index} ${fieldName}`);
}

function ValidatePositiveVector(value, index, fieldName) {
    const components = ReadColliderVector(value, index, fieldName);
    if (!components.every((component) => component > 0)) {
        throw new TypeError(
            `Collider shape ${index} ${fieldName} must contain two positive finite numbers.`,
        );
    }
}

function ValidateRadius(shape, index, positive) {
    const valid = Number.isFinite(shape.radius) &&
        (positive ? shape.radius > 0 : shape.radius >= 0);
    if (!valid) {
        throw new RangeError(
            positive
                ? `Collider shape ${index} radius must be greater than zero.`
                : `Collider shape ${index} radius must be a non-negative finite number.`,
        );
    }
}

function ValidateDifferentPoints(pointA, pointB, message) {
    const x = pointA[0] - pointB[0];
    const y = pointA[1] - pointB[1];
    if (x * x + y * y <= LinearSlop2D * LinearSlop2D) {
        throw new RangeError(message);
    }
}

function ValidateTransformFields(shape, index) {
    if (shape.offset != null) {
        ReadColliderVector(shape.offset, index, "offset");
    }
    if (shape.rotation != null && !Number.isFinite(shape.rotation)) {
        throw new TypeError(`Collider shape ${index} rotation must be a finite number.`);
    }
}

function ValidateMaterialFields(shape, index) {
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
            shape.restitution < 0 || shape.restitution > 1)
    ) {
        throw new RangeError(
            `Collider shape ${index} restitution must be from zero to one.`,
        );
    }
}

function ValidateFilterFields(shape, index) {
    if (shape.isTrigger != null && typeof shape.isTrigger !== "boolean") {
        throw new TypeError(`Collider shape ${index} isTrigger must be a boolean.`);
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
            shape.collisionMask < 0 || shape.collisionMask > 0xffffffff)
    ) {
        throw new RangeError(
            `Collider shape ${index} collision mask must be a 32-bit unsigned integer.`,
        );
    }
}

function ValidateCommonFields(shape, index) {
    ValidateTransformFields(shape, index);
    ValidateMaterialFields(shape, index);
    ValidateFilterFields(shape, index);
}

function ValidateShapeFields(shape, index) {
    const shapeSpecificFields = shapeFields[shape.shape];
    for (const fieldName of Object.keys(shape)) {
        if (!commonFields.has(fieldName) && !shapeSpecificFields.has(fieldName)) {
            throw new TypeError(`Collider shape ${index} has unknown field ${fieldName}.`);
        }
    }

    if (shape.shape === "circle") {
        ValidateRadius(shape, index, true);
        return;
    }
    if (shape.shape === "capsule") {
        const center1 = ReadColliderVector(shape.center1, index, "center1");
        const center2 = ReadColliderVector(shape.center2, index, "center2");
        ValidateDifferentPoints(
            center1,
            center2,
            `Collider shape ${index} capsule centers must be more than ${LinearSlop2D} m apart.`,
        );
        ValidateRadius(shape, index, true);
        return;
    }
    if (shape.shape === "box") {
        ValidatePositiveVector(shape.halfExtents, index, "half extents");
        ValidateRadius(shape, index, false);
        return;
    }
    if (shape.shape === "polygon") {
        if (
            !Array.isArray(shape.vertices) ||
            shape.vertices.length < 3 ||
            shape.vertices.length > MaxPolygonVertices2D
        ) {
            throw new TypeError(`Collider shape ${index} polygon needs 3 to 8 vertices.`);
        }
        const vertices = shape.vertices.map((vertex, vertexIndex) => {
            const [x, y] = ReadColliderVector(
                vertex,
                index,
                `vertex ${vertexIndex}`,
            );
            return { x, y };
        });
        ValidateRadius(shape, index, false);
        if (ComputeHull2D(vertices).count === 0) {
            throw new RangeError(
                `Collider shape ${index} polygon vertices must form a valid convex hull.`,
            );
        }
        return;
    }

    const point1 = ReadColliderVector(shape.point1, index, "point1");
    const point2 = ReadColliderVector(shape.point2, index, "point2");
    ValidateDifferentPoints(
        point1,
        point2,
        `Collider shape ${index} segment points must be more than ${LinearSlop2D} m apart.`,
    );
}

export function ValidateColliderShape2D(shape, index) {
    if (!shape || typeof shape !== "object" || Array.isArray(shape)) {
        throw new TypeError(`Collider shape ${index} must be an object.`);
    }
    if (!shapeFields[shape.shape]) {
        throw new TypeError(
            `Collider shape ${index} must be a circle, capsule, box, polygon, or segment.`,
        );
    }
    ValidateCommonFields(shape, index);
    ValidateShapeFields(shape, index);
}

function FreezeDeep(value) {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
        for (const child of Object.values(value)) {
            FreezeDeep(child);
        }
        Object.freeze(value);
    }
    return value;
}

function CopyVector(value) {
    return ReadVector2Array(value, "Collider shape vector");
}

function NormalizeColliderShape(shape) {
    const normalized = {
        shape: shape.shape,
        offset: shape.offset == null ? [0, 0] : CopyVector(shape.offset),
        rotation: shape.rotation ?? 0,
        friction: shape.friction ?? DefaultFriction2D,
        restitution: shape.restitution ?? 0,
        isTrigger: shape.isTrigger ?? false,
        layer: shape.layer ?? 0,
        collisionMask: shape.collisionMask ?? 0xffffffff,
    };

    if (shape.shape === "circle") {
        normalized.radius = shape.radius;
    } else if (shape.shape === "capsule") {
        normalized.center1 = CopyVector(shape.center1);
        normalized.center2 = CopyVector(shape.center2);
        normalized.radius = shape.radius;
    } else if (shape.shape === "box") {
        normalized.halfExtents = CopyVector(shape.halfExtents);
        normalized.radius = shape.radius;
    } else if (shape.shape === "polygon") {
        normalized.vertices = shape.vertices.map(CopyVector);
        normalized.radius = shape.radius;
    } else {
        normalized.point1 = CopyVector(shape.point1);
        normalized.point2 = CopyVector(shape.point2);
    }
    return FreezeDeep(normalized);
}

export function NormalizeColliderShape2D(shape, index = 0) {
    ValidateColliderShape2D(shape, index);
    return NormalizeColliderShape(shape);
}

export function MarkColliderSetSnapshot2D(shapes) {
    if (!Array.isArray(shapes)) {
        throw new TypeError("Collider set snapshot must be an array.");
    }
    colliderSetSnapshots.add(shapes);
}

export function IsColliderSetSnapshot2D(shapes) {
    return colliderSetSnapshots.has(shapes);
}

export const DefaultColliderShape2D = NormalizeColliderShape({
    shape: "circle",
    radius: 0.5,
});
