import {
    FindPolyhedronContact,
    FindSphereTriangleContact,
} from "./physics-poly-collision-3d.js";
import { CreatePhysicsShapeProxy } from "../shapes/physics-shape-proxy-3d.js";
import { FindStaticMeshContact } from "./physics-static-mesh-collision-3d.js";
import { Vector3 } from "../../../math/vector3.js";

import { ProfileScope } from "../../../diagnostics/profiling/profiler.js";
import {
    CreateSweepAndPruneBroadphase,
} from "./physics-broadphase-3d.js";

export { CreatePhysicsShapeProxy };
export { FindEarliestStaticSphereImpact } from "./physics-collision-ccd-3d.js";

const AXIS_EPSILON = 1e-8;
const CLIP_EPSILON = 1e-7;
const CONTACT_DEDUPLICATION = 1e-6;
const UNHANDLED_SHAPE_PAIR = Symbol("unhandled-shape-pair");
const X_AXIS = Object.freeze(new Vector3(1, 0, 0));
const Y_AXIS = Object.freeze(new Vector3(0, 1, 0));

function CreatePoint(point, penetration) {
    return { point, penetration };
}

// Clamps each component to the range from -halfExtents to halfExtents.
function ClampToHalfExtents(vector, halfExtents) {
    return new Vector3(
        Math.max(-halfExtents.x, Math.min(vector.x, halfExtents.x)),
        Math.max(-halfExtents.y, Math.min(vector.y, halfExtents.y)),
        Math.max(-halfExtents.z, Math.min(vector.z, halfExtents.z)),
    );
}

function FindSphereSphereContact(left, right) {
    const delta = right.center.Subtract(left.center);
    const distance = delta.Length();
    const radiusSum = left.collider.radius + right.collider.radius;
    if (distance >= radiusSum) {
        return null;
    }

    const normal = delta.Normalize(X_AXIS);
    const penetration = radiusSum - distance;
    const point = left.center.Add(
        normal.Scale(left.collider.radius - penetration * 0.5),
    );
    return { normal, points: [CreatePoint(point, penetration)] };
}

function FindSphereBoxContact(sphere, box) {
    // Conjugate() gives the same unnormalized inverse as the old index code.
    const localCenter = box.orientation.Conjugate().Rotate(
        sphere.center.Subtract(box.center),
    );
    const closest = ClampToHalfExtents(localCenter, box.halfExtents);
    const sphereToBoxLocal = closest.Subtract(localCenter);
    const distance = sphereToBoxLocal.Length();
    let normalLocal;
    let penetration;

    if (distance > AXIS_EPSILON) {
        if (distance >= sphere.collider.radius) {
            return null;
        }
        normalLocal = sphereToBoxLocal.Scale(1 / distance);
        penetration = sphere.collider.radius - distance;
    } else {
        let nearestAxis = 0;
        let nearestDistance = Infinity;
        let outwardSign = 1;
        for (let axis = 0; axis < 3; axis += 1) {
            const positiveDistance =
                box.halfExtents.GetAxis(axis) - localCenter.GetAxis(axis);
            const negativeDistance =
                box.halfExtents.GetAxis(axis) + localCenter.GetAxis(axis);
            const axisDistance = Math.min(positiveDistance, negativeDistance);
            if (axisDistance < nearestDistance) {
                nearestDistance = axisDistance;
                nearestAxis = axis;
                outwardSign = positiveDistance <= negativeDistance ? 1 : -1;
            }
        }
        normalLocal = new Vector3();
        normalLocal.SetAxis(nearestAxis, -outwardSign);
        closest.SetAxis(
            nearestAxis,
            outwardSign * box.halfExtents.GetAxis(nearestAxis),
        );
        penetration = sphere.collider.radius + nearestDistance;
    }

    const normal = box.orientation.Rotate(normalLocal).Normalize();
    const boxPoint = box.center.Add(box.orientation.Rotate(closest));
    const spherePoint = sphere.center.Add(
        normal.Scale(sphere.collider.radius),
    );
    return {
        normal,
        points: [
            CreatePoint(boxPoint.Add(spherePoint).Scale(0.5), penetration),
        ],
    };
}

function GetProjectionRadius(box, axis) {
    return box.axes.reduce(
        (radius, boxAxis, index) =>
            radius +
            box.halfExtents.GetAxis(index) * Math.abs(boxAxis.Dot(axis)),
        0,
    );
}

function EvaluateBoxAxis(left, right, candidate, feature) {
    const axisLength = candidate.Length();
    if (axisLength < AXIS_EPSILON) {
        return { separated: false, overlap: Infinity };
    }

    const axis = candidate.Scale(1 / axisLength);
    const centerDelta = right.center.Subtract(left.center);
    const signedDistance = centerDelta.Dot(axis);
    const overlap =
        GetProjectionRadius(left, axis) +
        GetProjectionRadius(right, axis) -
        Math.abs(signedDistance);
    if (overlap <= 0) {
        return { separated: true };
    }

    return {
        separated: false,
        overlap,
        normal: signedDistance < 0 ? axis.Scale(-1) : axis,
        feature,
    };
}

function ClipPolygon(polygon, planeNormal, planeOffset) {
    if (polygon.length === 0) {
        return polygon;
    }

    const clipped = [];
    let previous = polygon[polygon.length - 1];
    let previousDistance = previous.Dot(planeNormal) - planeOffset;
    for (const current of polygon) {
        const currentDistance = current.Dot(planeNormal) - planeOffset;
        const previousInside = previousDistance <= CLIP_EPSILON;
        const currentInside = currentDistance <= CLIP_EPSILON;

        if (previousInside !== currentInside) {
            const amount =
                previousDistance / (previousDistance - currentDistance);
            clipped.push(previous.Lerp(current, amount));
        }
        if (currentInside) {
            clipped.push(current);
        }
        previous = current;
        previousDistance = currentDistance;
    }
    return clipped;
}

function GetFaceVertices(box, faceAxis, faceSign) {
    const sideAxes = [0, 1, 2].filter((axis) => axis !== faceAxis);
    const faceCenter = box.center.Add(
        box.axes[faceAxis].Scale(box.halfExtents.GetAxis(faceAxis) * faceSign),
    );
    return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ].map(([firstSign, secondSign]) =>
        faceCenter.Add(
            box.axes[sideAxes[0]].Scale(
                box.halfExtents.GetAxis(sideAxes[0]) * firstSign,
            ),
        ).Add(
            box.axes[sideAxes[1]].Scale(
                box.halfExtents.GetAxis(sideAxes[1]) * secondSign,
            ),
        ),
    );
}

function SortAndDeduplicatePoints(points, normal) {
    const reference = Math.abs(normal.x) < 0.8 ? X_AXIS : Y_AXIS;
    const tangent = normal.Cross(reference).Normalize();
    const bitangent = normal.Cross(tangent);
    points.sort((left, right) => {
        const leftY = left.point.Dot(bitangent);
        const rightY = right.point.Dot(bitangent);
        if (Math.abs(leftY - rightY) > CONTACT_DEDUPLICATION) {
            return leftY - rightY;
        }
        return left.point.Dot(tangent) - right.point.Dot(tangent);
    });

    const unique = [];
    for (const candidate of points) {
        if (
            !unique.some(
                (point) =>
                    point.point.Subtract(candidate.point).Length() <
                    CONTACT_DEDUPLICATION,
            )
        ) {
            unique.push(candidate);
        }
    }
    return unique.slice(0, 4);
}

function CreateFaceManifold(left, right, normal, feature) {
    const referenceIsLeft = feature.type === "face-left";
    const reference = referenceIsLeft ? left : right;
    const incident = referenceIsLeft ? right : left;
    const referenceOutward = referenceIsLeft ? normal : normal.Scale(-1);
    const referenceAxis = feature.axis;
    const referenceSign =
        reference.axes[referenceAxis].Dot(referenceOutward) < 0 ? -1 : 1;
    const referenceFaceCenter = reference.center.Add(
        reference.axes[referenceAxis].Scale(
            reference.halfExtents.GetAxis(referenceAxis) * referenceSign,
        ),
    );
    const incidentAxis = [0, 1, 2].reduce((best, axis) =>
        Math.abs(incident.axes[axis].Dot(referenceOutward)) >
        Math.abs(incident.axes[best].Dot(referenceOutward))
            ? axis
            : best,
    0);
    const incidentSign =
        incident.axes[incidentAxis].Dot(referenceOutward) > 0 ? -1 : 1;
    let polygon = GetFaceVertices(incident, incidentAxis, incidentSign);
    const referenceSideAxes = [0, 1, 2].filter(
        (axis) => axis !== referenceAxis,
    );

    for (const sideAxis of referenceSideAxes) {
        const axis = reference.axes[sideAxis];
        const positiveOffset =
            referenceFaceCenter.Dot(axis) + reference.halfExtents.GetAxis(sideAxis);
        const negativeOffset =
            referenceFaceCenter.Dot(axis.Scale(-1)) +
            reference.halfExtents.GetAxis(sideAxis);
        polygon = ClipPolygon(polygon, axis, positiveOffset);
        polygon = ClipPolygon(polygon, axis.Scale(-1), negativeOffset);
    }

    const points = [];
    for (const vertex of polygon) {
        const signedDistance = vertex.Subtract(referenceFaceCenter).Dot(
            referenceOutward,
        );
        if (signedDistance <= CLIP_EPSILON) {
            points.push(
                CreatePoint(
                    vertex.Subtract(referenceOutward.Scale(signedDistance * 0.5)),
                    Math.max(-signedDistance, 0),
                ),
            );
        }
    }
    return SortAndDeduplicatePoints(points, normal);
}

function GetSupportEdge(box, edgeAxis, direction) {
    const edgeAxes = [0, 1, 2].filter((axis) => axis !== edgeAxis);
    let center = box.center.Clone();
    for (const axis of edgeAxes) {
        const sign = box.axes[axis].Dot(direction) >= 0 ? 1 : -1;
        center = center.Add(
            box.axes[axis].Scale(box.halfExtents.GetAxis(axis) * sign),
        );
    }
    const extent = box.axes[edgeAxis].Scale(
        box.halfExtents.GetAxis(edgeAxis),
    );
    return [center.Subtract(extent), center.Add(extent)];
}

function ClosestSegmentPoints(first, second) {
    const firstDirection = first[1].Subtract(first[0]);
    const secondDirection = second[1].Subtract(second[0]);
    const betweenStarts = first[0].Subtract(second[0]);
    const firstLength = firstDirection.Dot(firstDirection);
    const secondLength = secondDirection.Dot(secondDirection);
    const crossLength = firstDirection.Dot(secondDirection);
    const firstProjection = firstDirection.Dot(betweenStarts);
    const secondProjection = secondDirection.Dot(betweenStarts);
    const denominator = firstLength * secondLength - crossLength * crossLength;
    let firstAmount =
        denominator > AXIS_EPSILON
            ? Math.max(
                  0,
                  Math.min(
                      1,
                      (crossLength * secondProjection -
                          firstProjection * secondLength) /
                          denominator,
                  ),
              )
            : 0;
    let secondAmount =
        secondLength > AXIS_EPSILON
            ? (crossLength * firstAmount + secondProjection) / secondLength
            : 0;
    secondAmount = Math.max(0, Math.min(1, secondAmount));
    firstAmount =
        firstLength > AXIS_EPSILON
            ? Math.max(
                  0,
                  Math.min(
                      1,
                      (crossLength * secondAmount - firstProjection) /
                          firstLength,
                  ),
              )
            : 0;
    return [
        first[0].Add(firstDirection.Scale(firstAmount)),
        second[0].Add(secondDirection.Scale(secondAmount)),
    ];
}

function FindBoxBoxContact(left, right) {
    const candidates = [];
    for (let axis = 0; axis < 3; axis += 1) {
        candidates.push({
            vector: left.axes[axis],
            feature: { type: "face-left", axis },
        });
    }
    for (let axis = 0; axis < 3; axis += 1) {
        candidates.push({
            vector: right.axes[axis],
            feature: { type: "face-right", axis },
        });
    }
    for (let leftAxis = 0; leftAxis < 3; leftAxis += 1) {
        for (let rightAxis = 0; rightAxis < 3; rightAxis += 1) {
            candidates.push({
                vector: left.axes[leftAxis].Cross(right.axes[rightAxis]),
                feature: { type: "edge", leftAxis, rightAxis },
            });
        }
    }

    let minimum = null;
    for (const candidate of candidates) {
        const evaluated = EvaluateBoxAxis(
            left,
            right,
            candidate.vector,
            candidate.feature,
        );
        if (evaluated.separated) {
            return null;
        }
        if (!minimum || evaluated.overlap < minimum.overlap) {
            minimum = evaluated;
        }
    }

    let points;
    if (minimum.feature.type === "edge") {
        const leftEdge = GetSupportEdge(
            left,
            minimum.feature.leftAxis,
            minimum.normal,
        );
        const rightEdge = GetSupportEdge(
            right,
            minimum.feature.rightAxis,
            minimum.normal.Scale(-1),
        );
        const [leftPoint, rightPoint] = ClosestSegmentPoints(
            leftEdge,
            rightEdge,
        );
        points = [
            CreatePoint(leftPoint.Add(rightPoint).Scale(0.5), minimum.overlap),
        ];
    } else {
        points = CreateFaceManifold(
            left,
            right,
            minimum.normal,
            minimum.feature,
        );
        if (points.length === 0) {
            points = [
                CreatePoint(
                    left.center.Add(right.center).Scale(0.5),
                    minimum.overlap,
                ),
            ];
        }
    }

    return { normal: minimum.normal, points };
}

function FindShapeContact(left, right, metrics = null) {
    const specializedContact = FindSpecializedShapeContact(left, right, metrics);
    if (specializedContact !== UNHANDLED_SHAPE_PAIR) {
        return specializedContact;
    }

    if (
        left.polyVertices &&
        right.polyVertices &&
        (left.collider.shape === "convex" ||
            right.collider.shape === "convex")
    ) {
        return FindPolyhedronContact(
            left.polyVertices,
            left.polyFaces,
            right.polyVertices,
            right.polyFaces,
        );
    }
    if (
        left.collider.shape === "sphere" &&
        right.collider.shape === "sphere"
    ) {
        return FindSphereSphereContact(left, right);
    }
    if (left.collider.shape === "box" && right.collider.shape === "box") {
        return FindBoxBoxContact(left, right);
    }
    if (left.collider.shape === "sphere") {
        return FindSphereBoxContact(left, right);
    }

    const contact = FindSphereBoxContact(right, left);
    return contact
        ? { ...contact, normal: contact.normal.Scale(-1) }
        : null;
}

function FindSpecializedShapeContact(left, right, metrics) {
    if (left.collider.shape === "staticMesh") {
        return FindStaticMeshContact(left, right, true, metrics);
    }
    if (right.collider.shape === "staticMesh") {
        return FindStaticMeshContact(right, left, false, metrics);
    }
    if (
        left.collider.shape === "convex" &&
        right.collider.shape === "sphere"
    ) {
        return FindSphereConvexContact(right, left, false);
    }
    if (
        left.collider.shape === "sphere" &&
        right.collider.shape === "convex"
    ) {
        return FindSphereConvexContact(left, right, true);
    }

    return UNHANDLED_SHAPE_PAIR;
}

function FindSphereConvexContact(sphere, convex, sphereIsLeft) {
    let bestContact = null;
    for (const face of convex.polyFaces) {
        const triangle = face.map((vertexIndex) =>
            convex.polyVertices[vertexIndex],
        );
        const contact = FindSphereTriangleContact(
            sphere.center,
            sphere.collider.radius,
            triangle,
        );
        if (
            contact &&
            (!bestContact ||
                contact.points[0].penetration >
                    bestContact.points[0].penetration)
        ) {
            bestContact = contact;
        }
    }
    if (!bestContact || sphereIsLeft) {
        return bestContact;
    }
    return {
        ...bestContact,
        normal: bestContact.normal.Scale(-1),
    };
}

const DEFAULT_BROADPHASE = CreateSweepAndPruneBroadphase();

function FindNarrowPhaseContacts(pairs, metrics, contacts) {
    contacts.length = 0;
    for (let pairIndex = 0; pairIndex < pairs.length; pairIndex += 1) {
        const pair = pairs[pairIndex];
        const [left, right] = pair;
        if (metrics) {
            metrics["physics.narrowphase.tests"] += 1;
        }
        const contact = FindShapeContact(left, right, metrics);
        if (!contact) {
            pair[0] = null;
            pair[1] = null;
            continue;
        }
        if (metrics) {
            metrics["physics.contacts.manifolds"] += 1;
            metrics["physics.contacts.points"] += contact.points.length;
        }

        const manifoldKey = JSON.stringify([
            left.body.entityId,
            right.body.entityId,
            left.colliderIndex,
            right.colliderIndex,
        ]);
        for (const point of contact.points) {
            contacts.push({
                key: manifoldKey,
                left: left.body,
                right: right.body,
                colliderA: left.colliderIndex,
                colliderB: right.colliderIndex,
                normal: contact.normal,
                point: point.point,
                penetration: point.penetration,
                friction: Math.sqrt(left.friction * right.friction),
                restitution: Math.max(left.restitution, right.restitution),
                isTrigger: left.isTrigger || right.isTrigger,
            });
        }
        pair[0] = null;
        pair[1] = null;
    }
    pairs.length = 0;
    const pointCounts = new Map();
    for (const contact of contacts) {
        pointCounts.set(
            contact.key,
            (pointCounts.get(contact.key) ?? 0) + 1,
        );
    }
    for (const contact of contacts) {
        contact.manifoldPointCount = pointCounts.get(contact.key);
    }
    return contacts;
}

function FindContacts(
    bodies,
    {
        profiler = null,
        metrics = null,
        broadphase = DEFAULT_BROADPHASE,
        collidersValidated = false,
        scratch = null,
    } = {},
) {
    const proxies = scratch?.proxies ?? [];
    proxies.length = 0;
    for (const body of bodies) {
        for (
            let colliderIndex = 0;
            colliderIndex < body.colliders.length;
            colliderIndex += 1
        ) {
            const collider = body.colliders[colliderIndex];
            proxies.push(
                CreatePhysicsShapeProxy(
                    body,
                    collider,
                    colliderIndex,
                    !collidersValidated,
                ),
            );
        }
    }
    const pairs = ProfileScope(
        profiler,
        "physics.broadphase",
        () => broadphase.FindPairs(proxies, metrics, scratch?.pairBuffer),
        "physics",
    );
    return ProfileScope(
        profiler,
        "physics.narrowphase",
        () => FindNarrowPhaseContacts(pairs, metrics, scratch?.contacts ?? []),
        "physics",
    );
}

export { FindContacts };
