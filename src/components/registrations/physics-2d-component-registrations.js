import { ColliderSet2D } from "../collider-set-2d.js";
import { PhysicsBody2D } from "../physics-body-2d.js";
import { SceneComponentMetadata } from "../scene-component-metadata.js";
import { ReadVector2Array } from "../../math/vector-input.js";

function SerializeColliderShape2D(shape) {
    const serialized = {
        shape: shape.shape,
        offset: ReadVector2Array(shape.offset, "Collider offset"),
        rotation: shape.rotation,
        friction: shape.friction,
        restitution: shape.restitution,
        isTrigger: shape.isTrigger,
        layer: shape.layer,
        collisionMask: shape.collisionMask,
    };

    if (shape.shape === "circle") {
        serialized.radius = shape.radius;
    } else if (shape.shape === "capsule") {
        serialized.center1 = ReadVector2Array(shape.center1, "Collider center 1");
        serialized.center2 = ReadVector2Array(shape.center2, "Collider center 2");
        serialized.radius = shape.radius;
    } else if (shape.shape === "box") {
        serialized.halfExtents = ReadVector2Array(
            shape.halfExtents,
            "Collider half extents",
        );
        serialized.radius = shape.radius;
    } else if (shape.shape === "polygon") {
        serialized.vertices = shape.vertices.map((vertex) =>
            ReadVector2Array(vertex, "Collider vertex"),
        );
        serialized.radius = shape.radius;
    } else if (shape.shape === "segment") {
        serialized.point1 = ReadVector2Array(shape.point1, "Collider point 1");
        serialized.point2 = ReadVector2Array(shape.point2, "Collider point 2");
    }

    return serialized;
}

export function RegisterPhysics2DComponents(registry) {
    registry.Register(
        SceneComponentMetadata.PhysicsBody2D,
        (data) => new PhysicsBody2D(data),
        {
            Version: 1,
            Serialize: (physicsBody) => ({
                bodyType: physicsBody.bodyType,
                mass: physicsBody.mass,
                linearVelocity: ReadVector2Array(
                    physicsBody.linearVelocity,
                    "Physics body linear velocity",
                ),
                angularVelocity: physicsBody.angularVelocity,
                gravityScale: physicsBody.gravityScale,
                linearDamping: physicsBody.linearDamping,
                angularDamping: physicsBody.angularDamping,
                fixedRotation: physicsBody.fixedRotation,
                allowSleep: physicsBody.allowSleep,
            }),
        },
    );

    registry.Register(
        SceneComponentMetadata.ColliderSet2D,
        (data) => new ColliderSet2D(data.shapes),
        {
            Version: 1,
            Serialize: (colliderSet) => ({
                shapes: colliderSet.shapes.map(SerializeColliderShape2D),
            }),
        },
    );
}
