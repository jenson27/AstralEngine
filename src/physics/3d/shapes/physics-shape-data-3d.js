export function ReadVertices(vertices, name, minimumCount) {
    if (!Array.isArray(vertices) || vertices.length < minimumCount) {
        throw new TypeError(
            `${name} must contain at least ${minimumCount} vertices.`,
        );
    }
    return vertices.map((vertex, index) => {
        if (
            !Array.isArray(vertex) ||
            vertex.length !== 3 ||
            !vertex.every(Number.isFinite)
        ) {
            throw new TypeError(
                `${name} vertex ${index} must contain three finite numbers.`,
            );
        }
        return [...vertex];
    });
}
