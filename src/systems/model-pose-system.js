import { ModelAnimator } from "../components/graphics/model-animator.js";
import { ModelRenderer } from "../components/graphics/model-renderer.js";
import { Transform } from "../components/transform.js";

export class ModelPoseSystem {
    PrepareRender(scene, { interpolationAlpha }) {
        const entityManager = scene.EntityManager;
        for (const entityId of scene.QueryActive(
            Transform,
            ModelRenderer,
            ModelAnimator,
        )) {
            const modelRenderer = entityManager.GetComponent(
                entityId,
                ModelRenderer,
            );
            const animator = entityManager.GetComponent(entityId, ModelAnimator);
            animator.EvaluatePose(modelRenderer.Model, interpolationAlpha);
        }
    }
}
