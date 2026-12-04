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

export function GetBounds(vertices) {
    const minimum = [Infinity, Infinity, Infinity];
    const maximum = [-Infinity, -Infinity, -Infinity];
    for (const vertex of vertices) {
        for (let axis = 0; axis < 3; axis += 1) {
            minimum[axis] = Math.min(minimum[axis], vertex[axis]);
            maximum[axis] = Math.max(maximum[axis], vertex[axis]);
        }
    }
    return { minimum, maximum };
}
