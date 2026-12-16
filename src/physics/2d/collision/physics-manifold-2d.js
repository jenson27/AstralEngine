// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import {
    LinearSlop2D,
    MaxPolygonVertices2D,
    SpeculativeDistance2D,
} from "../physics-constants-2d.js";
import { PhysicsGeometryType2D } from "../physics-types-2d.js";
import { SegmentDistance2D } from "./physics-distance-2d.js";

const ContactOrder2D = Object.freeze({
    circle: Object.freeze({ circle: 1, capsule: -1, segment: -1, polygon: -1 }),
    capsule: Object.freeze({ circle: 1, capsule: 1, segment: -1, polygon: -1 }),
    segment: Object.freeze({ circle: 1, capsule: 1, segment: 0, polygon: 1 }),
    polygon: Object.freeze({ circle: 1, capsule: 1, segment: -1, polygon: 1 }),
});

const CapsuleScratch2D = {
    origin: { x: 0, y: 0 },
    p1: { x: 0, y: 0 },
    q1: { x: 0, y: 0 },
    p2: { x: 0, y: 0 },
    q2: { x: 0, y: 0 },
    u1: { x: 0, y: 0 },
    u2: { x: 0, y: 0 },
    normalA: { x: 0, y: 0 },
    normalB: { x: 0, y: 0 },
    clipP: { x: 0, y: 0 },
    clipQ: { x: 0, y: 0 },
    distance: {
        closest1: { x: 0, y: 0 },
        closest2: { x: 0, y: 0 },
        fraction1: 0,
        fraction2: 0,
        distanceSquared: 0,
    },
};

const FloatEpsilonSquared2D = 1.4210854715202004e-14;
const FloatEpsilon2D = 1.1920928955078125e-7;

function CreatePolygonScratch2D() {
    return {
        count: 0,
        radius: 0,
        vertices: Array.from(
            { length: MaxPolygonVertices2D },
            () => ({ x: 0, y: 0 }),
        ),
        normals: Array.from(
            { length: MaxPolygonVertices2D },
            () => ({ x: 0, y: 0 }),
        ),
    };
}

const PolygonScratchA2D = CreatePolygonScratch2D();
const PolygonScratchB2D = CreatePolygonScratch2D();
const CapsulePolygonScratch2D = CreatePolygonScratch2D();
const PolygonDistanceScratch2D = {
    closest1: { x: 0, y: 0 },
    closest2: { x: 0, y: 0 },
    fraction1: 0,
    fraction2: 0,
    distanceSquared: 0,
};
const SeparationScratchA2D = { edgeIndex: 0 };
const SeparationScratchB2D = { edgeIndex: 0 };
const PolygonReferenceScratch2D = { flip: false, edgeA: 0, edgeB: 0 };

function ValidateObject2D(value, name) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError(`${name} must be an object.`);
    }
}

function ValidateVector2D(vector, name) {
    ValidateObject2D(vector, name);
    if (!Number.isFinite(vector.x) || !Number.isFinite(vector.y)) {
        throw new TypeError(`${name} must contain two finite numbers.`);
    }
}

function ValidateCircle2D(circle, name) {
    ValidateObject2D(circle, name);
    ValidateVector2D(circle.center, "Circle center");
    if (!Number.isFinite(circle.radius) || circle.radius < 0) {
        throw new RangeError(`${name} radius must be a non-negative finite number.`);
    }
}

function ValidateCapsule2D(capsule, name) {
    ValidateObject2D(capsule, name);
    ValidateVector2D(capsule.center1, "Capsule first center");
    ValidateVector2D(capsule.center2, "Capsule second center");
    const edgeX = capsule.center2.x - capsule.center1.x;
    const edgeY = capsule.center2.y - capsule.center1.y;
    if (edgeX * edgeX + edgeY * edgeY === 0) {
        throw new RangeError(`${name} endpoints must differ.`);
    }
    if (!Number.isFinite(capsule.radius) || capsule.radius < 0) {
        throw new RangeError(`${name} radius must be a non-negative finite number.`);
    }
}

function ValidateSegment2D(segment, name) {
    ValidateObject2D(segment, name);
    ValidateVector2D(segment.point1, "Segment first point");
    ValidateVector2D(segment.point2, "Segment second point");
    if (segment.point1.x === segment.point2.x && segment.point1.y === segment.point2.y) {
        throw new RangeError(`${name} endpoints must differ.`);
    }
}

function ValidatePolygon2D(polygon, name) {
    ValidateObject2D(polygon, name);
    if (!Number.isSafeInteger(polygon.count)) {
        throw new TypeError(`${name} vertex count must be an integer.`);
    }
    if (polygon.count < 3 || polygon.count > 8) {
        throw new RangeError(`${name} vertex count must be from three to eight.`);
    }
    if (!Array.isArray(polygon.vertices) || polygon.vertices.length < polygon.count ||
        !Array.isArray(polygon.normals) || polygon.normals.length < polygon.count) {
        throw new TypeError(`${name} must contain vertices and normals for its vertex count.`);
    }
    if (!Number.isFinite(polygon.radius) || polygon.radius < 0) {
        throw new RangeError(`${name} radius must be a non-negative finite number.`);
    }
    for (let i = 0; i < polygon.count; i += 1) {
        ValidateVector2D(polygon.vertices[i], "Polygon vertex");
        ValidateVector2D(polygon.normals[i], "Polygon normal");
    }
}

function SetCapsulePolygon2D(point1, point2, radius, polygon) {
    const edgeX = point2.x - point1.x;
    const edgeY = point2.y - point1.y;
    const length = Math.sqrt(edgeX * edgeX + edgeY * edgeY);
    const normalX = edgeY / length;
    const normalY = -edgeX / length;
    polygon.count = 2;
    polygon.radius = radius;
    polygon.vertices[0].x = point1.x;
    polygon.vertices[0].y = point1.y;
    polygon.vertices[1].x = point2.x;
    polygon.vertices[1].y = point2.y;
    polygon.normals[0].x = normalX;
    polygon.normals[0].y = normalY;
    polygon.normals[1].x = -normalX;
    polygon.normals[1].y = -normalY;
}

function FindMaxSeparation2D(polygon1, polygon2, out) {
    let bestSeparation = Number.NEGATIVE_INFINITY;
    let bestIndex = 0;
    for (let i = 0; i < polygon1.count; i += 1) {
        const vertex = polygon1.vertices[i];
        const normal = polygon1.normals[i];
        let minimumSeparation = Number.POSITIVE_INFINITY;
        for (let j = 0; j < polygon2.count; j += 1) {
            const other = polygon2.vertices[j];
            const separation = normal.x * (other.x - vertex.x) +
                normal.y * (other.y - vertex.y);
            if (separation < minimumSeparation) {
                minimumSeparation = separation;
            }
        }
        if (minimumSeparation > bestSeparation) {
            bestSeparation = minimumSeparation;
            bestIndex = i;
        }
    }
    out.edgeIndex = bestIndex;
    return bestSeparation;
}

function ClipPolygons2D(polygonA, polygonB, edgeA, edgeB, flip, out) {
    const polygon1 = flip ? polygonB : polygonA;
    const polygon2 = flip ? polygonA : polygonB;
    const i11 = flip ? edgeB : edgeA;
    const i12 = i11 + 1 < polygon1.count ? i11 + 1 : 0;
    const i21 = flip ? edgeA : edgeB;
    const i22 = i21 + 1 < polygon2.count ? i21 + 1 : 0;
    const normal = polygon1.normals[i11];
    const v11 = polygon1.vertices[i11];
    const v12 = polygon1.vertices[i12];
    const v21 = polygon2.vertices[i21];
    const v22 = polygon2.vertices[i22];
    const tangentX = -normal.y;
    const tangentY = normal.x;
    const upper1 = (v12.x - v11.x) * tangentX + (v12.y - v11.y) * tangentY;
    const upper2 = (v21.x - v11.x) * tangentX + (v21.y - v11.y) * tangentY;
    const lower2 = (v22.x - v11.x) * tangentX + (v22.y - v11.y) * tangentY;

    if (upper2 < 0 || upper1 < lower2) {
        return out;
    }

    let lowerX = v22.x;
    let lowerY = v22.y;
    if (lower2 < 0 && upper2 - lower2 > FloatEpsilon2D) {
        const fraction = -lower2 / (upper2 - lower2);
        lowerX = v22.x + fraction * (v21.x - v22.x);
        lowerY = v22.y + fraction * (v21.y - v22.y);
    }

    let upperX = v21.x;
    let upperY = v21.y;
    if (upper2 > upper1 && upper2 - lower2 > FloatEpsilon2D) {
        const fraction = (upper1 - lower2) / (upper2 - lower2);
        upperX = v22.x + fraction * (v21.x - v22.x);
        upperY = v22.y + fraction * (v21.y - v22.y);
    }

    const separationLower = (lowerX - v11.x) * normal.x +
        (lowerY - v11.y) * normal.y;
    const separationUpper = (upperX - v11.x) * normal.x +
        (upperY - v11.y) * normal.y;
    const radius1 = polygon1.radius;
    const radius2 = polygon2.radius;
    const radius = radius1 + radius2;
    lowerX += 0.5 * (radius1 - radius2 - separationLower) * normal.x;
    lowerY += 0.5 * (radius1 - radius2 - separationLower) * normal.y;
    upperX += 0.5 * (radius1 - radius2 - separationUpper) * normal.x;
    upperY += 0.5 * (radius1 - radius2 - separationUpper) * normal.y;

    if (!flip) {
        out.normal.x = normal.x;
        out.normal.y = normal.y;
        SetManifoldPoint2D(
            out,
            0,
            lowerX,
            lowerY,
            separationLower - radius,
            MakeFeatureId2D(i11, i22),
        );
        SetManifoldPoint2D(
            out,
            1,
            upperX,
            upperY,
            separationUpper - radius,
            MakeFeatureId2D(i12, i21),
        );
    } else {
        out.normal.x = -normal.x;
        out.normal.y = -normal.y;
        SetManifoldPoint2D(
            out,
            0,
            upperX,
            upperY,
            separationUpper - radius,
            MakeFeatureId2D(i21, i12),
        );
        SetManifoldPoint2D(
            out,
            1,
            lowerX,
            lowerY,
            separationLower - radius,
            MakeFeatureId2D(i22, i11),
        );
    }
    out.pointCount = 2;
    return out;
}

function SetPolygonALocalFrame2D(polygon, origin, out) {
    out.count = polygon.count;
    out.radius = polygon.radius;
    out.vertices[0].x = 0;
    out.vertices[0].y = 0;
    for (let i = 0; i < out.count; i += 1) {
        out.normals[i].x = polygon.normals[i].x;
        out.normals[i].y = polygon.normals[i].y;
        if (i > 0) {
            out.vertices[i].x = polygon.vertices[i].x - origin.x;
            out.vertices[i].y = polygon.vertices[i].y - origin.y;
        }
    }
}

function SetPolygonBLocalFrame2D(polygon, transformBInA, origin, out) {
    out.count = polygon.count;
    out.radius = polygon.radius;
    const transformX = transformBInA.p.x - origin.x;
    const transformY = transformBInA.p.y - origin.y;
    for (let i = 0; i < out.count; i += 1) {
        const vertex = polygon.vertices[i];
        const normal = polygon.normals[i];
        out.vertices[i].x = transformBInA.q.c * vertex.x -
            transformBInA.q.s * vertex.y + transformX;
        out.vertices[i].y = transformBInA.q.s * vertex.x +
            transformBInA.q.c * vertex.y + transformY;
        out.normals[i].x = transformBInA.q.c * normal.x -
            transformBInA.q.s * normal.y;
        out.normals[i].y = transformBInA.q.s * normal.x +
            transformBInA.q.c * normal.y;
    }
}

function FindMostOpposedEdge2D(searchNormal, polygon) {
    let minimumDot = Number.POSITIVE_INFINITY;
    let edgeIndex = 0;
    for (let i = 0; i < polygon.count; i += 1) {
        const normal = polygon.normals[i];
        const dot = searchNormal.x * normal.x + searchNormal.y * normal.y;
        if (dot < minimumDot) {
            minimumDot = dot;
            edgeIndex = i;
        }
    }
    return edgeIndex;
}

function FindPolygonReferenceEdges2D(
    localA,
    localB,
    separationA,
    separationB,
    out,
) {
    out.flip = separationA < separationB;
    out.edgeA = SeparationScratchA2D.edgeIndex;
    out.edgeB = SeparationScratchB2D.edgeIndex;
    if (out.flip) {
        out.edgeA = FindMostOpposedEdge2D(localB.normals[out.edgeB], localA);
    } else {
        out.edgeB = FindMostOpposedEdge2D(localA.normals[out.edgeA], localB);
    }
}

function SetClosestPolygonContact2D(
    localA,
    localB,
    result,
    i11,
    i12,
    i21,
    i22,
    distance,
    separation,
    out,
) {
    let indexA = -1;
    let indexB = -1;
    if (result.fraction1 === 0) {
        indexA = i11;
    } else if (result.fraction1 === 1) {
        indexA = i12;
    }
    if (result.fraction2 === 0) {
        indexB = i21;
    } else if (result.fraction2 === 1) {
        indexB = i22;
    }
    if (indexA >= 0 && indexB >= 0) {
        const pointA = localA.vertices[indexA];
        const pointB = localB.vertices[indexB];
        const normalX = (pointB.x - pointA.x) / distance;
        const normalY = (pointB.y - pointA.y) / distance;
        out.normal.x = normalX;
        out.normal.y = normalY;
        SetManifoldPoint2D(
            out,
            0,
            0.5 * (
                pointA.x + localA.radius * normalX +
                pointB.x - localB.radius * normalX
            ),
            0.5 * (
                pointA.y + localA.radius * normalY +
                pointB.y - localB.radius * normalY
            ),
            separation,
            MakeFeatureId2D(indexA, indexB),
        );
        out.pointCount = 1;
    }
}

function CollideSeparatedPolygons2D(
    localA,
    localB,
    edges,
    radius,
    out,
) {
    const i11 = edges.edgeA;
    const i12 = i11 + 1 < localA.count ? i11 + 1 : 0;
    const i21 = edges.edgeB;
    const i22 = i21 + 1 < localB.count ? i21 + 1 : 0;
    const result = SegmentDistance2D(
        localA.vertices[i11],
        localA.vertices[i12],
        localB.vertices[i21],
        localB.vertices[i22],
        PolygonDistanceScratch2D,
    );
    const distance = Math.sqrt(result.distanceSquared);
    const separation = distance - radius;
    if (separation > SpeculativeDistance2D) {
        return false;
    }

    ClipPolygons2D(localA, localB, edges.edgeA, edges.edgeB, edges.flip, out);
    let minimumSeparation = Number.POSITIVE_INFINITY;
    for (let i = 0; i < out.pointCount; i += 1) {
        minimumSeparation = Math.min(minimumSeparation, out.points[i].separation);
    }
    if (separation + 0.1 * LinearSlop2D < minimumSeparation && distance > 0) {
        SetClosestPolygonContact2D(
            localA,
            localB,
            result,
            i11,
            i12,
            i21,
            i22,
            distance,
            separation,
            out,
        );
    }
    return true;
}

function TranslatePolygonManifold2D(out, origin) {
    for (let i = 0; i < out.pointCount; i += 1) {
        out.points[i].point.x += origin.x;
        out.points[i].point.y += origin.y;
    }
}

function CollidePolygons2D(polygonA, polygonB, transformBInA, out) {
    const origin = polygonA.vertices[0];
    const localA = PolygonScratchA2D;
    const localB = PolygonScratchB2D;
    SetPolygonALocalFrame2D(polygonA, origin, localA);
    SetPolygonBLocalFrame2D(polygonB, transformBInA, origin, localB);

    const radius = localA.radius + localB.radius;
    const separationA = FindMaxSeparation2D(localA, localB, SeparationScratchA2D);
    if (separationA > SpeculativeDistance2D + radius) {
        return out;
    }
    const separationB = FindMaxSeparation2D(localB, localA, SeparationScratchB2D);
    if (separationB > SpeculativeDistance2D + radius) {
        return out;
    }

    const edges = PolygonReferenceScratch2D;
    FindPolygonReferenceEdges2D(localA, localB, separationA, separationB, edges);
    if (separationA > 0.1 * LinearSlop2D || separationB > 0.1 * LinearSlop2D) {
        if (!CollideSeparatedPolygons2D(localA, localB, edges, radius, out)) {
            return out;
        }
    } else {
        ClipPolygons2D(localA, localB, edges.edgeA, edges.edgeB, edges.flip, out);
    }

    TranslatePolygonManifold2D(out, origin);
    return out;
}

function CollideCapsuleAndCircle2D(center1, center2, radiusA, circleB, transformBInA, out) {
    const pointBX = transformBInA.q.c * circleB.center.x -
        transformBInA.q.s * circleB.center.y + transformBInA.p.x;
    const pointBY = transformBInA.q.s * circleB.center.x +
        transformBInA.q.c * circleB.center.y + transformBInA.p.y;
    const edgeX = center2.x - center1.x;
    const edgeY = center2.y - center1.y;
    const offsetX = pointBX - center1.x;
    const offsetY = pointBY - center1.y;
    const s1 = offsetX * edgeX + offsetY * edgeY;
    const s2 = (center2.x - pointBX) * edgeX + (center2.y - pointBY) * edgeY;
    let pointAX;
    let pointAY;
    if (s1 < 0) {
        pointAX = center1.x;
        pointAY = center1.y;
    } else if (s2 < 0) {
        pointAX = center2.x;
        pointAY = center2.y;
    } else {
        const fraction = s1 / (edgeX * edgeX + edgeY * edgeY);
        pointAX = center1.x + fraction * edgeX;
        pointAY = center1.y + fraction * edgeY;
    }

    const deltaX = pointBX - pointAX;
    const deltaY = pointBY - pointAY;
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    const normalX = distance > 0 ? deltaX / distance : 0;
    const normalY = distance > 0 ? deltaY / distance : 0;
    const separation = distance - radiusA - circleB.radius;
    if (separation > SpeculativeDistance2D) {
        return out;
    }

    const surfaceAX = pointAX + radiusA * normalX;
    const surfaceAY = pointAY + radiusA * normalY;
    const surfaceBX = pointBX - circleB.radius * normalX;
    const surfaceBY = pointBY - circleB.radius * normalY;
    out.normal.x = normalX;
    out.normal.y = normalY;
    out.points[0].point.x = 0.5 * (surfaceAX + surfaceBX);
    out.points[0].point.y = 0.5 * (surfaceAY + surfaceBY);
    out.points[0].separation = separation;
    out.points[0].id = 0;
    out.pointCount = 1;
    return out;
}

function ValidateTransform2D(transform) {
    ValidateObject2D(transform, "Manifold transform");
    ValidateVector2D(transform.p, "Manifold transform position");
    ValidateObject2D(transform.q, "Manifold transform rotation");
    if (!Number.isFinite(transform.q.c) || !Number.isFinite(transform.q.s)) {
        throw new TypeError("Manifold transform rotation must contain two finite numbers.");
    }
}

function ValidateManifoldOutput2D(out) {
    ValidateObject2D(out, "Manifold output");
    ValidateVector2D(out.normal, "Manifold output normal");
    if (!Array.isArray(out.points) || out.points.length < 2) {
        throw new TypeError("Manifold output must contain two point slots.");
    }
    for (let i = 0; i < 2; i += 1) {
        ValidateObject2D(out.points[i], "Manifold output point");
        ValidateVector2D(out.points[i].point, "Manifold output contact point");
    }
}

function ResetManifold2D(out) {
    out.normal.x = 0;
    out.normal.y = 0;
    out.pointCount = 0;
    for (let i = 0; i < 2; i += 1) {
        const point = out.points[i];
        point.point.x = 0;
        point.point.y = 0;
        point.separation = 0;
        point.id = 0;
    }
}

function MakeFeatureId2D(indexA, indexB) {
    return ((indexA & 0xff) << 8) | (indexB & 0xff);
}

function SetManifoldPoint2D(out, index, x, y, separation, id) {
    const point = out.points[index];
    point.point.x = x;
    point.point.y = y;
    point.separation = separation;
    point.id = id;
}

function CollidePolygonAndCircle2D(polygonA, circleB, transformBInA, out) {
    const centerX = transformBInA.q.c * circleB.center.x -
        transformBInA.q.s * circleB.center.y + transformBInA.p.x;
    const centerY = transformBInA.q.s * circleB.center.x +
        transformBInA.q.c * circleB.center.y + transformBInA.p.y;
    const radiusA = polygonA.radius;
    const radiusB = circleB.radius;
    const radius = radiusA + radiusB;

    let normalIndex = 0;
    let separation = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < polygonA.count; i += 1) {
        const vertex = polygonA.vertices[i];
        const normal = polygonA.normals[i];
        const candidate = normal.x * (centerX - vertex.x) +
            normal.y * (centerY - vertex.y);
        if (candidate > separation) {
            separation = candidate;
            normalIndex = i;
        }
    }
    if (separation > radius + SpeculativeDistance2D) {
        return out;
    }

    const vertex1 = polygonA.vertices[normalIndex];
    const vertex2 = polygonA.vertices[(normalIndex + 1) % polygonA.count];
    const edgeX = vertex2.x - vertex1.x;
    const edgeY = vertex2.y - vertex1.y;
    const u1 = (centerX - vertex1.x) * edgeX + (centerY - vertex1.y) * edgeY;
    const u2 = (centerX - vertex2.x) * -edgeX + (centerY - vertex2.y) * -edgeY;

    if (u1 < 0 && separation > FloatEpsilon2D) {
        const deltaX = centerX - vertex1.x;
        const deltaY = centerY - vertex1.y;
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        const normalX = deltaX / distance;
        const normalY = deltaY / distance;
        separation = deltaX * normalX + deltaY * normalY;
        if (separation > radius + SpeculativeDistance2D) {
            return out;
        }

        const surfaceAX = vertex1.x + radiusA * normalX;
        const surfaceAY = vertex1.y + radiusA * normalY;
        const surfaceBX = centerX - radiusB * normalX;
        const surfaceBY = centerY - radiusB * normalY;
        out.normal.x = normalX;
        out.normal.y = normalY;
        SetManifoldPoint2D(
            out,
            0,
            0.5 * (surfaceAX + surfaceBX),
            0.5 * (surfaceAY + surfaceBY),
            (surfaceBX - surfaceAX) * normalX + (surfaceBY - surfaceAY) * normalY,
            0,
        );
        out.pointCount = 1;
        return out;
    }
    if (u2 < 0 && separation > FloatEpsilon2D) {
        const deltaX = centerX - vertex2.x;
        const deltaY = centerY - vertex2.y;
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        const normalX = deltaX / distance;
        const normalY = deltaY / distance;
        separation = deltaX * normalX + deltaY * normalY;
        if (separation > radius + SpeculativeDistance2D) {
            return out;
        }

        const surfaceAX = vertex2.x + radiusA * normalX;
        const surfaceAY = vertex2.y + radiusA * normalY;
        const surfaceBX = centerX - radiusB * normalX;
        const surfaceBY = centerY - radiusB * normalY;
        out.normal.x = normalX;
        out.normal.y = normalY;
        SetManifoldPoint2D(
            out,
            0,
            0.5 * (surfaceAX + surfaceBX),
            0.5 * (surfaceAY + surfaceBY),
            (surfaceBX - surfaceAX) * normalX + (surfaceBY - surfaceAY) * normalY,
            0,
        );
        out.pointCount = 1;
        return out;
    }

    const normal = polygonA.normals[normalIndex];
    const centerToFace = (centerX - vertex1.x) * normal.x +
        (centerY - vertex1.y) * normal.y;
    const surfaceAX = centerX + (radiusA - centerToFace) * normal.x;
    const surfaceAY = centerY + (radiusA - centerToFace) * normal.y;
    const surfaceBX = centerX - radiusB * normal.x;
    const surfaceBY = centerY - radiusB * normal.y;
    out.normal.x = normal.x;
    out.normal.y = normal.y;
    SetManifoldPoint2D(
        out,
        0,
        0.5 * (surfaceAX + surfaceBX),
        0.5 * (surfaceAY + surfaceBY),
        separation - radius,
        0,
    );
    out.pointCount = 1;
    return out;
}

function GetCapsuleFaceSeparation2D(
    referenceStart,
    referenceUnit,
    otherStart,
    otherEnd,
    normal,
) {
    normal.x = -referenceUnit.y;
    normal.y = referenceUnit.x;
    const separationStart = (otherStart.x - referenceStart.x) * normal.x +
        (otherStart.y - referenceStart.y) * normal.y;
    const separationEnd = (otherEnd.x - referenceStart.x) * normal.x +
        (otherEnd.y - referenceStart.y) * normal.y;
    const separationPositive = Math.min(separationStart, separationEnd);
    const separationNegative = Math.min(-separationStart, -separationEnd);
    const separation = separationPositive > separationNegative ?
        separationPositive : separationNegative;
    if (separationPositive <= separationNegative) {
        normal.x = -normal.x;
        normal.y = -normal.y;
    }
    return separation;
}

function ClipCapsuleSegmentToReference2D(
    incidentStart,
    incidentEnd,
    projectionStart,
    projectionEnd,
    referenceLength,
    clippedStart,
    clippedEnd,
) {
    clippedStart.x = incidentStart.x;
    clippedStart.y = incidentStart.y;
    clippedEnd.x = incidentEnd.x;
    clippedEnd.y = incidentEnd.y;
    if (projectionStart < 0 && projectionEnd > 0) {
        const fraction = -projectionStart / (projectionEnd - projectionStart);
        clippedStart.x = incidentStart.x +
            fraction * (incidentEnd.x - incidentStart.x);
        clippedStart.y = incidentStart.y +
            fraction * (incidentEnd.y - incidentStart.y);
    } else if (projectionEnd < 0 && projectionStart > 0) {
        const fraction = -projectionEnd / (projectionStart - projectionEnd);
        clippedEnd.x = incidentEnd.x +
            fraction * (incidentStart.x - incidentEnd.x);
        clippedEnd.y = incidentEnd.y +
            fraction * (incidentStart.y - incidentEnd.y);
    }
    if (projectionStart > referenceLength && projectionEnd < referenceLength) {
        const fraction = (projectionStart - referenceLength) /
            (projectionStart - projectionEnd);
        clippedStart.x = incidentStart.x +
            fraction * (incidentEnd.x - incidentStart.x);
        clippedStart.y = incidentStart.y +
            fraction * (incidentEnd.y - incidentStart.y);
    } else if (projectionEnd > referenceLength && projectionStart < referenceLength) {
        const fraction = (projectionEnd - referenceLength) /
            (projectionEnd - projectionStart);
        clippedEnd.x = incidentEnd.x +
            fraction * (incidentStart.x - incidentEnd.x);
        clippedEnd.y = incidentEnd.y +
            fraction * (incidentStart.y - incidentEnd.y);
    }
}

function SetCapsuleReferenceContacts2D(
    out,
    scratch,
    referenceStart,
    referenceNormal,
    incidentStart,
    incidentEnd,
    projectionStart,
    projectionEnd,
    referenceLength,
    distance,
    radius,
    radiusDifference,
    flipNormal,
    featureIdStart,
    featureIdEnd,
) {
    out.normal.x = flipNormal ? -referenceNormal.x : referenceNormal.x;
    out.normal.y = flipNormal ? -referenceNormal.y : referenceNormal.y;
    ClipCapsuleSegmentToReference2D(
        incidentStart,
        incidentEnd,
        projectionStart,
        projectionEnd,
        referenceLength,
        scratch.clipP,
        scratch.clipQ,
    );
    const separationStart = (scratch.clipP.x - referenceStart.x) * referenceNormal.x +
        (scratch.clipP.y - referenceStart.y) * referenceNormal.y;
    const separationEnd = (scratch.clipQ.x - referenceStart.x) * referenceNormal.x +
        (scratch.clipQ.y - referenceStart.y) * referenceNormal.y;
    if (separationStart <= distance + LinearSlop2D ||
        separationEnd <= distance + LinearSlop2D) {
        SetManifoldPoint2D(
            out,
            0,
            scratch.clipP.x +
                0.5 * (radiusDifference - separationStart) * referenceNormal.x +
                scratch.origin.x,
            scratch.clipP.y +
                0.5 * (radiusDifference - separationStart) * referenceNormal.y +
                scratch.origin.y,
            separationStart - radius,
            featureIdStart,
        );
        SetManifoldPoint2D(
            out,
            1,
            scratch.clipQ.x +
                0.5 * (radiusDifference - separationEnd) * referenceNormal.x +
                scratch.origin.x,
            scratch.clipQ.y +
                0.5 * (radiusDifference - separationEnd) * referenceNormal.y +
                scratch.origin.y,
            separationEnd - radius,
            featureIdEnd,
        );
        out.pointCount = 2;
    }
}

function SetClosestCapsuleContact2D(
    out,
    scratch,
    result,
    distance,
    radiusA,
    radiusB,
    radius,
) {
    let normalX = result.closest2.x - result.closest1.x;
    let normalY = result.closest2.y - result.closest1.y;
    const normalLengthSquared = normalX * normalX + normalY * normalY;
    if (normalLengthSquared > FloatEpsilonSquared2D) {
        const inverseLength = 1 / Math.sqrt(normalLengthSquared);
        normalX *= inverseLength;
        normalY *= inverseLength;
    } else {
        normalX = -scratch.u1.y;
        normalY = scratch.u1.x;
    }

    const surfaceAX = result.closest1.x + radiusA * normalX;
    const surfaceAY = result.closest1.y + radiusA * normalY;
    const surfaceBX = result.closest2.x - radiusB * normalX;
    const surfaceBY = result.closest2.y - radiusB * normalY;
    out.normal.x = normalX;
    out.normal.y = normalY;
    SetManifoldPoint2D(
        out,
        0,
        0.5 * (surfaceAX + surfaceBX) + scratch.origin.x,
        0.5 * (surfaceAY + surfaceBY) + scratch.origin.y,
        distance - radius,
        MakeFeatureId2D(
            result.fraction1 === 0 ? 0 : 1,
            result.fraction2 === 0 ? 0 : 1,
        ),
    );
    out.pointCount = 1;
}

function CollideCapsules2D(
    center1A,
    center2A,
    radiusA,
    center1B,
    center2B,
    radiusB,
    transformBInA,
    out,
) {
    const scratch = CapsuleScratch2D;
    scratch.origin.x = center1A.x;
    scratch.origin.y = center1A.y;
    scratch.p1.x = 0;
    scratch.p1.y = 0;
    scratch.q1.x = center2A.x - scratch.origin.x;
    scratch.q1.y = center2A.y - scratch.origin.y;
    scratch.p2.x = transformBInA.q.c * center1B.x -
        transformBInA.q.s * center1B.y + transformBInA.p.x - scratch.origin.x;
    scratch.p2.y = transformBInA.q.s * center1B.x +
        transformBInA.q.c * center1B.y + transformBInA.p.y - scratch.origin.y;
    scratch.q2.x = transformBInA.q.c * center2B.x -
        transformBInA.q.s * center2B.y + transformBInA.p.x - scratch.origin.x;
    scratch.q2.y = transformBInA.q.s * center2B.x +
        transformBInA.q.c * center2B.y + transformBInA.p.y - scratch.origin.y;

    const result = SegmentDistance2D(
        scratch.p1,
        scratch.q1,
        scratch.p2,
        scratch.q2,
        scratch.distance,
    );
    const radius = radiusA + radiusB;
    const maximumDistance = radius + SpeculativeDistance2D;
    if (result.distanceSquared > maximumDistance * maximumDistance) {
        return out;
    }

    const distance = Math.sqrt(result.distanceSquared);
    const d1X = scratch.q1.x - scratch.p1.x;
    const d1Y = scratch.q1.y - scratch.p1.y;
    const d2X = scratch.q2.x - scratch.p2.x;
    const d2Y = scratch.q2.y - scratch.p2.y;
    const length1 = Math.sqrt(d1X * d1X + d1Y * d1Y);
    const length2 = Math.sqrt(d2X * d2X + d2Y * d2Y);
    scratch.u1.x = d1X / length1;
    scratch.u1.y = d1Y / length1;
    scratch.u2.x = d2X / length2;
    scratch.u2.y = d2Y / length2;

    const fp2 = (scratch.p2.x - scratch.p1.x) * scratch.u1.x +
        (scratch.p2.y - scratch.p1.y) * scratch.u1.y;
    const fq2 = (scratch.q2.x - scratch.p1.x) * scratch.u1.x +
        (scratch.q2.y - scratch.p1.y) * scratch.u1.y;
    const outsideA = (fp2 <= 0 && fq2 <= 0) || (fp2 >= length1 && fq2 >= length1);
    const fp1 = (scratch.p1.x - scratch.p2.x) * scratch.u2.x +
        (scratch.p1.y - scratch.p2.y) * scratch.u2.y;
    const fq1 = (scratch.q1.x - scratch.p2.x) * scratch.u2.x +
        (scratch.q1.y - scratch.p2.y) * scratch.u2.y;
    const outsideB = (fp1 <= 0 && fq1 <= 0) || (fp1 >= length2 && fq1 >= length2);

    if (!outsideA && !outsideB) {
        const separationA = GetCapsuleFaceSeparation2D(
            scratch.p1,
            scratch.u1,
            scratch.p2,
            scratch.q2,
            scratch.normalA,
        );
        const separationB = GetCapsuleFaceSeparation2D(
            scratch.p2,
            scratch.u2,
            scratch.p1,
            scratch.q1,
            scratch.normalB,
        );

        if (separationA + 0.1 * LinearSlop2D >= separationB) {
            SetCapsuleReferenceContacts2D(
                out,
                scratch,
                scratch.p1,
                scratch.normalA,
                scratch.p2,
                scratch.q2,
                fp2,
                fq2,
                length1,
                distance,
                radius,
                radiusA - radiusB,
                false,
                MakeFeatureId2D(0, 0),
                MakeFeatureId2D(0, 1),
            );
        } else {
            SetCapsuleReferenceContacts2D(
                out,
                scratch,
                scratch.p2,
                scratch.normalB,
                scratch.p1,
                scratch.q1,
                fp1,
                fq1,
                length2,
                distance,
                radius,
                radiusB - radiusA,
                true,
                MakeFeatureId2D(0, 0),
                MakeFeatureId2D(1, 0),
            );
        }
    }

    if (out.pointCount === 0) {
        SetClosestCapsuleContact2D(
            out,
            scratch,
            result,
            distance,
            radiusA,
            radiusB,
            radius,
        );
    }
    return out;
}

/** Returns the Box2D primary order for a runtime geometry pair. */
export function GetContactOrder2D(typeA, typeB) {
    if (!Object.hasOwn(ContactOrder2D, typeA)) {
        return 0;
    }
    const orders = ContactOrder2D[typeA];
    return Object.hasOwn(orders, typeB) ? orders[typeB] : 0;
}

function CollidePolygonShapePair2D(geometryA, geometryB, typeB, transformBInA, out) {
    if (typeB === PhysicsGeometryType2D.Circle) {
        ValidatePolygon2D(geometryA, "Shape A");
        ValidateCircle2D(geometryB, "Shape B");
        return CollidePolygonAndCircle2D(geometryA, geometryB, transformBInA, out);
    }
    if (typeB === PhysicsGeometryType2D.Polygon) {
        ValidatePolygon2D(geometryA, "Shape A");
        ValidatePolygon2D(geometryB, "Shape B");
        return CollidePolygons2D(geometryA, geometryB, transformBInA, out);
    }
    if (typeB === PhysicsGeometryType2D.Capsule) {
        ValidatePolygon2D(geometryA, "Shape A");
        ValidateCapsule2D(geometryB, "Shape B");
        SetCapsulePolygon2D(
            geometryB.center1,
            geometryB.center2,
            geometryB.radius,
            CapsulePolygonScratch2D,
        );
        return CollidePolygons2D(geometryA, CapsulePolygonScratch2D, transformBInA, out);
    }
    return out;
}

function CollideSegmentShapePair2D(geometryA, geometryB, typeB, transformBInA, out) {
    if (typeB === PhysicsGeometryType2D.Polygon) {
        ValidateSegment2D(geometryA, "Shape A");
        ValidatePolygon2D(geometryB, "Shape B");
        SetCapsulePolygon2D(
            geometryA.point1,
            geometryA.point2,
            0,
            CapsulePolygonScratch2D,
        );
        return CollidePolygons2D(CapsulePolygonScratch2D, geometryB, transformBInA, out);
    }
    if (typeB === PhysicsGeometryType2D.Capsule) {
        ValidateSegment2D(geometryA, "Shape A");
        ValidateCapsule2D(geometryB, "Shape B");
        return CollideCapsules2D(
            geometryA.point1,
            geometryA.point2,
            0,
            geometryB.center1,
            geometryB.center2,
            geometryB.radius,
            transformBInA,
            out,
        );
    }
    if (typeB === PhysicsGeometryType2D.Circle) {
        ValidateSegment2D(geometryA, "Shape A");
        ValidateCircle2D(geometryB, "Shape B");
        return CollideCapsuleAndCircle2D(
            geometryA.point1,
            geometryA.point2,
            0,
            geometryB,
            transformBInA,
            out,
        );
    }
    return out;
}

function CollideCapsuleShapePair2D(geometryA, geometryB, typeB, transformBInA, out) {
    if (typeB === PhysicsGeometryType2D.Capsule) {
        ValidateCapsule2D(geometryA, "Shape A");
        ValidateCapsule2D(geometryB, "Shape B");
        return CollideCapsules2D(
            geometryA.center1,
            geometryA.center2,
            geometryA.radius,
            geometryB.center1,
            geometryB.center2,
            geometryB.radius,
            transformBInA,
            out,
        );
    }
    if (typeB === PhysicsGeometryType2D.Circle) {
        ValidateCapsule2D(geometryA, "Shape A");
        ValidateCircle2D(geometryB, "Shape B");
        return CollideCapsuleAndCircle2D(
            geometryA.center1,
            geometryA.center2,
            geometryA.radius,
            geometryB,
            transformBInA,
            out,
        );
    }
    return out;
}

function CollideCircleShapePair2D(geometryA, geometryB, typeB, transformBInA, out) {
    if (typeB !== PhysicsGeometryType2D.Circle) {
        return out;
    }
    ValidateCircle2D(geometryA, "Shape A");
    ValidateCircle2D(geometryB, "Shape B");

    const pointAX = geometryA.center.x;
    const pointAY = geometryA.center.y;
    const pointBX = transformBInA.q.c * geometryB.center.x -
        transformBInA.q.s * geometryB.center.y + transformBInA.p.x;
    const pointBY = transformBInA.q.s * geometryB.center.x +
        transformBInA.q.c * geometryB.center.y + transformBInA.p.y;
    const deltaX = pointBX - pointAX;
    const deltaY = pointBY - pointAY;
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    const normalX = distance > 0 ? deltaX / distance : 0;
    const normalY = distance > 0 ? deltaY / distance : 0;
    const separation = distance - geometryA.radius - geometryB.radius;
    if (separation > SpeculativeDistance2D) {
        return out;
    }

    const surfaceAX = pointAX + geometryA.radius * normalX;
    const surfaceAY = pointAY + geometryA.radius * normalY;
    const surfaceBX = pointBX - geometryB.radius * normalX;
    const surfaceBY = pointBY - geometryB.radius * normalY;
    out.normal.x = normalX;
    out.normal.y = normalY;
    out.points[0].point.x = 0.5 * (surfaceAX + surfaceBX);
    out.points[0].point.y = 0.5 * (surfaceAY + surfaceBY);
    out.points[0].separation = separation;
    out.points[0].id = 0;
    out.pointCount = 1;
    return out;
}

/** Computes a local manifold in A's frame. */
export function CollideShapes2D(geometryA, geometryB, transformBInA, out) {
    const typeA = geometryA?.type;
    const typeB = geometryB?.type;
    if (GetContactOrder2D(typeA, typeB) !== 1) {
        throw new TypeError("Manifold shapes must use the primary contact order.");
    }

    ValidateTransform2D(transformBInA);
    ValidateManifoldOutput2D(out);
    ResetManifold2D(out);

    switch (typeA) {
        case PhysicsGeometryType2D.Polygon:
            return CollidePolygonShapePair2D(
                geometryA,
                geometryB,
                typeB,
                transformBInA,
                out,
            );
        case PhysicsGeometryType2D.Segment:
            return CollideSegmentShapePair2D(
                geometryA,
                geometryB,
                typeB,
                transformBInA,
                out,
            );
        case PhysicsGeometryType2D.Capsule:
            return CollideCapsuleShapePair2D(
                geometryA,
                geometryB,
                typeB,
                transformBInA,
                out,
            );
        case PhysicsGeometryType2D.Circle:
            return CollideCircleShapePair2D(
                geometryA,
                geometryB,
                typeB,
                transformBInA,
                out,
            );
        default:
            return out;
    }
}
