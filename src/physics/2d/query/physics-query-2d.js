// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { Vector2 } from "../../../math/vector2.js";
import { ReadVector2 } from "../../../math/vector-input.js";
import {
    CreateAabb2D,
    CreateCastOutput2D,
    CreateDistanceInput2D,
    CreateDistanceOutput2D,
    CreateShapeProxy2D,
    CreateShapeCastPairInput2D,
    CreateSimplexCache2D,
    CreateTransform2D,
} from "../physics-types-2d.js";
import { NormalizeColliderShape2D } from "../physics-collider-rules-2d.js";
import {
    InvMulTransforms2D,
    InvRotateVector2D,
    InvTransformPoint2D,
    MakeRot2D,
    RotateVector2D,
    TransformPoint2D,
} from "../physics-math-2d.js";
import {
    BuildColliderGeometry2D,
    ComputeShapeAabb2D,
    MakeShapeProxy2D,
    RayCastShape2D,
} from "../shapes/physics-geometry-2d.js";
import {
    ShapeCast2D,
    ShapeDistance2D,
} from "../collision/physics-distance-2d.js";

const ALL_COLLISION_LAYERS = 0xffffffff;
const DISTANCE_EPSILON = 1e-7;
const OVERLAP_EPSILON = 1e-6;
const QUERY_SHAPES = new Set(["circle", "capsule", "box", "polygon"]);

function CompareEntityIds(left, right) {
    const leftKey = String(left);
    const rightKey = String(right);
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function CompareHits(left, right) {
    return (
        left.distance - right.distance ||
        CompareEntityIds(left.entityId, right.entityId) ||
        left.colliderIndex - right.colliderIndex
    );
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

function ShouldSkipCollider(collider, options) {
    return (
        collider.body.entityId === options.ignoreEntityId ||
        (!options.includeTriggers && collider.isTrigger)
    );
}

function CreatePointProxy() {
    const proxy = CreateShapeProxy2D();
    proxy.count = 1;
    proxy.radius = 0;
    proxy.points[0].x = 0;
    proxy.points[0].y = 0;
    return proxy;
}

function GetInitialRayHit(collider, origin) {
    const targetProxy = MakeShapeProxy2D(
        collider.geometry,
        CreateShapeProxy2D(),
    );
    const pointProxy = CreatePointProxy();
    const input = CreateDistanceInput2D();
    input.proxyA = targetProxy;
    input.proxyB = pointProxy;
    input.transform.q.c = 1;
    InvTransformPoint2D(
        collider.body.transform,
        origin,
        input.transform.p,
    );
    input.useRadii = true;
    const distance = ShapeDistance2D(
        input,
        CreateSimplexCache2D(),
        CreateDistanceOutput2D(),
    );
    if (distance.distance > OVERLAP_EPSILON) {
        return null;
    }

    const localPoint = {
        x: 0.5 * (distance.pointA.x + distance.pointB.x),
        y: 0.5 * (distance.pointA.y + distance.pointB.y),
    };
    const point = { x: 0, y: 0 };
    const normal = { x: 0, y: 0 };
    TransformPoint2D(collider.body.transform, localPoint, point);
    RotateVector2D(collider.body.transform.q, distance.normal, normal);
    return { fraction: 0, point, normal };
}

function CreateRayHit(collider, result, distance) {
    return {
        entityId: collider.body.entityId,
        colliderIndex: collider.colliderIndex,
        distance,
        point: new Vector2(result.point.x, result.point.y),
        normal: new Vector2(result.normal.x, result.normal.y),
        isTrigger: collider.isTrigger,
    };
}

function CreateQueryShape(shape, position, rotation, positionName, rotationName) {
    if (!shape || typeof shape !== "object" || Array.isArray(shape)) {
        throw new TypeError("Physics query shape must be an object.");
    }
    if (!QUERY_SHAPES.has(shape.shape)) {
        throw new TypeError(
            "Physics queries support circle, capsule, box, and polygon shapes.",
        );
    }
    const geometry = BuildColliderGeometry2D(NormalizeColliderShape2D(shape));
    const copiedPosition = ReadVector2(position, positionName);
    if (!Number.isFinite(rotation)) {
        throw new TypeError(`${rotationName} must be a finite number.`);
    }
    const transform = CreateTransform2D();
    transform.p.x = copiedPosition.x;
    transform.p.y = copiedPosition.y;
    MakeRot2D(rotation, transform.q);
    return { geometry, transform };
}

function CreateDistanceToCollider(collider, queryProxy, queryTransform) {
    const input = CreateDistanceInput2D();
    input.proxyA = MakeShapeProxy2D(
        collider.geometry,
        CreateShapeProxy2D(),
    );
    input.proxyB = queryProxy;
    InvMulTransforms2D(
        collider.body.transform,
        queryTransform,
        input.transform,
    );
    input.useRadii = true;
    return ShapeDistance2D(
        input,
        CreateSimplexCache2D(),
        CreateDistanceOutput2D(),
    );
}

function CreateOverlapHit(collider, distance) {
    const localPoint = {
        x: 0.5 * (distance.pointA.x + distance.pointB.x),
        y: 0.5 * (distance.pointA.y + distance.pointB.y),
    };
    const point = new Vector2();
    const normal = new Vector2();
    TransformPoint2D(collider.body.transform, localPoint, point);
    RotateVector2D(collider.body.transform.q, distance.normal, normal);
    return {
        entityId: collider.body.entityId,
        colliderIndex: collider.colliderIndex,
        distance: 0,
        point,
        normal,
        isTrigger: collider.isTrigger,
    };
}

function CreateWorldShapeProxy(geometry, transform) {
    const proxy = MakeShapeProxy2D(geometry, CreateShapeProxy2D());
    for (let index = 0; index < proxy.count; index += 1) {
        TransformPoint2D(transform, proxy.points[index], proxy.points[index]);
    }
    return proxy;
}

function CreateShapeCastHit(collider, result, displacementLength, queryProxy, queryTransform) {
    let localPoint = result.point;
    let localNormal = result.normal;
    if (result.fraction === 0) {
        const distance = CreateDistanceToCollider(
            collider,
            queryProxy,
            queryTransform,
        );
        localPoint = {
            x: 0.5 * (distance.pointA.x + distance.pointB.x),
            y: 0.5 * (distance.pointA.y + distance.pointB.y),
        };
        localNormal = distance.normal;
    }

    const point = new Vector2();
    const normal = new Vector2();
    TransformPoint2D(collider.body.transform, localPoint, point);
    RotateVector2D(collider.body.transform.q, localNormal, normal);
    return {
        entityId: collider.body.entityId,
        colliderIndex: collider.colliderIndex,
        distance: result.fraction * displacementLength,
        point,
        normal,
        isTrigger: collider.isTrigger,
    };
}

export function RaycastPhysics2D(trees, {
    origin,
    direction,
    maxDistance,
    ...optionsInput
} = {}) {
    const copiedOrigin = ReadVector2(origin, "Physics ray origin");
    const copiedDirection = ReadVector2(direction, "Physics ray direction");
    const directionLength = copiedDirection.Length();
    if (directionLength <= DISTANCE_EPSILON) {
        throw new RangeError("Physics ray direction must be non-zero.");
    }
    if (!Number.isFinite(maxDistance) || maxDistance < 0) {
        throw new RangeError("Physics ray maxDistance must be non-negative.");
    }
    const options = NormalizeQueryOptions(optionsInput);
    const translation = copiedDirection.Scale(maxDistance / directionLength);
    const rayLength = translation.Length();
    let nearest = null;
    let nearestFraction = 1;

    for (const tree of trees) {
        tree.RayCast(
            {
                origin: { x: copiedOrigin.x, y: copiedOrigin.y },
                translation: { x: translation.x, y: translation.y },
                maxFraction: nearestFraction,
            },
            options.layerMask,
            (input, proxyId, collider) => {
                if (ShouldSkipCollider(collider, options)) {
                    return -1;
                }

                let result = GetInitialRayHit(collider, copiedOrigin);
                if (!result) {
                    const localInput = {
                        origin: { x: 0, y: 0 },
                        translation: { x: 0, y: 0 },
                        maxFraction: input.maxFraction,
                    };
                    InvTransformPoint2D(
                        collider.body.transform,
                        input.origin,
                        localInput.origin,
                    );
                    InvRotateVector2D(
                        collider.body.transform.q,
                        input.translation,
                        localInput.translation,
                    );
                    const localResult = RayCastShape2D(
                        collider.geometry,
                        localInput,
                        {
                            normal: { x: 0, y: 0 },
                            point: { x: 0, y: 0 },
                            fraction: 0,
                            iterations: 0,
                            hit: false,
                        },
                    );
                    if (!localResult.hit) {
                        return input.maxFraction;
                    }
                    const point = { x: 0, y: 0 };
                    const normal = { x: 0, y: 0 };
                    TransformPoint2D(
                        collider.body.transform,
                        localResult.point,
                        point,
                    );
                    RotateVector2D(
                        collider.body.transform.q,
                        localResult.normal,
                        normal,
                    );
                    result = {
                        fraction: localResult.fraction,
                        point,
                        normal,
                    };
                }

                const hitDistance = result.fraction * rayLength;
                const hit = CreateRayHit(collider, result, hitDistance);
                if (!nearest || CompareHits(hit, nearest) < 0) {
                    nearest = hit;
                    nearestFraction = result.fraction;
                }
                return nearestFraction === 0
                    ? Number.MIN_VALUE
                    : nearestFraction;
            },
            null,
        );
    }
    return nearest;
}

export function OverlapPhysics2D(trees, {
    shape,
    position,
    rotation = 0,
    ...optionsInput
} = {}) {
    const query = CreateQueryShape(
        shape,
        position,
        rotation,
        "Physics query position",
        "Physics query rotation",
    );
    const options = NormalizeQueryOptions(optionsInput);
    const queryAabb = ComputeShapeAabb2D(
        query.geometry,
        query.transform,
        CreateAabb2D(),
    );
    queryAabb.lowerBound.x -= OVERLAP_EPSILON;
    queryAabb.lowerBound.y -= OVERLAP_EPSILON;
    queryAabb.upperBound.x += OVERLAP_EPSILON;
    queryAabb.upperBound.y += OVERLAP_EPSILON;
    const queryProxy = MakeShapeProxy2D(
        query.geometry,
        CreateShapeProxy2D(),
    );
    const hitsByCollider = new Map();

    for (const tree of trees) {
        tree.Query(
            queryAabb,
            options.layerMask,
            (proxyId, collider) => {
                if (ShouldSkipCollider(collider, options)) {
                    return true;
                }
                const distance = CreateDistanceToCollider(
                    collider,
                    queryProxy,
                    query.transform,
                );
                if (distance.distance > OVERLAP_EPSILON) {
                    return true;
                }
                const key = JSON.stringify([
                    collider.body.entityId,
                    collider.colliderIndex,
                ]);
                if (!hitsByCollider.has(key)) {
                    hitsByCollider.set(key, CreateOverlapHit(collider, distance));
                }
                return true;
            },
            null,
        );
    }

    const hits = [...hitsByCollider.values()];
    hits.sort(
        (left, right) =>
            CompareEntityIds(left.entityId, right.entityId) ||
            left.colliderIndex - right.colliderIndex,
    );
    return hits;
}

export function ShapeCastPhysics2D(trees, {
    shape,
    position,
    rotation = 0,
    displacement,
    ...optionsInput
} = {}) {
    const query = CreateQueryShape(
        shape,
        position,
        rotation,
        "Physics shape-cast position",
        "Physics shape-cast rotation",
    );
    const copiedDisplacement = ReadVector2(
        displacement,
        "Physics shape-cast displacement",
    );
    const options = NormalizeQueryOptions(optionsInput);
    const queryProxy = MakeShapeProxy2D(
        query.geometry,
        CreateShapeProxy2D(),
    );
    const worldProxy = CreateWorldShapeProxy(query.geometry, query.transform);
    const displacementLength = copiedDisplacement.Length();
    let nearest = null;
    let nearestFraction = 1;

    for (const tree of trees) {
        tree.ShapeCast(
            {
                proxy: worldProxy,
                translation: {
                    x: copiedDisplacement.x,
                    y: copiedDisplacement.y,
                },
                maxFraction: nearestFraction,
                canEncroach: false,
            },
            options.layerMask,
            (input, proxyId, collider) => {
                if (ShouldSkipCollider(collider, options)) {
                    return -1;
                }

                const castInput = CreateShapeCastPairInput2D();
                castInput.proxyA = MakeShapeProxy2D(
                    collider.geometry,
                    CreateShapeProxy2D(),
                );
                castInput.proxyB = queryProxy;
                InvMulTransforms2D(
                    collider.body.transform,
                    query.transform,
                    castInput.transform,
                );
                InvRotateVector2D(
                    collider.body.transform.q,
                    input.translation,
                    castInput.translationB,
                );
                castInput.maxFraction = input.maxFraction + Number.EPSILON;
                castInput.canEncroach = false;
                const result = ShapeCast2D(
                    castInput,
                    CreateCastOutput2D(),
                );
                if (!result.hit || result.fraction > 1) {
                    return input.maxFraction;
                }

                const hit = CreateShapeCastHit(
                    collider,
                    result,
                    displacementLength,
                    queryProxy,
                    query.transform,
                );
                if (!nearest || CompareHits(hit, nearest) < 0) {
                    nearest = hit;
                    nearestFraction = result.fraction;
                }
                return nearestFraction === 0
                    ? Number.MIN_VALUE
                    : nearestFraction;
            },
            null,
        );
    }
    return nearest;
}
