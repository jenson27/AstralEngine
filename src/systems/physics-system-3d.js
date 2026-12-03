import { ColliderSet3D } from "../components/collider-set-3d.js";
import { Parent } from "../components/parent.js";
import { PhysicsBody3D } from "../components/physics-body-3d.js";
import { Transform } from "../components/transform.js";
import { IsEntityId } from "../core/ecs/entity-id.js";
import { PhysicsWorld3D } from "../physics/physics-world-3d.js";
import { ProfileScope } from "../diagnostics/profiling/profiler.js";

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

function CollectBodies(scene, entityManager) {
    const bodies = [];

    for (const entityId of scene.QueryActive(
        Transform,
        PhysicsBody3D,
        ColliderSet3D,
    )) {
        if (entityManager.GetComponent(entityId, Parent)) {
            throw new Error(
                `Physics entity "${entityId}" cannot have a parent.`,
            );
        }

        const transform = entityManager.GetComponent(entityId, Transform);
        const physicsBody = entityManager.GetComponent(
            entityId,
            PhysicsBody3D,
        );
        const colliderSet = entityManager.GetComponent(entityId, ColliderSet3D);
        bodies.push({
            entityId,
            bodyType: physicsBody.bodyType,
            mass: physicsBody.mass,
            ccdEnabled: physicsBody.ccdEnabled,
            allowSleep: physicsBody.allowSleep,
            position: transform.position,
            rotation: transform.rotation,
            linearVelocity: physicsBody.linearVelocity,
            angularVelocity: physicsBody.angularVelocity,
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
            PhysicsBody3D,
        );
        transform.position.splice(
            0,
            transform.position.length,
            ...result.position,
        );
        transform.rotation.splice(
            0,
            transform.rotation.length,
            ...result.rotation,
        );
        physicsBody.linearVelocity.splice(
            0,
            physicsBody.linearVelocity.length,
            ...result.linearVelocity,
        );
        physicsBody.angularVelocity.splice(
            0,
            physicsBody.angularVelocity.length,
            ...result.angularVelocity,
        );
    }
}

export class PhysicsSystem3D {
    constructor({ world = new PhysicsWorld3D() } = {}) {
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
            "Raycast",
            "Overlap",
            "ShapeCast",
        ];
        if (
            !world ||
            requiredMethods.some((method) => typeof world[method] !== "function")
        ) {
            throw new TypeError("PhysicsSystem3D requires a physics world.");
        }
        this._world = world;
        this._commands = [];
        this._events = [];
        this.API = Object.freeze({
            ApplyForce: (entityId, force) =>
                this._QueueBodyCommand("apply-force", entityId, force),
            ApplyImpulse: (entityId, impulse) =>
                this._QueueBodyCommand("apply-impulse", entityId, impulse),
            SetLinearVelocity: (entityId, velocity) =>
                this._QueueBodyCommand("set-linear-velocity", entityId, velocity),
            SetAngularVelocity: (entityId, velocity) =>
                this._QueueBodyCommand("set-angular-velocity", entityId, velocity),
            SetGravity: (gravity) => {
                this._commands.push({
                    type: "set-gravity",
                    value: ReadVector3(gravity, "Physics gravity"),
                });
            },
            GetGravity: () => this._ReadGravity(),
            DrainEvents: () => this.DrainEvents(),
            Raycast: (options) => this._world.Raycast(options),
            Overlap: (options) => this._world.Overlap(options),
            ShapeCast: (options) => this._world.ShapeCast(options),
        });
    }

    FixedUpdate(scene, { deltaTime, profiler }) {
        const entityManager = scene.EntityManager;
        const bodies = ProfileScope(
            profiler,
            "physics.body-collect",
            () => CollectBodies(scene, entityManager),
            "physics",
        );
        ProfileScope(
            profiler,
            "physics.body-sync",
            () => this._world.SynchronizeBodies(bodies, deltaTime),
            "physics",
        );
        ProfileScope(
            profiler,
            "physics.command-apply",
            () => this._ApplyCommands(),
            "physics",
        );
        const results = this._world.Step(deltaTime, { profiler });
        this._events = ProfileScope(
            profiler,
            "physics.event-drain",
            () => this._world.DrainEvents(),
            "physics",
        );
        ProfileScope(
            profiler,
            "physics.result-sync",
            () => ApplyResults(entityManager, results),
            "physics",
        );
    }

    DrainEvents() {
        const events = this._events;
        this._events = [];
        return events;
    }

    Shutdown() {
        this._commands.length = 0;
        this._events.length = 0;
        this._world.SynchronizeBodies([]);
    }

    _QueueBodyCommand(type, entityId, value) {
        if (!IsEntityId(entityId)) {
            throw new TypeError("Physics commands need a valid entity ID.");
        }
        this._commands.push({
            type,
            entityId,
            value: ReadVector3(value, `Physics ${type} value`),
        });
    }

    _ReadGravity() {
        for (let index = this._commands.length - 1; index >= 0; index -= 1) {
            const command = this._commands[index];
            if (command.type === "set-gravity") {
                return [...command.value];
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
