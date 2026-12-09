import { Transform } from "../transform.js";
import { Parent } from "../parent.js";
import { AngularVelocity } from "../angular-velocity.js";
import { SceneComponentMetadata } from "../scene-component-metadata.js";
import { ReadVector3 } from "../../math/vector-input.js";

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

export function RegisterCoreComponents(registry) {
    registry.Register(
        SceneComponentMetadata.Transform,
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
                position: ReadVector3(
                    transform.position,
                    "Transform position",
                ).ToArray(),
                rotation: ReadVector3(
                    transform.rotation,
                    "Transform rotation",
                ).ToArray(),
                scale: ReadVector3(transform.scale, "Transform scale").ToArray(),
            }),
        },
    );

    registry.Register(
        SceneComponentMetadata.Parent,
        (data) => new Parent(data.parentEntityId),
        {
            Version: 1,
            Serialize: (parent) => ({
                parentEntityId: parent.ParentEntityId,
            }),
        },
    );

    registry.Register(
        SceneComponentMetadata.AngularVelocity,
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
