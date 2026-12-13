import { Vector3 } from "./vector3.js";
import { Vector2 } from "./vector2.js";

function ReadValues(value, dimensions, name, { nonNegative = false } = {}) {
    if (
        !Array.isArray(value) ||
        value.length !== dimensions ||
        !value.every((component) => Number.isFinite(component) &&
            (!nonNegative || component >= 0))
    ) {
        const dimensionName = dimensions === 3 ? "three" : "four";
        throw new TypeError(
            `${name} must contain ${dimensionName} finite numbers.`,
        );
    }
    return [...value];
}

// Returns the values of a Vector3 as a new array, and returns any other value unchanged.
// Public inputs accept JSON arrays or Vector3 values; this is the one place that checks which.
export function GetVector3Values(value) {
    return value instanceof Vector3 ? value.ToArray() : value;
}

// Validates a JSON array or a Vector3 and returns a plain-array copy for JSON output.
export function ReadVector3Array(value, name, options) {
    return ReadValues(GetVector3Values(value), 3, name, options);
}

// Accepts a JSON array or a Vector3 and returns a new Vector3.
export function ReadVector3(value, name, options) {
    return Vector3.FromArray(ReadVector3Array(value, name, options));
}

// Validates a JSON array or a Vector2 and returns a plain-array copy for JSON output.
export function ReadVector2Array(value, name) {
    const values = value instanceof Vector2 ? value.ToArray() : value;
    if (
        !Array.isArray(values) ||
        values.length !== 2 ||
        !values.every(Number.isFinite)
    ) {
        throw new TypeError(`${name} must contain two finite numbers.`);
    }
    return [...values];
}

// Accepts a JSON array or a Vector2 and returns a new Vector2.
export function ReadVector2(value, name) {
    return Vector2.FromArray(ReadVector2Array(value, name));
}

// Colors stay plain arrays: [red, green, blue].
export function ReadColor3(value, name, options) {
    return ReadValues(value, 3, name, options);
}

export function ReadVector4(value, name) {
    return ReadValues(value, 4, name);
}
