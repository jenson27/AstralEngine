import { MeshRenderer } from "../../components/graphics/mesh-renderer.js";
import { ModelRenderer } from "../../components/graphics/model-renderer.js";
import { SpriteAnimator } from "../../components/graphics/sprite-animator.js";
import { SpriteRenderer } from "../../components/graphics/sprite-renderer.js";
import { Transform } from "../../components/transform.js";
import {
    ComputeSpriteBillboard,
    GetBillboardCameraAxes,
    WriteSpriteBillboardCornerInto,
} from "../../graphics/sprite-billboard.js";
import { Bounds3 } from "../../math/bounds3.js";
import { Vector3 } from "../../math/vector3.js";

function GetEnabledComponent(entityManager, entityId, componentType) {
    if (!entityManager.HasComponent(entityId, componentType)) {
        return null;
    }
    if (!entityManager.IsComponentEnabled(entityId, componentType)) {
        return null;
    }
    return entityManager.GetComponent(entityId, componentType);
}

function UnionBounds(bounds, nextBounds) {
    return bounds === null ? nextBounds : Bounds3.Union(bounds, nextBounds);
}

function ComputeSpriteBounds(cameraWorld, spriteRenderer, animator, worldMatrix) {
    const billboard = ComputeSpriteBillboard(
        GetBillboardCameraAxes(cameraWorld),
        spriteRenderer,
        animator.AnimationHandle.Current,
        worldMatrix,
    );
    return Bounds3.FromPoints([
        WriteSpriteBillboardCornerInto(billboard, 0, 0, new Vector3()),
        WriteSpriteBillboardCornerInto(billboard, 1, 0, new Vector3()),
        WriteSpriteBillboardCornerInto(billboard, 1, 1, new Vector3()),
        WriteSpriteBillboardCornerInto(billboard, 0, 1, new Vector3()),
    ]);
}

export function ComputeEntityRenderBounds(scene, entityId, cameraWorld) {
    if (!scene.IsEntityActiveInHierarchy(entityId)) {
        return null;
    }

    const entityManager = scene.EntityManager;
    const transform = entityManager.GetComponent(entityId, Transform);
    if (!transform) {
        return null;
    }

    const meshRenderer = GetEnabledComponent(
        entityManager,
        entityId,
        MeshRenderer,
    );
    let bounds = null;
    if (meshRenderer) {
        bounds = Bounds3.Transform(
            meshRenderer.mesh.LocalBounds,
            transform.WorldMatrix,
        );
    }

    const modelRenderer = GetEnabledComponent(
        entityManager,
        entityId,
        ModelRenderer,
    );
    if (modelRenderer) {
        bounds = UnionBounds(
            bounds,
            Bounds3.Transform(
                modelRenderer.Model.LocalBounds,
                transform.WorldMatrix,
            ),
        );
    }

    const spriteRenderer = GetEnabledComponent(
        entityManager,
        entityId,
        SpriteRenderer,
    );
    const animator = GetEnabledComponent(
        entityManager,
        entityId,
        SpriteAnimator,
    );
    if (spriteRenderer && animator) {
        bounds = UnionBounds(
            bounds,
            ComputeSpriteBounds(
                cameraWorld,
                spriteRenderer,
                animator,
                transform.WorldMatrix,
            ),
        );
    }

    return bounds;
}
