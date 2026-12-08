import { CommandBuffer } from "../ecs/command-buffer.js";
import { EntityManager } from "../ecs/entity-manager.js";
import { IsEntityId } from "../ecs/entity-id.js";
import { SceneActiveCameraRules } from "./scene-active-camera-rules.js";
import { SceneHierarchy } from "./scene-hierarchy.js";
import { SceneStructuralRules } from "./scene-structural-rules.js";
import { SystemPhase, SystemScheduler } from "./system-scheduler.js";
import { Transform } from "../../components/transform.js";
import { ReadVector3 } from "../../math/vector-input.js";

export class Scene {
    constructor(name, componentRegistry = null) {
        if (typeof name !== "string" || name.trim() === "") {
            throw new TypeError("Scene name must be a non-empty string.");
        }
        if (
            componentRegistry !== null &&
            typeof componentRegistry.ValidateComponentTypes !== "function"
        ) {
            throw new TypeError(
                "Scene component registry must validate component types.",
            );
        }

        this._name = name;
        this._componentRegistry = componentRegistry;
        this._activeCameraEntityId = null;
        this._state = "created";
        this._entityManager = new EntityManager((change) =>
            this._structuralRules.Validate(change),
        );
        this._hierarchy = new SceneHierarchy(this._entityManager);
        const getState = () => this._state;
        const getActiveCameraEntityId = () => this._activeCameraEntityId;
        this._activeCameraRules = new SceneActiveCameraRules(
            this._entityManager,
            this._hierarchy,
            getState,
            getActiveCameraEntityId,
        );
        this._structuralRules = new SceneStructuralRules(
            this._entityManager,
            this._hierarchy,
            this._componentRegistry,
            getState,
            getActiveCameraEntityId,
            this._activeCameraRules,
        );
        this._commandBuffer = new CommandBuffer();
        this._systemScheduler = new SystemScheduler();
        this._initializedSystems = [];
    }

    get Name() {
        return this._name;
    }

    get EntityManager() {
        return this._entityManager;
    }

    get CommandBuffer() {
        return this._commandBuffer;
    }

    get ActiveCameraEntityId() {
        return this._activeCameraEntityId;
    }

    AddSystem(phase, system) {
        if (this._state !== "created") {
            throw new Error("Systems must be registered before initialization.");
        }

        this._systemScheduler.AddSystem(phase, system);
    }

    SetActiveCameraEntity(entityId) {
        this._activeCameraRules._ValidateCameraSelection(entityId);
        this._activeCameraEntityId = entityId;
    }

    IsEntityActiveInHierarchy(entityId) {
        return this._hierarchy.IsEntityActiveInHierarchy(entityId);
    }

    *QueryActive(...componentTypes) {
        for (const entityId of this._entityManager.Query(...componentTypes)) {
            if (!this.IsEntityActiveInHierarchy(entityId)) {
                continue;
            }

            if (
                componentTypes.some(
                    (componentType) =>
                        !this._entityManager.IsComponentEnabled(
                            entityId,
                            componentType,
                        ),
                )
            ) {
                continue;
            }

            yield entityId;
        }
    }

    SetEntityActive(entityId, isActive) {
        this._RequireActive();
        return this._entityManager.SetEntityActive(entityId, isActive);
    }

    SetComponentEnabled(entityId, componentType, isEnabled) {
        this._RequireActive();
        return this._entityManager.SetComponentEnabled(
            entityId,
            componentType,
            isEnabled,
        );
    }

    SetTransform(entityId, { position, rotation, scale } = {}) {
        this._RequireActive();
        const transform = this._entityManager.GetComponent(
            entityId,
            Transform,
        );

        if (!transform) {
            throw new Error("Entity must have a Transform component.");
        }

        const nextPosition = ReadVector3(position, "Transform position");
        const nextRotation = ReadVector3(rotation, "Transform rotation");
        const nextScale = ReadVector3(scale, "Transform scale");
        this._activeCameraRules._ValidateActiveCameraTransformScale(
            entityId,
            nextScale,
        );

        transform.position.splice(0, transform.position.length, ...nextPosition);
        transform.rotation.splice(0, transform.rotation.length, ...nextRotation);
        transform.scale.splice(0, transform.scale.length, ...nextScale);
        transform.SnapInterpolationToCurrentState();
    }

    /**
     * Queues a parent change while preserving the child's local transform.
     * The child's world transform changes to reflect the new parent.
     */
    SetParent(childEntityId, parentEntityId = null) {
        this._RequireActive();
        this._hierarchy.RequireTransformEntity(childEntityId);

        if (parentEntityId !== null) {
            if (!IsEntityId(parentEntityId)) {
                throw new TypeError(
                    "Parent entity ID must be a lowercase UUID or null.",
                );
            }
            this._hierarchy.RequireTransformEntity(parentEntityId);
        }

        this._structuralRules._ValidateParentNotPendingDestruction(
            childEntityId,
            parentEntityId,
            this._commandBuffer,
        );

        return this._hierarchy.QueueParentChange(
            childEntityId,
            parentEntityId,
            (parentByChildId) =>
                this._activeCameraRules._ValidateActiveCameraHierarchy(
                    parentByChildId,
                ),
        );
    }

    DestroyEntity(entityId) {
        this._RequireActive();
        this._entityManager.GetEntityName(entityId);

        const entityIds = this._hierarchy.GetSubtreePostOrder(entityId);
        this._activeCameraRules._ValidateHierarchyDestruction(entityIds);

        let rootQueued = false;
        for (const childOrRootId of entityIds) {
            const queued = this._commandBuffer.DestroyEntity(childOrRootId);
            if (childOrRootId === entityId) {
                rootQueued = queued;
            }
        }

        return rootQueued;
    }

    Initialize() {
        if (this._state !== "created") {
            throw new Error("Scene can only be initialized once.");
        }

        this._structuralRules.ValidateAllComponentTypeRequirements();
        this._state = "initializing";

        try {
            for (const system of this._systemScheduler.GetSystems()) {
                this._initializedSystems.push(system);
                system.Initialize?.(this);
            }

            this._state = "active";
        } catch (error) {
            this._state = "failed";
            throw error;
        }
    }

    FixedUpdate(deltaTime, elapsedTime, diagnostics = null) {
        this._RequireActive();
        const errors = [];
        try {
            this._systemScheduler.Run(SystemPhase.FixedUpdate, this, {
                deltaTime,
                elapsedTime,
                profiler: diagnostics?.profiler ?? null,
                memoryTracker: diagnostics?.memoryTracker ?? null,
            });
        } catch (error) {
            errors.push(error);
        }

        try {
            this._hierarchy.ApplyPendingChanges();
        } catch (error) {
            errors.push(error);
        }

        try {
            this._commandBuffer.Flush(this._entityManager);
        } catch (error) {
            errors.push(error);
        }

        try {
            this._entityManager.DispatchComponentRemovals();
        } catch (error) {
            errors.push(error);
        }

        if (errors.length > 0) {
            throw new AggregateError(
                errors,
                "Scene fixed update failed: " + this._name,
            );
        }
    }

    PrepareRender(interpolationAlpha, aspectRatio, diagnostics = null) {
        this._RequireActive();
        this._systemScheduler.Run(SystemPhase.PrepareRender, this, {
            interpolationAlpha,
            aspectRatio,
            profiler: diagnostics?.profiler ?? null,
            memoryTracker: diagnostics?.memoryTracker ?? null,
        });
    }

    Dispose() {
        if (this._state === "initializing") {
            throw new Error("Cannot dispose a scene during initialization.");
        }

        if (this._state === "disposing" || this._state === "disposed") {
            return;
        }

        this._state = "disposing";
        this._commandBuffer.Dispose();
        this._hierarchy.ClearPendingChanges();
        const errors = [];

        try {
            this._entityManager.DestroyAllEntities();
        } catch (error) {
            errors.push(error);
        }

        try {
            this._entityManager.DispatchComponentRemovals();
        } catch (error) {
            errors.push(error);
        }

        for (const system of [...this._initializedSystems].reverse()) {
            try {
                system.Shutdown?.(this);
            } catch (error) {
                errors.push(error);
            }
        }

        this._initializedSystems.length = 0;
        this._activeCameraEntityId = null;
        this._state = "disposed";

        if (errors.length > 0) {
            throw new AggregateError(errors, "Scene disposal failed: " + this._name);
        }
    }

    _RequireActive() {
        if (this._state !== "active") {
            throw new Error("Scene is not active: " + this._name);
        }
    }
}
