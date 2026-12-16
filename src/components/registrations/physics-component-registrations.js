import { GetPhysicsColliderGeometry3D } from "../../physics/3d/physics-domain-3d.js";
import { ReadVector3Array } from "../../math/vector-input.js";

function SerializeColliderShape(shape) {
    const serialized = {
        shape: shape.shape,
        offset: ReadVector3Array(shape.offset, "Collider offset"),
        rotation: ReadVector3Array(shape.rotation, "Collider rotation"),
        friction: shape.friction,
        restitution: shape.restitution,
        isTrigger: shape.isTrigger,
        layer: shape.layer,
        collisionMask: shape.collisionMask,
    };
    if (shape.shape === "sphere") {
        serialized.radius = shape.radius;
    } else if (shape.shape === "box") {
        serialized.halfExtents = ReadVector3Array(
            shape.halfExtents,
            "Collider half extents",
        );
    } else if (shape.physicsAssetId) {
        serialized.physicsAssetId = shape.physicsAssetId;
        serialized.geometryIndex = shape.geometryIndex;
    } else {
        serialized.vertices = shape.vertices.map((vertex) =>
            ReadVector3Array(vertex, "Collider vertex"),
        );
        if (shape.shape === "staticMesh") {
            serialized.indices = [...shape.indices];
        }
    }
    return serialized;
}

export function RegisterPhysicsComponents(registry, sceneComponentMetadata) {
    const ColliderSet3D = sceneComponentMetadata.ColliderSet3D.componentType;
    const CharacterController3D =
        sceneComponentMetadata.CharacterController3D.componentType;
    const PhysicsBody3D = sceneComponentMetadata.PhysicsBody3D.componentType;

    registry.Register(
        sceneComponentMetadata.PhysicsBody3D,
        (data) => new PhysicsBody3D(data),
        {
            Version: 1,
            Serialize: (physicsBody) => ({
                bodyType: physicsBody.bodyType,
                mass: physicsBody.mass,
                linearVelocity: ReadVector3Array(
                    physicsBody.linearVelocity,
                    "Physics body linear velocity",
                ),
                angularVelocity: ReadVector3Array(
                    physicsBody.angularVelocity,
                    "Physics body angular velocity",
                ),
                ccdEnabled: physicsBody.ccdEnabled,
                allowSleep: physicsBody.allowSleep,
            }),
        },
    );

    registry.Register(
        sceneComponentMetadata.ColliderSet3D,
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
        sceneComponentMetadata.CharacterController3D,
        (data) => new CharacterController3D(data),
        {
            Version: 1,
            Serialize: (controller) => controller.Settings,
        },
    );
}
