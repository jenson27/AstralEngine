import { PhysicsBodyType } from "../components/physics-body-3d.js";
import { ValidateColliderShape3D } from "../components/collider-set-3d.js";
import {
    Add3,
    Cross3,
    Dot3,
    Length3,
    MultiplyQuaternions,
    Normalize3,
    QuaternionFromEuler,
    Rotate3,
    Scale3,
    Subtract3,
} from "./physics-math-3d.js";

const AXIS_EPSILON = 1e-8;
const CLIP_EPSILON = 1e-7;
const CONTACT_DEDUPLICATION = 1e-6;

function CompareEntityIds(left, right) {
    const leftKey = String(left);
    const rightKey = String(right);
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function GetBodyOrigin(body) {
    return Subtract3(
        body.position,
        Rotate3(body.rotation, body.localCenterOfMass),
    );
}

function CreateShapeProxy(body, collider, colliderIndex) {
    ValidateColliderShape3D(collider, colliderIndex);
    const center = Add3(
        GetBodyOrigin(body),
        Rotate3(body.rotation, collider.offset ?? [0, 0, 0]),
    );
    const orientation = MultiplyQuaternions(
        body.rotation,
        QuaternionFromEuler(collider.rotation ?? [0, 0, 0]),
    );
    const proxy = {
        body,
        collider,
        colliderIndex,
        center,
        orientation,
        friction: collider.friction ?? 0.5,
        restitution: collider.restitution ?? 0,
        isTrigger: collider.isTrigger ?? false,
    };

    if (collider.shape === "sphere") {
        const radius = collider.radius;
        proxy.minimum = center.map((value) => value - radius);
        proxy.maximum = center.map((value) => value + radius);
        return proxy;
    }

    proxy.halfExtents = collider.halfExtents;
    proxy.axes = [
        Rotate3(orientation, [1, 0, 0]),
        Rotate3(orientation, [0, 1, 0]),
        Rotate3(orientation, [0, 0, 1]),
    ];
    const worldExtents = [0, 0, 0];
    for (let axis = 0; axis < 3; axis += 1) {
        for (let localAxis = 0; localAxis < 3; localAxis += 1) {
            worldExtents[axis] +=
                Math.abs(proxy.axes[localAxis][axis]) *
                proxy.halfExtents[localAxis];
        }
    }
    proxy.minimum = center.map((value, axis) => value - worldExtents[axis]);
    proxy.maximum = center.map((value, axis) => value + worldExtents[axis]);
    return proxy;
}

function OverlapsOnAllAxes(left, right) {
    for (let axis = 0; axis < 3; axis += 1) {
        if (
            left.maximum[axis] < right.minimum[axis] ||
            right.maximum[axis] < left.minimum[axis]
        ) {
            return false;
        }
    }
    return true;
}

function CreatePoint(point, penetration) {
    return { point, penetration };
}

function FindSphereSphereContact(left, right) {
    const delta = Subtract3(right.center, left.center);
    const distance = Length3(delta);
    const radiusSum = left.collider.radius + right.collider.radius;
    if (distance >= radiusSum) {
        return null;
    }

    const normal = Normalize3(delta, [1, 0, 0]);
    const penetration = radiusSum - distance;
    const point = Add3(
        left.center,
        Scale3(normal, left.collider.radius - penetration * 0.5),
    );
    return { normal, points: [CreatePoint(point, penetration)] };
}

function FindSphereBoxContact(sphere, box) {
    const localCenter = Rotate3(
        [
            -box.orientation[0],
            -box.orientation[1],
            -box.orientation[2],
            box.orientation[3],
        ],
        Subtract3(sphere.center, box.center),
    );
    const closest = localCenter.map((value, axis) =>
        Math.max(
            -box.halfExtents[axis],
            Math.min(value, box.halfExtents[axis]),
        ),
    );
    const sphereToBoxLocal = Subtract3(closest, localCenter);
    const distance = Length3(sphereToBoxLocal);
    let normalLocal;
    let penetration;

    if (distance > AXIS_EPSILON) {
        if (distance >= sphere.collider.radius) {
            return null;
        }
        normalLocal = Scale3(sphereToBoxLocal, 1 / distance);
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

    const normal = Normalize3(Rotate3(box.orientation, normalLocal));
    const boxPoint = Add3(
        box.center,
        Rotate3(box.orientation, closest),
    );
    const spherePoint = Add3(
        sphere.center,
        Scale3(normal, sphere.collider.radius),
    );
    return {
        normal,
        points: [
            CreatePoint(Scale3(Add3(boxPoint, spherePoint), 0.5), penetration),
        ],
    };
}

function GetProjectionRadius(box, axis) {
    return box.halfExtents.reduce(
        (radius, halfExtent, index) =>
            radius + halfExtent * Math.abs(Dot3(box.axes[index], axis)),
        0,
    );
}

function EvaluateBoxAxis(left, right, candidate, feature) {
    const axisLength = Length3(candidate);
    if (axisLength < AXIS_EPSILON) {
        return { separated: false, overlap: Infinity };
    }

    const axis = Scale3(candidate, 1 / axisLength);
    const centerDelta = Subtract3(right.center, left.center);
    const signedDistance = Dot3(centerDelta, axis);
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
        normal: signedDistance < 0 ? Scale3(axis, -1) : axis,
        feature,
    };
}

function ClipPolygon(polygon, planeNormal, planeOffset) {
    if (polygon.length === 0) {
        return polygon;
    }

    const clipped = [];
    let previous = polygon[polygon.length - 1];
    let previousDistance = Dot3(previous, planeNormal) - planeOffset;
    for (const current of polygon) {
        const currentDistance = Dot3(current, planeNormal) - planeOffset;
        const previousInside = previousDistance <= CLIP_EPSILON;
        const currentInside = currentDistance <= CLIP_EPSILON;

        if (previousInside !== currentInside) {
            const amount =
                previousDistance / (previousDistance - currentDistance);
            clipped.push(
                Add3(
                    previous,
                    Scale3(Subtract3(current, previous), amount),
                ),
            );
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
    const faceCenter = Add3(
        box.center,
        Scale3(box.axes[faceAxis], box.halfExtents[faceAxis] * faceSign),
    );
    return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ].map(([firstSign, secondSign]) =>
        Add3(
            Add3(
                faceCenter,
                Scale3(
                    box.axes[sideAxes[0]],
                    box.halfExtents[sideAxes[0]] * firstSign,
                ),
            ),
            Scale3(
                box.axes[sideAxes[1]],
                box.halfExtents[sideAxes[1]] * secondSign,
            ),
        ),
    );
}

function SortAndDeduplicatePoints(points, normal) {
    const reference = Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    const tangent = Normalize3(Cross3(normal, reference));
    const bitangent = Cross3(normal, tangent);
    points.sort((left, right) => {
        const leftY = Dot3(left.point, bitangent);
        const rightY = Dot3(right.point, bitangent);
        if (Math.abs(leftY - rightY) > CONTACT_DEDUPLICATION) {
            return leftY - rightY;
        }
        return Dot3(left.point, tangent) - Dot3(right.point, tangent);
    });

    const unique = [];
    for (const candidate of points) {
        if (
            !unique.some(
                (point) =>
                    Length3(Subtract3(point.point, candidate.point)) <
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
    const referenceOutward = referenceIsLeft ? normal : Scale3(normal, -1);
    const referenceAxis = feature.axis;
    const referenceSign =
        Dot3(reference.axes[referenceAxis], referenceOutward) < 0 ? -1 : 1;
    const referenceFaceCenter = Add3(
        reference.center,
        Scale3(
            reference.axes[referenceAxis],
            reference.halfExtents[referenceAxis] * referenceSign,
        ),
    );
    const incidentAxis = [0, 1, 2].reduce((best, axis) =>
        Math.abs(Dot3(incident.axes[axis], referenceOutward)) >
        Math.abs(Dot3(incident.axes[best], referenceOutward))
            ? axis
            : best,
    0);
    const incidentSign =
        Dot3(incident.axes[incidentAxis], referenceOutward) > 0 ? -1 : 1;
    let polygon = GetFaceVertices(incident, incidentAxis, incidentSign);
    const referenceSideAxes = [0, 1, 2].filter(
        (axis) => axis !== referenceAxis,
    );

    for (const sideAxis of referenceSideAxes) {
        const axis = reference.axes[sideAxis];
        const positiveOffset =
            Dot3(referenceFaceCenter, axis) + reference.halfExtents[sideAxis];
        const negativeOffset =
            Dot3(referenceFaceCenter, Scale3(axis, -1)) +
            reference.halfExtents[sideAxis];
        polygon = ClipPolygon(polygon, axis, positiveOffset);
        polygon = ClipPolygon(polygon, Scale3(axis, -1), negativeOffset);
    }

    const points = [];
    for (const vertex of polygon) {
        const signedDistance = Dot3(
            Subtract3(vertex, referenceFaceCenter),
            referenceOutward,
        );
        if (signedDistance <= CLIP_EPSILON) {
            points.push(
                CreatePoint(
                    Subtract3(vertex, Scale3(referenceOutward, signedDistance * 0.5)),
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
        const sign = Dot3(box.axes[axis], direction) >= 0 ? 1 : -1;
        center = Add3(
            center,
            Scale3(box.axes[axis], box.halfExtents[axis] * sign),
        );
    }
    const extent = Scale3(
        box.axes[edgeAxis],
        box.halfExtents[edgeAxis],
    );
    return [Subtract3(center, extent), Add3(center, extent)];
}

function ClosestSegmentPoints(first, second) {
    const firstDirection = Subtract3(first[1], first[0]);
    const secondDirection = Subtract3(second[1], second[0]);
    const betweenStarts = Subtract3(first[0], second[0]);
    const firstLength = Dot3(firstDirection, firstDirection);
    const secondLength = Dot3(secondDirection, secondDirection);
    const crossLength = Dot3(firstDirection, secondDirection);
    const firstProjection = Dot3(firstDirection, betweenStarts);
    const secondProjection = Dot3(secondDirection, betweenStarts);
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
        Add3(first[0], Scale3(firstDirection, firstAmount)),
        Add3(second[0], Scale3(secondDirection, secondAmount)),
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
                vector: Cross3(left.axes[leftAxis], right.axes[rightAxis]),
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
            Scale3(minimum.normal, -1),
        );
        const [leftPoint, rightPoint] = ClosestSegmentPoints(
            leftEdge,
            rightEdge,
        );
        points = [
            CreatePoint(Scale3(Add3(leftPoint, rightPoint), 0.5), minimum.overlap),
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
                    Scale3(Add3(left.center, right.center), 0.5),
                    minimum.overlap,
                ),
            ];
        }
    }

    return { normal: minimum.normal, points };
}

function FindShapeContact(left, right) {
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
        ? { ...contact, normal: Scale3(contact.normal, -1) }
        : null;
}

function FindContacts(bodies) {
    const proxies = bodies.flatMap((body) =>
        body.colliders.map((collider, colliderIndex) =>
            CreateShapeProxy(body, collider, colliderIndex),
        ),
    );
    proxies.sort((left, right) => {
        const minimumDifference = left.minimum[0] - right.minimum[0];
        if (minimumDifference !== 0) {
            return minimumDifference;
        }
        const entityDifference = CompareEntityIds(
            left.body.entityId,
            right.body.entityId,
        );
        return entityDifference !== 0
            ? entityDifference
            : left.colliderIndex - right.colliderIndex;
    });

    const contacts = [];
    for (let leftIndex = 0; leftIndex < proxies.length; leftIndex += 1) {
        const first = proxies[leftIndex];
        for (
            let rightIndex = leftIndex + 1;
            rightIndex < proxies.length;
            rightIndex += 1
        ) {
            const second = proxies[rightIndex];
            if (second.minimum[0] > first.maximum[0]) {
                break;
            }
            if (
                first.body.entityId === second.body.entityId ||
                (first.body.bodyType === PhysicsBodyType.Static &&
                    second.body.bodyType === PhysicsBodyType.Static) ||
                !OverlapsOnAllAxes(first, second)
            ) {
                continue;
            }

            const [left, right] =
                CompareEntityIds(first.body.entityId, second.body.entityId) <= 0
                    ? [first, second]
                    : [second, first];
            const contact = FindShapeContact(left, right);
            if (!contact) {
                continue;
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
        }
    }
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

export { FindContacts };
