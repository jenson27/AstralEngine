import { PhysicsBodyType } from "../components/physics-body-3d.js";
import { ValidateColliderShape3D } from "../components/collider-set-3d.js";
import {
    GetCookedColliderGeometry,
    QueryStaticMeshTriangles,
} from "./physics-shape-cooker-3d.js";
import {
    ClosestPointOnTriangle,
    FindPolyhedronContact,
    FindSphereTriangleContact,
} from "./physics-poly-collision-3d.js";
import {
    Add3,
    Cross3,
    Dot3,
    InverseRotate3,
    Length3,
    MultiplyQuaternions,
    Normalize3,
    QuaternionFromEuler,
    Rotate3,
    Scale3,
    Subtract3,
} from "./physics-math-3d.js";
import { ProfileScope } from "../diagnostics/profiling/profiler.js";

const AXIS_EPSILON = 1e-8;
const CLIP_EPSILON = 1e-7;
const CONTACT_DEDUPLICATION = 1e-6;
const BOX_FACE_INDICES = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
];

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

    if (collider.shape === "convex") {
        const cookedGeometry =
            collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
        proxy.cookedGeometry = cookedGeometry;
        proxy.polyFaces = cookedGeometry.faces;
        proxy.polyVertices = cookedGeometry.vertices.map((vertex) =>
            Add3(center, Rotate3(orientation, vertex)),
        );
        proxy.center = GetVerticesCenter(proxy.polyVertices);
        Object.assign(proxy, GetWorldBounds(proxy.polyVertices));
        return proxy;
    }

    if (collider.shape === "staticMesh") {
        const cookedGeometry =
            collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
        proxy.cookedGeometry = cookedGeometry;
        Object.assign(
            proxy,
            TransformBounds(cookedGeometry.bounds, center, orientation),
        );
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
    proxy.polyVertices = CreateBoxVertices(
        center,
        orientation,
        proxy.halfExtents,
    );
    proxy.polyFaces = BOX_FACE_INDICES;
    return proxy;
}

function GetVerticesCenter(vertices) {
    return Scale3(
        vertices.reduce((sum, vertex) => Add3(sum, vertex), [0, 0, 0]),
        1 / vertices.length,
    );
}

function GetWorldBounds(vertices) {
    const minimum = [Infinity, Infinity, Infinity];
    const maximum = [-Infinity, -Infinity, -Infinity];
    for (const vertex of vertices) {
        for (let axis = 0; axis < 3; axis += 1) {
            minimum[axis] = Math.min(minimum[axis], vertex[axis]);
            maximum[axis] = Math.max(maximum[axis], vertex[axis]);
        }
    }
    return { minimum, maximum };
}

function CreateBoxVertices(center, orientation, halfExtents) {
    const vertices = [];
    for (const z of [-1, 1]) {
        for (const y of [-1, 1]) {
            for (const x of [-1, 1]) {
                vertices.push(
                    Add3(
                        center,
                        Rotate3(orientation, [
                            x * halfExtents[0],
                            y * halfExtents[1],
                            z * halfExtents[2],
                        ]),
                    ),
                );
            }
        }
    }
    return vertices;
}

function GetBoundsCorners(bounds) {
    const corners = [];
    for (const x of [bounds.minimum[0], bounds.maximum[0]]) {
        for (const y of [bounds.minimum[1], bounds.maximum[1]]) {
            for (const z of [bounds.minimum[2], bounds.maximum[2]]) {
                corners.push([x, y, z]);
            }
        }
    }
    return corners;
}

function TransformBounds(bounds, center, orientation) {
    return GetWorldBounds(
        GetBoundsCorners(bounds).map((corner) =>
            Add3(center, Rotate3(orientation, corner)),
        ),
    );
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

function FindShapeContact(left, right, metrics = null) {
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
        ? { ...contact, normal: Scale3(contact.normal, -1) }
        : null;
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
        normal: Scale3(bestContact.normal, -1),
    };
}

function BoundsOverlap(left, right) {
    return OverlapsOnAllAxes(left, right);
}

function GetMeshQueryBounds(meshProxy, otherProxy) {
    const localCorners = GetBoundsCorners(otherProxy).map((corner) =>
        InverseRotate3(
            meshProxy.orientation,
            Subtract3(corner, meshProxy.center),
        ),
    );
    return GetWorldBounds(localCorners);
}

function GetMeshTriangleWorldVertices(meshProxy, triangleIndex) {
    const { indices, vertices } = meshProxy.cookedGeometry;
    return [0, 1, 2].map((corner) => {
        const vertex = vertices[indices[triangleIndex * 3 + corner]];
        return Add3(meshProxy.center, Rotate3(meshProxy.orientation, vertex));
    });
}

function FindStaticMeshContact(meshProxy, otherProxy, meshIsLeft, metrics) {
    const queryBounds = GetMeshQueryBounds(meshProxy, otherProxy);
    const triangleIndices = QueryStaticMeshTriangles(
        meshProxy.cookedGeometry,
        queryBounds,
    );
    if (metrics) {
        metrics["physics.mesh.triangles-tested"] += triangleIndices.length;
    }
    let bestContact = null;
    for (const triangleIndex of triangleIndices) {
        const triangle = GetMeshTriangleWorldVertices(
            meshProxy,
            triangleIndex,
        );
        let contact;
        if (otherProxy.collider.shape === "sphere") {
            contact = FindSphereTriangleContact(
                otherProxy.center,
                otherProxy.collider.radius,
                triangle,
            );
            if (meshIsLeft && contact) {
                contact = {
                    ...contact,
                    normal: Scale3(contact.normal, -1),
                };
            }
        } else if (meshIsLeft) {
            contact = FindPolyhedronContact(
                triangle,
                [[0, 1, 2]],
                otherProxy.polyVertices,
                otherProxy.polyFaces,
            );
        } else {
            contact = FindPolyhedronContact(
                otherProxy.polyVertices,
                otherProxy.polyFaces,
                triangle,
                [[0, 1, 2]],
            );
        }
        if (
            contact &&
            (!bestContact ||
                contact.points[0].penetration >
                    bestContact.points[0].penetration)
        ) {
            bestContact = contact;
        }
    }
    return bestContact;
}

function GetSweptSphereBounds(sphere, displacement) {
    const end = Add3(sphere.center, displacement);
    return {
        minimum: sphere.center.map((value, axis) =>
            Math.min(value, end[axis]) - sphere.collider.radius,
        ),
        maximum: sphere.center.map((value, axis) =>
            Math.max(value, end[axis]) + sphere.collider.radius,
        ),
    };
}

function GetClosestPointOnFeature(point, feature) {
    if (feature.triangle) {
        return ClosestPointOnTriangle(
            point,
            feature.triangle[0],
            feature.triangle[1],
            feature.triangle[2],
        );
    }
    if (feature.collider.shape === "sphere") {
        return Add3(
            feature.center,
            Scale3(
                Normalize3(Subtract3(point, feature.center), [1, 0, 0]),
                feature.collider.radius,
            ),
        );
    }
    if (feature.collider.shape === "box") {
        const localPoint = InverseRotate3(
            feature.orientation,
            Subtract3(point, feature.center),
        );
        const closest = localPoint.map((value, axis) =>
            Math.max(
                -feature.halfExtents[axis],
                Math.min(value, feature.halfExtents[axis]),
            ),
        );
        return Add3(feature.center, Rotate3(feature.orientation, closest));
    }

    let closestPoint = null;
    let closestDistance = Infinity;
    for (const face of feature.polyFaces) {
        for (let index = 1; index < face.length - 1; index += 1) {
            const candidate = ClosestPointOnTriangle(
                point,
                feature.polyVertices[face[0]],
                feature.polyVertices[face[index]],
                feature.polyVertices[face[index + 1]],
            );
            const distance = Length3(Subtract3(candidate, point));
            if (distance < closestDistance) {
                closestPoint = candidate;
                closestDistance = distance;
            }
        }
    }
    return closestPoint;
}

function GetStaticSweepFeatures(proxy, sweptBounds, metrics) {
    if (proxy.collider.shape === "staticMesh") {
        const localBounds = GetMeshQueryBounds(proxy, sweptBounds);
        const triangleIndices = QueryStaticMeshTriangles(
            proxy.cookedGeometry,
            localBounds,
        );
        if (metrics) {
            metrics["physics.mesh.triangles-tested"] += triangleIndices.length;
        }
        return triangleIndices.map(
            (triangleIndex) => ({
                triangle: GetMeshTriangleWorldVertices(proxy, triangleIndex),
            }),
        );
    }
    return OverlapsOnAllAxes(proxy, sweptBounds) ? [proxy] : [];
}

function SweepSphereAgainstFeatures(sphere, displacement, features) {
    let fraction = 0;
    for (let iteration = 0; iteration < 24; iteration += 1) {
        const center = Add3(sphere.center, Scale3(displacement, fraction));
        let closestPoint = null;
        let closestDistance = Infinity;
        for (const feature of features) {
            const candidate = GetClosestPointOnFeature(center, feature);
            if (!candidate) {
                continue;
            }
            const distance = Length3(Subtract3(candidate, center));
            if (distance < closestDistance) {
                closestPoint = candidate;
                closestDistance = distance;
            }
        }
        if (!closestPoint || fraction > 1) {
            return null;
        }
        if (closestDistance <= sphere.collider.radius + 1e-6) {
            if (fraction <= 1e-6) {
                return null;
            }
            return {
                fraction,
                normal: Normalize3(Subtract3(closestPoint, center), [0, 1, 0]),
            };
        }

        const direction = Scale3(
            Subtract3(closestPoint, center),
            1 / closestDistance,
        );
        const closingDistance = Dot3(displacement, direction);
        if (closingDistance <= 1e-8) {
            return null;
        }
        fraction +=
            (closestDistance - sphere.collider.radius) / closingDistance;
    }
    return null;
}

export function FindEarliestStaticSphereImpact(
    body,
    bodies,
    displacement,
    metrics = null,
) {
    let earliestImpact = null;
    for (const [colliderIndex, collider] of body.colliders.entries()) {
        if (collider.shape !== "sphere" || collider.isTrigger) {
            continue;
        }
        const sphere = CreateShapeProxy(body, collider, colliderIndex);
        const sweptBounds = GetSweptSphereBounds(sphere, displacement);
        for (const targetBody of bodies) {
            if (
                targetBody === body ||
                targetBody.bodyType !== PhysicsBodyType.Static
            ) {
                continue;
            }
            for (const [targetIndex, targetCollider] of targetBody.colliders.entries()) {
                if (targetCollider.isTrigger) {
                    continue;
                }
                const target = CreateShapeProxy(
                    targetBody,
                    targetCollider,
                    targetIndex,
                );
                const features = GetStaticSweepFeatures(
                    target,
                    sweptBounds,
                    metrics,
                );
                const impact = SweepSphereAgainstFeatures(
                    sphere,
                    displacement,
                    features,
                );
                if (
                    impact &&
                    (!earliestImpact ||
                        impact.fraction < earliestImpact.fraction)
                ) {
                    earliestImpact = impact;
                }
            }
        }
    }
    return earliestImpact;
}

function FindBroadphasePairs(bodies, metrics) {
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

    const pairs = [];
    for (let leftIndex = 0; leftIndex < proxies.length; leftIndex += 1) {
        const first = proxies[leftIndex];
        for (
            let rightIndex = leftIndex + 1;
            rightIndex < proxies.length;
            rightIndex += 1
        ) {
            const second = proxies[rightIndex];
            if (metrics) {
                metrics["physics.broadphase.x-tests"] += 1;
            }
            if (second.minimum[0] > first.maximum[0]) {
                break;
            }
            if (
                first.body.entityId === second.body.entityId ||
                (first.body.bodyType === PhysicsBodyType.Static &&
                    second.body.bodyType === PhysicsBodyType.Static)
            ) {
                continue;
            }
            if (metrics) {
                metrics["physics.broadphase.aabb-tests"] += 1;
            }
            if (!OverlapsOnAllAxes(first, second)) {
                continue;
            }

            const [left, right] =
                CompareEntityIds(first.body.entityId, second.body.entityId) <= 0
                    ? [first, second]
                    : [second, first];
            pairs.push([left, right]);
        }
    }
    if (metrics) {
        metrics["physics.broadphase.pairs"] += pairs.length;
    }
    return pairs;
}

function FindNarrowPhaseContacts(pairs, metrics) {
    const contacts = [];
    for (const [left, right] of pairs) {
        if (metrics) {
            metrics["physics.narrowphase.tests"] += 1;
        }
        const contact = FindShapeContact(left, right, metrics);
        if (!contact) {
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

function FindContacts(bodies, { profiler = null, metrics = null } = {}) {
    const pairs = ProfileScope(
        profiler,
        "physics.broadphase",
        () => FindBroadphasePairs(bodies, metrics),
        "physics",
    );
    return ProfileScope(
        profiler,
        "physics.narrowphase",
        () => FindNarrowPhaseContacts(pairs, metrics),
        "physics",
    );
}

export { FindContacts };
