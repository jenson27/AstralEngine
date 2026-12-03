import { Transform } from "../components/transform.js";
import { AngularVelocity } from "../components/angular-velocity.js";
import { PhysicsBody3D } from "../components/physics-body-3d.js";

function WrapRadians(radians) {
    return Math.atan2(Math.sin(radians), Math.cos(radians));
}

export class AngularVelocitySystem {
    FixedUpdate(scene, { deltaTime }) {
        const entityManager = scene.EntityManager;

        for (const entityId of scene.QueryActive(Transform, AngularVelocity)) {
            if (entityManager.GetComponent(entityId, PhysicsBody3D)) {
                continue;
            }

            const transform = entityManager.GetComponent(entityId, Transform);
            const angularVelocity = entityManager.GetComponent(
                entityId,
                AngularVelocity,
            );

            transform.rotation[0] = WrapRadians(
                transform.rotation[0] + angularVelocity.x * deltaTime,
            );
            transform.rotation[1] = WrapRadians(
                transform.rotation[1] + angularVelocity.y * deltaTime,
            );
            transform.rotation[2] = WrapRadians(
                transform.rotation[2] + angularVelocity.z * deltaTime,
            );
        }
    }
}
