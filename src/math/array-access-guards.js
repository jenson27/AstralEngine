// Makes leftover array-style access (v[0], m.length, Float32Array.set(m))
// throw instead of silently reading undefined or copying nothing.
export function InstallArrayAccessGuards(prototype, count, typeName) {
    const ThrowArrayAccess = () => {
        throw new TypeError(
            `${typeName} is not an array. Use its named fields or methods.`,
        );
    };

    for (let index = 0; index < count; index += 1) {
        Object.defineProperty(prototype, index, { get: ThrowArrayAccess });
    }
    Object.defineProperty(prototype, "length", { get: ThrowArrayAccess });
}
