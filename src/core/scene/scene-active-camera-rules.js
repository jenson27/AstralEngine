import { IsEntityId } from "../ecs/entity-id.js";
import { FindActiveCameraScaleViolation } from "./active-camera-scale-rule.js";
import { Camera } from "../../components/graphics/camera.js";
import { Transform } from "../../components/transform.js";

export class SceneActiveCameraRules {
    constructor(
        entityManager,
        hierarchy,
        getState,
        getActiveCameraEntityId,
    ) {
        this._entityManager = entityManager;
        this._hierarchy = hierarchy;
        this._getState = getState;
        this._getActiveCameraEntityId = getActiveCameraEntityId;
    }

    _ValidateCameraSelection(entityId) {
        if (!IsEntityId(entityId)) {
            throw new TypeError(
                "Active camera entity ID must be a lowercase UUID.",
            );
        }

        if (
            this._getState() === "disposing" ||
            this._getState() === "disposed"
        ) {
            throw new Error("Cannot set the camera of a disposed scene.");
        }

        this._RequireCameraEntity(entityId);
        if (!this._hierarchy.IsEntityActiveInHierarchy(entityId)) {
            throw new Error("The active camera must be active in the hierarchy.");
        }
        if (!this._entityManager.IsComponentEnabled(entityId, Camera)) {
            throw new Error("The active camera component must be enabled.");
        }
    }

    _RequireCameraEntity(entityId) {
        if (
            !this._entityManager.HasComponent(entityId, Camera) ||
            !this._entityManager.HasComponent(entityId, Transform)
        ) {
            throw new Error(
                "Active camera entity must have Camera and Transform components.",
            );
        }
    }

    _ValidateActiveCameraHierarchy(parentByChildId) {
        if (this._getActiveCameraEntityId() === null) {
            return;
        }

        let isHierarchyActive = true;
        this._hierarchy.ForEachAncestor(
            this._getActiveCameraEntityId(),
            (entityId) => {
                if (!this._entityManager.IsEntityActive(entityId)) {
                    isHierarchyActive = false;
                }
            },
            parentByChildId,
        );

        if (!isHierarchyActive) {
            throw new Error(
                "The active camera and its parents must be active.",
            );
        }
        if (this._FindActiveCameraScaleViolation({ parentByChildId })) {
            throw new RangeError(
                "The active camera and its parents must have unit scale.",
            );
        }
    }

    _FindActiveCameraScaleViolation({
        parentByChildId = null,
        scaleOverrideEntityId = null,
        scaleOverride = null,
    } = {}) {
        const effectiveParentByChildId =
            parentByChildId ?? this._hierarchy.GetParentByChildId();

        return FindActiveCameraScaleViolation(
            this._getActiveCameraEntityId(),
            (entityId) =>
                effectiveParentByChildId.get(entityId) ?? null,
            (entityId) =>
                entityId === scaleOverrideEntityId
                    ? scaleOverride
                    : this._entityManager.GetComponent(
                          entityId,
                          Transform,
                      )?.scale,
        );
    }

    _IsInActiveCameraHierarchy(entityId) {
        let isInHierarchy = false;
        this._hierarchy.ForEachAncestor(
            this._getActiveCameraEntityId(),
            (currentEntityId) => {
                if (currentEntityId === entityId) {
                    isInHierarchy = true;
                    return false;
                }
            },
        );
        return isInHierarchy;
    }

    _ValidateHierarchyDestruction(entityIds) {
        if (entityIds.includes(this._getActiveCameraEntityId())) {
            throw new Error(
                "Switch to another camera before destroying its hierarchy.",
            );
        }
    }

    _ValidateActiveCameraTransformScale(entityId, nextScale) {
        if (
            this._FindActiveCameraScaleViolation({
                scaleOverrideEntityId: entityId,
                scaleOverride: nextScale,
            })
        ) {
            throw new RangeError(
                "The active camera and its parents must have unit scale.",
            );
        }
    }
}
