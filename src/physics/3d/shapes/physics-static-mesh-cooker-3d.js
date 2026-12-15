// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { Bounds3 } from "../../../math/bounds3.js";
import { ReadVertices } from "./physics-shape-data-3d.js";

function GetTriangleBounds(vertices, indices, triangleIndex) {
    return Bounds3.FromPoints([
        vertices[indices[triangleIndex * 3]],
        vertices[indices[triangleIndex * 3 + 1]],
        vertices[indices[triangleIndex * 3 + 2]],
    ]);
}

function BuildMeshBvh(vertices, indices, triangleIndices) {
    const firstBounds = GetTriangleBounds(vertices, indices, triangleIndices[0]);
    const bounds = triangleIndices.slice(1).reduce(
        (current, triangleIndex) =>
            Bounds3.Union(
                current,
                GetTriangleBounds(vertices, indices, triangleIndex),
            ),
        firstBounds,
    );
    if (triangleIndices.length <= 8) {
        return { bounds, triangleIndices };
    }

    const extents = bounds.maximum.Subtract(bounds.minimum).ToArray();
    const splitAxis = extents.indexOf(Math.max(...extents));
    const sorted = [...triangleIndices].sort((left, right) => {
        const leftBounds = GetTriangleBounds(vertices, indices, left);
        const rightBounds = GetTriangleBounds(vertices, indices, right);
        const leftCenter =
            leftBounds.minimum.GetAxis(splitAxis) +
            leftBounds.maximum.GetAxis(splitAxis);
        const rightCenter =
            rightBounds.minimum.GetAxis(splitAxis) +
            rightBounds.maximum.GetAxis(splitAxis);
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
        bounds: Bounds3.FromPoints(cookedVertices),
        bvh: BuildMeshBvh(cookedVertices, cookedIndices, triangleIndices),
        triangleCount: triangleIndices.length,
    };
}

export function QueryStaticMeshTriangles(cookedMesh, bounds, output = []) {
    function Visit(node) {
        if (!Bounds3.Overlaps(node.bounds, bounds)) {
            return;
        }
        if (node.triangleIndices) {
            for (const triangleIndex of node.triangleIndices) {
                if (
                    Bounds3.Overlaps(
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
