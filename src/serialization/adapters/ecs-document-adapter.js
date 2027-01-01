// EcsDocumentAdapter converts a live ECS scene into a plain JSON-ready scene document.

import { Camera } from "../../components/graphics/camera.js";
import { Parent } from "../../components/parent.js";
import { Transform } from "../../components/transform.js";
import { IsEntityId } from "../../core/ecs/entity-id.js";
import { GetSceneAssetReferences } from "../../core/scene-assets/scene-asset-references.js";
import {
    PREFAB_FORMAT,
    PREFAB_VERSION,
} from "../prefab-document.js";

export class EcsDocumentAdapter {
    constructor(componentRegistry) {
        if (
            !componentRegistry ||
            typeof componentRegistry.SerializeComponent !== "function"
        ) {
            throw new TypeError(
                "EcsDocumentAdapter requires a component serializer.",
            );
        }

        this._componentRegistry = componentRegistry;
    }

    Serialize(scene, context = {}) {
        this._RequireScene(scene);

        const activeCameraEntityId = scene.ActiveCameraEntityId;
        if (!IsEntityId(activeCameraEntityId)) {
            throw new TypeError("Scene must have a valid active camera UUID.");
        }

        const entityManager = scene.EntityManager;
        const entityIds = entityManager.GetEntityIds();

        if (!entityIds.includes(activeCameraEntityId)) {
            throw new Error(
                "Active camera entity does not exist in the scene.",
            );
        }

        if (
            !entityManager.HasComponent(activeCameraEntityId, Camera) ||
            !entityManager.HasComponent(activeCameraEntityId, Transform)
        ) {
            throw new Error(
                "Active camera entity must have Camera and Transform components.",
            );
        }

        const entities = entityIds.map((entityId) =>
            this._SerializeEntity(entityManager, entityId, context),
        );

        return {
            format: "astral-scene",
            version: 1,
            name: scene.Name,
            activeCameraEntityId,
            assets: this._CollectAssetIds(entities),
            entities,
        };
    }

    SerializePrefab(scene, rootEntityId, context = {}) {
        this._RequireScene(scene);

        const entityManager = scene.EntityManager;
        entityManager.GetEntityName(rootEntityId);

        const entityIds = this._GetSubtreeEntityIds(
            entityManager,
            rootEntityId,
        );
        const entities = entityIds.map((entityId) =>
            this._SerializeEntity(entityManager, entityId, context),
        );
        const rootEntity = entities.find(({ id }) => id === rootEntityId);
        rootEntity.components = rootEntity.components.filter(
            ({ typeId }) => typeId !== "parent",
        );

        return {
            format: PREFAB_FORMAT,
            version: PREFAB_VERSION,
            rootEntityId,
            assets: this._CollectAssetIds(entities),
            entities,
        };
    }

    _RequireScene(scene) {
        if (
            !scene ||
            typeof scene.Name !== "string" ||
            !scene.EntityManager ||
            typeof scene.EntityManager.GetEntityIds !== "function" ||
            typeof scene.EntityManager.GetComponentEntries !== "function" ||
            typeof scene.EntityManager.GetEntityName !== "function"
        ) {
            throw new TypeError("ECS document requires a valid scene.");
        }
    }

    _GetSubtreeEntityIds(entityManager, rootEntityId) {
        const childrenByParentId = new Map();

        for (const entityId of entityManager.GetEntityIds()) {
            const parentEntry = entityManager
                .GetComponentEntries(entityId)
                .find(({ componentType }) => componentType === Parent);

            if (!parentEntry) {
                continue;
            }

            const parentEntityId = parentEntry.component.ParentEntityId;
            const childEntityIds =
                childrenByParentId.get(parentEntityId) ?? [];
            childEntityIds.push(entityId);
            childrenByParentId.set(parentEntityId, childEntityIds);
        }

        const subtreeEntityIds = [];
        const visitedEntityIds = new Set();
        const stack = [rootEntityId];

        while (stack.length > 0) {
            const entityId = stack.pop();

            if (visitedEntityIds.has(entityId)) {
                continue;
            }

            visitedEntityIds.add(entityId);
            subtreeEntityIds.push(entityId);

            const childEntityIds =
                childrenByParentId.get(entityId) ?? [];
            for (
                let index = childEntityIds.length - 1;
                index >= 0;
                index -= 1
            ) {
                stack.push(childEntityIds[index]);
            }
        }

        return subtreeEntityIds;
    }

    _SerializeEntity(entityManager, entityId, context) {
        const entity = {
            name: entityManager.GetEntityName(entityId),
            id: entityId,
            components: entityManager
                .GetComponentEntries(entityId)
                .map(({ componentType, component }) =>
                    this._SerializeComponent(
                        entityManager,
                        entityId,
                        componentType,
                        component,
                        context,
                    ),
                ),
        };

        if (!entityManager.IsEntityActive(entityId)) {
            entity.active = false;
        }

        return entity;
    }

    _SerializeComponent(
        entityManager,
        entityId,
        componentType,
        component,
        context,
    ) {
        const componentRecord = this._componentRegistry.SerializeComponent(
            component,
            context,
        );

        if (!entityManager.IsComponentEnabled(entityId, componentType)) {
            componentRecord.enabled = false;
        }

        return componentRecord;
    }

    _CollectAssetIds(entities) {
        const assetIds = new Set();

        for (const entity of entities) {
            for (const component of entity.components) {
                for (const [, assetId] of GetSceneAssetReferences(
                    component.typeId,
                    { data: component.data },
                )) {
                    assetIds.add(assetId);
                }
            }
        }

        return [...assetIds].sort();
    }
}
