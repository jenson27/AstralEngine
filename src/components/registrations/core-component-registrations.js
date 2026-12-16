import { ReadVector3, ReadVector3Array } from "../../math/vector-input.js";

function ValidateAngularVelocity(angularVelocity) {
    if (
        ![
            angularVelocity.x,
            angularVelocity.y,
            angularVelocity.z,
        ].every(Number.isFinite)
    ) {
        throw new TypeError("Angular velocity values must be finite.");
    }
}

export function RegisterCoreComponents(registry, sceneComponentMetadata) {
    const Transform = sceneComponentMetadata.Transform.componentType;
    const Parent = sceneComponentMetadata.Parent.componentType;
    const AngularVelocity =
        sceneComponentMetadata.AngularVelocity.componentType;

    registry.Register(
        sceneComponentMetadata.Transform,
        (data) => {
            const transform = new Transform();
            transform.position = ReadVector3(
                data.position,
                "Transform position",
            );
            transform.rotation = ReadVector3(
                data.rotation,
                "Transform rotation",
            );
            transform.scale = ReadVector3(data.scale, "Transform scale");
            return transform;
        },
        {
            Version: 1,
            Serialize: (transform) => ({
                position: ReadVector3Array(transform.position, "Transform position"),
                rotation: ReadVector3Array(transform.rotation, "Transform rotation"),
                scale: ReadVector3Array(transform.scale, "Transform scale"),
            }),
        },
    );

    registry.Register(
        sceneComponentMetadata.Parent,
        (data) => new Parent(data.parentEntityId),
        {
            Version: 1,
            Serialize: (parent) => ({
                parentEntityId: parent.ParentEntityId,
            }),
        },
    );

    registry.Register(
        sceneComponentMetadata.AngularVelocity,
        (data) => new AngularVelocity(data.x, data.y, data.z),
        {
            Version: 1,
            Serialize: (angularVelocity) => {
                ValidateAngularVelocity(angularVelocity);
                return {
                    x: angularVelocity.x,
                    y: angularVelocity.y,
                    z: angularVelocity.z,
                };
            },
        },
    );
}
