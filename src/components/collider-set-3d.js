const DEFAULT_SHAPE = Object.freeze({
    shape: "sphere",
    radius: 0.5,
    offset: Object.freeze([0, 0, 0]),
    rotation: Object.freeze([0, 0, 0]),
    friction: 0.5,
    restitution: 0,
    isTrigger: false,
});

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

    if (shape.shape === "sphere") {
        return {
            shape: "sphere",
            radius: shape.radius,
            offset,
            rotation,
            friction,
            restitution,
            isTrigger,
        };
    }

    return {
        shape: "box",
        halfExtents: [...shape.halfExtents],
        offset,
        rotation,
        friction,
        restitution,
        isTrigger,
    };
}

export class ColliderSet3D {
    static CanBeDisabled = false;

    constructor(shapes = [DEFAULT_SHAPE]) {
        this.SetShapes(shapes);
    }

    SetShapes(shapes) {
        if (!Array.isArray(shapes) || shapes.length === 0) {
            throw new TypeError("Collider set must contain at least one shape.");
        }

        this.shapes = shapes.map(NormalizeShape);
    }
}
