// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { MaxAabbMargin2D, AabbMarginFraction2D, Pi2D } from "../physics-constants-2d.js";
import { MakeRot2D, TransformPoint2D } from "../physics-math-2d.js";
import { ComputeHull2D } from "./physics-hull-2d.js";

function MakeVector(x, y) {
    return { x, y };
}

function TransformVector(transform, point) {
    const result = MakeVector(0, 0);
    TransformPoint2D(transform, point, result);
    return result;
}

function ComputePolygonCentroid(vertices) {
    const origin = vertices[0];
    let centerX = 0;
    let centerY = 0;
    let area = 0;
    for (let i = 1; i < vertices.length - 1; i += 1) {
        const edge1X = vertices[i].x - origin.x;
        const edge1Y = vertices[i].y - origin.y;
        const edge2X = vertices[i + 1].x - origin.x;
        const edge2Y = vertices[i + 1].y - origin.y;
        const triangleArea = 0.5 * (edge1X * edge2Y - edge1Y * edge2X);
        centerX += triangleArea * (edge1X + edge2X) / 3;
        centerY += triangleArea * (edge1Y + edge2Y) / 3;
        area += triangleArea;
    }
    return MakeVector(origin.x + centerX / area, origin.y + centerY / area);
}

function MakePolygonFromVertices(vertices, radius) {
    const normals = [];
    for (let i = 0; i < vertices.length; i += 1) {
        const first = vertices[i];
        const second = vertices[(i + 1) % vertices.length];
        const edgeX = second.x - first.x;
        const edgeY = second.y - first.y;
        const length = Math.sqrt(edgeX * edgeX + edgeY * edgeY);
        normals.push(MakeVector(edgeY / length, -edgeX / length));
    }
    return {
        type: "polygon",
        count: vertices.length,
        vertices,
        normals,
        centroid: ComputePolygonCentroid(vertices),
        radius,
    };
}

/** Creates polygon geometry from a valid hull, with an optional local transform. */
export function MakePolygon2D(hull, radius, transform) {
    const polygonTransform = transform ?? {
        p: { x: 0, y: 0 },
        q: { c: 1, s: 0 },
    };
    const vertices = [];
    for (let i = 0; i < hull.count; i += 1) {
        vertices.push(TransformVector(polygonTransform, hull.points[i]));
    }
    return MakePolygonFromVertices(vertices, radius);
}

/** Creates a rounded box polygon at a local position and angle. */
export function MakeBox2D(halfWidth, halfHeight, center, angle, radius) {
    const hull = {
        count: 4,
        points: [
            MakeVector(-halfWidth, -halfHeight),
            MakeVector(halfWidth, -halfHeight),
            MakeVector(halfWidth, halfHeight),
            MakeVector(-halfWidth, halfHeight),
        ],
    };
    const rotation = { c: 0, s: 0 };
    MakeRot2D(angle, rotation);
    return MakePolygon2D(hull, radius, { p: center, q: rotation });
}

/** Builds body-local runtime geometry from a normalized collider. */
export function BuildColliderGeometry2D(collider) {
    const offset = MakeVector(collider.offset[0], collider.offset[1]);
    const rotation = { c: 0, s: 0 };
    MakeRot2D(collider.rotation, rotation);
    const transform = { p: offset, q: rotation };

    if (collider.shape === "circle") {
        return {
            type: "circle",
            center: TransformVector(transform, MakeVector(0, 0)),
            radius: collider.radius,
        };
    }
    if (collider.shape === "capsule") {
        return {
            type: "capsule",
            center1: TransformVector(transform, MakeVector(collider.center1[0], collider.center1[1])),
            center2: TransformVector(transform, MakeVector(collider.center2[0], collider.center2[1])),
            radius: collider.radius,
        };
    }
    if (collider.shape === "box") {
        return MakeBox2D(
            collider.halfExtents[0],
            collider.halfExtents[1],
            offset,
            collider.rotation,
            collider.radius,
        );
    }
    if (collider.shape === "polygon") {
        const points = collider.vertices.map((point) => MakeVector(point[0], point[1]));
        const hull = ComputeHull2D(points);
        if (hull.count === 0) {
            throw new RangeError("Polygon collider vertices must form a valid convex hull.");
        }
        return MakePolygon2D(hull, collider.radius, transform);
    }
    if (collider.shape === "segment") {
        return {
            type: "segment",
            point1: TransformVector(transform, MakeVector(collider.point1[0], collider.point1[1])),
            point2: TransformVector(transform, MakeVector(collider.point2[0], collider.point2[1])),
        };
    }
    throw new TypeError("Collider shape type is not supported.");
}

function ComputeCircleMass(circle, density) {
    const radiusSquared = circle.radius * circle.radius;
    const mass = density * Pi2D * radiusSquared;
    return {
        mass,
        center: MakeVector(circle.center.x, circle.center.y),
        rotationalInertia: mass * 0.5 * radiusSquared,
    };
}

function ComputeCapsuleMass(capsule, density) {
    const radius = capsule.radius;
    const radiusSquared = radius * radius;
    const dx = capsule.center2.x - capsule.center1.x;
    const dy = capsule.center2.y - capsule.center1.y;
    const lengthSquared = dx * dx + dy * dy;
    const length = Math.sqrt(lengthSquared);
    const circleMass = density * Pi2D * radiusSquared;
    const boxMass = density * 2 * radius * length;
    const halfLength = 0.5 * length;
    const semicircleCenter = 4 * radius / (3 * Pi2D);
    return {
        mass: circleMass + boxMass,
        center: MakeVector(
            0.5 * (capsule.center1.x + capsule.center2.x),
            0.5 * (capsule.center1.y + capsule.center2.y),
        ),
        rotationalInertia:
            circleMass * (0.5 * radiusSquared + halfLength * halfLength +
                2 * halfLength * semicircleCenter) +
            boxMass * (4 * radiusSquared + lengthSquared) / 12,
    };
}

function ComputePolygonMass(polygon, density) {
    if (polygon.count === 1) {
        return ComputeCircleMass({
            center: polygon.vertices[0],
            radius: polygon.radius,
        }, density);
    }
    if (polygon.count === 2) {
        return ComputeCapsuleMass({
            center1: polygon.vertices[0],
            center2: polygon.vertices[1],
            radius: polygon.radius,
        }, density);
    }

    const vertices = [];
    for (let i = 0; i < polygon.count; i += 1) {
        const vertex = polygon.vertices[i];
        if (polygon.radius > 0) {
            const previousNormal = polygon.normals[(i + polygon.count - 1) % polygon.count];
            const normal = polygon.normals[i];
            let middleX = previousNormal.x + normal.x;
            let middleY = previousNormal.y + normal.y;
            const middleLength = Math.sqrt(middleX * middleX + middleY * middleY);
            middleX /= middleLength;
            middleY /= middleLength;
            vertices.push(MakeVector(
                vertex.x + 1.412 * polygon.radius * middleX,
                vertex.y + 1.412 * polygon.radius * middleY,
            ));
        } else {
            vertices.push(MakeVector(vertex.x, vertex.y));
        }
    }

    const origin = vertices[0];
    let centerX = 0;
    let centerY = 0;
    let area = 0;
    let rotationalInertia = 0;
    for (let i = 1; i < polygon.count - 1; i += 1) {
        const edge1X = vertices[i].x - origin.x;
        const edge1Y = vertices[i].y - origin.y;
        const edge2X = vertices[i + 1].x - origin.x;
        const edge2Y = vertices[i + 1].y - origin.y;
        const determinant = edge1X * edge2Y - edge1Y * edge2X;
        const triangleArea = 0.5 * determinant;
        area += triangleArea;
        centerX += triangleArea * (edge1X + edge2X) / 3;
        centerY += triangleArea * (edge1Y + edge2Y) / 3;
        const integralX = edge1X * edge1X + edge2X * edge1X + edge2X * edge2X;
        const integralY = edge1Y * edge1Y + edge2Y * edge1Y + edge2Y * edge2Y;
        rotationalInertia += (0.25 / 3 * determinant) * (integralX + integralY);
    }

    const localCenterX = centerX / area;
    const localCenterY = centerY / area;
    const mass = density * area;
    return {
        mass,
        center: MakeVector(origin.x + localCenterX, origin.y + localCenterY),
        rotationalInertia: density * rotationalInertia -
            mass * (localCenterX * localCenterX + localCenterY * localCenterY),
    };
}

/** Computes mass, centroid, and rotational inertia about the shape center. */
export function ComputeMassData2D(geometry, density) {
    if (geometry.type === "circle") {
        return ComputeCircleMass(geometry, density);
    }
    if (geometry.type === "capsule") {
        return ComputeCapsuleMass(geometry, density);
    }
    if (geometry.type === "polygon") {
        return ComputePolygonMass(geometry, density);
    }
    return { mass: 0, center: MakeVector(0, 0), rotationalInertia: 0 };
}

/** Writes the transformed geometry bounds into out. */
export function ComputeShapeAabb2D(geometry, transform, out) {
    const lower = out.lowerBound;
    const upper = out.upperBound;
    if (geometry.type === "circle") {
        const x = transform.q.c * geometry.center.x - transform.q.s * geometry.center.y + transform.p.x;
        const y = transform.q.s * geometry.center.x + transform.q.c * geometry.center.y + transform.p.y;
        lower.x = x - geometry.radius;
        lower.y = y - geometry.radius;
        upper.x = x + geometry.radius;
        upper.y = y + geometry.radius;
        return out;
    }
    if (geometry.type === "capsule") {
        const firstX = transform.q.c * geometry.center1.x - transform.q.s * geometry.center1.y + transform.p.x;
        const firstY = transform.q.s * geometry.center1.x + transform.q.c * geometry.center1.y + transform.p.y;
        const secondX = transform.q.c * geometry.center2.x - transform.q.s * geometry.center2.y + transform.p.x;
        const secondY = transform.q.s * geometry.center2.x + transform.q.c * geometry.center2.y + transform.p.y;
        lower.x = Math.min(firstX, secondX) - geometry.radius;
        lower.y = Math.min(firstY, secondY) - geometry.radius;
        upper.x = Math.max(firstX, secondX) + geometry.radius;
        upper.y = Math.max(firstY, secondY) + geometry.radius;
        return out;
    }
    if (geometry.type === "polygon") {
        const first = geometry.vertices[0];
        lower.x = transform.q.c * first.x - transform.q.s * first.y + transform.p.x;
        lower.y = transform.q.s * first.x + transform.q.c * first.y + transform.p.y;
        upper.x = lower.x;
        upper.y = lower.y;
        for (let i = 1; i < geometry.count; i += 1) {
            const vertex = geometry.vertices[i];
            const x = transform.q.c * vertex.x - transform.q.s * vertex.y + transform.p.x;
            const y = transform.q.s * vertex.x + transform.q.c * vertex.y + transform.p.y;
            lower.x = Math.min(lower.x, x);
            lower.y = Math.min(lower.y, y);
            upper.x = Math.max(upper.x, x);
            upper.y = Math.max(upper.y, y);
        }
        lower.x -= geometry.radius;
        lower.y -= geometry.radius;
        upper.x += geometry.radius;
        upper.y += geometry.radius;
        return out;
    }

    const firstX = transform.q.c * geometry.point1.x - transform.q.s * geometry.point1.y + transform.p.x;
    const firstY = transform.q.s * geometry.point1.x + transform.q.c * geometry.point1.y + transform.p.y;
    const secondX = transform.q.c * geometry.point2.x - transform.q.s * geometry.point2.y + transform.p.x;
    const secondY = transform.q.s * geometry.point2.x + transform.q.c * geometry.point2.y + transform.p.y;
    lower.x = Math.min(firstX, secondX);
    lower.y = Math.min(firstY, secondY);
    upper.x = Math.max(firstX, secondX);
    upper.y = Math.max(firstY, secondY);
    return out;
}

/** Computes the shape's broad-phase margin from its geometric extent. */
export function ComputeAabbMargin2D(geometry) {
    let extent;
    if (geometry.type === "circle") {
        extent = geometry.radius;
    } else if (geometry.type === "capsule") {
        const dx = geometry.center2.x - geometry.center1.x;
        const dy = geometry.center2.y - geometry.center1.y;
        extent = 0.5 * Math.sqrt(dx * dx + dy * dy) + geometry.radius;
    } else if (geometry.type === "polygon") {
        let maxDistanceSquared = 0;
        for (let i = 0; i < geometry.count; i += 1) {
            const dx = geometry.vertices[i].x - geometry.centroid.x;
            const dy = geometry.vertices[i].y - geometry.centroid.y;
            maxDistanceSquared = Math.max(maxDistanceSquared, dx * dx + dy * dy);
        }
        extent = Math.sqrt(maxDistanceSquared);
    } else {
        const dx = geometry.point2.x - geometry.point1.x;
        const dy = geometry.point2.y - geometry.point1.y;
        extent = 0.5 * Math.sqrt(dx * dx + dy * dy);
    }
    return Math.min(MaxAabbMargin2D, AabbMarginFraction2D * extent);
}

/** Writes the minimum and maximum shape extents from localCenter into out. */
export function ComputeShapeExtent2D(geometry, localCenter, out) {
    if (geometry.type === "circle") {
        const dx = geometry.center.x - localCenter.x;
        const dy = geometry.center.y - localCenter.y;
        out.minExtent = geometry.radius;
        out.maxExtent = Math.sqrt(dx * dx + dy * dy) + geometry.radius;
        return out;
    }
    if (geometry.type === "capsule") {
        const firstX = geometry.center1.x - localCenter.x;
        const firstY = geometry.center1.y - localCenter.y;
        const secondX = geometry.center2.x - localCenter.x;
        const secondY = geometry.center2.y - localCenter.y;
        out.minExtent = geometry.radius;
        out.maxExtent = Math.sqrt(Math.max(
            firstX * firstX + firstY * firstY,
            secondX * secondX + secondY * secondY,
        )) + geometry.radius;
        return out;
    }
    if (geometry.type === "polygon") {
        let minExtent = Number.POSITIVE_INFINITY;
        let maxDistanceSquared = 0;
        for (let i = 0; i < geometry.count; i += 1) {
            const vertex = geometry.vertices[i];
            const normal = geometry.normals[i];
            const planeX = vertex.x - geometry.centroid.x;
            const planeY = vertex.y - geometry.centroid.y;
            minExtent = Math.min(minExtent, normal.x * planeX + normal.y * planeY);
            const dx = vertex.x - localCenter.x;
            const dy = vertex.y - localCenter.y;
            maxDistanceSquared = Math.max(maxDistanceSquared, dx * dx + dy * dy);
        }
        out.minExtent = minExtent + geometry.radius;
        out.maxExtent = Math.sqrt(maxDistanceSquared) + geometry.radius;
        return out;
    }

    const firstX = geometry.point1.x - localCenter.x;
    const firstY = geometry.point1.y - localCenter.y;
    const secondX = geometry.point2.x - localCenter.x;
    const secondY = geometry.point2.y - localCenter.y;
    out.minExtent = 0;
    out.maxExtent = Math.sqrt(Math.max(
        firstX * firstX + firstY * firstY,
        secondX * secondX + secondY * secondY,
    ));
    return out;
}

/** Fills out with the point cloud and radius used by shape distance queries. */
export function MakeShapeProxy2D(geometry, out) {
    if (geometry.type === "circle") {
        out.points[0].x = geometry.center.x;
        out.points[0].y = geometry.center.y;
        out.count = 1;
        out.radius = geometry.radius;
        return out;
    }
    if (geometry.type === "capsule") {
        out.points[0].x = geometry.center1.x;
        out.points[0].y = geometry.center1.y;
        out.points[1].x = geometry.center2.x;
        out.points[1].y = geometry.center2.y;
        out.count = 2;
        out.radius = geometry.radius;
        return out;
    }
    if (geometry.type === "polygon") {
        for (let i = 0; i < geometry.count; i += 1) {
            out.points[i].x = geometry.vertices[i].x;
            out.points[i].y = geometry.vertices[i].y;
        }
        out.count = geometry.count;
        out.radius = geometry.radius;
        return out;
    }

    out.points[0].x = geometry.point1.x;
    out.points[0].y = geometry.point1.y;
    out.points[1].x = geometry.point2.x;
    out.points[1].y = geometry.point2.y;
    out.count = 2;
    out.radius = 0;
    return out;
}

function ClearCastOutput(out) {
    out.normal.x = 0;
    out.normal.y = 0;
    out.point.x = 0;
    out.point.y = 0;
    out.fraction = 0;
    out.iterations = 0;
    out.hit = false;
}

function SetInitialOverlap(input, out) {
    out.point.x = input.origin.x;
    out.point.y = input.origin.y;
    out.hit = true;
}

function RayCastCircleValues(centerX, centerY, radius, input, out) {
    ClearCastOutput(out);
    const sx = input.origin.x - centerX;
    const sy = input.origin.y - centerY;
    const translationX = input.translation.x;
    const translationY = input.translation.y;
    const length = Math.sqrt(translationX * translationX + translationY * translationY);
    const radiusSquared = radius * radius;
    if (length === 0) {
        if (sx * sx + sy * sy < radiusSquared) {
            SetInitialOverlap(input, out);
        }
        return out.hit;
    }

    const directionX = translationX / length;
    const directionY = translationY / length;
    const closestDistance = -(sx * directionX + sy * directionY);
    const closestX = sx + closestDistance * directionX;
    const closestY = sy + closestDistance * directionY;
    const closestDistanceSquared = closestX * closestX + closestY * closestY;
    if (closestDistanceSquared > radiusSquared) {
        return false;
    }

    const halfChord = Math.sqrt(radiusSquared - closestDistanceSquared);
    const hitDistance = closestDistance - halfChord;
    if (hitDistance < 0 || input.maxFraction * length < hitDistance) {
        if (sx * sx + sy * sy < radiusSquared) {
            SetInitialOverlap(input, out);
        }
        return out.hit;
    }

    const hitX = sx + hitDistance * directionX;
    const hitY = sy + hitDistance * directionY;
    const hitLength = Math.sqrt(hitX * hitX + hitY * hitY);
    out.fraction = hitDistance / length;
    out.normal.x = hitX / hitLength;
    out.normal.y = hitY / hitLength;
    out.point.x = centerX + radius * out.normal.x;
    out.point.y = centerY + radius * out.normal.y;
    out.hit = true;
    return true;
}

function RayCastCircle(geometry, input, out) {
    RayCastCircleValues(geometry.center.x, geometry.center.y, geometry.radius, input, out);
    return out;
}

function PointInCapsule(center1X, center1Y, center2X, center2Y, radius, pointX, pointY, strict) {
    const segmentX = center2X - center1X;
    const segmentY = center2Y - center1Y;
    const lengthSquared = segmentX * segmentX + segmentY * segmentY;
    let fraction = 0;
    if (lengthSquared > 0) {
        fraction = ((pointX - center1X) * segmentX + (pointY - center1Y) * segmentY) /
            lengthSquared;
        fraction = Math.max(0, Math.min(1, fraction));
    }
    const closestX = center1X + fraction * segmentX;
    const closestY = center1Y + fraction * segmentY;
    const dx = pointX - closestX;
    const dy = pointY - closestY;
    const distanceSquared = dx * dx + dy * dy;
    const radiusSquared = radius * radius;
    return strict ? distanceSquared < radiusSquared : distanceSquared <= radiusSquared;
}

function ClipCapsuleRectangleAxis(
    origin,
    translation,
    minimum,
    maximum,
    axisX,
    axisY,
    best,
    isFirstAxis,
) {
    if (translation === 0) {
        if (origin < minimum || origin > maximum) {
            best.rectanglePossible = false;
        }
        return;
    }

    let entry;
    let exit;
    let normalX;
    let normalY;
    if (translation > 0) {
        entry = (minimum - origin) / translation;
        exit = (maximum - origin) / translation;
        normalX = -axisX;
        normalY = -axisY;
    } else {
        entry = (maximum - origin) / translation;
        exit = (minimum - origin) / translation;
        normalX = axisX;
        normalY = axisY;
    }

    if (isFirstAxis || entry > best.rectangleEntry) {
        best.rectangleEntry = entry;
        best.rectangleEntryNormalX = normalX;
        best.rectangleEntryNormalY = normalY;
    }
    best.rectangleExit = Math.min(best.rectangleExit, exit);
}

function ConsiderCapsuleRectangleHit(input, best) {
    if (best.rectanglePossible &&
        best.rectangleEntry <= best.rectangleExit &&
        best.rectangleEntry >= 0 &&
        best.rectangleEntry <= input.maxFraction) {
        best.fraction = best.rectangleEntry;
        best.normalX = best.rectangleEntryNormalX;
        best.normalY = best.rectangleEntryNormalY;
        best.pointX = input.origin.x + best.rectangleEntry * input.translation.x;
        best.pointY = input.origin.y + best.rectangleEntry * input.translation.y;
    }
}

function ConsiderCapsuleEndCap(
    centerX,
    centerY,
    radius,
    input,
    out,
    directionX,
    directionY,
    isFirstEnd,
    best,
) {
    if (!RayCastCircleValues(centerX, centerY, radius, input, out)) {
        return;
    }

    const normalAlongAxis = out.normal.x * directionX + out.normal.y * directionY;
    const facesEnd = isFirstEnd ? normalAlongAxis <= 0 : normalAlongAxis >= 0;
    if (facesEnd && out.fraction < best.fraction) {
        best.fraction = out.fraction;
        best.normalX = out.normal.x;
        best.normalY = out.normal.y;
        best.pointX = out.point.x;
        best.pointY = out.point.y;
    }
}

function RayCastCapsule(geometry, input, out) {
    ClearCastOutput(out);
    const firstX = geometry.center1.x;
    const firstY = geometry.center1.y;
    const secondX = geometry.center2.x;
    const secondY = geometry.center2.y;
    const axisX = secondX - firstX;
    const axisY = secondY - firstY;
    const length = Math.sqrt(axisX * axisX + axisY * axisY);
    if (length < 1.1920928955078125e-7) {
        RayCastCircleValues(firstX, firstY, geometry.radius, input, out);
        return out;
    }

    if (PointInCapsule(
        firstX, firstY, secondX, secondY, geometry.radius,
        input.origin.x, input.origin.y, true,
    )) {
        SetInitialOverlap(input, out);
        return out;
    }

    const directionX = axisX / length;
    const directionY = axisY / length;
    const perpendicularX = directionY;
    const perpendicularY = -directionX;
    const fromFirstX = input.origin.x - firstX;
    const fromFirstY = input.origin.y - firstY;
    const axialOrigin = fromFirstX * directionX + fromFirstY * directionY;
    const perpendicularOrigin = fromFirstX * perpendicularX + fromFirstY * perpendicularY;
    const axialTranslation = input.translation.x * directionX + input.translation.y * directionY;
    const perpendicularTranslation =
        input.translation.x * perpendicularX + input.translation.y * perpendicularY;

    const best = {
        rectangleEntry: Number.NEGATIVE_INFINITY,
        rectangleExit: Number.POSITIVE_INFINITY,
        rectangleEntryNormalX: 0,
        rectangleEntryNormalY: 0,
        rectanglePossible: true,
        fraction: Number.POSITIVE_INFINITY,
        normalX: 0,
        normalY: 0,
        pointX: 0,
        pointY: 0,
    };
    ClipCapsuleRectangleAxis(
        axialOrigin, axialTranslation, 0, length, directionX, directionY, best, true,
    );
    ClipCapsuleRectangleAxis(
        perpendicularOrigin,
        perpendicularTranslation,
        -geometry.radius,
        geometry.radius,
        perpendicularX,
        perpendicularY,
        best,
        false,
    );
    ConsiderCapsuleRectangleHit(input, best);
    ConsiderCapsuleEndCap(
        firstX, firstY, geometry.radius, input, out, directionX, directionY, true, best,
    );
    ConsiderCapsuleEndCap(
        secondX, secondY, geometry.radius, input, out, directionX, directionY, false, best,
    );

    if (best.fraction !== Number.POSITIVE_INFINITY) {
        out.normal.x = best.normalX;
        out.normal.y = best.normalY;
        out.point.x = best.pointX;
        out.point.y = best.pointY;
        out.fraction = best.fraction;
        out.hit = true;
    } else {
        ClearCastOutput(out);
    }
    return out;
}

function RayCastSegment(geometry, input, out) {
    ClearCastOutput(out);
    const edgeX = geometry.point2.x - geometry.point1.x;
    const edgeY = geometry.point2.y - geometry.point1.y;
    const edgeLength = Math.sqrt(edgeX * edgeX + edgeY * edgeY);
    if (edgeLength === 0) {
        return out;
    }

    const directionX = edgeX / edgeLength;
    const directionY = edgeY / edgeLength;
    let normalX = directionY;
    let normalY = -directionX;
    const denominator = normalX * input.translation.x + normalY * input.translation.y;
    if (denominator === 0) {
        return out;
    }

    const numerator = normalX * (geometry.point1.x - input.origin.x) +
        normalY * (geometry.point1.y - input.origin.y);
    const fraction = numerator / denominator;
    if (fraction < 0 || fraction > input.maxFraction) {
        return out;
    }

    const hitX = input.origin.x + fraction * input.translation.x;
    const hitY = input.origin.y + fraction * input.translation.y;
    const edgeFraction = (hitX - geometry.point1.x) * directionX +
        (hitY - geometry.point1.y) * directionY;
    if (edgeFraction < 0 || edgeFraction > edgeLength) {
        return out;
    }
    if (denominator > 0) {
        normalX = -normalX;
        normalY = -normalY;
    }
    out.normal.x = normalX;
    out.normal.y = normalY;
    out.point.x = hitX;
    out.point.y = hitY;
    out.fraction = fraction;
    out.hit = true;
    return out;
}

function RayCastPolygonCore(geometry, input, out) {
    ClearCastOutput(out);
    let lower = 0;
    let upper = input.maxFraction;
    let hitEdge = -1;
    for (let i = 0; i < geometry.count; i += 1) {
        const vertex = geometry.vertices[i];
        const normal = geometry.normals[i];
        const numerator = normal.x * (vertex.x - input.origin.x) +
            normal.y * (vertex.y - input.origin.y);
        const denominator = normal.x * input.translation.x + normal.y * input.translation.y;
        if (denominator === 0) {
            if (numerator < 0) {
                return out;
            }
        } else if (denominator < 0 && numerator < lower * denominator) {
            lower = numerator / denominator;
            hitEdge = i;
        } else if (denominator > 0 && numerator < upper * denominator) {
            upper = numerator / denominator;
        }
        if (upper < lower) {
            return out;
        }
    }

    if (hitEdge >= 0) {
        out.fraction = lower;
        out.normal.x = geometry.normals[hitEdge].x;
        out.normal.y = geometry.normals[hitEdge].y;
        out.point.x = input.origin.x + lower * input.translation.x;
        out.point.y = input.origin.y + lower * input.translation.y;
        out.hit = true;
    } else {
        SetInitialOverlap(input, out);
    }
    return out;
}

function FindBestRoundedPolygonEdgeHit(geometry, input, best) {
    for (let i = 0; i < geometry.count; i += 1) {
        const first = geometry.vertices[i];
        const second = geometry.vertices[(i + 1) % geometry.count];
        const normal = geometry.normals[i];
        const denominator = normal.x * input.translation.x + normal.y * input.translation.y;
        if (denominator < 0) {
            const offsetX = first.x + geometry.radius * normal.x;
            const offsetY = first.y + geometry.radius * normal.y;
            const fraction = (normal.x * (offsetX - input.origin.x) +
                normal.y * (offsetY - input.origin.y)) / denominator;
            if (fraction >= 0 && fraction <= input.maxFraction && fraction < best.fraction) {
                const pointX = input.origin.x + fraction * input.translation.x;
                const pointY = input.origin.y + fraction * input.translation.y;
                const edgeX = second.x - first.x;
                const edgeY = second.y - first.y;
                const edgeLength = Math.sqrt(edgeX * edgeX + edgeY * edgeY);
                const alongEdge = (pointX - offsetX) * edgeX / edgeLength +
                    (pointY - offsetY) * edgeY / edgeLength;
                if (alongEdge >= 0 && alongEdge <= edgeLength) {
                    best.fraction = fraction;
                    best.normalX = normal.x;
                    best.normalY = normal.y;
                    best.pointX = pointX;
                    best.pointY = pointY;
                }
            }
        }
    }
}

function FindBestRoundedPolygonVertexHit(geometry, input, out, best) {
    for (let i = 0; i < geometry.count; i += 1) {
        const vertex = geometry.vertices[i];
        const previousNormal = geometry.normals[(i + geometry.count - 1) % geometry.count];
        const normal = geometry.normals[i];
        if (!RayCastCircleValues(vertex.x, vertex.y, geometry.radius, input, out)) {
            continue;
        }
        const previousCrossHit = previousNormal.x * out.normal.y - previousNormal.y * out.normal.x;
        const hitCrossNormal = out.normal.x * normal.y - out.normal.y * normal.x;
        if (previousCrossHit >= 0 && hitCrossNormal >= 0 && out.fraction < best.fraction) {
            best.fraction = out.fraction;
            best.normalX = out.normal.x;
            best.normalY = out.normal.y;
            best.pointX = out.point.x;
            best.pointY = out.point.y;
        }
    }
}

function RayCastRoundedPolygon(geometry, input, out) {
    ClearCastOutput(out);
    if (PointInShape2D(geometry, input.origin)) {
        SetInitialOverlap(input, out);
        return out;
    }

    const best = {
        fraction: Number.POSITIVE_INFINITY,
        normalX: 0,
        normalY: 0,
        pointX: 0,
        pointY: 0,
    };
    FindBestRoundedPolygonEdgeHit(geometry, input, best);
    FindBestRoundedPolygonVertexHit(geometry, input, out, best);

    if (best.fraction !== Number.POSITIVE_INFINITY) {
        out.normal.x = best.normalX;
        out.normal.y = best.normalY;
        out.point.x = best.pointX;
        out.point.y = best.pointY;
        out.fraction = best.fraction;
        out.hit = true;
    } else {
        ClearCastOutput(out);
    }
    return out;
}

/** Ray casts against geometry in its local frame. */
export function RayCastShape2D(geometry, input, out) {
    if (geometry.type === "circle") {
        return RayCastCircle(geometry, input, out);
    }
    if (geometry.type === "capsule") {
        return RayCastCapsule(geometry, input, out);
    }
    if (geometry.type === "segment") {
        return RayCastSegment(geometry, input, out);
    }
    if (geometry.radius === 0) {
        return RayCastPolygonCore(geometry, input, out);
    }
    return RayCastRoundedPolygon(geometry, input, out);
}

/** Returns whether a point lies inside or on the boundary of geometry. */
export function PointInShape2D(geometry, point) {
    if (geometry.type === "circle") {
        const dx = point.x - geometry.center.x;
        const dy = point.y - geometry.center.y;
        return dx * dx + dy * dy <= geometry.radius * geometry.radius;
    }
    if (geometry.type === "capsule") {
        return PointInCapsule(
            geometry.center1.x,
            geometry.center1.y,
            geometry.center2.x,
            geometry.center2.y,
            geometry.radius,
            point.x,
            point.y,
            false,
        );
    }
    if (geometry.type !== "polygon") {
        return false;
    }

    let insideCore = true;
    for (let i = 0; i < geometry.count; i += 1) {
        const vertex = geometry.vertices[i];
        const normal = geometry.normals[i];
        if (normal.x * (point.x - vertex.x) + normal.y * (point.y - vertex.y) > 0) {
            insideCore = false;
            break;
        }
    }
    if (insideCore) {
        return true;
    }

    const radiusSquared = geometry.radius * geometry.radius;
    for (let i = 0; i < geometry.count; i += 1) {
        const first = geometry.vertices[i];
        const second = geometry.vertices[(i + 1) % geometry.count];
        const edgeX = second.x - first.x;
        const edgeY = second.y - first.y;
        const edgeLengthSquared = edgeX * edgeX + edgeY * edgeY;
        let fraction = ((point.x - first.x) * edgeX + (point.y - first.y) * edgeY) /
            edgeLengthSquared;
        fraction = Math.max(0, Math.min(1, fraction));
        const dx = point.x - (first.x + fraction * edgeX);
        const dy = point.y - (first.y + fraction * edgeY);
        if (dx * dx + dy * dy <= radiusSquared) {
            return true;
        }
    }
    return false;
}
