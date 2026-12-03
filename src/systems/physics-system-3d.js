import { ColliderSet3D } from "../components/collider-set-3d.js";
import { Parent } from "../components/parent.js";
import { PhysicsBody3D } from "../components/physics-body-3d.js";
import { Transform } from "../components/transform.js";
import { PhysicsWorld3D } from "../physics/physics-world-3d.js";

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
        if (
            !world ||
            typeof world.SynchronizeBodies !== "function" ||
            typeof world.Step !== "function"
        ) {
            throw new TypeError("PhysicsSystem3D requires a physics world.");
        }
        this._world = world;
    }

    FixedUpdate(scene, { deltaTime }) {
        const entityManager = scene.EntityManager;
        const bodies = CollectBodies(scene, entityManager);
        this._world.SynchronizeBodies(bodies);
        const results = this._world.Step(deltaTime);
        ApplyResults(entityManager, results);
    }
}
