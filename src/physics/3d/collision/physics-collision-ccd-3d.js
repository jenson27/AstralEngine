import { PhysicsBodyType } from "../../../components/physics-body-3d.js";
import { CreatePhysicsShapeProxy } from "../shapes/physics-shape-proxy-3d.js";
import { GetStaticSweepFeatures } from "./physics-static-mesh-collision-3d.js";
import { ClosestPointOnTriangle } from "./physics-poly-collision-3d.js";
import { PassesPhysicsCollisionFilter } from "./physics-broadphase-3d.js";
import { Quaternion } from "../../../math/quaternion.js";
import { Vector3 } from "../../../math/vector3.js";


function GetSweptSphereBounds(sphere, displacement) {
    const end = Vector3.Add(sphere.center, displacement);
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
        return Vector3.Add(
            feature.center,
            Vector3.Scale(
                Vector3.Normalize(Vector3.Subtract(point, feature.center), [1, 0, 0]),
                feature.collider.radius,
            ),
        );
    }
    if (feature.collider.shape === "box") {
        const localPoint = Quaternion.InverseRotate(
            feature.orientation,
            Vector3.Subtract(point, feature.center),
        );
        const closest = localPoint.map((value, axis) =>
            Math.max(
                -feature.halfExtents[axis],
                Math.min(value, feature.halfExtents[axis]),
            ),
        );
        return Vector3.Add(feature.center, Quaternion.Rotate(feature.orientation, closest));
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
            const distance = Vector3.Length(Vector3.Subtract(candidate, point));
            if (distance < closestDistance) {
                closestPoint = candidate;
                closestDistance = distance;
            }
        }
    }
    return closestPoint;
}

function SweepSphereAgainstFeatures(sphere, displacement, features) {
    let fraction = 0;
    for (let iteration = 0; iteration < 24; iteration += 1) {
        const center = Vector3.Add(sphere.center, Vector3.Scale(displacement, fraction));
        let closestPoint = null;
        let closestDistance = Infinity;
        for (const feature of features) {
            const candidate = GetClosestPointOnFeature(center, feature);
            if (!candidate) {
                continue;
            }
            const distance = Vector3.Length(Vector3.Subtract(candidate, center));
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
                normal: Vector3.Normalize(Vector3.Subtract(closestPoint, center), [0, 1, 0]),
            };
        }

        const direction = Vector3.Scale(
            Vector3.Subtract(closestPoint, center),
            1 / closestDistance,
        );
        const closingDistance = Vector3.Dot(displacement, direction);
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
    queryAabb = null,
    collidersValidated = false,
) {
    let earliestImpact = null;
    let earliestSourceColliderIndex = Infinity;
    let earliestTargetBody = null;
    let earliestTargetColliderIndex = Infinity;
    for (const [colliderIndex, collider] of body.colliders.entries()) {
        if (collider.shape !== "sphere" || collider.isTrigger) {
            continue;
        }
        const sphere = CreatePhysicsShapeProxy(
            body,
            collider,
            colliderIndex,
            !collidersValidated,
        );
        const sweptBounds = GetSweptSphereBounds(sphere, displacement);
        const candidates =
            queryAabb?.(sweptBounds) ??
            bodies.flatMap((targetBody) =>
                targetBody.bodyType === PhysicsBodyType.Static
                    ? targetBody.colliders.map(
                          (targetCollider, targetIndex) =>
                              CreatePhysicsShapeProxy(
                                  targetBody,
                                  targetCollider,
                                  targetIndex,
                                  !collidersValidated,
                              ),
                      )
                    : [],
            );
        for (const target of candidates) {
            const targetBody = target.body;
            const targetCollider = target.collider;
            if (
                targetBody === body ||
                targetBody.bodyType !== PhysicsBodyType.Static ||
                targetCollider.isTrigger ||
                !PassesPhysicsCollisionFilter(collider, targetCollider)
            ) {
                continue;
            }
            if (metrics) {
                metrics["physics.ccd.candidates"] += 1;
            }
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
            if (!impact) {
                continue;
            }

            let isEarlierImpact =
                !earliestImpact || impact.fraction < earliestImpact.fraction;
            if (
                earliestImpact &&
                impact.fraction === earliestImpact.fraction
            ) {
                if (colliderIndex < earliestSourceColliderIndex) {
                    isEarlierImpact = true;
                } else if (colliderIndex === earliestSourceColliderIndex) {
                    const targetBodyIndex = bodies.indexOf(targetBody);
                    const earliestBodyIndex = bodies.indexOf(earliestTargetBody);
                    isEarlierImpact =
                        targetBodyIndex < earliestBodyIndex ||
                        (targetBodyIndex === earliestBodyIndex &&
                            target.colliderIndex < earliestTargetColliderIndex);
                }
            }
            if (isEarlierImpact) {
                earliestImpact = impact;
                earliestSourceColliderIndex = colliderIndex;
                earliestTargetBody = targetBody;
                earliestTargetColliderIndex = target.colliderIndex;
            }
        }
    }
    return earliestImpact;
}
