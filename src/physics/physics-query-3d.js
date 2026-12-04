import { ValidateColliderShape3D } from "../components/collider-set-3d.js";
import {
    Add3,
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
import { CreatePhysicsShapeProxy } from "./physics-collision-3d.js";
import { GetCookedColliderGeometry, QueryStaticMeshTriangles } from "./physics-shape-cooker-3d.js";

const DISTANCE_EPSILON = 1e-7;
const DISTANCE_EPSILON_SQUARED = DISTANCE_EPSILON * DISTANCE_EPSILON;
const OVERLAP_EPSILON = 1e-6;
const MAX_CAST_ITERATIONS = 32;
const ALL_COLLISION_LAYERS = 0xffffffff;

function ReadVector3(value, name) {
    if (
        !Array.isArray(value) ||
        value.length !== 3 ||
        !value.every(Number.isFinite)
    ) {
        throw new TypeError(name + " must contain three finite numbers.");
    }
    return [...value];
}

function CompareEntityIds(left, right) {
    const leftKey = String(left);
    const rightKey = String(right);
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function BoundsOverlap(left, right) {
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

function UnionBounds(left, right) {
    return {
        minimum: left.minimum.map((value, axis) =>
            Math.min(value, right.minimum[axis]),
        ),
        maximum: left.maximum.map((value, axis) =>
            Math.max(value, right.maximum[axis]),
        ),
    };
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

function GetVerticesBounds(vertices) {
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
    const bodyRotation = QuaternionFromEuler(rotation);
    const orientation = MultiplyQuaternions(
        bodyRotation,
        QuaternionFromEuler(shape.rotation ?? [0, 0, 0]),
    );
    const center = Add3(
        position,
        Rotate3(bodyRotation, shape.offset ?? [0, 0, 0]),
    );
    const segmentHalfLength = Math.max(0, shape.height * 0.5 - shape.radius);
    const segmentAxis = Rotate3(orientation, [0, 1, 0]);
    const segmentOffset = Scale3(segmentAxis, segmentHalfLength);
    const firstEnd = Subtract3(center, segmentOffset);
    const secondEnd = Add3(center, segmentOffset);
    const extent = segmentAxis.map(
        (value) => Math.abs(value) * segmentHalfLength + shape.radius,
    );
    return {
        supportType: "capsule",
        collider: shape,
        center,
        orientation,
        firstEnd,
        secondEnd,
        radius: shape.radius,
        minimum: center.map((value, axis) => value - extent[axis]),
        maximum: center.map((value, axis) => value + extent[axis]),
    };
}

function CreatePointProxy(position) {
    return {
        supportType: "point",
        center: position,
        minimum: [...position],
        maximum: [...position],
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
    const body = {
        entityId: "__physics-query__",
        bodyType: "kinematic",
        position: copiedPosition,
        rotation: QuaternionFromEuler(copiedRotation),
        localCenterOfMass: [0, 0, 0],
    };
    const proxy = CreatePhysicsShapeProxy(body, collider, 0);
    proxy.supportType = collider.shape;
    return proxy;
}

function Support(proxy, direction) {
    const supportType = proxy.supportType ?? proxy.collider?.shape;
    if (supportType === "sphere") {
        return Add3(
            proxy.center,
            Scale3(Normalize3(direction, [1, 0, 0]), proxy.collider.radius),
        );
    }
    if (supportType === "point") {
        return [...proxy.center];
    }
    if (supportType === "capsule") {
        const end = Dot3(proxy.firstEnd, direction) >
            Dot3(proxy.secondEnd, direction)
            ? proxy.firstEnd
            : proxy.secondEnd;
        return Add3(
            end,
            Scale3(Normalize3(direction, [1, 0, 0]), proxy.radius),
        );
    }

    const vertices =
        supportType === "triangle"
            ? proxy.triangleVertices
            : proxy.polyVertices;
    let supportVertex = vertices[0];
    let supportDistance = Dot3(supportVertex, direction);
    for (let index = 1; index < vertices.length; index += 1) {
        const distance = Dot3(vertices[index], direction);
        if (distance > supportDistance) {
            supportVertex = vertices[index];
            supportDistance = distance;
        }
    }
    return [...supportVertex];
}

function GetMinkowskiSupport(left, right, direction) {
    const pointA = Support(left, direction);
    const pointB = Support(right, Scale3(direction, -1));
    return {
        difference: Subtract3(pointA, pointB),
        pointA,
        pointB,
    };
}

function SolveLinearSystem(matrix) {
    const size = matrix.length;
    const rows = matrix.map((row) => [...row]);
    for (let column = 0; column < size; column += 1) {
        let pivotRow = column;
        for (let row = column + 1; row < size; row += 1) {
            if (Math.abs(rows[row][column]) > Math.abs(rows[pivotRow][column])) {
                pivotRow = row;
            }
        }
        if (Math.abs(rows[pivotRow][column]) < 1e-12) {
            return null;
        }
        [rows[column], rows[pivotRow]] = [rows[pivotRow], rows[column]];
        const pivot = rows[column][column];
        for (let entry = column; entry <= size; entry += 1) {
            rows[column][entry] /= pivot;
        }
        for (let row = 0; row < size; row += 1) {
            if (row === column) {
                continue;
            }
            const factor = rows[row][column];
            for (let entry = column; entry <= size; entry += 1) {
                rows[row][entry] -= factor * rows[column][entry];
            }
        }
    }
    return rows.map((row) => row[size]);
}

function GetSubsetWeights(points) {
    if (points.length === 1) {
        return [1];
    }
    const size = points.length;
    const matrix = Array.from({ length: size + 1 }, () =>
        new Array(size + 2).fill(0),
    );
    for (let row = 0; row < size; row += 1) {
        for (let column = 0; column < size; column += 1) {
            matrix[row][column] = Dot3(
                points[row].difference,
                points[column].difference,
            );
        }
        matrix[row][size] = 1;
        matrix[size][row] = 1;
    }
    matrix[size][size + 1] = 1;
    const solution = SolveLinearSystem(matrix);
    return solution?.slice(0, size) ?? null;
}

function GetClosestSimplex(simplex) {
    let best = null;
    const subsetLimit = 1 << simplex.length;
    for (let bitset = 1; bitset < subsetLimit; bitset += 1) {
        const points = simplex.filter((_, index) => bitset & (1 << index));
        const weights = GetSubsetWeights(points);
        if (!weights || weights.some((weight) => weight < -1e-8)) {
            continue;
        }
        const positiveWeights = weights.map((weight) => Math.max(0, weight));
        const weightTotal = positiveWeights.reduce(
            (total, weight) => total + weight,
            0,
        );
        if (weightTotal <= 1e-12) {
            continue;
        }
        const normalizedWeights = positiveWeights.map(
            (weight) => weight / weightTotal,
        );
        const difference = points.reduce(
            (sum, point, index) =>
                Add3(
                    sum,
                    Scale3(point.difference, normalizedWeights[index]),
                ),
            [0, 0, 0],
        );
        const distanceSquared = Dot3(difference, difference);
        if (best && distanceSquared >= best.distanceSquared - 1e-14) {
            continue;
        }
        best = {
            simplex: points.filter(
                (_, index) => normalizedWeights[index] > 1e-9,
            ),
            weights: normalizedWeights.filter((weight) => weight > 1e-9),
            difference,
            distanceSquared,
            pointA: points.reduce(
                (sum, point, index) =>
                    Add3(sum, Scale3(point.pointA, normalizedWeights[index])),
                [0, 0, 0],
            ),
            pointB: points.reduce(
                (sum, point, index) =>
                    Add3(sum, Scale3(point.pointB, normalizedWeights[index])),
                [0, 0, 0],
            ),
        };
    }
    return best;
}

function GetConvexDistance(left, right) {
    let simplex = [GetMinkowskiSupport(left, right, [1, 0, 0])];
    let closest = GetClosestSimplex(simplex);
    for (let iteration = 0; iteration < MAX_CAST_ITERATIONS; iteration += 1) {
        if (!closest || closest.distanceSquared <= DISTANCE_EPSILON_SQUARED) {
            return {
                intersects: true,
                distance: 0,
                normal: Normalize3(closest?.difference ?? [1, 0, 0]),
                point: closest
                    ? Scale3(Add3(closest.pointA, closest.pointB), 0.5)
                    : [...left.center],
            };
        }

        const direction = Scale3(closest.difference, -1);
        const support = GetMinkowskiSupport(left, right, direction);
        if (
            simplex.some(
                (point) =>
                    Length3(Subtract3(point.difference, support.difference)) <=
                    DISTANCE_EPSILON,
            )
        ) {
            break;
        }
        const next = GetClosestSimplex([...simplex, support]);
        if (
            !next ||
            next.distanceSquared >= closest.distanceSquared - 1e-14
        ) {
            break;
        }
        simplex = next.simplex;
        closest = next;
    }

    const distance = Math.sqrt(closest.distanceSquared);
    return {
        intersects: distance <= OVERLAP_EPSILON,
        distance,
        normal: Normalize3(closest.difference, [1, 0, 0]),
        point: Scale3(Add3(closest.pointA, closest.pointB), 0.5),
    };
}

function CreateMeshTriangleProxy(meshProxy, triangleIndex) {
    const { indices, vertices } = meshProxy.cookedGeometry;
    const triangleVertices = [0, 1, 2].map((corner) =>
        Add3(
            meshProxy.center,
            Rotate3(
                meshProxy.orientation,
                vertices[indices[triangleIndex * 3 + corner]],
            ),
        ),
    );
    return {
        supportType: "triangle",
        triangleVertices,
        ...GetVerticesBounds(triangleVertices),
        body: meshProxy.body,
        collider: meshProxy.collider,
        colliderIndex: meshProxy.colliderIndex,
        isTrigger: meshProxy.isTrigger,
    };
}

function GetMeshLocalQueryBounds(meshProxy, queryBounds) {
    return GetVerticesBounds(
        GetBoundsCorners(queryBounds).map((corner) =>
            InverseRotate3(
                meshProxy.orientation,
                Subtract3(corner, meshProxy.center),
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
            !BoundsOverlap(proxy, bounds)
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
            if (BoundsOverlap(triangle, bounds)) {
                targetProxies.push(triangle);
            }
        }
    }
    return targetProxies;
}

function TranslateQueryProxy(shape, position, rotation, displacement, fraction) {
    return CreateQueryProxy(
        shape,
        Add3(position, Scale3(displacement, fraction)),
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
        const closingDistance = -Dot3(displacement, distance.normal);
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
        point: [...proxy.queryPoint],
        normal: [...proxy.queryNormal],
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
    const sweptBounds = UnionBounds(startProxy, endProxy);
    const displacementLength = Length3(displacement);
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
            point: [...result.point],
            normal: [...result.normal],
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
    const directionLength = Length3(copiedDirection);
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
        Scale3(copiedDirection, maxDistance / directionLength),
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
            point: [...distance.point],
            normal: [...distance.normal],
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
