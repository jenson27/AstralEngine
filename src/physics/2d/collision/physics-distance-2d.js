// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import {
    LinearSlop2D,
    MaxPolygonVertices2D,
    MaxSimplexVertices2D,
} from "../physics-constants-2d.js";

const FloatEpsilonSquared2D = 1.4210854715202004e-14;
const FloatMinimumTimesThousand2D = 1.1754943508222875e-35;
const MaxGjkIterations2D = 20;

function CreateScratchVertex() {
    return {
        indexA: 0,
        indexB: 0,
        wA: { x: 0, y: 0 },
        wB: { x: 0, y: 0 },
        w: { x: 0, y: 0 },
        a: 0,
    };
}

const LocalProxyB = {
    points: Array.from({ length: MaxPolygonVertices2D }, () => ({ x: 0, y: 0 })),
    count: 0,
    radius: 0,
};
const SimplexScratch = {
    count: 0,
    vertices: [CreateScratchVertex(), CreateScratchVertex(), CreateScratchVertex()],
};
const SearchDirection = { x: 0, y: 0 };
const NonUnitNormal = { x: 0, y: 0 };
const WitnessA = { x: 0, y: 0 };
const WitnessB = { x: 0, y: 0 };
const SavedIndexA = [0, 0, 0];
const SavedIndexB = [0, 0, 0];
const CastSimplexCache = { count: 0, indexA: [0, 0, 0], indexB: [0, 0, 0] };
const CastDistanceOutput = {
    pointA: { x: 0, y: 0 },
    pointB: { x: 0, y: 0 },
    normal: { x: 0, y: 0 },
    distance: 0,
    iterations: 0,
    simplexCount: 0,
};
const CastTransform = { p: { x: 0, y: 0 }, q: { c: 1, s: 0 } };

function ValidateVector2D(vector, name) {
    if (!vector || typeof vector !== "object" || Array.isArray(vector)) {
        throw new TypeError(`${name} must be a vector object.`);
    }
    if (!Number.isFinite(vector.x) || !Number.isFinite(vector.y)) {
        throw new TypeError(`${name} must contain two finite numbers.`);
    }
}

function ValidateVectorOutput2D(vector, name) {
    if (!vector || typeof vector !== "object" || Array.isArray(vector)) {
        throw new TypeError(`${name} must be an output vector object.`);
    }
}

function ValidateObject2D(value, name) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError(`${name} must be an object.`);
    }
}

function ValidateProxy2D(proxy, name, pointName) {
    ValidateObject2D(proxy, name);
    if (!Array.isArray(proxy.points)) {
        throw new TypeError(`${name} points must be an array.`);
    }
    if (!Number.isSafeInteger(proxy.count)) {
        throw new TypeError(`${name} point count must be an integer.`);
    }
    if (proxy.count < 1 || proxy.count > MaxPolygonVertices2D) {
        throw new RangeError(`${name} point count must be from one to eight.`);
    }
    if (!Number.isFinite(proxy.radius) || proxy.radius < 0) {
        throw new RangeError(`${name} radius must be a non-negative finite number.`);
    }
    if (proxy.points.length < proxy.count) {
        throw new RangeError(`${name} points must contain its point count.`);
    }
    for (let i = 0; i < proxy.count; i += 1) {
        ValidateVector2D(proxy.points[i], pointName);
    }
}

function ValidateTransform2D(transform) {
    ValidateObject2D(transform, "Distance transform");
    ValidateVector2D(transform.p, "Distance transform position");
    ValidateObject2D(transform.q, "Distance transform rotation");
    if (!Number.isFinite(transform.q.c) || !Number.isFinite(transform.q.s)) {
        throw new TypeError("Distance transform rotation must contain two finite numbers.");
    }
}

function ValidateSimplexCacheIndices2D(cache, proxyA, proxyB) {
    for (let i = 0; i < cache.count; i += 1) {
        if (!Number.isSafeInteger(cache.indexA[i]) || cache.indexA[i] < 0 || cache.indexA[i] >= proxyA.count ||
            !Number.isSafeInteger(cache.indexB[i]) || cache.indexB[i] < 0 || cache.indexB[i] >= proxyB.count) {
            throw new RangeError("Simplex cache indices must refer to points in both shapes.");
        }
    }
}

function ValidateSimplexCache2D(cache, proxyA, proxyB) {
    ValidateObject2D(cache, "Simplex cache");
    if (!Number.isSafeInteger(cache.count)) {
        throw new TypeError("Simplex cache count must be an integer.");
    }
    if (cache.count < 0 || cache.count > MaxSimplexVertices2D) {
        throw new RangeError("Simplex cache count must be from zero to three.");
    }
    if (!Array.isArray(cache.indexA) || !Array.isArray(cache.indexB) ||
        cache.indexA.length < MaxSimplexVertices2D || cache.indexB.length < MaxSimplexVertices2D) {
        throw new TypeError("Simplex cache must contain three indices for each shape.");
    }
    ValidateSimplexCacheIndices2D(cache, proxyA, proxyB);
}

function ValidateDistanceOutput2D(out) {
    ValidateObject2D(out, "Distance output");
    ValidateVectorOutput2D(out.pointA, "Distance output point A");
    ValidateVectorOutput2D(out.pointB, "Distance output point B");
    ValidateVectorOutput2D(out.normal, "Distance output normal");
}

function ValidateDistanceInput2D(input) {
    ValidateObject2D(input, "Distance input");
    ValidateProxy2D(input.proxyA, "Shape proxy A", "Shape proxy A point");
    ValidateProxy2D(input.proxyB, "Shape proxy B", "Shape proxy B point");
    ValidateTransform2D(input.transform);
    if (typeof input.useRadii !== "boolean") {
        throw new TypeError("Distance input useRadii must be a boolean.");
    }
}

function CopyVertex2D(source, destination) {
    destination.indexA = source.indexA;
    destination.indexB = source.indexB;
    destination.wA.x = source.wA.x;
    destination.wA.y = source.wA.y;
    destination.wB.x = source.wB.x;
    destination.wB.y = source.wB.y;
    destination.w.x = source.w.x;
    destination.w.y = source.w.y;
    destination.a = source.a;
}

function SetVertex2D(vertex, indexA, indexB, proxyA, proxyB) {
    const pointA = proxyA.points[indexA];
    const pointB = proxyB.points[indexB];
    vertex.indexA = indexA;
    vertex.indexB = indexB;
    vertex.wA.x = pointA.x;
    vertex.wA.y = pointA.y;
    vertex.wB.x = pointB.x;
    vertex.wB.y = pointB.y;
    vertex.w.x = pointA.x - pointB.x;
    vertex.w.y = pointA.y - pointB.y;
}

function FindSupportIndex2D(proxy, directionX, directionY) {
    let bestIndex = 0;
    let bestValue = proxy.points[0].x * directionX + proxy.points[0].y * directionY;
    for (let i = 1; i < proxy.count; i += 1) {
        const point = proxy.points[i];
        const value = point.x * directionX + point.y * directionY;
        if (value > bestValue) {
            bestIndex = i;
            bestValue = value;
        }
    }
    return bestIndex;
}

function SolveSimplex2D(simplex) {
    const v1 = simplex.vertices[0];
    const v2 = simplex.vertices[1];
    if (simplex.count === 1) {
        SearchDirection.x = -v1.w.x;
        SearchDirection.y = -v1.w.y;
        return;
    }
    if (simplex.count === 2) {
        SolveSimplexLine2D(simplex, v1, v2);
        return;
    }
    SolveSimplexTriangle2D(simplex);
}

function SolveSimplexLine2D(simplex, v1, v2) {
    const edgeX = v2.w.x - v1.w.x;
    const edgeY = v2.w.y - v1.w.y;
    const d12_2 = -(v1.w.x * edgeX + v1.w.y * edgeY);
    if (d12_2 <= 0) {
        v1.a = 1;
        simplex.count = 1;
        SearchDirection.x = -v1.w.x;
        SearchDirection.y = -v1.w.y;
        return;
    }

    const d12_1 = v2.w.x * edgeX + v2.w.y * edgeY;
    if (d12_1 <= 0) {
        v2.a = 1;
        simplex.count = 1;
        CopyVertex2D(v2, v1);
        SearchDirection.x = -v1.w.x;
        SearchDirection.y = -v1.w.y;
        return;
    }

    const inverseD12 = 1 / (d12_1 + d12_2);
    v1.a = d12_1 * inverseD12;
    v2.a = d12_2 * inverseD12;
    simplex.count = 2;
    const cross = (v1.w.x + v2.w.x) * edgeY - (v1.w.y + v2.w.y) * edgeX;
    SearchDirection.x = -cross * edgeY;
    SearchDirection.y = cross * edgeX;
}

function TrySolveSimplexTriangleEdgeRegion2D(
    simplex,
    firstVertex,
    secondVertex,
    firstWeight,
    secondWeight,
    oppositeWeight,
    edgeX,
    edgeY,
) {
    if (!(firstWeight > 0 && secondWeight > 0 && oppositeWeight <= 0)) {
        return false;
    }

    const inverse = 1 / (firstWeight + secondWeight);
    firstVertex.a = firstWeight * inverse;
    secondVertex.a = secondWeight * inverse;
    simplex.count = 2;
    if (firstVertex !== simplex.vertices[0]) {
        CopyVertex2D(firstVertex, simplex.vertices[0]);
    }
    if (secondVertex !== simplex.vertices[1]) {
        CopyVertex2D(secondVertex, simplex.vertices[1]);
    }
    const v1 = simplex.vertices[0];
    const v2 = simplex.vertices[1];
    const cross = (v1.w.x + v2.w.x) * edgeY - (v1.w.y + v2.w.y) * edgeX;
    SearchDirection.x = -cross * edgeY;
    SearchDirection.y = cross * edgeX;
    return true;
}

function SolveSimplexTriangle2D(simplex) {
    const v1 = simplex.vertices[0];
    const v2 = simplex.vertices[1];
    const v3 = simplex.vertices[2];
    const e12X = v2.w.x - v1.w.x;
    const e12Y = v2.w.y - v1.w.y;
    const e13X = v3.w.x - v1.w.x;
    const e13Y = v3.w.y - v1.w.y;
    const e23X = v3.w.x - v2.w.x;
    const e23Y = v3.w.y - v2.w.y;
    const d12_1 = v2.w.x * e12X + v2.w.y * e12Y;
    const d12_2 = -(v1.w.x * e12X + v1.w.y * e12Y);
    const d13_1 = v3.w.x * e13X + v3.w.y * e13Y;
    const d13_2 = -(v1.w.x * e13X + v1.w.y * e13Y);
    const d23_1 = v3.w.x * e23X + v3.w.y * e23Y;
    const d23_2 = -(v2.w.x * e23X + v2.w.y * e23Y);
    const n123 = e12X * e13Y - e12Y * e13X;
    const d123_1 = n123 * (v2.w.x * v3.w.y - v2.w.y * v3.w.x);
    const d123_2 = n123 * (v3.w.x * v1.w.y - v3.w.y * v1.w.x);
    const d123_3 = n123 * (v1.w.x * v2.w.y - v1.w.y * v2.w.x);

    if (d12_2 <= 0 && d13_2 <= 0) {
        v1.a = 1;
        simplex.count = 1;
        SearchDirection.x = -v1.w.x;
        SearchDirection.y = -v1.w.y;
        return;
    }
    if (TrySolveSimplexTriangleEdgeRegion2D(
        simplex,
        v1,
        v2,
        d12_1,
        d12_2,
        d123_3,
        e12X,
        e12Y,
    )) {
        return;
    }
    if (TrySolveSimplexTriangleEdgeRegion2D(
        simplex,
        v1,
        v3,
        d13_1,
        d13_2,
        d123_2,
        e13X,
        e13Y,
    )) {
        return;
    }
    if (d12_1 <= 0 && d23_2 <= 0) {
        v2.a = 1;
        simplex.count = 1;
        CopyVertex2D(v2, v1);
        SearchDirection.x = -v1.w.x;
        SearchDirection.y = -v1.w.y;
        return;
    }
    if (d13_1 <= 0 && d23_1 <= 0) {
        v3.a = 1;
        simplex.count = 1;
        CopyVertex2D(v3, v1);
        SearchDirection.x = -v1.w.x;
        SearchDirection.y = -v1.w.y;
        return;
    }
    if (TrySolveSimplexTriangleEdgeRegion2D(
        simplex,
        v3,
        v2,
        d23_2,
        d23_1,
        d123_1,
        e23X,
        e23Y,
    )) {
        return;
    }

    const inverse = 1 / (d123_1 + d123_2 + d123_3);
    v1.a = d123_1 * inverse;
    v2.a = d123_2 * inverse;
    v3.a = d123_3 * inverse;
    simplex.count = 3;
    SearchDirection.x = 0;
    SearchDirection.y = 0;
}

function ComputeWitnessPoints2D(simplex) {
    const v1 = simplex.vertices[0];
    const v2 = simplex.vertices[1];
    const v3 = simplex.vertices[2];
    if (simplex.count === 1) {
        WitnessA.x = v1.wA.x;
        WitnessA.y = v1.wA.y;
        WitnessB.x = v1.wB.x;
        WitnessB.y = v1.wB.y;
    } else if (simplex.count === 2) {
        WitnessA.x = v1.a * v1.wA.x + v2.a * v2.wA.x;
        WitnessA.y = v1.a * v1.wA.y + v2.a * v2.wA.y;
        WitnessB.x = v1.a * v1.wB.x + v2.a * v2.wB.x;
        WitnessB.y = v1.a * v1.wB.y + v2.a * v2.wB.y;
    } else {
        WitnessA.x = v1.a * v1.wA.x + v2.a * v2.wA.x + v3.a * v3.wA.x;
        WitnessA.y = v1.a * v1.wA.y + v2.a * v2.wA.y + v3.a * v3.wA.y;
        WitnessB.x = WitnessA.x;
        WitnessB.y = WitnessA.y;
    }
}

function UpdateSimplexCache2D(simplex, cache) {
    cache.count = simplex.count;
    for (let i = 0; i < simplex.count; i += 1) {
        cache.indexA[i] = simplex.vertices[i].indexA;
        cache.indexB[i] = simplex.vertices[i].indexB;
    }
}

function ComputeShapeDistance2D(proxyA, proxyB, transform, useRadii, cache, out) {
    LocalProxyB.count = proxyB.count;
    LocalProxyB.radius = proxyB.radius;
    for (let i = 0; i < proxyB.count; i += 1) {
        const point = proxyB.points[i];
        LocalProxyB.points[i].x = transform.q.c * point.x - transform.q.s * point.y + transform.p.x;
        LocalProxyB.points[i].y = transform.q.s * point.x + transform.q.c * point.y + transform.p.y;
    }

    const simplex = SimplexScratch;
    simplex.count = cache.count;
    for (let i = 0; i < simplex.count; i += 1) {
        SetVertex2D(simplex.vertices[i], cache.indexA[i], cache.indexB[i], proxyA, LocalProxyB);
        simplex.vertices[i].a = -1;
    }
    if (simplex.count === 0) {
        SetVertex2D(simplex.vertices[0], 0, 0, proxyA, LocalProxyB);
        simplex.vertices[0].a = 1;
        simplex.count = 1;
    }

    let iteration = 0;
    NonUnitNormal.x = 0;
    NonUnitNormal.y = 0;
    while (iteration < MaxGjkIterations2D) {
        const saveCount = simplex.count;
        for (let i = 0; i < saveCount; i += 1) {
            SavedIndexA[i] = simplex.vertices[i].indexA;
            SavedIndexB[i] = simplex.vertices[i].indexB;
        }

        SolveSimplex2D(simplex);
        if (simplex.count === 3) {
            UpdateSimplexCache2D(simplex, cache);
            ComputeWitnessPoints2D(simplex);
            out.pointA.x = WitnessA.x;
            out.pointA.y = WitnessA.y;
            out.pointB.x = WitnessB.x;
            out.pointB.y = WitnessB.y;
            return out;
        }

        const directionLengthSquared = SearchDirection.x * SearchDirection.x +
            SearchDirection.y * SearchDirection.y;
        if (directionLengthSquared < FloatMinimumTimesThousand2D) {
            UpdateSimplexCache2D(simplex, cache);
            ComputeWitnessPoints2D(simplex);
            out.pointA.x = WitnessA.x;
            out.pointA.y = WitnessA.y;
            out.pointB.x = WitnessB.x;
            out.pointB.y = WitnessB.y;
            return out;
        }

        NonUnitNormal.x = SearchDirection.x;
        NonUnitNormal.y = SearchDirection.y;
        const vertex = simplex.vertices[simplex.count];
        const indexA = FindSupportIndex2D(proxyA, SearchDirection.x, SearchDirection.y);
        const indexB = FindSupportIndex2D(LocalProxyB, -SearchDirection.x, -SearchDirection.y);
        SetVertex2D(vertex, indexA, indexB, proxyA, LocalProxyB);
        iteration += 1;

        let duplicate = false;
        for (let i = 0; i < saveCount; i += 1) {
            if (vertex.indexA === SavedIndexA[i] && vertex.indexB === SavedIndexB[i]) {
                duplicate = true;
                break;
            }
        }
        if (duplicate) {
            break;
        }
        simplex.count += 1;
    }

    const normalLength = Math.sqrt(NonUnitNormal.x * NonUnitNormal.x + NonUnitNormal.y * NonUnitNormal.y);
    if (normalLength > 0) {
        out.normal.x = NonUnitNormal.x / normalLength;
        out.normal.y = NonUnitNormal.y / normalLength;
    }
    ComputeWitnessPoints2D(simplex);
    const deltaX = WitnessB.x - WitnessA.x;
    const deltaY = WitnessB.y - WitnessA.y;
    let distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    out.pointA.x = WitnessA.x;
    out.pointA.y = WitnessA.y;
    out.pointB.x = WitnessB.x;
    out.pointB.y = WitnessB.y;
    out.distance = distance;
    out.iterations = iteration;
    // Box2D's simplex history is only written for debug drawing. This port keeps none.
    out.simplexCount = 0;
    UpdateSimplexCache2D(simplex, cache);

    if (useRadii) {
        distance = Math.max(0, distance - proxyA.radius - proxyB.radius);
        out.distance = distance;
        out.pointA.x += proxyA.radius * out.normal.x;
        out.pointA.y += proxyA.radius * out.normal.y;
        out.pointB.x -= proxyB.radius * out.normal.x;
        out.pointB.y -= proxyB.radius * out.normal.y;
    }
    return out;
}

/** Computes closest points between two convex shape proxies using GJK. */
export function ShapeDistance2D(input, cache, out) {
    ValidateDistanceInput2D(input);
    ValidateSimplexCache2D(cache, input.proxyA, input.proxyB);
    ValidateDistanceOutput2D(out);
    out.pointA.x = 0;
    out.pointA.y = 0;
    out.pointB.x = 0;
    out.pointB.y = 0;
    out.normal.x = 0;
    out.normal.y = 0;
    out.distance = 0;
    out.iterations = 0;
    out.simplexCount = 0;
    return ComputeShapeDistance2D(
        input.proxyA,
        input.proxyB,
        input.transform,
        input.useRadii,
        cache,
        out,
    );
}

function ValidateShapeCastInput2D(input) {
    ValidateObject2D(input, "Shape cast input");
    ValidateProxy2D(input.proxyA, "Shape proxy A", "Shape proxy A point");
    ValidateProxy2D(input.proxyB, "Shape proxy B", "Shape proxy B point");
    ValidateTransform2D(input.transform);
    ValidateVector2D(input.translationB, "Shape cast translation");
    if (!Number.isFinite(input.maxFraction) || input.maxFraction < 0) {
        throw new RangeError("Shape cast maxFraction must be a non-negative finite number.");
    }
    if (typeof input.canEncroach !== "boolean") {
        throw new TypeError("Shape cast canEncroach must be a boolean.");
    }
}

function ValidateCastOutput2D(out) {
    ValidateObject2D(out, "Shape cast output");
    ValidateVectorOutput2D(out.normal, "Shape cast output normal");
    ValidateVectorOutput2D(out.point, "Shape cast output point");
}

function ResetDistanceOutput2D(out) {
    out.pointA.x = 0;
    out.pointA.y = 0;
    out.pointB.x = 0;
    out.pointB.y = 0;
    out.normal.x = 0;
    out.normal.y = 0;
    out.distance = 0;
    out.iterations = 0;
    out.simplexCount = 0;
}

/** Casts shape B along a translation against shape A using conservative advancement. */
export function ShapeCast2D(input, out) {
    ValidateShapeCastInput2D(input);
    ValidateCastOutput2D(out);
    out.normal.x = 0;
    out.normal.y = 0;
    out.point.x = 0;
    out.point.y = 0;
    out.fraction = 0;
    out.iterations = 0;
    out.hit = false;

    const radiusA = input.proxyA.radius;
    const radiusB = input.proxyB.radius;
    const totalRadius = radiusA + radiusB;
    let target = Math.max(LinearSlop2D, totalRadius - LinearSlop2D);
    const tolerance = 0.25 * LinearSlop2D;
    CastSimplexCache.count = 0;
    CastTransform.q.c = input.transform.q.c;
    CastTransform.q.s = input.transform.q.s;

    let fraction = 0;
    for (let iteration = 0; iteration < MaxGjkIterations2D; iteration += 1) {
        out.iterations += 1;
        CastTransform.p.x = input.transform.p.x + fraction * input.translationB.x;
        CastTransform.p.y = input.transform.p.y + fraction * input.translationB.y;
        ResetDistanceOutput2D(CastDistanceOutput);
        ComputeShapeDistance2D(
            input.proxyA,
            input.proxyB,
            CastTransform,
            false,
            CastSimplexCache,
            CastDistanceOutput,
        );

        if (CastDistanceOutput.distance < target + tolerance) {
            if (iteration === 0) {
                if (input.canEncroach && CastDistanceOutput.distance > 2 * LinearSlop2D) {
                    target = CastDistanceOutput.distance - LinearSlop2D;
                } else {
                    const pointAX = CastDistanceOutput.pointA.x + radiusA * CastDistanceOutput.normal.x;
                    const pointAY = CastDistanceOutput.pointA.y + radiusA * CastDistanceOutput.normal.y;
                    const pointBX = CastDistanceOutput.pointB.x - radiusB * CastDistanceOutput.normal.x;
                    const pointBY = CastDistanceOutput.pointB.y - radiusB * CastDistanceOutput.normal.y;
                    out.point.x = 0.5 * (pointAX + pointBX);
                    out.point.y = 0.5 * (pointAY + pointBY);
                    out.hit = true;
                    return out;
                }
            } else {
                out.fraction = fraction;
                out.point.x = CastDistanceOutput.pointA.x + radiusA * CastDistanceOutput.normal.x;
                out.point.y = CastDistanceOutput.pointA.y + radiusA * CastDistanceOutput.normal.y;
                out.normal.x = CastDistanceOutput.normal.x;
                out.normal.y = CastDistanceOutput.normal.y;
                out.hit = true;
                return out;
            }
        }

        const denominator = input.translationB.x * CastDistanceOutput.normal.x +
            input.translationB.y * CastDistanceOutput.normal.y;
        if (denominator >= 0) {
            return out;
        }

        fraction += (target - CastDistanceOutput.distance) / denominator;
        if (fraction >= input.maxFraction) {
            return out;
        }
    }
    return out;
}

function Clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(value, maximum));
}

/** Creates a shape proxy by copying up to eight points. */
export function MakeProxy2D(points, count, radius, out) {
    if (!Array.isArray(points)) {
        throw new TypeError("Shape proxy points must be an array.");
    }
    if (!Number.isSafeInteger(count)) {
        throw new TypeError("Shape proxy point count must be an integer.");
    }
    if (count <= 0) {
        throw new RangeError("Shape proxy point count must be greater than zero.");
    }
    if (!Number.isFinite(radius) || radius < 0) {
        throw new RangeError("Shape proxy radius must be a non-negative finite number.");
    }
    const proxyCount = Math.min(count, MaxPolygonVertices2D);
    if (points.length < proxyCount) {
        throw new RangeError("Shape proxy points must contain the requested point count.");
    }
    if (!out || typeof out !== "object" || Array.isArray(out) || !Array.isArray(out.points)) {
        throw new TypeError("Shape proxy output must contain a points array.");
    }
    if (out.points.length < proxyCount) {
        throw new RangeError("Shape proxy output must have enough point slots.");
    }
    for (let i = 0; i < proxyCount; i += 1) {
        ValidateVector2D(points[i], "Shape proxy point");
        ValidateVectorOutput2D(out.points[i], "Shape proxy output point");
    }
    for (let i = 0; i < proxyCount; i += 1) {
        out.points[i].x = points[i].x;
        out.points[i].y = points[i].y;
    }
    out.count = proxyCount;
    out.radius = radius;
    return out;
}

/** Computes closest points between two segments. */
export function SegmentDistance2D(p1, q1, p2, q2, out) {
    ValidateVector2D(p1, "First segment start");
    ValidateVector2D(q1, "First segment end");
    ValidateVector2D(p2, "Second segment start");
    ValidateVector2D(q2, "Second segment end");
    if (!out || typeof out !== "object" || Array.isArray(out)) {
        throw new TypeError("Segment distance output must be an object.");
    }
    ValidateVectorOutput2D(out.closest1, "First closest point");
    ValidateVectorOutput2D(out.closest2, "Second closest point");

    const d1X = q1.x - p1.x;
    const d1Y = q1.y - p1.y;
    const d2X = q2.x - p2.x;
    const d2Y = q2.y - p2.y;
    const rX = p1.x - p2.x;
    const rY = p1.y - p2.y;
    const dd1 = d1X * d1X + d1Y * d1Y;
    const dd2 = d2X * d2X + d2Y * d2Y;
    const rd1 = rX * d1X + rY * d1Y;
    const rd2 = rX * d2X + rY * d2Y;
    let fraction1;
    let fraction2;

    if (dd1 < FloatEpsilonSquared2D || dd2 < FloatEpsilonSquared2D) {
        if (dd1 >= FloatEpsilonSquared2D) {
            fraction1 = Clamp(-rd1 / dd1, 0, 1);
            fraction2 = 0;
        } else if (dd2 >= FloatEpsilonSquared2D) {
            fraction1 = 0;
            fraction2 = Clamp(rd2 / dd2, 0, 1);
        } else {
            fraction1 = 0;
            fraction2 = 0;
        }
    } else {
        const d12 = d1X * d2X + d1Y * d2Y;
        const denominator = dd1 * dd2 - d12 * d12;
        let f1 = 0;
        if (denominator !== 0) {
            f1 = Clamp((d12 * rd2 - rd1 * dd2) / denominator, 0, 1);
        }

        let f2 = (d12 * f1 + rd2) / dd2;
        if (f2 < 0) {
            f2 = 0;
            f1 = Clamp(-rd1 / dd1, 0, 1);
        } else if (f2 > 1) {
            f2 = 1;
            f1 = Clamp((d12 - rd1) / dd1, 0, 1);
        }
        fraction1 = f1;
        fraction2 = f2;
    }

    const closest1X = p1.x + fraction1 * d1X;
    const closest1Y = p1.y + fraction1 * d1Y;
    const closest2X = p2.x + fraction2 * d2X;
    const closest2Y = p2.y + fraction2 * d2Y;
    const deltaX = closest1X - closest2X;
    const deltaY = closest1Y - closest2Y;
    out.closest1.x = closest1X;
    out.closest1.y = closest1Y;
    out.closest2.x = closest2X;
    out.closest2.y = closest2Y;
    out.fraction1 = fraction1;
    out.fraction2 = fraction2;
    out.distanceSquared = deltaX * deltaX + deltaY * deltaY;
    return out;
}
