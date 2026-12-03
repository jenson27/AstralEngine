import { GetPhysicsColliderGeometry3D } from "./physics-collider-asset-3d.js";

function ReadVertices(vertices, name, minimumCount) {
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

function Subtract3(left, right) {
    return left.map((value, axis) => value - right[axis]);
}

function Add3(left, right) {
    return left.map((value, axis) => value + right[axis]);
}

function Scale3(vector, scale) {
    return vector.map((value) => value * scale);
}

function Dot3(left, right) {
    return left.reduce((sum, value, axis) => sum + value * right[axis], 0);
}

function Cross3(left, right) {
    return [
        left[1] * right[2] - left[2] * right[1],
        left[2] * right[0] - left[0] * right[2],
        left[0] * right[1] - left[1] * right[0],
    ];
}

function LengthSquared3(vector) {
    return Dot3(vector, vector);
}

function GetBounds(vertices) {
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

function GetScale(bounds) {
    return Math.max(
        1,
        ...bounds.maximum.map((value, axis) => value - bounds.minimum[axis]),
    );
}

function GetInitialTetrahedron(vertices, epsilon) {
    let first = 0;
    let second = 0;
    for (let index = 1; index < vertices.length; index += 1) {
        if (vertices[index][0] < vertices[first][0]) {
            first = index;
        }
        if (vertices[index][0] > vertices[second][0]) {
            second = index;
        }
    }
    const line = Subtract3(vertices[second], vertices[first]);
    const lineLengthSquared = LengthSquared3(line);
    if (lineLengthSquared <= epsilon * epsilon) {
        throw new RangeError("Convex collider vertices must not be collinear.");
    }

    let third = -1;
    let greatestLineDistance = 0;
    for (let index = 0; index < vertices.length; index += 1) {
        if (index === first || index === second) {
            continue;
        }
        const offset = Subtract3(vertices[index], vertices[first]);
        const distanceSquared =
            LengthSquared3(Cross3(line, offset)) / lineLengthSquared;
        if (distanceSquared > greatestLineDistance) {
            third = index;
            greatestLineDistance = distanceSquared;
        }
    }
    if (third < 0 || greatestLineDistance <= epsilon * epsilon) {
        throw new RangeError("Convex collider vertices must not be collinear.");
    }

    const planeNormal = Cross3(
        line,
        Subtract3(vertices[third], vertices[first]),
    );
    const normalLength = Math.sqrt(LengthSquared3(planeNormal));
    let fourth = -1;
    let greatestPlaneDistance = 0;
    for (let index = 0; index < vertices.length; index += 1) {
        if (index === first || index === second || index === third) {
            continue;
        }
        const distance = Math.abs(
            Dot3(planeNormal, Subtract3(vertices[index], vertices[first])) /
                normalLength,
        );
        if (distance > greatestPlaneDistance) {
            fourth = index;
            greatestPlaneDistance = distance;
        }
    }
    if (fourth < 0 || greatestPlaneDistance <= epsilon) {
        throw new RangeError("Convex collider vertices must not be coplanar.");
    }

    return [first, second, third, fourth];
}

function CreateFace(vertices, first, second, third, interior) {
    let indices = [first, second, third];
    let normal = Cross3(
        Subtract3(vertices[second], vertices[first]),
        Subtract3(vertices[third], vertices[first]),
    );
    const length = Math.sqrt(LengthSquared3(normal));
    if (length <= 0) {
        return null;
    }
    normal = Scale3(normal, 1 / length);
    if (Dot3(normal, Subtract3(interior, vertices[first])) > 0) {
        indices = [first, third, second];
        normal = Scale3(normal, -1);
    }
    return { indices, normal };
}

function AddHorizonEdge(edges, first, second) {
    const low = Math.min(first, second);
    const high = Math.max(first, second);
    const key = `${low}:${high}`;
    const edge = edges.get(key);
    if (edge) {
        edge.count += 1;
    } else {
        edges.set(key, { first, second, count: 1 });
    }
}

function CookConvexHull(vertices) {
    const rawVertices = ReadVertices(vertices, "Convex collider", 4);
    const bounds = GetBounds(rawVertices);
    const epsilon = GetScale(bounds) * 1e-7;
    const uniqueVertices = [];
    for (const vertex of rawVertices) {
        if (
            uniqueVertices.some(
                (existing) =>
                    LengthSquared3(Subtract3(existing, vertex)) <=
                    epsilon * epsilon,
            )
        ) {
            continue;
        }
        uniqueVertices.push(vertex);
    }
    if (uniqueVertices.length < 4) {
        throw new RangeError(
            "Convex collider needs four distinct non-coplanar vertices.",
        );
    }

    const tetrahedron = GetInitialTetrahedron(uniqueVertices, epsilon);
    const interior = Scale3(
        tetrahedron.reduce(
            (sum, index) => Add3(sum, uniqueVertices[index]),
            [0, 0, 0],
        ),
        1 / tetrahedron.length,
    );
    let faces = [
        CreateFace(
            uniqueVertices,
            tetrahedron[0],
            tetrahedron[1],
            tetrahedron[2],
            interior,
        ),
        CreateFace(
            uniqueVertices,
            tetrahedron[0],
            tetrahedron[3],
            tetrahedron[1],
            interior,
        ),
        CreateFace(
            uniqueVertices,
            tetrahedron[1],
            tetrahedron[3],
            tetrahedron[2],
            interior,
        ),
        CreateFace(
            uniqueVertices,
            tetrahedron[2],
            tetrahedron[3],
            tetrahedron[0],
            interior,
        ),
    ];
    faces = faces.filter(Boolean);
    const initialIndices = new Set(tetrahedron);

    for (let pointIndex = 0; pointIndex < uniqueVertices.length; pointIndex += 1) {
        if (initialIndices.has(pointIndex)) {
            continue;
        }
        const point = uniqueVertices[pointIndex];
        const visible = faces.filter(
            (face) =>
                Dot3(
                    face.normal,
                    Subtract3(point, uniqueVertices[face.indices[0]]),
                ) > epsilon,
        );
        if (visible.length === 0) {
            continue;
        }

        const visibleSet = new Set(visible);
        const edges = new Map();
        for (const face of visible) {
            AddHorizonEdge(edges, face.indices[0], face.indices[1]);
            AddHorizonEdge(edges, face.indices[1], face.indices[2]);
            AddHorizonEdge(edges, face.indices[2], face.indices[0]);
        }
        faces = faces.filter((face) => !visibleSet.has(face));
        for (const edge of edges.values()) {
            if (edge.count !== 1) {
                continue;
            }
            const face = CreateFace(
                uniqueVertices,
                edge.first,
                edge.second,
                pointIndex,
                interior,
            );
            if (face) {
                faces.push(face);
            }
        }
    }

    const hullIndices = [...new Set(faces.flatMap((face) => face.indices))];
    const indexBySource = new Map(
        hullIndices.map((sourceIndex, index) => [sourceIndex, index]),
    );
    const hullVertices = hullIndices.map((index) => uniqueVertices[index]);
    const hullFaces = faces.map((face) =>
        face.indices.map((index) => indexBySource.get(index)),
    );
    let signedVolume = 0;
    const centroidNumerator = [0, 0, 0];
    for (const [first, second, third] of hullFaces) {
        const tetrahedronVolume =
            Dot3(
                hullVertices[first],
                Cross3(hullVertices[second], hullVertices[third]),
            ) / 6;
        signedVolume += tetrahedronVolume;
        const tetrahedronCentroid = Scale3(
            Add3(
                Add3(hullVertices[first], hullVertices[second]),
                hullVertices[third],
            ),
            0.25,
        );
        for (let axis = 0; axis < 3; axis += 1) {
            centroidNumerator[axis] +=
                tetrahedronCentroid[axis] * tetrahedronVolume;
        }
    }
    const volume = Math.abs(signedVolume);
    if (!Number.isFinite(volume) || volume <= epsilon ** 3) {
        throw new RangeError("Convex collider hull must enclose a volume.");
    }

    return {
        vertices: hullVertices,
        faces: hullFaces,
        bounds: GetBounds(hullVertices),
        volume,
        centerOfMass: Scale3(centroidNumerator, 1 / signedVolume),
    };
}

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

export function CookConvexCollider3D(vertices) {
    return CookConvexHull(vertices);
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

const cookedGeometryByCollider = new WeakMap();

export function GetCookedColliderGeometry(collider) {
    if (!collider || typeof collider !== "object") {
        throw new TypeError("Collider geometry source must be an object.");
    }
    if (collider.physicsAssetHandle) {
        return GetPhysicsColliderGeometry3D(
            collider.physicsAssetHandle.Current,
            collider.shape,
            collider.geometryIndex,
        );
    }
    if (collider.cookedGeometry) {
        return collider.cookedGeometry;
    }
    const cachedGeometry = cookedGeometryByCollider.get(collider);
    if (cachedGeometry) {
        return cachedGeometry;
    }

    let cookedGeometry;
    if (collider.shape === "convex") {
        cookedGeometry = CookConvexCollider3D(collider.vertices);
    } else if (collider.shape === "staticMesh") {
        cookedGeometry = CookStaticMeshCollider3D(
            collider.vertices,
            collider.indices,
        );
    } else {
        return null;
    }
    cookedGeometryByCollider.set(collider, cookedGeometry);
    return cookedGeometry;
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
