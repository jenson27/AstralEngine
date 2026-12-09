import { Vector3 } from "./vector3.js";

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

// Accepts a JSON array or a Vector3 and returns a new Vector3.
export function ReadVector3(value, name, options) {
    const values = value instanceof Vector3 ? value.ToArray() : value;
    return Vector3.FromArray(ReadValues(values, 3, name, options));
}

// Colors stay plain arrays: [red, green, blue].
export function ReadColor3(value, name, options) {
    return ReadValues(value, 3, name, options);
}

export function ReadVector4(value, name) {
    return ReadValues(value, 4, name);
}
