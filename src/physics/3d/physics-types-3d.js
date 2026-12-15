/** Shared JSDoc types for the 3D physics modules. */

/** A 3D vector value. */
/** @typedef {{x: number, y: number, z: number}} Vector3Like3D */
/** A vector input accepted by physics settings and queries. */
/** @typedef {Vector3Like3D | [number, number, number]} Vector3Input3D */
/** A quaternion value. */
/** @typedef {{x: number, y: number, z: number, w: number}} QuaternionLike3D */
/** A 3×3 matrix value. */
/** @typedef {{elements: ArrayLike<number>}} Matrix3Like3D */

/** @typedef {"static"|"dynamic"|"kinematic"} PhysicsBodyType3D */

/** PhysicsBody3D component settings. */
/** @typedef {Object} PhysicsBody3DSettings
 * @property {PhysicsBodyType3D} bodyType
 * @property {number} mass
 * @property {Vector3Input3D} [linearVelocity]
 * @property {Vector3Input3D} [angularVelocity]
 * @property {boolean} [ccdEnabled]
 * @property {boolean} [allowSleep]
 */

/** Shared authoring fields for one collider shape. */
/** @typedef {Object} ColliderShapeCommon3D
 * @property {Vector3Input3D} [offset]
 * @property {Vector3Input3D} [rotation] Euler angles in radians.
 * @property {number} [friction]
 * @property {number} [restitution]
 * @property {boolean} [isTrigger]
 * @property {number} [layer]
 * @property {number} [collisionMask]
 * @property {string} [physicsAssetId]
 * @property {number} [geometryIndex]
 * @property {Object} [physicsAssetHandle] Runtime handle for cooked geometry.
 */

/** @typedef {ColliderShapeCommon3D & {shape: "sphere", radius: number}} SphereColliderShape3D */
/** @typedef {ColliderShapeCommon3D & {shape: "box", halfExtents: Vector3Input3D}} BoxColliderShape3D */
/** @typedef {ColliderShapeCommon3D & {shape: "convex", vertices?: Vector3Input3D[]}} ConvexColliderShape3D */
/** @typedef {ColliderShapeCommon3D & {shape: "staticMesh", vertices?: Vector3Input3D[], indices?: number[]}} StaticMeshColliderShape3D */
/** One collider shape accepted by ColliderSet3D. */
/** @typedef {SphereColliderShape3D|BoxColliderShape3D|ConvexColliderShape3D|StaticMeshColliderShape3D} PhysicsColliderShape3D */

/** Normalized collider data stored by a runtime body. */
/** @typedef {Object} PhysicsCollider3D
 * @property {"sphere"|"box"|"convex"|"staticMesh"} shape
 * @property {Vector3Like3D} offset
 * @property {Vector3Like3D} rotation
 * @property {number} friction
 * @property {number} restitution
 * @property {boolean} isTrigger
 * @property {number} layer
 * @property {number} collisionMask
 * @property {number} [radius]
 * @property {Vector3Like3D} [halfExtents]
 * @property {Vector3Like3D[]} [vertices]
 * @property {number[]} [indices]
 * @property {Object} [cookedGeometry]
 */

/** Physics body fields before normalization by the world. */
/** @typedef {Object} PhysicsBodyDescriptorInput3D
 * @property {string} entityId
 * @property {PhysicsBodyType3D} bodyType
 * @property {number} mass
 * @property {Vector3Input3D} position
 * @property {Vector3Input3D} [rotation] Euler angles in radians.
 * @property {Vector3Input3D} [linearVelocity]
 * @property {Vector3Input3D} [angularVelocity]
 * @property {boolean} [ccdEnabled]
 * @property {boolean} [allowSleep]
 * @property {ReadonlyArray<PhysicsColliderShape3D>} colliders
 */

/** Normalized descriptor consumed when a body enters or synchronizes with the world. */
/** @typedef {Object} PhysicsBodyDescriptor3D
 * @property {string} entityId
 * @property {PhysicsBodyType3D} bodyType
 * @property {number} mass
 * @property {boolean} ccdEnabled
 * @property {boolean} allowSleep
 * @property {Vector3Like3D} position
 * @property {QuaternionLike3D} rotation
 * @property {Vector3Like3D} linearVelocity
 * @property {Vector3Like3D} angularVelocity
 * @property {PhysicsCollider3D[]} colliders
 * @property {ReadonlyArray<PhysicsColliderShape3D>} colliderDefinitions
 * @property {boolean} colliderDataChanged
 */

/** Runtime rigid body state held by PhysicsWorld3D. */
/** @typedef {Object} PhysicsRuntimeBody3D
 * @property {string} entityId
 * @property {PhysicsBodyType3D} bodyType
 * @property {number} mass
 * @property {boolean} ccdEnabled
 * @property {boolean} allowSleep
 * @property {boolean} sleeping
 * @property {number} sleepTimer
 * @property {Vector3Like3D} position Center of mass in world space.
 * @property {QuaternionLike3D} rotation
 * @property {Vector3Like3D} linearVelocity
 * @property {Vector3Like3D} angularVelocity
 * @property {Vector3Like3D} force
 * @property {PhysicsCollider3D[]} colliders
 * @property {ReadonlyArray<PhysicsColliderShape3D>} colliderDefinitions
 * @property {Vector3Like3D} localCenterOfMass
 * @property {number} inverseMass
 * @property {Matrix3Like3D} inverseInertiaLocal
 * @property {Matrix3Like3D} inverseInertiaWorld
 */

/** Mass properties computed from a body's colliders. */
/** @typedef {Object} PhysicsMassProperties3D
 * @property {Vector3Like3D} localCenterOfMass
 * @property {Matrix3Like3D} inverseInertiaLocal
 */

/** One contact point passed from collision detection to the solver. */
/** @typedef {Object} PhysicsContact3D
 * @property {string} key
 * @property {PhysicsRuntimeBody3D} left
 * @property {PhysicsRuntimeBody3D} right
 * @property {number} colliderA
 * @property {number} colliderB
 * @property {Vector3Like3D} normal
 * @property {Vector3Like3D} point
 * @property {number} penetration
 * @property {number} friction
 * @property {number} restitution
 * @property {boolean} isTrigger
 * @property {number} manifoldPointCount
 * @property {Vector3Like3D} [leftAnchor]
 * @property {Vector3Like3D} [rightAnchor]
 * @property {number} [normalImpulse]
 * @property {Vector3Like3D} [tangentImpulse]
 */

/** Contact or trigger event emitted by PhysicsWorld3D. */
/** @typedef {Object} PhysicsCollisionEvent3D
 * @property {"contact-begin"|"contact-stay"|"contact-end"|"trigger-begin"|"trigger-stay"|"trigger-end"} type
 * @property {string} entityA
 * @property {string} entityB
 * @property {number} colliderA
 * @property {number} colliderB
 * @property {Vector3Like3D} normal
 * @property {{position: Vector3Like3D, penetration: number}[]} points
 */

/** Shared filters for physics queries. */
/** @typedef {Object} PhysicsQueryOptions3D
 * @property {number} [layerMask]
 * @property {boolean} [includeTriggers]
 * @property {string|null} [ignoreEntityId]
 */

/** A point, sphere, box, convex, or capsule shape accepted by queries. */
/** @typedef {{shape: "point"}|SphereColliderShape3D|BoxColliderShape3D|ConvexColliderShape3D|({shape: "capsule", radius: number, height: number} & ColliderShapeCommon3D)} PhysicsQueryShape3D */
/** @typedef {PhysicsQueryOptions3D & {origin: Vector3Input3D, direction: Vector3Input3D, maxDistance: number}} PhysicsRaycastInput3D */
/** @typedef {PhysicsQueryOptions3D & {shape: PhysicsQueryShape3D, position: Vector3Input3D, rotation?: Vector3Input3D}} PhysicsOverlapInput3D */
/** @typedef {PhysicsQueryOptions3D & {shape: PhysicsQueryShape3D, position: Vector3Input3D, rotation?: Vector3Input3D, displacement: Vector3Input3D}} PhysicsShapeCastInput3D */

/** Result returned by raycast, overlap, and shape-cast queries. */
/** @typedef {Object} PhysicsQueryHit3D
 * @property {string} entityId
 * @property {number} colliderIndex
 * @property {number} distance
 * @property {Vector3Like3D} point
 * @property {Vector3Like3D} normal
 * @property {boolean} isTrigger
 */

/** Settings accepted by PhysicsWorld3D. */
/** @typedef {Object} PhysicsWorldSettings3D
 * @property {Vector3Input3D} [gravity]
 */

/** Result for one body after a world step. */
/** @typedef {Object} PhysicsStepResult3D
 * @property {string} entityId
 * @property {Vector3Like3D} position
 * @property {Vector3Like3D} rotation Euler angles in radians.
 * @property {Vector3Like3D} linearVelocity
 * @property {Vector3Like3D} angularVelocity
 */
