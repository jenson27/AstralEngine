// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { Bounds3 } from "../../../math/bounds3.js";
import { Vector3 } from "../../../math/vector3.js";
import { ReadVertices } from "./physics-shape-data-3d.js";

function GetScale(bounds) {
    return Math.max(
        1,
        bounds.maximum.x - bounds.minimum.x,
        bounds.maximum.y - bounds.minimum.y,
        bounds.maximum.z - bounds.minimum.z,
    );
}

function GetExtremeXVertexIndices(vertices) {
    let first = 0;
    let second = 0;
    for (let index = 1; index < vertices.length; index += 1) {
        if (vertices[index].x < vertices[first].x) {
            first = index;
        }
        if (vertices[index].x > vertices[second].x) {
            second = index;
        }
    }
    return { first, second };
}

function GetFarthestVertexFromLine(
    vertices,
    first,
    second,
    line,
    lineLengthSquared,
    epsilon,
) {
    let third = -1;
    let greatestLineDistance = 0;
    for (let index = 0; index < vertices.length; index += 1) {
        if (index === first || index === second) {
            continue;
        }
        const offset = vertices[index].Subtract(vertices[first]);
        const distanceSquared =
            line.Cross(offset).LengthSquared() / lineLengthSquared;
        if (distanceSquared > greatestLineDistance) {
            third = index;
            greatestLineDistance = distanceSquared;
        }
    }
    if (third < 0 || greatestLineDistance <= epsilon * epsilon) {
        throw new RangeError("Convex collider vertices must not be collinear.");
    }
    return third;
}

function GetFarthestVertexFromPlane(
    vertices,
    first,
    second,
    third,
    planeNormal,
    epsilon,
) {
    const normalLength = Math.sqrt(planeNormal.LengthSquared());
    let fourth = -1;
    let greatestPlaneDistance = 0;
    for (let index = 0; index < vertices.length; index += 1) {
        if (index === first || index === second || index === third) {
            continue;
        }
        const distance = Math.abs(
            planeNormal.Dot(vertices[index].Subtract(vertices[first])) /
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
    return fourth;
}

function GetInitialTetrahedron(vertices, epsilon) {
    const { first, second } = GetExtremeXVertexIndices(vertices);
    const line = vertices[second].Subtract(vertices[first]);
    const lineLengthSquared = line.LengthSquared();
    if (lineLengthSquared <= epsilon * epsilon) {
        throw new RangeError("Convex collider vertices must not be collinear.");
    }

    const third = GetFarthestVertexFromLine(
        vertices,
        first,
        second,
        line,
        lineLengthSquared,
        epsilon,
    );
    const planeNormal = line.Cross(
        vertices[third].Subtract(vertices[first]),
    );
    const fourth = GetFarthestVertexFromPlane(
        vertices,
        first,
        second,
        third,
        planeNormal,
        epsilon,
    );

    return [first, second, third, fourth];
}

function CreateFace(vertices, first, second, third, interior) {
    let indices = [first, second, third];
    let normal = vertices[second].Subtract(vertices[first]).Cross(
        vertices[third].Subtract(vertices[first]),
    );
    const length = Math.sqrt(normal.LengthSquared());
    if (length <= 0) {
        return null;
    }
    normal = normal.Scale(1 / length);
    if (normal.Dot(interior.Subtract(vertices[first])) > 0) {
        indices = [first, third, second];
        normal = normal.Scale(-1);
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
                    existing.Subtract(vertex).LengthSquared() <=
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
    const interior = tetrahedron.reduce(
        (sum, index) => sum.Add(vertices[index]),
        new Vector3(),
    ).Scale(1 / tetrahedron.length);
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
            face.normal.Dot(
                point.Subtract(vertices[face.indices[0]]),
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
    const centroidNumerator = new Vector3();
    for (const [first, second, third] of hullFaces) {
        const tetrahedronVolume =
            hullVertices[first].Dot(
                hullVertices[second].Cross(hullVertices[third]),
            ) / 6;
        signedVolume += tetrahedronVolume;
        const tetrahedronCentroid = hullVertices[first]
            .Add(hullVertices[second])
            .Add(hullVertices[third])
            .Scale(0.25);
        centroidNumerator.Set(
            centroidNumerator.x + tetrahedronCentroid.x * tetrahedronVolume,
            centroidNumerator.y + tetrahedronCentroid.y * tetrahedronVolume,
            centroidNumerator.z + tetrahedronCentroid.z * tetrahedronVolume,
        );
    }
    const volume = Math.abs(signedVolume);
    if (!Number.isFinite(volume) || volume <= epsilon ** 3) {
        throw new RangeError("Convex collider hull must enclose a volume.");
    }

    return {
        vertices: hullVertices,
        faces: hullFaces,
        bounds: Bounds3.FromPoints(hullVertices),
        volume,
        centerOfMass: centroidNumerator.Scale(1 / signedVolume),
    };
}

function CookConvexHull(vertices) {
    const rawVertices = ReadVertices(vertices, "Convex collider", 4);
    const epsilon = GetScale(Bounds3.FromPoints(rawVertices)) * 1e-7;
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
