function ReadVector(value, dimensions, name, { nonNegative = false } = {}) {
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

export function ReadVector3(value, name, options) {
    return ReadVector(value, 3, name, options);
}

export function ReadVector4(value, name) {
    return ReadVector(value, 4, name);
}
