import { ColliderSet3D } from "../collider-set-3d.js";
import { CharacterController3D } from "../character-controller-3d.js";
import { PhysicsBody3D } from "../physics-body-3d.js";
import { SceneComponentMetadata } from "../scene-component-metadata.js";
import { GetPhysicsColliderGeometry3D } from "../../physics/3d/physics-domain-3d.js";
import { ReadVector3 } from "../../math/vector-input.js";

function SerializeColliderShape(shape) {
    const serialized = {
        shape: shape.shape,
        offset: ReadVector3(shape.offset, "Collider offset").ToArray(),
        rotation: ReadVector3(shape.rotation, "Collider rotation").ToArray(),
        friction: shape.friction,
        restitution: shape.restitution,
        isTrigger: shape.isTrigger,
        layer: shape.layer,
        collisionMask: shape.collisionMask,
    };
    if (shape.shape === "sphere") {
        serialized.radius = shape.radius;
    } else if (shape.shape === "box") {
        serialized.halfExtents = ReadVector3(
            shape.halfExtents,
            "Collider half extents",
        ).ToArray();
    } else if (shape.physicsAssetId) {
        serialized.physicsAssetId = shape.physicsAssetId;
        serialized.geometryIndex = shape.geometryIndex;
    } else {
        serialized.vertices = shape.vertices.map((vertex) =>
            ReadVector3(vertex, "Collider vertex").ToArray(),
        );
        if (shape.shape === "staticMesh") {
            serialized.indices = [...shape.indices];
        }
    }
    return serialized;
}

export function RegisterPhysicsComponents(registry) {
    registry.Register(
        SceneComponentMetadata.PhysicsBody3D,
        (data) => new PhysicsBody3D(data),
        {
            Version: 1,
            Serialize: (physicsBody) => ({
                bodyType: physicsBody.bodyType,
                mass: physicsBody.mass,
                linearVelocity: ReadVector3(
                    physicsBody.linearVelocity,
                    "Physics body linear velocity",
                ).ToArray(),
                angularVelocity: ReadVector3(
                    physicsBody.angularVelocity,
                    "Physics body angular velocity",
                ).ToArray(),
                ccdEnabled: physicsBody.ccdEnabled,
                allowSleep: physicsBody.allowSleep,
            }),
        },
    );

    registry.Register(
        SceneComponentMetadata.ColliderSet3D,
        (data, context) => {
            const shapes = data.shapes.map((shape) => {
                if (shape.physicsAssetId === undefined) {
                    return shape;
                }
                const assetHandle = context.RequireService(
                    "ResolveAssetHandle",
                )(shape.physicsAssetId, "physics-collider");
                GetPhysicsColliderGeometry3D(
                    assetHandle.Current,
                    shape.shape,
                    shape.geometryIndex,
                );
                return { ...shape, physicsAssetHandle: assetHandle };
            });
            return new ColliderSet3D(shapes);
        },
        {
            Version: 1,
            Serialize: (colliderSet) => ({
                shapes: colliderSet.shapes.map(SerializeColliderShape),
            }),
        },
    );

    registry.Register(
        SceneComponentMetadata.CharacterController3D,
        (data) => new CharacterController3D(data),
        {
            Version: 1,
            Serialize: (controller) => controller.Settings,
        },
    );
}
