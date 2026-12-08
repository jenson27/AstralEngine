import {
    FindPolyhedronContact,
    FindSphereTriangleContact,
} from "./physics-poly-collision-3d.js";
import { CreatePhysicsShapeProxy } from "../shapes/physics-shape-proxy-3d.js";
import { FindStaticMeshContact } from "./physics-static-mesh-collision-3d.js";
import { Quaternion } from "../../../math/quaternion.js";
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

function CreatePoint(point, penetration) {
    return { point, penetration };
}

function FindSphereSphereContact(left, right) {
    const delta = Vector3.Subtract(right.center, left.center);
    const distance = Vector3.Length(delta);
    const radiusSum = left.collider.radius + right.collider.radius;
    if (distance >= radiusSum) {
        return null;
    }

    const normal = Vector3.Normalize(delta, [1, 0, 0]);
    const penetration = radiusSum - distance;
    const point = Vector3.Add(
        left.center,
        Vector3.Scale(normal, left.collider.radius - penetration * 0.5),
    );
    return { normal, points: [CreatePoint(point, penetration)] };
}

function FindSphereBoxContact(sphere, box) {
    const localCenter = Quaternion.Rotate(
        [
            -box.orientation[0],
            -box.orientation[1],
            -box.orientation[2],
            box.orientation[3],
        ],
        Vector3.Subtract(sphere.center, box.center),
    );
    const closest = localCenter.map((value, axis) =>
        Math.max(
            -box.halfExtents[axis],
            Math.min(value, box.halfExtents[axis]),
        ),
    );
    const sphereToBoxLocal = Vector3.Subtract(closest, localCenter);
    const distance = Vector3.Length(sphereToBoxLocal);
    let normalLocal;
    let penetration;

    if (distance > AXIS_EPSILON) {
        if (distance >= sphere.collider.radius) {
            return null;
        }
        normalLocal = Vector3.Scale(sphereToBoxLocal, 1 / distance);
        penetration = sphere.collider.radius - distance;
    } else {
        let nearestAxis = 0;
        let nearestDistance = Infinity;
        let outwardSign = 1;
        for (let axis = 0; axis < 3; axis += 1) {
            const positiveDistance = box.halfExtents[axis] - localCenter[axis];
            const negativeDistance = box.halfExtents[axis] + localCenter[axis];
            const axisDistance = Math.min(positiveDistance, negativeDistance);
            if (axisDistance < nearestDistance) {
                nearestDistance = axisDistance;
                nearestAxis = axis;
                outwardSign = positiveDistance <= negativeDistance ? 1 : -1;
            }
        }
        normalLocal = [0, 0, 0];
        normalLocal[nearestAxis] = -outwardSign;
        closest[nearestAxis] = outwardSign * box.halfExtents[nearestAxis];
        penetration = sphere.collider.radius + nearestDistance;
    }

    const normal = Vector3.Normalize(Quaternion.Rotate(box.orientation, normalLocal));
    const boxPoint = Vector3.Add(
        box.center,
        Quaternion.Rotate(box.orientation, closest),
    );
    const spherePoint = Vector3.Add(
        sphere.center,
        Vector3.Scale(normal, sphere.collider.radius),
    );
    return {
        normal,
        points: [
            CreatePoint(Vector3.Scale(Vector3.Add(boxPoint, spherePoint), 0.5), penetration),
        ],
    };
}

function GetProjectionRadius(box, axis) {
    return box.halfExtents.reduce(
        (radius, halfExtent, index) =>
            radius + halfExtent * Math.abs(Vector3.Dot(box.axes[index], axis)),
        0,
    );
}

function EvaluateBoxAxis(left, right, candidate, feature) {
    const axisLength = Vector3.Length(candidate);
    if (axisLength < AXIS_EPSILON) {
        return { separated: false, overlap: Infinity };
    }

    const axis = Vector3.Scale(candidate, 1 / axisLength);
    const centerDelta = Vector3.Subtract(right.center, left.center);
    const signedDistance = Vector3.Dot(centerDelta, axis);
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
        normal: signedDistance < 0 ? Vector3.Scale(axis, -1) : axis,
        feature,
    };
}

function ClipPolygon(polygon, planeNormal, planeOffset) {
    if (polygon.length === 0) {
        return polygon;
    }

    const clipped = [];
    let previous = polygon[polygon.length - 1];
    let previousDistance = Vector3.Dot(previous, planeNormal) - planeOffset;
    for (const current of polygon) {
        const currentDistance = Vector3.Dot(current, planeNormal) - planeOffset;
        const previousInside = previousDistance <= CLIP_EPSILON;
        const currentInside = currentDistance <= CLIP_EPSILON;

        if (previousInside !== currentInside) {
            const amount =
                previousDistance / (previousDistance - currentDistance);
            clipped.push(Vector3.Lerp(previous, current, amount));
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
    const faceCenter = Vector3.Add(
        box.center,
        Vector3.Scale(box.axes[faceAxis], box.halfExtents[faceAxis] * faceSign),
    );
    return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ].map(([firstSign, secondSign]) =>
        Vector3.Add(
            Vector3.Add(
                faceCenter,
                Vector3.Scale(
                    box.axes[sideAxes[0]],
                    box.halfExtents[sideAxes[0]] * firstSign,
                ),
            ),
            Vector3.Scale(
                box.axes[sideAxes[1]],
                box.halfExtents[sideAxes[1]] * secondSign,
            ),
        ),
    );
}

function SortAndDeduplicatePoints(points, normal) {
    const reference = Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    const tangent = Vector3.Normalize(Vector3.Cross(normal, reference));
    const bitangent = Vector3.Cross(normal, tangent);
    points.sort((left, right) => {
        const leftY = Vector3.Dot(left.point, bitangent);
        const rightY = Vector3.Dot(right.point, bitangent);
        if (Math.abs(leftY - rightY) > CONTACT_DEDUPLICATION) {
            return leftY - rightY;
        }
        return Vector3.Dot(left.point, tangent) - Vector3.Dot(right.point, tangent);
    });

    const unique = [];
    for (const candidate of points) {
        if (
            !unique.some(
                (point) =>
                    Vector3.Length(Vector3.Subtract(point.point, candidate.point)) <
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
    const referenceOutward = referenceIsLeft ? normal : Vector3.Scale(normal, -1);
    const referenceAxis = feature.axis;
    const referenceSign =
        Vector3.Dot(reference.axes[referenceAxis], referenceOutward) < 0 ? -1 : 1;
    const referenceFaceCenter = Vector3.Add(
        reference.center,
        Vector3.Scale(
            reference.axes[referenceAxis],
            reference.halfExtents[referenceAxis] * referenceSign,
        ),
    );
    const incidentAxis = [0, 1, 2].reduce((best, axis) =>
        Math.abs(Vector3.Dot(incident.axes[axis], referenceOutward)) >
        Math.abs(Vector3.Dot(incident.axes[best], referenceOutward))
            ? axis
            : best,
    0);
    const incidentSign =
        Vector3.Dot(incident.axes[incidentAxis], referenceOutward) > 0 ? -1 : 1;
    let polygon = GetFaceVertices(incident, incidentAxis, incidentSign);
    const referenceSideAxes = [0, 1, 2].filter(
        (axis) => axis !== referenceAxis,
    );

    for (const sideAxis of referenceSideAxes) {
        const axis = reference.axes[sideAxis];
        const positiveOffset =
            Vector3.Dot(referenceFaceCenter, axis) + reference.halfExtents[sideAxis];
        const negativeOffset =
            Vector3.Dot(referenceFaceCenter, Vector3.Scale(axis, -1)) +
            reference.halfExtents[sideAxis];
        polygon = ClipPolygon(polygon, axis, positiveOffset);
        polygon = ClipPolygon(polygon, Vector3.Scale(axis, -1), negativeOffset);
    }

    const points = [];
    for (const vertex of polygon) {
        const signedDistance = Vector3.Dot(
            Vector3.Subtract(vertex, referenceFaceCenter),
            referenceOutward,
        );
        if (signedDistance <= CLIP_EPSILON) {
            points.push(
                CreatePoint(
                    Vector3.Subtract(vertex, Vector3.Scale(referenceOutward, signedDistance * 0.5)),
                    Math.max(-signedDistance, 0),
                ),
            );
        }
    }
    return SortAndDeduplicatePoints(points, normal);
}

function GetSupportEdge(box, edgeAxis, direction) {
    const edgeAxes = [0, 1, 2].filter((axis) => axis !== edgeAxis);
    let center = [...box.center];
    for (const axis of edgeAxes) {
        const sign = Vector3.Dot(box.axes[axis], direction) >= 0 ? 1 : -1;
        center = Vector3.Add(
            center,
            Vector3.Scale(box.axes[axis], box.halfExtents[axis] * sign),
        );
    }
    const extent = Vector3.Scale(
        box.axes[edgeAxis],
        box.halfExtents[edgeAxis],
    );
    return [Vector3.Subtract(center, extent), Vector3.Add(center, extent)];
}

function ClosestSegmentPoints(first, second) {
    const firstDirection = Vector3.Subtract(first[1], first[0]);
    const secondDirection = Vector3.Subtract(second[1], second[0]);
    const betweenStarts = Vector3.Subtract(first[0], second[0]);
    const firstLength = Vector3.Dot(firstDirection, firstDirection);
    const secondLength = Vector3.Dot(secondDirection, secondDirection);
    const crossLength = Vector3.Dot(firstDirection, secondDirection);
    const firstProjection = Vector3.Dot(firstDirection, betweenStarts);
    const secondProjection = Vector3.Dot(secondDirection, betweenStarts);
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
        Vector3.Add(first[0], Vector3.Scale(firstDirection, firstAmount)),
        Vector3.Add(second[0], Vector3.Scale(secondDirection, secondAmount)),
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
                vector: Vector3.Cross(left.axes[leftAxis], right.axes[rightAxis]),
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
            Vector3.Scale(minimum.normal, -1),
        );
        const [leftPoint, rightPoint] = ClosestSegmentPoints(
            leftEdge,
            rightEdge,
        );
        points = [
            CreatePoint(Vector3.Scale(Vector3.Add(leftPoint, rightPoint), 0.5), minimum.overlap),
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
                    Vector3.Scale(Vector3.Add(left.center, right.center), 0.5),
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
        ? { ...contact, normal: Vector3.Scale(contact.normal, -1) }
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
        normal: Vector3.Scale(bestContact.normal, -1),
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
