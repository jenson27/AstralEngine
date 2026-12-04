import { GetBounds, ReadVertices } from "./physics-shape-data-3d.js";

function GetTriangleBounds(vertices, indices, triangleIndex) {
    return GetBounds([
        vertices[indices[triangleIndex * 3]],
        vertices[indices[triangleIndex * 3 + 1]],
        vertices[indices[triangleIndex * 3 + 2]],
    ]);
}

function UnionBounds(left, right) {
    return {
        minimum: left.minimum.map((value, axis) =>
            Math.min(value, right.minimum[axis]),
        ),
        maximum: left.maximum.map((value, axis) =>
            Math.max(value, right.maximum[axis]),
        ),
    };
}

function BoundsOverlap(left, right) {
    return left.minimum.every(
        (minimum, axis) =>
            minimum <= right.maximum[axis] &&
            right.minimum[axis] <= left.maximum[axis],
    );
}

function BuildMeshBvh(vertices, indices, triangleIndices) {
    const firstBounds = GetTriangleBounds(vertices, indices, triangleIndices[0]);
    const bounds = triangleIndices.slice(1).reduce(
        (current, triangleIndex) =>
            UnionBounds(
                current,
                GetTriangleBounds(vertices, indices, triangleIndex),
            ),
        firstBounds,
    );
    if (triangleIndices.length <= 8) {
        return { bounds, triangleIndices };
    }

    const extents = bounds.maximum.map(
        (value, axis) => value - bounds.minimum[axis],
    );
    const splitAxis = extents.indexOf(Math.max(...extents));
    const sorted = [...triangleIndices].sort((left, right) => {
        const leftBounds = GetTriangleBounds(vertices, indices, left);
        const rightBounds = GetTriangleBounds(vertices, indices, right);
        const leftCenter =
            leftBounds.minimum[splitAxis] + leftBounds.maximum[splitAxis];
        const rightCenter =
            rightBounds.minimum[splitAxis] + rightBounds.maximum[splitAxis];
        return leftCenter - rightCenter || left - right;
    });
    const middle = Math.floor(sorted.length / 2);
    return {
        bounds,
        left: BuildMeshBvh(vertices, indices, sorted.slice(0, middle)),
        right: BuildMeshBvh(vertices, indices, sorted.slice(middle)),
    };
}

export function CookStaticMeshCollider3D(vertices, indices) {
    const cookedVertices = ReadVertices(vertices, "Static mesh collider", 3);
    if (
        !Array.isArray(indices) ||
        indices.length < 3 ||
        indices.length % 3 !== 0 ||
        !indices.every(
            (index) =>
                Number.isSafeInteger(index) &&
                index >= 0 &&
                index < cookedVertices.length,
        )
    ) {
        throw new TypeError(
            "Static mesh collider indices must be valid triangles.",
        );
    }

    const cookedIndices = [...indices];
    const triangleIndices = Array.from(
        { length: cookedIndices.length / 3 },
        (_, index) => index,
    );
    return {
        vertices: cookedVertices,
        indices: cookedIndices,
        bounds: GetBounds(cookedVertices),
        bvh: BuildMeshBvh(cookedVertices, cookedIndices, triangleIndices),
        triangleCount: triangleIndices.length,
    };
}

export function QueryStaticMeshTriangles(cookedMesh, bounds, output = []) {
    function Visit(node) {
        if (!BoundsOverlap(node.bounds, bounds)) {
            return;
        }
        if (node.triangleIndices) {
            for (const triangleIndex of node.triangleIndices) {
                if (
                    BoundsOverlap(
                        GetTriangleBounds(
                            cookedMesh.vertices,
                            cookedMesh.indices,
                            triangleIndex,
                        ),
                        bounds,
                    )
                ) {
                    output.push(triangleIndex);
                }
            }
            return;
        }
        Visit(node.left);
        Visit(node.right);
    }

    Visit(cookedMesh.bvh);
    return output;
}
