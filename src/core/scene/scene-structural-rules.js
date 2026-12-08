import { Camera } from "../../components/graphics/camera.js";
import { Parent } from "../../components/parent.js";
import { Transform } from "../../components/transform.js";

export class SceneStructuralRules {
    constructor(
        entityManager,
        hierarchy,
        componentRegistry,
        getState,
        getActiveCameraEntityId,
        activeCameraRules,
    ) {
        this._entityManager = entityManager;
        this._hierarchy = hierarchy;
        this._componentRegistry = componentRegistry;
        this._getState = getState;
        this._getActiveCameraEntityId = getActiveCameraEntityId;
        this._activeCameraRules = activeCameraRules;
    }

    Validate(change) {
        this._ValidateStructuralChange(change);
    }

    ValidateAllComponentTypeRequirements() {
        if (!this._componentRegistry) {
            return;
        }

        for (const entityId of this._entityManager.GetEntityIds()) {
            const componentTypes = this._entityManager
                .GetComponentEntries(entityId)
                .map(({ componentType }) => componentType);
            this._componentRegistry.ValidateComponentTypes(componentTypes);
        }
    }

    _ValidateStructuralChange({
        type,
        entityId,
        componentType,
        isActive,
        isEnabled,
    }) {
        if (this._getState() === "disposed") {
            throw new Error("Cannot change a disposed scene.");
        }

        if (this._getState() === "disposing") {
            if (type === "destroy-all-entities" || type === "destroy-entity") {
                return;
            }

            throw new Error("Cannot change a scene while it is being disposed.");
        }

        this._ValidateRuntimeParentMutation(type, componentType);
        if (
            (this._getState() === "active" ||
                this._getState() === "initializing") &&
            (type === "add-component" || type === "remove-component")
        ) {
            this._ValidateComponentTypeRequirements(
                entityId,
                type,
                componentType,
            );
        }

        if (type === "set-entity-active") {
            this._ValidateEntityActiveState(entityId, isActive);
            return;
        }

        if (type === "set-component-enabled") {
            this._ValidateComponentEnabledState(
                entityId,
                componentType,
                isEnabled,
            );
            return;
        }

        if (type === "create-entity" || type === "add-component") {
            return;
        }

        if (type === "destroy-all-entities") {
            this._ValidateDestroyAllEntities();
            return;
        }

        this._ValidateDirectEntityDestruction(type, entityId);
        this._ValidateActiveCameraMutation(type, entityId, componentType);
        this._ValidateParentTransformRemoval(type, entityId, componentType);
    }

    _ValidateComponentTypeRequirements(entityId, type, componentType) {
        if (!this._componentRegistry) {
            return;
        }

        const componentTypes = this._entityManager
            .GetComponentEntries(entityId)
            .map(({ componentType: currentType }) => currentType);

        if (type === "add-component") {
            componentTypes.push(componentType);
        } else {
            const componentIndex = componentTypes.indexOf(componentType);
            if (componentIndex === -1) {
                return;
            }
            componentTypes.splice(componentIndex, 1);
        }

        this._componentRegistry.ValidateComponentTypes(componentTypes);
    }

    _ValidateRuntimeParentMutation(type, componentType) {
        if (
            this._getState() === "active" &&
            !this._hierarchy.IsApplyingChanges &&
            componentType === Parent &&
            (type === "add-component" || type === "remove-component")
        ) {
            throw new Error(
                "Use Scene.SetParent() to change a parent relationship at runtime.",
            );
        }
    }

    _ValidateParentNotPendingDestruction(
        childEntityId,
        parentEntityId,
        commandBuffer,
    ) {
        if (
            commandBuffer.IsEntityPendingDestroy(childEntityId) ||
            (parentEntityId !== null &&
                commandBuffer.IsEntityPendingDestroy(parentEntityId))
        ) {
            throw new Error(
                "Cannot change a parent relationship for an entity queued for destruction.",
            );
        }
    }

    _ValidateDestroyAllEntities() {
        if (this._getActiveCameraEntityId() !== null) {
            throw new Error(
                "Cannot destroy all entities while the scene has an active camera.",
            );
        }

        if ([...this._entityManager.Query(Parent)].length > 0) {
            throw new Error(
                "Cannot destroy all entities while parent relationships exist. " +
                    "Use Scene.DestroyEntity() to preserve hierarchy order.",
            );
        }
    }

    _ValidateDirectEntityDestruction(type, entityId) {
        if (
            type === "destroy-entity" &&
            [...this._entityManager.Query(Parent)].some(
                (childEntityId) =>
                    this._entityManager
                        .GetComponent(childEntityId, Parent)
                        .ParentEntityId === entityId,
            )
        ) {
            throw new Error(
                "Cannot destroy an entity that has children. " +
                    "Use Scene.DestroyEntity() to destroy its hierarchy.",
            );
        }
    }

    _ValidateActiveCameraMutation(type, entityId, componentType) {
        if (entityId !== this._getActiveCameraEntityId()) {
            return;
        }

        const removesActiveCamera =
            type === "destroy-entity" ||
            (type === "remove-component" &&
                (componentType === Camera || componentType === Transform));

        if (removesActiveCamera) {
            throw new Error(
                "Switch to another camera before removing the active camera, its Camera component, or its Transform component.",
            );
        }
    }

    _ValidateEntityActiveState(entityId, isActive) {
        if (
            isActive ||
            !this._activeCameraRules._IsInActiveCameraHierarchy(entityId)
        ) {
            return;
        }

        throw new Error(
            "Choose another active camera before deactivating its hierarchy.",
        );
    }

    _ValidateComponentEnabledState(entityId, componentType, isEnabled) {
        if (
            isEnabled ||
            entityId !== this._getActiveCameraEntityId() ||
            componentType !== Camera
        ) {
            return;
        }

        throw new Error(
            "Choose another active camera before disabling its Camera component.",
        );
    }

    _ValidateParentTransformRemoval(type, entityId, componentType) {
        if (
            type === "remove-component" &&
            componentType === Transform &&
            this._hierarchy.HasParentRelationship(entityId)
        ) {
            throw new Error(
                "Cannot remove Transform while the entity has a parent or children. " +
                    "Detach or reparent it first.",
            );
        }
    }
}
