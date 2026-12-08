import { Vector3 } from "../../../math/vector3.js";


const AXIS_EPSILON = 1e-8;

function GetEdges(faces) {
    const edges = new Map();
    for (const face of faces) {
        for (let index = 0; index < face.length; index += 1) {
            const first = face[index];
            const second = face[(index + 1) % face.length];
            const low = Math.min(first, second);
            const high = Math.max(first, second);
            edges.set(`${low}:${high}`, [low, high]);
        }
    }
    return [...edges.values()];
}

function GetFaceNormals(vertices, faces) {
    const normals = [];
    for (const face of faces) {
        if (face.length < 3) {
            continue;
        }
        const first = vertices[face[0]];
        for (let index = 1; index < face.length - 1; index += 1) {
            const normal = Vector3.Cross(
                Vector3.Subtract(vertices[face[index]], first),
                Vector3.Subtract(vertices[face[index + 1]], first),
            );
            if (Vector3.Length(normal) > AXIS_EPSILON) {
                normals.push(Vector3.Normalize(normal));
                break;
            }
        }
    }
    return normals;
}

function GetCenter(vertices) {
    return Vector3.Scale(
        vertices.reduce((sum, vertex) => Vector3.Add(sum, vertex), [0, 0, 0]),
        1 / vertices.length,
    );
}

function Project(vertices, axis) {
    let minimum = Infinity;
    let maximum = -Infinity;
    for (const vertex of vertices) {
        const projection = Vector3.Dot(vertex, axis);
        minimum = Math.min(minimum, projection);
        maximum = Math.max(maximum, projection);
    }
    return { minimum, maximum };
}

function GetSupport(vertices, direction) {
    let support = vertices[0];
    let supportProjection = Vector3.Dot(support, direction);
    for (let index = 1; index < vertices.length; index += 1) {
        const projection = Vector3.Dot(vertices[index], direction);
        if (projection > supportProjection) {
            support = vertices[index];
            supportProjection = projection;
        }
    }
    return support;
}

function AddAxis(axes, candidate) {
    const length = Vector3.Length(candidate);
    if (length <= AXIS_EPSILON) {
        return;
    }
    const axis = Vector3.Scale(candidate, 1 / length);
    if (
        axes.some(
            (existing) => Math.abs(Vector3.Dot(existing, axis)) > 1 - 1e-6,
        )
    ) {
        return;
    }
    axes.push(axis);
}

export function FindPolyhedronContact(
    leftVertices,
    leftFaces,
    rightVertices,
    rightFaces,
) {
    if (
        leftVertices.length < 3 ||
        rightVertices.length < 3 ||
        leftFaces.length === 0 ||
        rightFaces.length === 0
    ) {
        return null;
    }

    const leftEdges = GetEdges(leftFaces);
    const rightEdges = GetEdges(rightFaces);
    const axes = [];
    for (const normal of GetFaceNormals(leftVertices, leftFaces)) {
        AddAxis(axes, normal);
    }
    for (const normal of GetFaceNormals(rightVertices, rightFaces)) {
        AddAxis(axes, normal);
    }
    for (const [leftFirst, leftSecond] of leftEdges) {
        const leftEdge = Vector3.Subtract(
            leftVertices[leftSecond],
            leftVertices[leftFirst],
        );
        for (const [rightFirst, rightSecond] of rightEdges) {
            const rightEdge = Vector3.Subtract(
                rightVertices[rightSecond],
                rightVertices[rightFirst],
            );
            AddAxis(axes, Vector3.Cross(leftEdge, rightEdge));
        }
    }

    let minimumOverlap = Infinity;
    let minimumAxis = null;
    for (const axis of axes) {
        const leftProjection = Project(leftVertices, axis);
        const rightProjection = Project(rightVertices, axis);
        const overlap =
            Math.min(leftProjection.maximum, rightProjection.maximum) -
            Math.max(leftProjection.minimum, rightProjection.minimum);
        if (overlap <= 0) {
            return null;
        }
        if (overlap < minimumOverlap) {
            minimumOverlap = overlap;
            minimumAxis = axis;
        }
    }
    if (!minimumAxis) {
        return null;
    }

    if (Vector3.Dot(minimumAxis, Vector3.Subtract(GetCenter(rightVertices), GetCenter(leftVertices))) < 0) {
        minimumAxis = Vector3.Scale(minimumAxis, -1);
    }
    const point = Vector3.Scale(
        Vector3.Add(
            GetSupport(leftVertices, minimumAxis),
            GetSupport(rightVertices, Vector3.Scale(minimumAxis, -1)),
        ),
        0.5,
    );
    return {
        normal: minimumAxis,
        points: [{ point, penetration: minimumOverlap }],
    };
}

function IsFirstToSecondEdgeRegion(edgeRegion, firstProjection, thirdProjection) {
    return edgeRegion <= 0 && firstProjection >= 0 && thirdProjection <= 0;
}

function IsFirstToThirdEdgeRegion(edgeRegion, secondProjection, sixthProjection) {
    return edgeRegion <= 0 && secondProjection >= 0 && sixthProjection <= 0;
}

function IsSecondToThirdEdgeRegion(
    edgeRegion,
    fourthProjection,
    thirdProjection,
    fifthProjection,
    sixthProjection,
) {
    return (
        edgeRegion <= 0 &&
        fourthProjection - thirdProjection >= 0 &&
        fifthProjection - sixthProjection >= 0
    );
}

export function ClosestPointOnTriangle(point, first, second, third) {
    const firstToPoint = Vector3.Subtract(point, first);
    const firstToSecond = Vector3.Subtract(second, first);
    const firstToThird = Vector3.Subtract(third, first);
    const firstProjection = Vector3.Dot(firstToSecond, firstToPoint);
    const secondProjection = Vector3.Dot(firstToThird, firstToPoint);
    if (firstProjection <= 0 && secondProjection <= 0) {
        return first;
    }

    const secondToPoint = Vector3.Subtract(point, second);
    const thirdProjection = Vector3.Dot(firstToSecond, secondToPoint);
    const fourthProjection = Vector3.Dot(firstToThird, secondToPoint);
    if (thirdProjection >= 0 && fourthProjection <= thirdProjection) {
        return second;
    }

    const firstEdgeRegion =
        firstProjection * fourthProjection - thirdProjection * secondProjection;
    if (
        IsFirstToSecondEdgeRegion(
            firstEdgeRegion,
            firstProjection,
            thirdProjection,
        )
    ) {
        const amount = firstProjection / (firstProjection - thirdProjection);
        return Vector3.Add(first, Vector3.Scale(firstToSecond, amount));
    }

    const thirdToPoint = Vector3.Subtract(point, third);
    const fifthProjection = Vector3.Dot(firstToSecond, thirdToPoint);
    const sixthProjection = Vector3.Dot(firstToThird, thirdToPoint);
    if (sixthProjection >= 0 && fifthProjection <= sixthProjection) {
        return third;
    }

    const secondEdgeRegion =
        fifthProjection * secondProjection - firstProjection * sixthProjection;
    if (
        IsFirstToThirdEdgeRegion(
            secondEdgeRegion,
            secondProjection,
            sixthProjection,
        )
    ) {
        const amount = secondProjection / (secondProjection - sixthProjection);
        return Vector3.Add(first, Vector3.Scale(firstToThird, amount));
    }

    const thirdEdgeRegion =
        thirdProjection * sixthProjection - fifthProjection * fourthProjection;
    if (
        IsSecondToThirdEdgeRegion(
            thirdEdgeRegion,
            fourthProjection,
            thirdProjection,
            fifthProjection,
            sixthProjection,
        )
    ) {
        const amount =
            (fourthProjection - thirdProjection) /
            ((fourthProjection - thirdProjection) +
                (fifthProjection - sixthProjection));
        return Vector3.Lerp(second, third, amount);
    }

    const denominator = 1 / (firstEdgeRegion + secondEdgeRegion + thirdEdgeRegion);
    const secondAmount = secondEdgeRegion * denominator;
    const thirdAmount = firstEdgeRegion * denominator;
    return Vector3.Add(
        Vector3.Add(first, Vector3.Scale(firstToSecond, secondAmount)),
        Vector3.Scale(firstToThird, thirdAmount),
    );
}

export function FindSphereTriangleContact(center, radius, triangle) {
    const closest = ClosestPointOnTriangle(
        center,
        triangle[0],
        triangle[1],
        triangle[2],
    );
    const delta = Vector3.Subtract(closest, center);
    const distance = Vector3.Length(delta);
    if (distance >= radius) {
        return null;
    }

    const triangleNormal = Vector3.Normalize(
        Vector3.Cross(
            Vector3.Subtract(triangle[1], triangle[0]),
            Vector3.Subtract(triangle[2], triangle[0]),
        ),
        [0, 1, 0],
    );
    const normal = distance > AXIS_EPSILON
        ? Vector3.Scale(delta, 1 / distance)
        : triangleNormal;
    const spherePoint = Vector3.Add(center, Vector3.Scale(normal, radius));
    return {
        normal,
        points: [
            {
                point: Vector3.Scale(Vector3.Add(spherePoint, closest), 0.5),
                penetration: radius - distance,
            },
        ],
    };
}
