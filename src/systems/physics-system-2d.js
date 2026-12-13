import { CharacterController3D } from "../components/character-controller-3d.js";
import { ColliderSet2D } from "../components/collider-set-2d.js";
import { ColliderSet3D } from "../components/collider-set-3d.js";
import { Parent } from "../components/parent.js";
import { PhysicsBody2D } from "../components/physics-body-2d.js";
import { PhysicsBody3D } from "../components/physics-body-3d.js";
import { Transform } from "../components/transform.js";
import { IsEntityId } from "../core/ecs/entity-id.js";
import { AstralLogger } from "../diagnostics/logger.js";
import { ProfileScope } from "../diagnostics/profiling/profiler.js";
import { Vector2 } from "../math/vector2.js";
import { ReadVector2 } from "../math/vector-input.js";
import { PhysicsWorld2D } from "../physics/2d/physics-world-2d.js";
import { ValidatePhysicsBodyColliderSet2D } from "../physics/2d/physics-entity-rules-2d.js";

function ValidateNoMixedPhysicsComponents(scene, entityManager) {
    const entityIds = new Set([
        ...scene.QueryActive(Transform, PhysicsBody2D),
        ...scene.QueryActive(Transform, ColliderSet2D),
    ]);

    for (const entityId of entityIds) {
        if (
            entityManager.GetComponent(entityId, PhysicsBody3D) ||
            entityManager.GetComponent(entityId, ColliderSet3D) ||
            entityManager.GetComponent(entityId, CharacterController3D)
        ) {
            throw new Error(
                `Physics entity "${entityId}" cannot mix 2D and 3D physics components.`,
            );
        }
    }
}

function CollectBodies(
    scene,
    entityManager,
    {
        skipParented = false,
        validatePhysicsBodyColliders = false,
    } = {},
) {
    const bodies = [];
    ValidateNoMixedPhysicsComponents(scene, entityManager);

    for (const entityId of scene.QueryActive(
        Transform,
        PhysicsBody2D,
        ColliderSet2D,
    )) {
        if (entityManager.GetComponent(entityId, Parent)) {
            if (skipParented) {
                continue;
            }
            throw new Error(
                `Physics entity "${entityId}" cannot have a parent.`,
            );
        }

        const transform = entityManager.GetComponent(entityId, Transform);
        const physicsBody = entityManager.GetComponent(
            entityId,
            PhysicsBody2D,
        );
        const colliderSet = entityManager.GetComponent(entityId, ColliderSet2D);
        if (validatePhysicsBodyColliders) {
            ValidatePhysicsBodyColliderSet2D(
                physicsBody.bodyType,
                colliderSet.shapes,
            );
        }
        bodies.push({
            entityId,
            bodyType: physicsBody.bodyType,
            mass: physicsBody.mass,
            position: new Vector2(
                transform.position.x,
                transform.position.y,
            ),
            rotation: transform.rotation.z,
            linearVelocity: physicsBody.linearVelocity,
            angularVelocity: physicsBody.angularVelocity,
            gravityScale: physicsBody.gravityScale,
            linearDamping: physicsBody.linearDamping,
            angularDamping: physicsBody.angularDamping,
            fixedRotation: physicsBody.fixedRotation,
            allowSleep: physicsBody.allowSleep,
            colliders: colliderSet.shapes,
        });
    }

    return bodies;
}

function ApplyResults(entityManager, results) {
    for (const result of results) {
        const transform = entityManager.GetComponent(
            result.entityId,
            Transform,
        );
        const physicsBody = entityManager.GetComponent(
            result.entityId,
            PhysicsBody2D,
        );
        transform.position.x = result.position.x;
        transform.position.y = result.position.y;
        transform.rotation.z = result.rotation;
        physicsBody.linearVelocity.CopyFrom(result.linearVelocity);
        physicsBody.angularVelocity = result.angularVelocity;
    }
}

/**
 * Synchronizes ECS physics entities with PhysicsWorld2D and steps simulation.
 *
 * Queries through `API` read the world state from `Initialize(scene)` or the
 * last `FixedUpdate()` step. There is no query-sync system because 2D has no
 * character controller.
 */
export class PhysicsSystem2D {
    constructor({ world = new PhysicsWorld2D() } = {}) {
        const requiredMethods = [
            "SynchronizeBodies",
            "Step",
            "ApplyForce",
            "ApplyImpulse",
            "SetLinearVelocity",
            "SetAngularVelocity",
            "SetGravity",
            "GetGravity",
            "DrainEvents",
            "Clear",
            "Raycast",
            "Overlap",
            "ShapeCast",
        ];
        if (
            !world ||
            requiredMethods.some((method) => typeof world[method] !== "function")
        ) {
            throw new TypeError("PhysicsSystem2D requires a physics world.");
        }

        this._world = world;
        this._commands = [];
        this._events = [];
        this.ProfileName = "PhysicsSystem2D";
        this.API = Object.freeze({
            ApplyForce: (entityId, force) =>
                this._QueueBodyCommand("apply-force", entityId, force),
            ApplyImpulse: (entityId, impulse) =>
                this._QueueBodyCommand("apply-impulse", entityId, impulse),
            SetLinearVelocity: (entityId, velocity) =>
                this._QueueBodyCommand(
                    "set-linear-velocity",
                    entityId,
                    velocity,
                ),
            SetAngularVelocity: (entityId, velocity) =>
                this._QueueBodyCommand(
                    "set-angular-velocity",
                    entityId,
                    velocity,
                ),
            SetGravity: (gravity) => {
                this._commands.push({
                    type: "set-gravity",
                    value: ReadVector2(gravity, "Physics gravity"),
                });
            },
            GetGravity: () => this._ReadGravity(),
            DrainEvents: () => this.DrainEvents(),
            Raycast: (options) => this._world.Raycast(options),
            Overlap: (options) => this._world.Overlap(options),
            ShapeCast: (options) => this._world.ShapeCast(options),
        });
    }

    Initialize(scene) {
        this._SynchronizeSceneBodies(scene, null, null, {
            skipParented: true,
            validatePhysicsBodyColliders: true,
        });
    }

    FixedUpdate(scene, { deltaTime, profiler = null } = {}) {
        try {
            this._SynchronizeSceneBodies(scene, deltaTime, profiler);
            ProfileScope(
                profiler,
                "physics2d.command-apply",
                () => this._ApplyCommands(),
                "physics",
            );
            const results = this._world.Step(deltaTime, { profiler });
            this._events = ProfileScope(
                profiler,
                "physics2d.event-drain",
                () => this._world.DrainEvents(),
                "physics",
            );
            ProfileScope(
                profiler,
                "physics2d.result-sync",
                () => ApplyResults(scene.EntityManager, results),
                "physics",
            );
        } catch (error) {
            const isError = error instanceof Error;
            AstralLogger.Error("Physics 2D step failed.", {
                errorMessage: isError ? error.message : String(error),
                errorStack: isError ? error.stack ?? null : null,
            });
            throw error;
        }
    }

    DrainEvents() {
        const events = this._events;
        this._events = [];
        return events;
    }

    Shutdown() {
        this._commands.length = 0;
        this._events.length = 0;
        this._world.Clear();
    }

    _SynchronizeSceneBodies(scene, deltaTime, profiler, options) {
        const entityManager = scene.EntityManager;
        const bodies = ProfileScope(
            profiler,
            "physics2d.body-collect",
            () => CollectBodies(scene, entityManager, options),
            "physics",
        );
        ProfileScope(
            profiler,
            "physics2d.body-sync",
            () => this._world.SynchronizeBodies(bodies, deltaTime),
            "physics",
        );
    }

    _QueueBodyCommand(type, entityId, value) {
        if (!IsEntityId(entityId)) {
            throw new TypeError("Physics commands need a valid entity ID.");
        }
        const queuedValue =
            type === "set-angular-velocity"
                ? value
                : ReadVector2(value, `Physics ${type} value`);
        if (
            type === "set-angular-velocity" &&
            !Number.isFinite(queuedValue)
        ) {
            throw new TypeError(
                "Physics angular velocity must be a finite number.",
            );
        }
        this._commands.push({
            type,
            entityId,
            value: queuedValue,
        });
    }

    _ReadGravity() {
        for (let index = this._commands.length - 1; index >= 0; index -= 1) {
            const command = this._commands[index];
            if (command.type === "set-gravity") {
                return command.value.Clone();
            }
        }
        return this._world.GetGravity();
    }

    _ApplyCommands() {
        const commands = this._commands;
        this._commands = [];
        for (const command of commands) {
            switch (command.type) {
                case "apply-force":
                    this._world.ApplyForce(command.entityId, command.value);
                    break;
                case "apply-impulse":
                    this._world.ApplyImpulse(command.entityId, command.value);
                    break;
                case "set-linear-velocity":
                    this._world.SetLinearVelocity(
                        command.entityId,
                        command.value,
                    );
                    break;
                case "set-angular-velocity":
                    this._world.SetAngularVelocity(
                        command.entityId,
                        command.value,
                    );
                    break;
                case "set-gravity":
                    this._world.SetGravity(command.value);
                    break;
                default:
                    throw new Error(`Unknown Physics command "${command.type}".`);
            }
        }
    }
}
