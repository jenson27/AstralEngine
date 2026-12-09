import { Camera, ValidateCameraSettings } from "../graphics/camera.js";
import {
    CameraController,
    ValidateCameraControllerSettings,
} from "../graphics/camera-controller.js";
import { MeshRenderer } from "../graphics/mesh-renderer.js";
import { ModelRenderer } from "../graphics/model-renderer.js";
import { DirectionalLight } from "../graphics/directional-light.js";
import { SpriteRenderer } from "../graphics/sprite-renderer.js";
import { SpriteAnimator } from "../graphics/sprite-animator.js";
import { SceneComponentMetadata } from "../scene-component-metadata.js";
import { ReadColor3, ReadVector3, ReadVector4 } from "../../math/vector-input.js";

export function RegisterGraphicsComponents(registry) {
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
                direction: ReadVector3(light.Direction, "Directional light direction").ToArray(),
                color: ReadColor3(light.Color, "Directional light color"),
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
}
