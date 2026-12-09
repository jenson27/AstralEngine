import { ValidateColliderShape3D } from "../physics-domain-3d.js";
import {
    DISTANCE_EPSILON,
    GetConvexDistance,
    MAX_CAST_ITERATIONS,
    OVERLAP_EPSILON,
} from "./physics-convex-distance-3d.js";
import { Quaternion } from "../../../math/quaternion.js";
import { Vector3 } from "../../../math/vector3.js";
import { ReadVector3 } from "../../../math/vector-input.js";
import { Bounds3 } from "../../../math/bounds3.js";

import { CreatePhysicsShapeProxy } from "./physics-collision-3d.js";
import {
    GetCookedColliderGeometry,
    QueryStaticMeshTriangles,
} from "../shapes/physics-shape-cooker-3d.js";

const ALL_COLLISION_LAYERS = 0xffffffff;
const Y_AXIS = Object.freeze(new Vector3(0, 1, 0));

function CompareEntityIds(left, right) {
    const leftKey = String(left);
    const rightKey = String(right);
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function CreateCapsuleProxy(shape, position, rotation) {
    if (
        !Number.isFinite(shape.radius) ||
        shape.radius <= 0 ||
        !Number.isFinite(shape.height) ||
        shape.height < shape.radius * 2
    ) {
        throw new RangeError(
            "Capsule query height must be at least twice its positive radius.",
        );
    }
    const bodyRotation = Quaternion.FromEuler(rotation);
    const orientation = bodyRotation.Multiply(
        Quaternion.FromEuler(
            ReadVector3(
                shape.rotation ?? [0, 0, 0],
                "Physics query shape rotation",
            ),
        ),
    );
    const center = position.Add(
        bodyRotation.Rotate(
            ReadVector3(shape.offset ?? [0, 0, 0], "Physics query shape offset"),
        ),
    );
    const segmentHalfLength = Math.max(0, shape.height * 0.5 - shape.radius);
    const segmentAxis = orientation.Rotate(Y_AXIS);
    const segmentOffset = segmentAxis.Scale(segmentHalfLength);
    const firstEnd = center.Subtract(segmentOffset);
    const secondEnd = center.Add(segmentOffset);
    const extent = new Vector3(
        Math.abs(segmentAxis.x) * segmentHalfLength + shape.radius,
        Math.abs(segmentAxis.y) * segmentHalfLength + shape.radius,
        Math.abs(segmentAxis.z) * segmentHalfLength + shape.radius,
    );
    return {
        supportType: "capsule",
        collider: shape,
        center,
        orientation,
        firstEnd,
        secondEnd,
        radius: shape.radius,
        minimum: center.Subtract(extent),
        maximum: center.Add(extent),
    };
}

function CreatePointProxy(position) {
    return {
        supportType: "point",
        center: position,
        minimum: position.Clone(),
        maximum: position.Clone(),
    };
}

function CreateQueryProxy(shape, position, rotation) {
    if (!shape || typeof shape !== "object" || Array.isArray(shape)) {
        throw new TypeError("Physics query shape must be an object.");
    }
    const copiedPosition = ReadVector3(position, "Physics query position");
    const copiedRotation = ReadVector3(
        rotation ?? [0, 0, 0],
        "Physics query rotation",
    );
    if (shape.shape === "point") {
        return CreatePointProxy(copiedPosition);
    }
    if (shape.shape === "capsule") {
        return CreateCapsuleProxy(shape, copiedPosition, copiedRotation);
    }
    if (!["sphere", "box", "convex"].includes(shape.shape)) {
        throw new TypeError(
            "Physics queries support sphere, box, convex, and capsule shapes.",
        );
    }

    const collider = {
        ...shape,
        offset: shape.offset ?? [0, 0, 0],
        rotation: shape.rotation ?? [0, 0, 0],
        friction: 0,
        restitution: 0,
        isTrigger: false,
        layer: 0,
        collisionMask: ALL_COLLISION_LAYERS,
    };
    ValidateColliderShape3D(collider, 0);
    // Query shapes are public input, so convert validated arrays to Vector3.
    collider.offset = ReadVector3(collider.offset, "Physics query shape offset");
    collider.rotation = ReadVector3(
        collider.rotation,
        "Physics query shape rotation",
    );
    if (collider.shape === "box") {
        collider.halfExtents = ReadVector3(
            collider.halfExtents,
            "Physics query shape half extents",
        );
    }
    const body = {
        entityId: "__physics-query__",
        bodyType: "kinematic",
        position: copiedPosition,
        rotation: Quaternion.FromEuler(copiedRotation),
        localCenterOfMass: new Vector3(),
    };
    const proxy = CreatePhysicsShapeProxy(body, collider, 0);
    proxy.supportType = collider.shape;
    return proxy;
}

function CreateMeshTriangleProxy(meshProxy, triangleIndex) {
    const { indices, vertices } = meshProxy.cookedGeometry;
    const triangleVertices = [0, 1, 2].map((corner) =>
        meshProxy.center.Add(
            meshProxy.orientation.Rotate(
                vertices[indices[triangleIndex * 3 + corner]],
            ),
        ),
    );
    return {
        supportType: "triangle",
        triangleVertices,
        ...Bounds3.FromPoints(triangleVertices),
        body: meshProxy.body,
        collider: meshProxy.collider,
        colliderIndex: meshProxy.colliderIndex,
        isTrigger: meshProxy.isTrigger,
    };
}

function GetMeshLocalQueryBounds(meshProxy, queryBounds) {
    return Bounds3.FromPoints(
        Bounds3.GetCorners(queryBounds).map((corner) =>
            meshProxy.orientation.InverseRotate(
                corner.Subtract(meshProxy.center),
            ),
        ),
    );
}

function GetTargetProxies(proxies, bounds, options, queryAabb = null) {
    const targetProxies = [];
    const candidates = queryAabb ? queryAabb(bounds) : proxies;
    for (const proxy of candidates) {
        if (
            proxy.body.entityId === options.ignoreEntityId ||
            (!options.includeTriggers && proxy.isTrigger) ||
            (options.layerMask & (1 << (proxy.collider.layer ?? 0))) === 0 ||
            !Bounds3.Overlaps(proxy, bounds)
        ) {
            continue;
        }
        if (proxy.collider.shape !== "staticMesh") {
            targetProxies.push(proxy);
            continue;
        }
        const localBounds = GetMeshLocalQueryBounds(proxy, bounds);
        const triangleIndices = QueryStaticMeshTriangles(
            proxy.cookedGeometry,
            localBounds,
        );
        for (const triangleIndex of triangleIndices) {
            const triangle = CreateMeshTriangleProxy(proxy, triangleIndex);
            if (Bounds3.Overlaps(triangle, bounds)) {
                targetProxies.push(triangle);
            }
        }
    }
    return targetProxies;
}

function TranslateQueryProxy(shape, position, rotation, displacement, fraction) {
    return CreateQueryProxy(
        shape,
        position.Add(displacement.Scale(fraction)),
        rotation,
    );
}

function CastPair(shape, target, position, rotation, displacement) {
    let fraction = 0;
    let lastDistance = null;
    let lastNormal = null;
    for (let iteration = 0; iteration < MAX_CAST_ITERATIONS; iteration += 1) {
        const queryProxy = TranslateQueryProxy(
            shape,
            position,
            rotation,
            displacement,
            fraction,
        );
        const distance = GetConvexDistance(queryProxy, target);
        if (distance.intersects || distance.distance <= OVERLAP_EPSILON) {
            return {
                fraction,
                ...distance,
                normal: lastNormal ?? distance.normal,
            };
        }
        lastNormal = distance.normal;
        const closingDistance = -displacement.Dot(distance.normal);
        if (closingDistance <= DISTANCE_EPSILON) {
            return null;
        }
        const fractionStep = distance.distance / closingDistance;
        if (!Number.isFinite(fractionStep) || fractionStep <= 0) {
            return null;
        }
        fraction += fractionStep;
        if (fraction > 1) {
            return null;
        }
        if (lastDistance !== null && distance.distance >= lastDistance) {
            return null;
        }
        lastDistance = distance.distance;
    }
    return null;
}

function NormalizeQueryOptions({
    layerMask = ALL_COLLISION_LAYERS,
    includeTriggers = false,
    ignoreEntityId = null,
} = {}) {
    if (
        !Number.isSafeInteger(layerMask) ||
        layerMask < 0 ||
        layerMask > ALL_COLLISION_LAYERS
    ) {
        throw new RangeError("Physics query layer mask must be a 32-bit unsigned integer.");
    }
    if (typeof includeTriggers !== "boolean") {
        throw new TypeError("Physics query includeTriggers must be a boolean.");
    }
    if (ignoreEntityId !== null && typeof ignoreEntityId !== "string") {
        throw new TypeError("Physics query ignoreEntityId must be a string or null.");
    }
    return { layerMask, includeTriggers, ignoreEntityId };
}

function CreateHitRecord(proxy, distance) {
    return {
        entityId: proxy.body.entityId,
        colliderIndex: proxy.colliderIndex,
        distance,
        point: proxy.queryPoint.Clone(),
        normal: proxy.queryNormal.Clone(),
        isTrigger: proxy.isTrigger,
    };
}

function CompareHits(left, right) {
    return (
        left.distance - right.distance ||
        CompareEntityIds(left.entityId, right.entityId) ||
        left.colliderIndex - right.colliderIndex
    );
}

function GetProxyOrder(left, right) {
    return (
        CompareEntityIds(left.body.entityId, right.body.entityId) ||
        left.colliderIndex - right.colliderIndex
    );
}

function GetShapeCastHit(
    shape,
    position,
    rotation,
    displacement,
    proxies,
    options,
    queryAabb,
) {
    const startProxy = CreateQueryProxy(shape, position, rotation);
    const endProxy = TranslateQueryProxy(
        shape,
        position,
        rotation,
        displacement,
        1,
    );
    const sweptBounds = Bounds3.Union(startProxy, endProxy);
    const displacementLength = displacement.Length();
    let nearest = null;

    for (const target of GetTargetProxies(
        proxies,
        sweptBounds,
        options,
        queryAabb,
    )) {
        const result = CastPair(
            shape,
            target,
            position,
            rotation,
            displacement,
        );
        if (!result) {
            continue;
        }
        const hit = {
            entityId: target.body.entityId,
            colliderIndex: target.colliderIndex,
            distance: result.fraction * displacementLength,
            point: result.point.Clone(),
            normal: result.normal.Clone(),
            isTrigger: target.isTrigger,
        };
        if (
            !nearest ||
            hit.distance < nearest.distance ||
            (hit.distance === nearest.distance && CompareHits(hit, nearest) < 0)
        ) {
            nearest = hit;
        }
    }
    return nearest;
}

export function RaycastPhysicsWorld(proxies, {
    origin,
    direction,
    maxDistance,
    ...optionsInput
} = {}, queryAabb = null) {
    const copiedOrigin = ReadVector3(origin, "Physics ray origin");
    const copiedDirection = ReadVector3(direction, "Physics ray direction");
    const directionLength = copiedDirection.Length();
    if (directionLength <= DISTANCE_EPSILON) {
        throw new RangeError("Physics ray direction must be non-zero.");
    }
    if (!Number.isFinite(maxDistance) || maxDistance < 0) {
        throw new RangeError("Physics ray maxDistance must be non-negative.");
    }
    const options = NormalizeQueryOptions(optionsInput);
    return GetShapeCastHit(
        { shape: "point" },
        copiedOrigin,
        [0, 0, 0],
        copiedDirection.Scale(maxDistance / directionLength),
        proxies,
        options,
        queryAabb,
    );
}

export function OverlapPhysicsWorld(proxies, {
    shape,
    position,
    rotation = [0, 0, 0],
    ...optionsInput
} = {}, queryAabb = null) {
    const queryProxy = CreateQueryProxy(shape, position, rotation);
    const options = NormalizeQueryOptions(optionsInput);
    const hitsByCollider = new Map();
    for (const target of GetTargetProxies(
        proxies,
        queryProxy,
        options,
        queryAabb,
    )) {
        const distance = GetConvexDistance(queryProxy, target);
        if (!distance.intersects && distance.distance > OVERLAP_EPSILON) {
            continue;
        }
        const key = JSON.stringify([
            target.body.entityId,
            target.colliderIndex,
        ]);
        if (hitsByCollider.has(key)) {
            continue;
        }
        const hit = {
            entityId: target.body.entityId,
            colliderIndex: target.colliderIndex,
            distance: 0,
            point: distance.point.Clone(),
            normal: distance.normal.Clone(),
            isTrigger: target.isTrigger,
        };
        hitsByCollider.set(key, hit);
    }
    const hits = [...hitsByCollider.values()];
    hits.sort(
        (left, right) =>
            CompareEntityIds(left.entityId, right.entityId) ||
            left.colliderIndex - right.colliderIndex,
    );
    return hits;
}

export function ShapeCastPhysicsWorld(proxies, {
    shape,
    position,
    rotation = [0, 0, 0],
    displacement,
    ...optionsInput
} = {}, queryAabb = null) {
    const copiedPosition = ReadVector3(position, "Physics shape-cast position");
    const copiedRotation = ReadVector3(
        rotation,
        "Physics shape-cast rotation",
    );
    const copiedDisplacement = ReadVector3(
        displacement,
        "Physics shape-cast displacement",
    );
    const options = NormalizeQueryOptions(optionsInput);
    return GetShapeCastHit(
        shape,
        copiedPosition,
        copiedRotation,
        copiedDisplacement,
        proxies,
        options,
        queryAabb,
    );
}
