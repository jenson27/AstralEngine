import { ReadVector3 } from "../../../math/vector-input.js";
export function ReadVertices(vertices, name, minimumCount) {
    if (!Array.isArray(vertices) || vertices.length < minimumCount) {
        throw new TypeError(
            `${name} must contain at least ${minimumCount} vertices.`,
        );
    }
    // Accepts array or Vector3 vertices and returns new Vector3 copies.
    return vertices.map((vertex, index) =>
        ReadVector3(vertex, `${name} vertex ${index}`),
    );
}
