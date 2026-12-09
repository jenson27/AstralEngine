import { Parent } from "../components/parent.js";
import { CharacterController3D } from "../components/character-controller-3d.js";
import { PhysicsBody3D } from "../components/physics-body-3d.js";
import { Transform } from "../components/transform.js";
import { Vector3 } from "../math/vector3.js";
import { ReadVector3 } from "../math/vector-input.js";

import { ProfileScope } from "../diagnostics/profiling/profiler.js";

const UP = Object.freeze(new Vector3(0, 1, 0));
const DISTANCE_EPSILON = 1e-6;
const GROUND_PROBE_DISTANCE = 0.05;
const MAX_MOVE_ITERATIONS = 4;

function GetCapsuleShape(controller) {
    return {
        shape: "capsule",
        radius: controller.radius,
        height: controller.height,
        offset: new Vector3(0, controller.height * 0.5, 0),
    };
}

function GetQueryPosition(position, controller) {
    return position.Add(new Vector3(0, controller.skin, 0));
}

function CreateQueryOptions(entityId) {
    return {
        ignoreEntityId: entityId,
        includeTriggers: false,
    };
}

function ShapeCast(physics, controller, entityId, position, rotation, displacement) {
    return physics.ShapeCast({
        shape: GetCapsuleShape(controller),
        position: GetQueryPosition(position, controller),
        rotation,
        displacement,
        ...CreateQueryOptions(entityId),
    });
}

function Overlap(physics, controller, entityId, position, rotation) {
    return physics.Overlap({
        shape: GetCapsuleShape(controller),
        position: GetQueryPosition(position, controller),
        rotation,
        ...CreateQueryOptions(entityId),
    });
}

function IsWalkable(normal, controller) {
    const minimumUpDot = Math.cos(
        (controller.maxSlopeDegrees * Math.PI) / 180,
    );
    return normal.y >= minimumUpDot;
}

function GetSlideNormal(normal, isWalkable) {
    if (isWalkable || normal.y < 0) {
        return normal;
    }
    return new Vector3(normal.x, 0, normal.z).Normalize(normal);
}

function AdvanceToSkin(position, displacement, hit, skin) {
    const distance = displacement.Length();
    if (distance <= DISTANCE_EPSILON) {
        return { position, remaining: new Vector3(0, 0, 0) };
    }
    const safeDistance = Math.max(0, Math.min(distance, hit.distance - skin));
    const fraction = safeDistance / distance;
    let nextPosition = position.Add(displacement.Scale(fraction));
    if (hit.distance < skin) {
        nextPosition = nextPosition.Add(
            hit.normal.Normalize(UP).Scale(skin - hit.distance),
        );
    }
    return {
        position: nextPosition,
        remaining: displacement.Scale(1 - fraction),
    };
}

function QueuePush(physics, controller, hit, desiredVelocity, pushState) {
    if (
        controller.maxPushImpulse <= 0 ||
        pushState.entities.has(hit.entityId)
    ) {
        return;
    }
    const direction = new Vector3(
        desiredVelocity.x,
        0,
        desiredVelocity.z,
    ).Normalize(new Vector3(0, 0, 0));
    if (direction.Length() <= DISTANCE_EPSILON) {
        return;
    }
    physics.ApplyImpulse(
        hit.entityId,
        direction.Scale(controller.maxPushImpulse),
    );
    pushState.entities.add(hit.entityId);
}

function TryStepUp(
    physics,
    controller,
    entityId,
    position,
    remaining,
    rotation,
) {
    if (controller.stepHeight <= 0) {
        return null;
    }
    const horizontal = new Vector3(remaining.x, 0, remaining.z);
    const horizontalLength = horizontal.Length();
    if (horizontalLength <= DISTANCE_EPSILON) {
        return null;
    }

    let raisedPosition = position.Add(new Vector3(0, controller.stepHeight, 0));
    if (Overlap(physics, controller, entityId, raisedPosition, rotation).length > 0) {
        return null;
    }

    const forwardHit = ShapeCast(
        physics,
        controller,
        entityId,
        raisedPosition,
        rotation,
        horizontal,
    );
    if (forwardHit) {
        if (
            Math.max(0, forwardHit.distance - controller.skin) <=
            DISTANCE_EPSILON
        ) {
            return null;
        }
        const advanced = AdvanceToSkin(
            raisedPosition,
            horizontal,
            forwardHit,
            controller.skin,
        );
        raisedPosition = advanced.position;
    } else {
        raisedPosition = raisedPosition.Add(horizontal);
    }

    const downDistance = controller.stepHeight +
        controller.skin +
        GROUND_PROBE_DISTANCE;
    const downDisplacement = new Vector3(0, -downDistance, 0);
    const groundHit = ShapeCast(
        physics,
        controller,
        entityId,
        raisedPosition,
        rotation,
        downDisplacement,
    );
    if (!groundHit || !IsWalkable(groundHit.normal, controller)) {
        return null;
    }
    return AdvanceToSkin(
        raisedPosition,
        downDisplacement,
        groundHit,
        controller.skin,
    ).position;
}

function ProbeGround(physics, controller, entityId, position, rotation) {
    const distance = controller.skin + GROUND_PROBE_DISTANCE;
    const displacement = new Vector3(0, -distance, 0);
    const hit = ShapeCast(
        physics,
        controller,
        entityId,
        position,
        rotation,
        displacement,
    );
    if (!hit || !IsWalkable(hit.normal, controller)) {
        return { position, isGrounded: false, groundNormal: UP };
    }
    return {
        position: AdvanceToSkin(
            position,
            displacement,
            hit,
            controller.skin,
        ).position,
        isGrounded: true,
        groundNormal: hit.normal.Normalize(UP),
    };
}

function MoveController(
    physics,
    controller,
    entityId,
    transform,
    deltaTime,
    gravity,
) {
    const intent = controller._ConsumeStepIntent();
    const rotation = new Vector3(0, transform.rotation.y, 0);
    const wasGrounded = controller.IsGrounded;
    let verticalVelocity = controller._verticalVelocity;
    if (intent.jumpRequested && wasGrounded) {
        verticalVelocity = intent.jumpSpeed;
    }
    verticalVelocity += gravity.y * deltaTime;

    let position = transform.position.Clone();
    let remaining = new Vector3(
        intent.desiredPlanarVelocity.x * deltaTime,
        verticalVelocity * deltaTime,
        intent.desiredPlanarVelocity.z * deltaTime,
    );
    const pushState = {
        entities: new Set(),
    };

    for (let iteration = 0; iteration < MAX_MOVE_ITERATIONS; iteration += 1) {
        if (remaining.Length() <= DISTANCE_EPSILON) {
            break;
        }
        const hit = ShapeCast(
            physics,
            controller,
            entityId,
            position,
            rotation,
            remaining,
        );
        if (!hit) {
            position = position.Add(remaining);
            remaining = new Vector3(0, 0, 0);
            break;
        }

        const normal = hit.normal.Normalize(UP);
        const isWalkable = IsWalkable(normal, controller);
        QueuePush(
            physics,
            controller,
            hit,
            intent.desiredPlanarVelocity,
            pushState,
        );
        if (!isWalkable && wasGrounded) {
            const steppedPosition = TryStepUp(
                physics,
                controller,
                entityId,
                position,
                remaining,
                rotation,
            );
            if (steppedPosition) {
                position = steppedPosition;
                verticalVelocity = 0;
                remaining = new Vector3(0, 0, 0);
                break;
            }
        }

        const advanced = AdvanceToSkin(
            position,
            remaining,
            hit,
            controller.skin,
        );
        position = advanced.position;
        remaining = advanced.remaining;
        if (normal.y < 0 && verticalVelocity > 0) {
            verticalVelocity = 0;
        }

        const slideNormal = GetSlideNormal(normal, isWalkable);
        const intoSurface = remaining.Dot(slideNormal);
        if (intoSurface < 0) {
            remaining = remaining.Subtract(
                slideNormal.Scale(intoSurface),
            );
        }
        if (advanced.remaining.Length() <= DISTANCE_EPSILON) {
            break;
        }
    }

    const ground = ProbeGround(
        physics,
        controller,
        entityId,
        position,
        rotation,
    );
    position = ground.position;
    const isGrounded = ground.isGrounded;
    if (isGrounded) {
        verticalVelocity = 0;
    }
    transform.position.CopyFrom(position);
    controller._SetStepState(
        verticalVelocity,
        isGrounded,
        ground.groundNormal,
    );
}

/**
 * Moves active `CharacterController3D` entities using physics queries and queues
 * push impulses on dynamic contacts. Expects the physics query snapshot to be
 * synchronized before this system runs (via `physicsSystem.CreateQuerySyncSystem()`).
 */
export class CharacterControllerSystem3D {
    constructor({ physics }) {
        if (
            !physics ||
            typeof physics.ShapeCast !== "function" ||
            typeof physics.Overlap !== "function" ||
            typeof physics.ApplyImpulse !== "function" ||
            typeof physics.GetGravity !== "function"
        ) {
            throw new TypeError(
                "CharacterControllerSystem3D requires physics queries, gravity, and impulses.",
            );
        }
        this._physics = physics;
    }

    FixedUpdate(scene, { deltaTime, profiler }) {
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
            throw new RangeError(
                "Character controller step delta time must be positive.",
            );
        }
        const gravity = ReadVector3(
            this._physics.GetGravity(),
            "Physics world gravity",
        );
        ProfileScope(
            profiler,
            "physics.character-controller",
            () => {
                const entityManager = scene.EntityManager;
                for (const entityId of scene.QueryActive(
                    Transform,
                    CharacterController3D,
                )) {
                    if (entityManager.GetComponent(entityId, PhysicsBody3D)) {
                        throw new Error(
                            `Character controller entity "${entityId}" cannot have a PhysicsBody3D component.`,
                        );
                    }
                    if (entityManager.GetComponent(entityId, Parent)) {
                        throw new Error(
                            `Character controller entity "${entityId}" cannot have a parent.`,
                        );
                    }
                    MoveController(
                        this._physics,
                        entityManager.GetComponent(
                            entityId,
                            CharacterController3D,
                        ),
                        entityId,
                        entityManager.GetComponent(entityId, Transform),
                        deltaTime,
                        gravity,
                    );
                }
            },
            "physics",
        );
    }
}
