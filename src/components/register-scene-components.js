import { ComponentRegistry } from "../core/ecs/component-registry.js";
import { Transform } from "./transform.js";
import { Parent } from "./parent.js";
import { Camera, ValidateCameraSettings } from "./graphics/camera.js";
import {
    CameraController,
    ValidateCameraControllerSettings,
} from "./graphics/camera-controller.js";
import { MeshRenderer } from "./graphics/mesh-renderer.js";
import { ModelRenderer } from "./graphics/model-renderer.js";
import { DirectionalLight } from "./graphics/directional-light.js";
import { AngularVelocity } from "./angular-velocity.js";
import { ColliderSet3D } from "./collider-set-3d.js";
import { CharacterController3D } from "./character-controller-3d.js";
import { PhysicsBody3D } from "./physics-body-3d.js";
import { SpriteRenderer } from "./graphics/sprite-renderer.js";
import { SpriteAnimator } from "./graphics/sprite-animator.js";
import { SceneComponentMetadata } from "./scene-component-metadata.js";
import { GetPhysicsColliderGeometry3D } from "../physics/3d/shapes/physics-collider-asset-3d.js";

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

function SerializeColliderShape(shape) {
    const serialized = {
        shape: shape.shape,
        offset: ReadVector3(shape.offset, "Collider offset"),
        rotation: ReadVector3(shape.rotation, "Collider rotation"),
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
        );
    } else if (shape.physicsAssetId) {
        serialized.physicsAssetId = shape.physicsAssetId;
        serialized.geometryIndex = shape.geometryIndex;
    } else {
        serialized.vertices = shape.vertices.map((vertex) =>
            ReadVector3(vertex, "Collider vertex"),
        );
        if (shape.shape === "staticMesh") {
            serialized.indices = [...shape.indices];
        }
    }
    return serialized;
}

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

export function CreateSceneComponentRegistry() {
    const registry = new ComponentRegistry();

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
                ),
                rotation: ReadVector3(
                    transform.rotation,
                    "Transform rotation",
                ),
                scale: ReadVector3(transform.scale, "Transform scale"),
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
                ),
                angularVelocity: ReadVector3(
                    physicsBody.angularVelocity,
                    "Physics body angular velocity",
                ),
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

    registry.Register(
        SceneComponentMetadata.Camera,
        (data) => {
            const camera = new Camera();
            camera.SetSettings({
                projectionType: data.projectionType ?? "perspective",
                fieldOfView: data.fieldOfView,
                orthographicSize: data.orthographicSize ?? 5,
                nearPlane: data.nearPlane,
                farPlane: data.farPlane,
            });

            return camera;
        },
        {
            Version: 1,
            Serialize: (camera) => {
                ValidateCameraSettings(camera);
                return {
                    projectionType: camera.projectionType,
                    fieldOfView: camera.fieldOfView,
                    orthographicSize: camera.orthographicSize,
                    nearPlane: camera.nearPlane,
                    farPlane: camera.farPlane,
                };
            },
        },
    );

    registry.Register(
        SceneComponentMetadata.CameraController,
        (data) => new CameraController(data),
        {
            Version: 1,
            Serialize: (cameraController) => {
                ValidateCameraControllerSettings(cameraController);
                return {
                    movementSpeed: cameraController.movementSpeed,
                    runMultiplier: cameraController.runMultiplier,
                    lookSensitivity: cameraController.lookSensitivity,
                    maxPitchRadians: cameraController.maxPitchRadians,
                };
            },
        },
    );

    registry.Register(
        SceneComponentMetadata.DirectionalLight,
        (data) => new DirectionalLight(data),
        {
            Version: 1,
            Serialize: (light) => ({
                direction: ReadVector3(light.Direction, "Directional light direction"),
                color: ReadVector3(light.Color, "Directional light color"),
                intensity: light.Intensity,
            }),
        },
    );

    registry.Register(
        SceneComponentMetadata.MeshRenderer,
        (data, context) => {
            const resolveAssetHandle = context.RequireService(
                "ResolveAssetHandle",
            );
            const meshHandle = resolveAssetHandle(data.meshAssetId, "mesh");
            const mesh = meshHandle.Current;
            let materialHandlesBySlot;

            if (data.defaultMaterialAssetId !== undefined) {
                const defaultMaterialHandle = resolveAssetHandle(
                    data.defaultMaterialAssetId,
                    "material",
                );
                materialHandlesBySlot = Object.fromEntries(
                    mesh.Submeshes.map(({ materialSlot }) => [
                        materialSlot,
                        defaultMaterialHandle,
                    ]),
                );
            } else {
                if (
                    !data.materialsBySlot ||
                    typeof data.materialsBySlot !== "object" ||
                    Array.isArray(data.materialsBySlot)
                ) {
                    throw new TypeError(
                        "Mesh renderer data must define materialsBySlot.",
                    );
                }

                materialHandlesBySlot = Object.fromEntries(
                    Object.entries(data.materialsBySlot).map(
                        ([materialSlot, materialAssetId]) => [
                            materialSlot,
                            resolveAssetHandle(materialAssetId, "material"),
                        ],
                    ),
                );
            }

            return new MeshRenderer(meshHandle, materialHandlesBySlot);
        },
        {
            Version: 1,
            Serialize: (meshRenderer) => {
                const meshAssetId = meshRenderer.MeshHandle.AssetId;

                if (
                    typeof meshAssetId !== "string" ||
                    meshAssetId.trim() === ""
                ) {
                    throw new TypeError(
                        "Mesh asset serializer must return a non-empty ID.",
                    );
                }

                const materialsBySlot = {};

                for (const { materialSlot } of meshRenderer.mesh.Submeshes) {
                    const materialAssetId = meshRenderer
                        .GetMaterialHandleForSlot(materialSlot)
                        .AssetId;

                    if (
                        typeof materialAssetId !== "string" ||
                        materialAssetId.trim() === ""
                    ) {
                        throw new TypeError(
                            "Material asset serializer must return a non-empty ID.",
                        );
                    }

                    materialsBySlot[materialSlot] = materialAssetId;
                }

                return { meshAssetId, materialsBySlot };
            },
        },
    );

    registry.Register(
        SceneComponentMetadata.ModelRenderer,
        (data, context) => {
            const resolveAssetHandle = context.RequireService(
                "ResolveAssetHandle",
            );
            return new ModelRenderer(
                resolveAssetHandle(data.modelAssetId, "model"),
            );
        },
        {
            Version: 1,
            Serialize: (modelRenderer) => {
                const modelAssetId = modelRenderer.ModelHandle.AssetId;
                if (
                    typeof modelAssetId !== "string" ||
                    modelAssetId.trim() === ""
                ) {
                    throw new TypeError(
                        "Model asset serializer must return a non-empty ID.",
                    );
                }

                return { modelAssetId };
            },
        },
    );

    registry.Register(
        SceneComponentMetadata.SpriteRenderer,
        (data) => new SpriteRenderer(data),
        {
            Version: 1,
            Serialize: (spriteRenderer) => ({
                billboardMode: spriteRenderer.billboardMode,
                tint: ReadVector4(spriteRenderer.tint, "Sprite tint"),
                renderOrder: spriteRenderer.renderOrder,
            }),
        },
    );

    registry.Register(
        SceneComponentMetadata.SpriteAnimator,
        (data, context) => {
            const resolveAssetHandle = context.RequireService(
                "ResolveAssetHandle",
            );
            return new SpriteAnimator(
                resolveAssetHandle(
                    data.animationAssetId,
                    "sprite-animation",
                ),
                data.initialClip ?? null,
            );
        },
        {
            Version: 1,
            Serialize: (spriteAnimator) => {
                const data = {
                    animationAssetId: spriteAnimator.AnimationHandle.AssetId,
                };
                if (spriteAnimator.InitialClip !== null) {
                    data.initialClip = spriteAnimator.InitialClip;
                }
                return data;
            },
        },
    );

    return registry;
}

function ReadVector4(value, name) {
    if (
        !Array.isArray(value) ||
        value.length !== 4 ||
        !value.every(Number.isFinite)
    ) {
        throw new TypeError(name + " must contain four finite numbers.");
    }
    return [...value];
}
