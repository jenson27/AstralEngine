import {
    CreateEntityId,
    IsEntityId,
} from "../core/ecs/entity-id.js";
import {
    ValidateSceneEntities,
} from "../core/scene/scene-document-entity-validator.js";
import {
    ValidateSceneParentRelationships,
} from "../core/scene/scene-document-hierarchy-validator.js";
import {
    ValidateSceneAssetIds,
    ValidateSceneAssetReferences,
} from "../core/scene/scene-document-asset-validator.js";

export const PREFAB_FORMAT = "astral-prefab";
export const PREFAB_VERSION = 1;

export function ValidatePrefabDocument(data) {
    if (!IsPlainObject(data)) {
        throw new TypeError("Prefab data must be an object.");
    }

    if (
        data.format !== PREFAB_FORMAT ||
        data.version !== PREFAB_VERSION
    ) {
        throw new Error("Unsupported prefab format or version.");
    }

    if (!Array.isArray(data.assets)) {
        throw new TypeError("Prefab assets must be an array.");
    }
    ValidateSceneAssetIds(data.assets);

    if (!Array.isArray(data.entities) || data.entities.length === 0) {
        throw new TypeError(
            "Prefab entities must be a non-empty array.",
        );
    }

    if (!IsEntityId(data.rootEntityId)) {
        throw new TypeError(
            "Prefab must define a valid root entity UUID.",
        );
    }

    const entityIds = ValidateSceneEntities(data.entities);

    if (!entityIds.has(data.rootEntityId)) {
        throw new Error(
            "Prefab root entity does not exist in the prefab.",
        );
    }

    ValidateSceneParentRelationships(data.entities, entityIds);

    const rootEntity = data.entities.find(
        ({ id }) => id === data.rootEntityId,
    );
    if (rootEntity.components.some(({ typeId }) => typeId === "parent")) {
        throw new Error("Prefab root entity must not have a parent.");
    }

    for (const entity of data.entities) {
        if (
            entity.id !== data.rootEntityId &&
            !entity.components.some(
                ({ typeId }) => typeId === "parent",
            )
        ) {
            throw new Error(
                `Prefab entity "${entity.id}" must be a descendant of the root entity.`,
            );
        }
    }

    ValidateSceneAssetReferences(data);
    return entityIds;
}

export function CreatePrefabInstance(data, createEntityId = CreateEntityId) {
    const sourceEntityIds = ValidatePrefabDocument(data);
    const entityIdMap = new Map();
    const generatedEntityIds = new Set();

    for (const entity of data.entities) {
        const newEntityId = createEntityId();
        if (
            !IsEntityId(newEntityId) ||
            sourceEntityIds.has(newEntityId) ||
            generatedEntityIds.has(newEntityId)
        ) {
            throw new Error("Prefab instance IDs must be unique UUIDs.");
        }

        entityIdMap.set(entity.id, newEntityId);
        generatedEntityIds.add(newEntityId);
    }

    return {
        rootEntityId: entityIdMap.get(data.rootEntityId),
        entities: data.entities.map((entity) => {
            const instanceEntity = structuredClone(entity);
            instanceEntity.id = entityIdMap.get(entity.id);

            for (const component of instanceEntity.components) {
                if (component.typeId === "parent") {
                    component.data.parentEntityId =
                        entityIdMap.get(component.data.parentEntityId);
                }
            }

            return instanceEntity;
        }),
    };
}

function IsPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }

    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
