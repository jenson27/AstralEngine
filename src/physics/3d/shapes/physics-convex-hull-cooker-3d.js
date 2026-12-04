import { ReadVertices, GetBounds } from "./physics-shape-data-3d.js";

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

function GetUniqueVertices(vertices, epsilon) {
    const uniqueVertices = [];
    for (const vertex of vertices) {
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
    return uniqueVertices;
}

function CreateInitialHull(vertices, epsilon) {
    const tetrahedron = GetInitialTetrahedron(vertices, epsilon);
    const interior = Scale3(
        tetrahedron.reduce(
            (sum, index) => Add3(sum, vertices[index]),
            [0, 0, 0],
        ),
        1 / tetrahedron.length,
    );
    const faces = [
        CreateFace(
            vertices,
            tetrahedron[0],
            tetrahedron[1],
            tetrahedron[2],
            interior,
        ),
        CreateFace(
            vertices,
            tetrahedron[0],
            tetrahedron[3],
            tetrahedron[1],
            interior,
        ),
        CreateFace(
            vertices,
            tetrahedron[1],
            tetrahedron[3],
            tetrahedron[2],
            interior,
        ),
        CreateFace(
            vertices,
            tetrahedron[2],
            tetrahedron[3],
            tetrahedron[0],
            interior,
        ),
    ];
    return {
        interior,
        faces: faces.filter(Boolean),
        initialIndices: new Set(tetrahedron),
    };
}

function AddPointToHull(vertices, faces, pointIndex, interior, epsilon) {
    const point = vertices[pointIndex];
    const visible = faces.filter(
        (face) =>
            Dot3(
                face.normal,
                Subtract3(point, vertices[face.indices[0]]),
            ) > epsilon,
    );
    if (visible.length === 0) {
        return faces;
    }

    const visibleSet = new Set(visible);
    const edges = new Map();
    for (const face of visible) {
        AddHorizonEdge(edges, face.indices[0], face.indices[1]);
        AddHorizonEdge(edges, face.indices[1], face.indices[2]);
        AddHorizonEdge(edges, face.indices[2], face.indices[0]);
    }
    const remainingFaces = faces.filter((face) => !visibleSet.has(face));
    for (const edge of edges.values()) {
        if (edge.count !== 1) {
            continue;
        }
        const face = CreateFace(
            vertices,
            edge.first,
            edge.second,
            pointIndex,
            interior,
        );
        if (face) {
            remainingFaces.push(face);
        }
    }
    return remainingFaces;
}

function CreateCookedHullGeometry(vertices, faces, epsilon) {
    const hullIndices = [...new Set(faces.flatMap((face) => face.indices))];
    const indexBySource = new Map(
        hullIndices.map((sourceIndex, index) => [sourceIndex, index]),
    );
    const hullVertices = hullIndices.map((index) => vertices[index]);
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

function CookConvexHull(vertices) {
    const rawVertices = ReadVertices(vertices, "Convex collider", 4);
    const epsilon = GetScale(GetBounds(rawVertices)) * 1e-7;
    const uniqueVertices = GetUniqueVertices(rawVertices, epsilon);
    const initialHull = CreateInitialHull(uniqueVertices, epsilon);
    let faces = initialHull.faces;

    for (
        let pointIndex = 0;
        pointIndex < uniqueVertices.length;
        pointIndex += 1
    ) {
        if (initialHull.initialIndices.has(pointIndex)) {
            continue;
        }
        faces = AddPointToHull(
            uniqueVertices,
            faces,
            pointIndex,
            initialHull.interior,
            epsilon,
        );
    }

    return CreateCookedHullGeometry(uniqueVertices, faces, epsilon);
}

export function CookConvexCollider3D(vertices) {
    return CookConvexHull(vertices);
}
