import { ModelAnimator } from "../components/graphics/model-animator.js";

export class ModelAnimationSnapshotSystem {
    FixedUpdate(scene) {
        const entityManager = scene.EntityManager;
        for (const entityId of entityManager.Query(ModelAnimator)) {
            entityManager
                .GetComponent(entityId, ModelAnimator)
                .CapturePrevious();
        }
    }
}
