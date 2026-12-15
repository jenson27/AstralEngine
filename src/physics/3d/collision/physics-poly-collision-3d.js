// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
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
            const normal = vertices[face[index]].Subtract(first).Cross(
                vertices[face[index + 1]].Subtract(first),
            );
            if (normal.Length() > AXIS_EPSILON) {
                normals.push(normal.Normalize());
                break;
            }
        }
    }
    return normals;
}

function GetCenter(vertices) {
    return vertices.reduce(
        (sum, vertex) => sum.Add(vertex),
        new Vector3(),
    ).Scale(1 / vertices.length);
}

function Project(vertices, axis) {
    let minimum = Infinity;
    let maximum = -Infinity;
    for (const vertex of vertices) {
        const projection = vertex.Dot(axis);
        minimum = Math.min(minimum, projection);
        maximum = Math.max(maximum, projection);
    }
    return { minimum, maximum };
}

function GetSupport(vertices, direction) {
    let support = vertices[0];
    let supportProjection = support.Dot(direction);
    for (let index = 1; index < vertices.length; index += 1) {
        const projection = vertices[index].Dot(direction);
        if (projection > supportProjection) {
            support = vertices[index];
            supportProjection = projection;
        }
    }
    return support;
}

function AddAxis(axes, candidate) {
    const length = candidate.Length();
    if (length <= AXIS_EPSILON) {
        return;
    }
    const axis = candidate.Scale(1 / length);
    if (
        axes.some(
            (existing) => Math.abs(existing.Dot(axis)) > 1 - 1e-6,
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
        const leftEdge = leftVertices[leftSecond].Subtract(
            leftVertices[leftFirst],
        );
        for (const [rightFirst, rightSecond] of rightEdges) {
            const rightEdge = rightVertices[rightSecond].Subtract(
                rightVertices[rightFirst],
            );
            AddAxis(axes, leftEdge.Cross(rightEdge));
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

    if (minimumAxis.Dot(GetCenter(rightVertices).Subtract(GetCenter(leftVertices))) < 0) {
        minimumAxis = minimumAxis.Scale(-1);
    }
    const point = GetSupport(leftVertices, minimumAxis).Add(
        GetSupport(rightVertices, minimumAxis.Scale(-1)),
    ).Scale(0.5);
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
    const firstToPoint = point.Subtract(first);
    const firstToSecond = second.Subtract(first);
    const firstToThird = third.Subtract(first);
    const firstProjection = firstToSecond.Dot(firstToPoint);
    const secondProjection = firstToThird.Dot(firstToPoint);
    if (firstProjection <= 0 && secondProjection <= 0) {
        return first;
    }

    const secondToPoint = point.Subtract(second);
    const thirdProjection = firstToSecond.Dot(secondToPoint);
    const fourthProjection = firstToThird.Dot(secondToPoint);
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
        return first.Add(firstToSecond.Scale(amount));
    }

    const thirdToPoint = point.Subtract(third);
    const fifthProjection = firstToSecond.Dot(thirdToPoint);
    const sixthProjection = firstToThird.Dot(thirdToPoint);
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
        return first.Add(firstToThird.Scale(amount));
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
        return second.Lerp(third, amount);
    }

    const denominator = 1 / (firstEdgeRegion + secondEdgeRegion + thirdEdgeRegion);
    const secondAmount = secondEdgeRegion * denominator;
    const thirdAmount = firstEdgeRegion * denominator;
    return first.Add(firstToSecond.Scale(secondAmount)).Add(
        firstToThird.Scale(thirdAmount),
    );
}

// Clamps each component to the range from -halfExtents to halfExtents.
export function ClampToHalfExtents(vector, halfExtents) {
    return new Vector3(
        Math.max(-halfExtents.x, Math.min(vector.x, halfExtents.x)),
        Math.max(-halfExtents.y, Math.min(vector.y, halfExtents.y)),
        Math.max(-halfExtents.z, Math.min(vector.z, halfExtents.z)),
    );
}

export function FindSphereTriangleContact(center, radius, triangle) {
    const closest = ClosestPointOnTriangle(
        center,
        triangle[0],
        triangle[1],
        triangle[2],
    );
    const delta = closest.Subtract(center);
    const distance = delta.Length();
    if (distance >= radius) {
        return null;
    }

    const triangleNormal = triangle[1].Subtract(triangle[0]).Cross(
        triangle[2].Subtract(triangle[0]),
    ).Normalize(Vector3.UnitY);
    const normal = distance > AXIS_EPSILON
        ? delta.Scale(1 / distance)
        : triangleNormal;
    const spherePoint = center.Add(normal.Scale(radius));
    return {
        normal,
        points: [
            {
                point: spherePoint.Add(closest).Scale(0.5),
                penetration: radius - distance,
            },
        ],
    };
}
