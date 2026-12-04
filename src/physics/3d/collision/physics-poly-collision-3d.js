import {
    Add3,
    Cross3,
    Dot3,
    Length3,
    Normalize3,
    Scale3,
    Subtract3,
} from "../physics-math-3d.js";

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
            const normal = Cross3(
                Subtract3(vertices[face[index]], first),
                Subtract3(vertices[face[index + 1]], first),
            );
            if (Length3(normal) > AXIS_EPSILON) {
                normals.push(Normalize3(normal));
                break;
            }
        }
    }
    return normals;
}

function GetCenter(vertices) {
    return Scale3(
        vertices.reduce((sum, vertex) => Add3(sum, vertex), [0, 0, 0]),
        1 / vertices.length,
    );
}

function Project(vertices, axis) {
    let minimum = Infinity;
    let maximum = -Infinity;
    for (const vertex of vertices) {
        const projection = Dot3(vertex, axis);
        minimum = Math.min(minimum, projection);
        maximum = Math.max(maximum, projection);
    }
    return { minimum, maximum };
}

function GetSupport(vertices, direction) {
    let support = vertices[0];
    let supportProjection = Dot3(support, direction);
    for (let index = 1; index < vertices.length; index += 1) {
        const projection = Dot3(vertices[index], direction);
        if (projection > supportProjection) {
            support = vertices[index];
            supportProjection = projection;
        }
    }
    return support;
}

function AddAxis(axes, candidate) {
    const length = Length3(candidate);
    if (length <= AXIS_EPSILON) {
        return;
    }
    const axis = Scale3(candidate, 1 / length);
    if (
        axes.some(
            (existing) => Math.abs(Dot3(existing, axis)) > 1 - 1e-6,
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
        const leftEdge = Subtract3(
            leftVertices[leftSecond],
            leftVertices[leftFirst],
        );
        for (const [rightFirst, rightSecond] of rightEdges) {
            const rightEdge = Subtract3(
                rightVertices[rightSecond],
                rightVertices[rightFirst],
            );
            AddAxis(axes, Cross3(leftEdge, rightEdge));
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

    if (Dot3(minimumAxis, Subtract3(GetCenter(rightVertices), GetCenter(leftVertices))) < 0) {
        minimumAxis = Scale3(minimumAxis, -1);
    }
    const point = Scale3(
        Add3(
            GetSupport(leftVertices, minimumAxis),
            GetSupport(rightVertices, Scale3(minimumAxis, -1)),
        ),
        0.5,
    );
    return {
        normal: minimumAxis,
        points: [{ point, penetration: minimumOverlap }],
    };
}

export function ClosestPointOnTriangle(point, first, second, third) {
    const firstToPoint = Subtract3(point, first);
    const firstToSecond = Subtract3(second, first);
    const firstToThird = Subtract3(third, first);
    const firstProjection = Dot3(firstToSecond, firstToPoint);
    const secondProjection = Dot3(firstToThird, firstToPoint);
    if (firstProjection <= 0 && secondProjection <= 0) {
        return first;
    }

    const secondToPoint = Subtract3(point, second);
    const thirdProjection = Dot3(firstToSecond, secondToPoint);
    const fourthProjection = Dot3(firstToThird, secondToPoint);
    if (thirdProjection >= 0 && fourthProjection <= thirdProjection) {
        return second;
    }

    const firstEdgeRegion =
        firstProjection * fourthProjection - thirdProjection * secondProjection;
    if (
        firstEdgeRegion <= 0 &&
        firstProjection >= 0 &&
        thirdProjection <= 0
    ) {
        const amount = firstProjection / (firstProjection - thirdProjection);
        return Add3(first, Scale3(firstToSecond, amount));
    }

    const thirdToPoint = Subtract3(point, third);
    const fifthProjection = Dot3(firstToSecond, thirdToPoint);
    const sixthProjection = Dot3(firstToThird, thirdToPoint);
    if (sixthProjection >= 0 && fifthProjection <= sixthProjection) {
        return third;
    }

    const secondEdgeRegion =
        fifthProjection * secondProjection - firstProjection * sixthProjection;
    if (
        secondEdgeRegion <= 0 &&
        secondProjection >= 0 &&
        sixthProjection <= 0
    ) {
        const amount = secondProjection / (secondProjection - sixthProjection);
        return Add3(first, Scale3(firstToThird, amount));
    }

    const thirdEdgeRegion =
        thirdProjection * sixthProjection - fifthProjection * fourthProjection;
    if (
        thirdEdgeRegion <= 0 &&
        fourthProjection - thirdProjection >= 0 &&
        fifthProjection - sixthProjection >= 0
    ) {
        const amount =
            (fourthProjection - thirdProjection) /
            ((fourthProjection - thirdProjection) +
                (fifthProjection - sixthProjection));
        return Add3(
            second,
            Scale3(Subtract3(third, second), amount),
        );
    }

    const denominator = 1 / (firstEdgeRegion + secondEdgeRegion + thirdEdgeRegion);
    const secondAmount = secondEdgeRegion * denominator;
    const thirdAmount = firstEdgeRegion * denominator;
    return Add3(
        Add3(first, Scale3(firstToSecond, secondAmount)),
        Scale3(firstToThird, thirdAmount),
    );
}

export function FindSphereTriangleContact(center, radius, triangle) {
    const closest = ClosestPointOnTriangle(
        center,
        triangle[0],
        triangle[1],
        triangle[2],
    );
    const delta = Subtract3(closest, center);
    const distance = Length3(delta);
    if (distance >= radius) {
        return null;
    }

    const triangleNormal = Normalize3(
        Cross3(
            Subtract3(triangle[1], triangle[0]),
            Subtract3(triangle[2], triangle[0]),
        ),
        [0, 1, 0],
    );
    const normal = distance > AXIS_EPSILON
        ? Scale3(delta, 1 / distance)
        : triangleNormal;
    const spherePoint = Add3(center, Scale3(normal, radius));
    return {
        normal,
        points: [
            {
                point: Scale3(Add3(spherePoint, closest), 0.5),
                penetration: radius - distance,
            },
        ],
    };
}
