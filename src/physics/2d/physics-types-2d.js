// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import {
    MaxManifoldPoints2D,
    MaxPolygonVertices2D,
    MaxSimplexVertices2D,
} from "./physics-constants-2d.js";

/** 2D vector. This can represent a point or free vector. */
/** @typedef {{x: number, y: number}} Vector2Like2D */

/** 2D rotation. This is similar to using a complex number for rotation. */
/** @typedef {{c: number, s: number}} Rot2D */

/** A 2D rigid transform. */
/** @typedef {{p: Vector2Like2D, q: Rot2D}} Transform2D */

/** Axis-aligned bounding box. */
/** @typedef {{lowerBound: Vector2Like2D, upperBound: Vector2Like2D}} Aabb2D */

/** Authoring shape names for ColliderSet2D JSON version 1. */
/** @typedef {"circle"|"capsule"|"box"|"polygon"|"segment"} PhysicsShapeType2DValue */
export const PhysicsShapeType2D = Object.freeze({
    Circle: "circle",
    Capsule: "capsule",
    Box: "box",
    Polygon: "polygon",
    Segment: "segment",
});

/** Runtime geometry names. Authoring boxes become polygons. */
/** @typedef {"circle"|"capsule"|"segment"|"polygon"} PhysicsGeometryType2DValue */
export const PhysicsGeometryType2D = Object.freeze({
    Circle: "circle",
    Capsule: "capsule",
    Segment: "segment",
    Polygon: "polygon",
});

/** Low level ray cast input data.
 * @typedef {Object} RayCastInput2D
 * @property {Vector2Like2D} origin Start point of the ray cast.
 * @property {Vector2Like2D} translation Translation of the ray cast.
 * @property {number} maxFraction The maximum fraction of the translation to consider, typically 1.
 */

/** A distance proxy is used by the GJK algorithm. It encapsulates any shape. You can provide between 1 and 8 points and a radius.
 * @typedef {Object} ShapeProxy2D
 * @property {Vector2Like2D[]} points The point cloud.
 * @property {number} count The number of points. Must be greater than 0.
 * @property {number} radius The external radius of the point cloud. May be zero.
 */

/** Low level shape cast input in generic form. This allows casting an arbitrary point cloud wrapped with a radius. A circle is one point with a non-zero radius, a capsule is two points with a non-zero radius, and a box is four points with a zero radius.
 * @typedef {Object} ShapeCastInput2D
 * @property {ShapeProxy2D} proxy A generic shape.
 * @property {Vector2Like2D} translation The translation of the shape cast.
 * @property {number} maxFraction The maximum fraction of the translation to consider, typically 1.
 * @property {boolean} canEncroach Allow shape cast to encroach when initially touching. This only works if the radius is greater than zero.
 */

/** Low level ray cast or shape cast output data. The hit point is in the local or relative frame of the input. Initial overlap returns a zero fraction and normal.
 * @typedef {Object} CastOutput2D
 * @property {Vector2Like2D} normal The surface normal at the hit point.
 * @property {Vector2Like2D} point The surface hit point.
 * @property {number} fraction The fraction of the input translation at collision.
 * @property {number} iterations The number of iterations used.
 * @property {boolean} hit Did the cast hit?
 */

/** This holds the mass data computed for a shape.
 * @typedef {Object} MassData2D
 * @property {number} mass The mass of the shape, usually in kilograms.
 * @property {Vector2Like2D} center The position of the shape's centroid relative to the shape's origin.
 * @property {number} rotationalInertia The rotational inertia of the shape about the shape center.
 */

/** Result of computing the distance between two line segments.
 * @typedef {Object} SegmentDistanceResult2D
 * @property {Vector2Like2D} closest1 The closest point on the first segment.
 * @property {Vector2Like2D} closest2 The closest point on the second segment.
 * @property {number} fraction1 The barycentric coordinate on the first segment.
 * @property {number} fraction2 The barycentric coordinate on the second segment.
 * @property {number} distanceSquared The squared distance between the closest points.
 */

/** Used to warm start the GJK simplex. The distance cache must be initialized to zero on the first call.
 * @typedef {Object} SimplexCache2D
 * @property {number} count The number of stored simplex points.
 * @property {number[]} indexA The cached simplex indices on shape A.
 * @property {number[]} indexB The cached simplex indices on shape B.
 */

/** Input for computing the distance between two shapes.
 * @typedef {Object} DistanceInput2D
 * @property {ShapeProxy2D} proxyA The proxy for shape A.
 * @property {ShapeProxy2D} proxyB The proxy for shape B.
 * @property {Transform2D} transform Transform of shape B in shape A's frame.
 * @property {boolean} useRadii Should the proxy radius be considered?
 */

/** Output for computing the distance between two shapes.
 * @typedef {Object} DistanceOutput2D
 * @property {Vector2Like2D} pointA Closest point on shapeA, in shape A's frame.
 * @property {Vector2Like2D} pointB Closest point on shapeB, in shape A's frame.
 * @property {Vector2Like2D} normal A to B normal in shape A's frame. Invalid if distance is zero.
 * @property {number} distance The final distance, zero if overlapped.
 * @property {number} iterations Number of GJK iterations used.
 * @property {number} simplexCount Number of simplexes stored in the simplex array.
 */

/** Input parameters for a shape cast pair.
 * @typedef {Object} ShapeCastPairInput2D
 * @property {ShapeProxy2D} proxyA The proxy for shape A.
 * @property {ShapeProxy2D} proxyB The proxy for shape B.
 * @property {Transform2D} transform Transform of shape B in shape A's frame, the relative pose B in A.
 * @property {Vector2Like2D} translationB The translation of shape B, in A's frame.
 * @property {number} maxFraction The fraction of the translation to consider, typically 1.
 * @property {boolean} canEncroach Allows shapes with a radius to move slightly closer if already touching.
 */

/** A manifold point is a contact point belonging to a contact manifold. It holds details related to the geometry and dynamics of the contact points. Box2D uses speculative collision so some contact points may be separated. You may use the totalNormalImpulse to determine if there was an interaction during the time step.
 * @typedef {Object} ManifoldPoint2D
 * @property {Vector2Like2D} anchorA Location of the contact point relative to bodyA's center of mass in world space. Add it to the bodyA world center to get a world point.
 * @property {Vector2Like2D} anchorB Location of the contact point relative to bodyB's center of mass in world space.
 * @property {number} separation The separation of the contact point, negative if penetrating.
 * @property {number} normalImpulse The impulse along the manifold normal vector.
 * @property {number} tangentImpulse The friction impulse.
 * @property {number} totalNormalImpulse The total normal impulse applied across sub-stepping and restitution. This includes the warm starting impulse, the sub-step delta impulse, and the restitution impulse.
 * @property {number} normalVelocity Relative normal velocity pre-solve. Negative when approaching. This is only computed if hit events are enabled. A SIMD bundling side effect may compute it otherwise, but this is not guaranteed.
 * @property {number} baseSeparation Cached separation used for contact recycling.
 * @property {number} id Uniquely identifies a contact point between two shapes.
 * @property {boolean} persisted Did this contact point exist the previous step?
 */

/** A contact manifold describes the contact points between colliding shapes. Box2D uses speculative collision so some points may be separated.
 * @typedef {Object} Manifold2D
 * @property {Vector2Like2D} normal The unit normal vector in world space, points from shape A to shape B.
 * @property {ManifoldPoint2D[]} points The manifold points, up to two are possible in 2D.
 * @property {number} pointCount The number of contact points, will be 0, 1, or 2.
 */

/** Contact manifold point in local coordinates (frame A).
 * @typedef {Object} LocalManifoldPoint2D
 * @property {Vector2Like2D} point Contact point in frame A.
 * @property {number} separation The separation of the contact point, negative if penetrating. May be positive or negative.
 * @property {number} id Uniquely identifies a contact point between two shapes.
 */

/** Contact manifold in local coordinates (frame A).
 * @typedef {Object} LocalManifold2D
 * @property {Vector2Like2D} normal The unit normal vector in frame A, points from shape A to shape B.
 * @property {LocalManifoldPoint2D[]} points The manifold points, up to two are possible in 2D.
 * @property {number} pointCount The number of contact points, will be 0, 1, or 2.
 */

/** PhysicsBody2D component fields and JSON version 1 data. */
/** @typedef {Object} PhysicsBody2DSettings
 * @property {"static"|"dynamic"|"kinematic"} [bodyType="dynamic"]
 * @property {number} [mass=1] Must be greater than zero.
 * @property {import("../../math/vector2.js").Vector2|[number, number]} [linearVelocity=[0, 0]]
 * @property {number} [angularVelocity=0] Angular speed in radians per second.
 * @property {number} [gravityScale=1]
 * @property {number} [linearDamping=0] Must be non-negative.
 * @property {number} [angularDamping=0] Must be non-negative.
 * @property {boolean} [fixedRotation=false]
 * @property {boolean} [allowSleep=true]
 */

/** Common ColliderSet2D authoring fields. */
/** @typedef {Object} ColliderShapeCommon2D
 * @property {[number, number]} [offset=[0, 0]]
 * @property {number} [rotation=0] Rotation in radians.
 * @property {number} [friction=0.6] Must be a non-negative finite number.
 * @property {number} [restitution=0] Must be from zero to one.
 * @property {boolean} [isTrigger=false]
 * @property {number} [layer=0] Integer from 0 to 31.
 * @property {number} [collisionMask=4294967295] Unsigned 32-bit mask.
 */

/** Circle collider authoring data. Radius must be positive.
 * @typedef {ColliderShapeCommon2D & {shape: "circle", radius: number}} CircleColliderShape2D
 */
/** Capsule collider authoring data. The end points must differ and radius must be positive.
 * @typedef {ColliderShapeCommon2D & {shape: "capsule", center1: [number, number], center2: [number, number], radius: number}} CapsuleColliderShape2D
 */
/** Box collider authoring data. Half extents must be positive and radius must be non-negative.
 * @typedef {ColliderShapeCommon2D & {shape: "box", halfExtents: [number, number], radius: number}} BoxColliderShape2D
 */
/** Polygon collider authoring data. Vertices must contain 3 to 8 points and radius must be non-negative.
 * @typedef {ColliderShapeCommon2D & {shape: "polygon", vertices: [number, number][], radius: number}} PolygonColliderShape2D
 */
/** Segment collider authoring data. The end points must differ.
 * @typedef {ColliderShapeCommon2D & {shape: "segment", point1: [number, number], point2: [number, number]}} SegmentColliderShape2D
 */

/** One collider in ColliderSet2D JSON version 1. Unknown shape types and fields are errors.
 * @typedef {CircleColliderShape2D|CapsuleColliderShape2D|BoxColliderShape2D|PolygonColliderShape2D|SegmentColliderShape2D} ColliderShape2D
 */

/** ColliderSet2D JSON version 1 data. */
/** @typedef {{shapes: ColliderShape2D[]}} ColliderSet2DData */

/** Runtime circle geometry in the body-local frame, with offset and rotation applied. */
/** @typedef {{type: "circle", center: Vector2Like2D, radius: number}} CircleGeometry2D */
/** Runtime capsule geometry in the body-local frame, with offset and rotation applied. */
/** @typedef {{type: "capsule", center1: Vector2Like2D, center2: Vector2Like2D, radius: number}} CapsuleGeometry2D */
/** Runtime segment geometry in the body-local frame, with offset and rotation applied. */
/** @typedef {{type: "segment", point1: Vector2Like2D, point2: Vector2Like2D}} SegmentGeometry2D */
/** Runtime polygon geometry in the body-local frame, with offset and rotation applied. */
/** @typedef {{type: "polygon", count: number, vertices: Vector2Like2D[], normals: Vector2Like2D[], centroid: Vector2Like2D, radius: number}} PolygonGeometry2D */
/** Runtime geometry types. Polygon vertices are counterclockwise with outward unit normals. */
/** @typedef {CircleGeometry2D|CapsuleGeometry2D|SegmentGeometry2D|PolygonGeometry2D} RuntimeGeometry2D */

/** Descriptor made by PhysicsSystem2D before each step. The world copies values and retains only the colliders array reference. A different colliders array object means the colliders changed. */
/** @typedef {Object} BodyDescriptor2D
 * @property {string|number} entityId
 * @property {"static"|"dynamic"|"kinematic"} bodyType
 * @property {number} mass
 * @property {{x: number, y: number}} position Transform.position is passed directly.
 * @property {number} rotation Transform.rotation.z in radians.
 * @property {Vector2Like2D} linearVelocity
 * @property {number} angularVelocity
 * @property {number} gravityScale
 * @property {number} linearDamping
 * @property {number} angularDamping
 * @property {boolean} fixedRotation
 * @property {boolean} allowSleep
 * @property {ReadonlyArray<ColliderShape2D>} colliders Frozen array from ColliderSet2D.shapes.
 */

/** Runtime collider stored by a 2D physics world. */
/** @typedef {Object} RuntimeCollider2D
 * @property {number} id Unique integer in the world.
 * @property {RuntimeBody2D} body
 * @property {number} colliderIndex
 * @property {Readonly<ColliderShape2D>} definition Frozen authoring shape.
 * @property {RuntimeGeometry2D} geometry
 * @property {number} friction
 * @property {number} restitution
 * @property {boolean} isTrigger
 * @property {number} layer
 * @property {number} collisionMask
 * @property {Aabb2D} aabb
 * @property {Aabb2D} fatAabb
 * @property {number} aabbMargin
 * @property {number} proxyKey -1 when not in a tree.
 * @property {boolean} enlarged
 */

/** Runtime rigid body state. Static bodies have zero inverse mass and inverse inertia. Kinematic bodies also have zero inverse mass and inverse inertia, and are always awake. */
/** @typedef {Object} RuntimeBody2D
 * @property {string|number} entityId
 * @property {"static"|"dynamic"|"kinematic"} bodyType
 * @property {Transform2D} transform Body origin.
 * @property {Vector2Like2D} center World center of mass.
 * @property {Vector2Like2D} localCenter
 * @property {Vector2Like2D} center0
 * @property {Rot2D} rotation0
 * @property {Vector2Like2D} linearVelocity
 * @property {number} angularVelocity
 * @property {Vector2Like2D} force
 * @property {number} torque
 * @property {Vector2Like2D} deltaPosition
 * @property {Rot2D} deltaRotation
 * @property {number} mass
 * @property {number} inverseMass
 * @property {number} inertia
 * @property {number} inverseInertia Inertia is about the center of mass and is zero when fixedRotation is true.
 * @property {number} gravityScale
 * @property {number} linearDamping
 * @property {number} angularDamping
 * @property {boolean} fixedRotation
 * @property {boolean} allowSleep
 * @property {number} sleepThreshold 0.05 meters per second.
 * @property {number} sleepTime
 * @property {boolean} isAwake
 * @property {number} sleepGroupId -1 when awake.
 * @property {number} minExtent
 * @property {number} maxExtent
 * @property {RuntimeCollider2D[]} colliders
 * @property {ReadonlyArray<ColliderShape2D>} colliderDefinitions
 */

/** Contact exists while the two collider fat AABBs overlap. The manifold normal points from A to B. The A and B order follows the Box2D shape-pair table. */
/** @typedef {Object} Contact2D
 * @property {string} key
 * @property {RuntimeCollider2D} colliderA
 * @property {RuntimeCollider2D} colliderB
 * @property {RuntimeBody2D} bodyA
 * @property {RuntimeBody2D} bodyB
 * @property {Manifold2D} manifold
 * @property {number} friction Square root of the product of the collider frictions.
 * @property {number} restitution Maximum of the two collider restitutions.
 * @property {boolean} isTrigger True when either collider is a trigger.
 * @property {boolean} touching
 * @property {boolean} startedTouching
 * @property {boolean} stoppedTouching
 */

/** Frozen world simulation settings. */
/** @typedef {Object} WorldSettings2D
 * @property {Vector2Like2D} [gravity={x:0,y:-9.81}]
 * @property {number} [subStepCount=4]
 * @property {number} [contactHertz=30]
 * @property {number} [contactDampingRatio=10]
 * @property {number} [contactSpeed=3]
 * @property {number} [restitutionThreshold=1]
 * @property {number} [restitutionIterations=2]
 * @property {boolean} [enableRestitutionPropagation=false]
 * @property {number} [maximumLinearSpeed=400]
 * @property {boolean} [enableSleep=true]
 * @property {boolean} [enableWarmStarting=true]
 */

/** Public result for one body after a physics step. */
/** @typedef {Object} StepResult2D
 * @property {string|number} entityId
 * @property {import("../../math/vector2.js").Vector2} position Body origin.
 * @property {number} rotation
 * @property {import("../../math/vector2.js").Vector2} linearVelocity
 * @property {number} angularVelocity
 */

/** Dynamic tree interface implemented by T3 using src/dynamic_tree.c.
 * @typedef {Object} DynamicTree2D
 * @property {(aabb: Aabb2D, categoryBits: number, userData: *) => number} CreateProxy
 * @property {(proxyId: number) => void} DestroyProxy
 * @property {(proxyId: number, aabb: Aabb2D) => void} MoveProxy
 * @property {(proxyId: number, aabb: Aabb2D) => void} EnlargeProxy
 * @property {(proxyId: number) => Readonly<Aabb2D>} GetFatAabb
 * @property {(proxyId: number) => *} GetUserData
 * @property {(aabb: Aabb2D, maskBits: number, callback: (proxyId: number, userData: *, context: *) => boolean, context: *) => void} Query
 * @property {(input: RayCastInput2D, maskBits: number, callback: (input: RayCastInput2D, proxyId: number, userData: *, context: *) => number, context: *) => void} RayCast
 * @property {(input: ShapeCastInput2D, maskBits: number, callback: (input: ShapeCastInput2D, proxyId: number, userData: *, context: *) => number, context: *) => void} ShapeCast
 * @property {() => void} Validate Throws when the tree is broken.
 * @property {() => number} GetHeight
 * @property {() => number} GetProxyCount
 */

/** Cast callback values follow Box2D: -1 ignores the proxy, 0 stops, a fraction clips, and maxFraction continues. */

/** Contact or trigger event emitted by the 2D physics system. Penetration is max(0, -separation). */
/** @typedef {Object} CollisionEvent2D
 * @property {"contact-begin"|"contact-stay"|"contact-end"|"trigger-begin"|"trigger-stay"|"trigger-end"} type
 * @property {string|number} entityA
 * @property {string|number} entityB
 * @property {number} colliderA
 * @property {number} colliderB
 * @property {import("../../math/vector2.js").Vector2} normal
 * @property {{position: import("../../math/vector2.js").Vector2, penetration: number}[]} points
 */

/** Query options shared by ray, overlap, and shape casts. Defaults match PhysicsQuery3D. */
/** @typedef {Object} PhysicsQueryOptions2D
 * @property {number} [layerMask=4294967295]
 * @property {boolean} [includeTriggers=false]
 * @property {string|null} [ignoreEntityId=null]
 */
/** A 2D query shape. Query shapes support circle, capsule, box, and polygon. */
/** @typedef {CircleColliderShape2D|CapsuleColliderShape2D|BoxColliderShape2D|PolygonColliderShape2D} PhysicsQueryShape2D */
/** Raycast input. */
/** @typedef {PhysicsQueryOptions2D & {origin: import("../../math/vector2.js").Vector2|[number, number], direction: import("../../math/vector2.js").Vector2|[number, number], maxDistance: number}} PhysicsRaycastInput2D */
/** Overlap input. Rotation is one angle in radians. */
/** @typedef {PhysicsQueryOptions2D & {shape: PhysicsQueryShape2D, position: import("../../math/vector2.js").Vector2|[number, number], rotation?: number}} PhysicsOverlapInput2D */
/** Shape cast input. Rotation is one angle in radians. */
/** @typedef {PhysicsQueryOptions2D & {shape: PhysicsQueryShape2D, position: import("../../math/vector2.js").Vector2|[number, number], rotation?: number, displacement: import("../../math/vector2.js").Vector2|[number, number]}} PhysicsShapeCastInput2D */
/** Query hit fields match PhysicsQuery3D. */
/** @typedef {Object} PhysicsQueryHit2D
 * @property {string|number} entityId
 * @property {number} colliderIndex
 * @property {number} distance
 * @property {import("../../math/vector2.js").Vector2} point
 * @property {import("../../math/vector2.js").Vector2} normal
 * @property {boolean} isTrigger
 */

/** Two colliders collide only when each mask includes the other layer, their entities differ, they are not both static, and Box2D defines the shape pair. Segment versus segment has no pair. Queries filter one way with (layerMask & (1 << layer)) !== 0. Tree leaves use categoryBits = (1 << layer) >>> 0. */

/** @returns {Transform2D} A zeroed transform. */
export function CreateTransform2D() {
    return { p: { x: 0, y: 0 }, q: { c: 0, s: 0 } };
}

/** @returns {Aabb2D} A zeroed axis-aligned bounding box. */
export function CreateAabb2D() {
    return {
        lowerBound: { x: 0, y: 0 },
        upperBound: { x: 0, y: 0 },
    };
}

/** @returns {RayCastInput2D} A zeroed ray cast input. */
export function CreateRayCastInput2D() {
    return { origin: { x: 0, y: 0 }, translation: { x: 0, y: 0 }, maxFraction: 0 };
}

/** @returns {ShapeProxy2D} A zeroed shape proxy with eight point slots. */
export function CreateShapeProxy2D() {
    return {
        points: Array.from(
            { length: MaxPolygonVertices2D },
            () => ({ x: 0, y: 0 }),
        ),
        count: 0,
        radius: 0,
    };
}

/** @returns {ShapeCastInput2D} A zeroed shape cast input. */
export function CreateShapeCastInput2D() {
    return {
        proxy: CreateShapeProxy2D(),
        translation: { x: 0, y: 0 },
        maxFraction: 0,
        canEncroach: false,
    };
}

/** @returns {CastOutput2D} A zeroed cast output. */
export function CreateCastOutput2D() {
    return {
        normal: { x: 0, y: 0 },
        point: { x: 0, y: 0 },
        fraction: 0,
        iterations: 0,
        hit: false,
    };
}

/** @returns {MassData2D} Zeroed mass data. */
export function CreateMassData2D() {
    return { mass: 0, center: { x: 0, y: 0 }, rotationalInertia: 0 };
}

/** @returns {SegmentDistanceResult2D} A zeroed segment distance result. */
export function CreateSegmentDistanceResult2D() {
    return {
        closest1: { x: 0, y: 0 },
        closest2: { x: 0, y: 0 },
        fraction1: 0,
        fraction2: 0,
        distanceSquared: 0,
    };
}

/** @returns {SimplexCache2D} A zeroed simplex cache with three indices per shape. */
export function CreateSimplexCache2D() {
    return {
        count: 0,
        indexA: Array(MaxSimplexVertices2D).fill(0),
        indexB: Array(MaxSimplexVertices2D).fill(0),
    };
}

/** @returns {DistanceInput2D} A zeroed distance input. */
export function CreateDistanceInput2D() {
    return {
        proxyA: CreateShapeProxy2D(),
        proxyB: CreateShapeProxy2D(),
        transform: CreateTransform2D(),
        useRadii: false,
    };
}

/** @returns {DistanceOutput2D} A zeroed distance output. */
export function CreateDistanceOutput2D() {
    return {
        pointA: { x: 0, y: 0 },
        pointB: { x: 0, y: 0 },
        normal: { x: 0, y: 0 },
        distance: 0,
        iterations: 0,
        simplexCount: 0,
    };
}

/** @returns {ShapeCastPairInput2D} A zeroed shape cast pair input. */
export function CreateShapeCastPairInput2D() {
    return {
        proxyA: CreateShapeProxy2D(),
        proxyB: CreateShapeProxy2D(),
        transform: CreateTransform2D(),
        translationB: { x: 0, y: 0 },
        maxFraction: 0,
        canEncroach: false,
    };
}

/** @returns {ManifoldPoint2D} A zeroed manifold point. */
export function CreateManifoldPoint2D() {
    return {
        anchorA: { x: 0, y: 0 },
        anchorB: { x: 0, y: 0 },
        separation: 0,
        normalImpulse: 0,
        tangentImpulse: 0,
        totalNormalImpulse: 0,
        normalVelocity: 0,
        baseSeparation: 0,
        id: 0,
        persisted: false,
    };
}

/** @returns {Manifold2D} A zeroed manifold with two point slots. */
export function CreateManifold2D() {
    return {
        normal: { x: 0, y: 0 },
        points: Array.from({ length: MaxManifoldPoints2D }, CreateManifoldPoint2D),
        pointCount: 0,
    };
}

/** @returns {LocalManifoldPoint2D} A zeroed local manifold point. */
export function CreateLocalManifoldPoint2D() {
    return { point: { x: 0, y: 0 }, separation: 0, id: 0 };
}

/** @returns {LocalManifold2D} A zeroed local manifold with two point slots. */
export function CreateLocalManifold2D() {
    return {
        normal: { x: 0, y: 0 },
        points: Array.from({ length: MaxManifoldPoints2D }, CreateLocalManifoldPoint2D),
        pointCount: 0,
    };
}

/** Default 2D world settings. The gravity vector is also frozen. */
export const DefaultWorldSettings2D = Object.freeze({
    gravity: Object.freeze({ x: 0, y: -9.81 }),
    subStepCount: 4,
    contactHertz: 30,
    contactDampingRatio: 10,
    contactSpeed: 3,
    restitutionThreshold: 1,
    restitutionIterations: 2,
    enableRestitutionPropagation: false,
    maximumLinearSpeed: 400,
    enableSleep: true,
    enableWarmStarting: true,
});
