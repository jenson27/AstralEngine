// RenderSystem is the ECS system that turns entity components into things the renderer can draw.

import { Transform } from "../components/transform.js";
import { Camera } from "../components/graphics/camera.js";
import { DirectionalLight } from "../components/graphics/directional-light.js";
import { MeshRenderer } from "../components/graphics/mesh-renderer.js";
import { ModelRenderer } from "../components/graphics/model-renderer.js";
import { SpriteRenderer } from "../components/graphics/sprite-renderer.js";
import { SpriteAnimator } from "../components/graphics/sprite-animator.js";
import { Matrix4 } from "../math/matrix4.js";
import { Vector3 } from "../math/vector3.js";

const DEFAULT_LIGHTING = Object.freeze({
    direction: Object.freeze(new Vector3(0.4, 0.8, 0.45)),
    color: Object.freeze([1, 1, 1]),
    intensity: 3,
});

function NormalizeVector3(vector, fallback) {
    const length = Math.hypot(vector.x, vector.y, vector.z);
    if (!Number.isFinite(length) || length < 1e-8) {
        return fallback.Clone();
    }
    return new Vector3(
        vector.x / length,
        vector.y / length,
        vector.z / length,
    );
}

function AppendMeshRenderItems(scene, entityManager, renderItems) {
    for (const entityId of scene.QueryActive(Transform, MeshRenderer)) {
        const transform = entityManager.GetComponent(entityId, Transform);
        const meshRenderer = entityManager.GetComponent(
            entityId,
            MeshRenderer,
        );

        renderItems.push({
            mesh: meshRenderer.mesh,
            materialsBySlot: meshRenderer.MaterialsBySlot,
            modelMatrix: transform.WorldMatrix,
        });
    }
}

function AppendModelRenderItems(scene, entityManager, renderItems, profiler) {
    for (const entityId of scene.QueryActive(Transform, ModelRenderer)) {
        const transform = entityManager.GetComponent(entityId, Transform);
        const modelRenderer = entityManager.GetComponent(
            entityId,
            ModelRenderer,
        );

        const profilerScope =
            profiler?.BeginScope(
                `ModelRenderer:${modelRenderer.ModelHandle.AssetId}`,
                "asset",
            ) ?? null;
        try {
            for (const primitive of modelRenderer.Model.Primitives) {
                const modelMatrix = new Matrix4();
                transform.WorldMatrix.MultiplyInto(
                    primitive.transform,
                    modelMatrix,
                );
                renderItems.push({
                    mesh: primitive.mesh,
                    materialsBySlot: { default: primitive.material },
                    modelMatrix,
                });
            }
        } finally {
            profiler?.EndScope(profilerScope);
        }
    }
}

function BuildSpriteRenderItems(
    scene,
    entityManager,
    cameraWorld,
    cameraPosition,
) {
    const cameraRight = NormalizeVector3(
        new Vector3(
            cameraWorld.elements[0],
            cameraWorld.elements[1],
            cameraWorld.elements[2],
        ),
        new Vector3(1, 0, 0),
    );
    const cameraUp = NormalizeVector3(
        new Vector3(
            cameraWorld.elements[4],
            cameraWorld.elements[5],
            cameraWorld.elements[6],
        ),
        new Vector3(0, 1, 0),
    );
    const cameraForward = NormalizeVector3(
        new Vector3(
            -cameraWorld.elements[8],
            -cameraWorld.elements[9],
            -cameraWorld.elements[10],
        ),
        new Vector3(0, 0, -1),
    );
    const spriteRenderItems = [];

    for (const entityId of scene.QueryActive(
        Transform,
        SpriteRenderer,
        SpriteAnimator,
    )) {
        const transform = entityManager.GetComponent(entityId, Transform);
        const spriteRenderer = entityManager.GetComponent(
            entityId,
            SpriteRenderer,
        );
        const animator = entityManager.GetComponent(entityId, SpriteAnimator);
        const animation = animator.AnimationHandle.Current;
        const frameIndex = animator.CurrentFrameIndex;
        const modelMatrix = transform.WorldMatrix;
        let right = cameraRight;
        let up = cameraUp;
        if (spriteRenderer.billboardMode === "cylindrical") {
            right = NormalizeVector3(
                new Vector3(cameraRight.x, 0, cameraRight.z),
                new Vector3(1, 0, 0),
            );
            up = new Vector3(0, 1, 0);
        }
        const position = new Vector3(
            modelMatrix.elements[12],
            modelMatrix.elements[13],
            modelMatrix.elements[14],
        );
        const scaleX = Math.hypot(
            modelMatrix.elements[0],
            modelMatrix.elements[1],
            modelMatrix.elements[2],
        );
        const scaleY = Math.hypot(
            modelMatrix.elements[4],
            modelMatrix.elements[5],
            modelMatrix.elements[6],
        );
        const offset = new Vector3(
            position.x - cameraPosition.x,
            position.y - cameraPosition.y,
            position.z - cameraPosition.z,
        );
        spriteRenderItems.push({
            entityId,
            texture: animation.Texture,
            uvRect: animation.GetFrameUv(frameIndex),
            position,
            right,
            up,
            width:
                (animation.Grid.frameWidth / animation.PixelsPerUnit) *
                scaleX,
            height:
                (animation.Grid.frameHeight / animation.PixelsPerUnit) *
                scaleY,
            pivot: animation.Pivot,
            tint: spriteRenderer.tint,
            renderOrder: spriteRenderer.renderOrder,
            depth:
                offset.x * cameraForward.x +
                offset.y * cameraForward.y +
                offset.z * cameraForward.z,
        });
    }
    spriteRenderItems.sort(
        (left, right) =>
            right.depth - left.depth ||
            left.renderOrder - right.renderOrder ||
            left.entityId.localeCompare(right.entityId),
    );
    return spriteRenderItems;
}

function FindDirectionalLight(scene, entityManager) {
    let directionalLightId = null;
    for (const entityId of scene.QueryActive(DirectionalLight)) {
        directionalLightId = entityId;
        break;
    }
    return directionalLightId
        ? entityManager.GetComponent(directionalLightId, DirectionalLight)
        : DEFAULT_LIGHTING;
}

export class RenderSystem {
    constructor(renderer) {
        if (!renderer || typeof renderer.SetRenderItems !== "function") {
            throw new TypeError(
                "RenderSystem requires a renderer with SetRenderItems.",
            );
        }

        this._renderer = renderer;
    }

    PrepareRender(scene, { aspectRatio, profiler }) {
        const entityManager = scene.EntityManager;
        const cameraEntity = scene.ActiveCameraEntityId;
        const camera = entityManager.GetComponent(cameraEntity, Camera);
        const cameraTransform = entityManager.GetComponent(
            cameraEntity,
            Transform,
        );

        if (!camera || !cameraTransform) {
            throw new Error(
                "The active camera entity needs Camera and Transform.",
            );
        }

        const cameraMatrices = camera.UpdateMatricesFromWorldMatrix(
            cameraTransform.WorldMatrix,
            aspectRatio,
        );
        const renderItems = [];
        AppendMeshRenderItems(scene, entityManager, renderItems);
        AppendModelRenderItems(scene, entityManager, renderItems, profiler);

        const cameraWorld = cameraTransform.WorldMatrix;
        const cameraPosition = new Vector3(
            cameraWorld.elements[12],
            cameraWorld.elements[13],
            cameraWorld.elements[14],
        );
        const spriteRenderItems = BuildSpriteRenderItems(
            scene,
            entityManager,
            cameraWorld,
            cameraPosition,
        );

        const directionalLight = FindDirectionalLight(scene, entityManager);
        this._renderer.SetRenderItems(
            renderItems,
            cameraMatrices.viewMatrix,
            cameraMatrices.projectionMatrix,
            {
                direction: directionalLight.Direction ?? directionalLight.direction,
                color: directionalLight.Color ?? directionalLight.color,
                intensity: directionalLight.Intensity ?? directionalLight.intensity,
                cameraPosition,
            },
            spriteRenderItems,
        );
    }
}
