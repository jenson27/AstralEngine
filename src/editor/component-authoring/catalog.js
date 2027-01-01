import { AngularVelocity } from "../../components/angular-velocity.js";
import { AudioSource } from "../../components/audio/audio-source.js";
import { ColliderSet2D } from "../../components/collider-set-2d.js";
import { ColliderSet3D } from "../../components/collider-set-3d.js";
import { CharacterController3D } from "../../components/character-controller-3d.js";
import { CameraController } from "../../components/graphics/camera-controller.js";
import { Camera } from "../../components/graphics/camera.js";
import { DirectionalLight } from "../../components/graphics/directional-light.js";
import { ModelAnimator } from "../../components/graphics/model-animator.js";
import { PhysicsBody2D } from "../../components/physics-body-2d.js";
import { PhysicsBody3D } from "../../components/physics-body-3d.js";
import { SpriteRenderer } from "../../components/graphics/sprite-renderer.js";
import {
    CreateComponentTypeMetadata,
    ValidateComponentTypeRequirements,
} from "../../core/ecs/component-type-metadata.js";
import { SceneComponentMetadata } from "../../components/scene-component-metadata.js";
import { GetSceneAssetReferences } from "../../core/scene-assets/scene-asset-references.js";
import { InspectorComponentRegistry } from "../panels/inspector/component-registry.js";
import { AngularVelocityInspector } from "../panels/inspector/components/angular-velocity-inspector.js";
import { AudioSourceInspector } from "../panels/inspector/components/audio-source-inspector.js";
import { ColliderSet2DInspector } from "../panels/inspector/components/collider-set-2d-inspector.js";
import { ColliderSet3DInspector } from "../panels/inspector/components/collider-set-3d-inspector.js";
import { CharacterController3DInspector } from "../panels/inspector/components/character-controller-3d-inspector.js";
import { CameraControllerInspector } from "../panels/inspector/components/camera-controller-inspector.js";
import { CameraInspector } from "../panels/inspector/components/camera-inspector.js";
import { DirectionalLightInspector } from "../panels/inspector/components/directional-light-inspector.js";
import { MeshRendererInspector } from "../panels/inspector/components/mesh-renderer-inspector.js";
import { ModelAnimatorInspector } from "../panels/inspector/components/model-animator-inspector.js";
import { ModelRendererInspector } from "../panels/inspector/components/model-renderer-inspector.js";
import { SpriteAnimatorInspector } from "../panels/inspector/components/sprite-animator-inspector.js";
import { SpriteRendererInspector } from "../panels/inspector/components/sprite-renderer-inspector.js";
import { ParentInspector } from "../panels/inspector/components/parent-inspector.js";
import { PhysicsBody2DInspector } from "../panels/inspector/components/physics-body-2d-inspector.js";
import { PhysicsBody3DInspector } from "../panels/inspector/components/physics-body-3d-inspector.js";
import { TransformInspector } from "../panels/inspector/components/transform-inspector.js";
import {
    CreateMeshRenderer,
    RenderMeshRendererAddFields,
} from "./mesh-renderer-authoring.js";
import { CreateModelAnimator } from "./model-animator-authoring.js";
import {
    CreateModelRenderer,
    RenderModelRendererAddFields,
} from "./model-renderer-authoring.js";
import {
    CreateSpriteAnimator,
    RenderSpriteAnimatorAddFields,
} from "./sprite-animator-authoring.js";
import {
    CreateAudioSource,
    RenderAudioSourceAddFields,
} from "./audio-source-authoring.js";

const PHYSICS_2D_EXCLUSIONS = [PhysicsBody2D, ColliderSet2D];
const PHYSICS_3D_EXCLUSIONS = [
    PhysicsBody3D,
    ColliderSet3D,
    CharacterController3D,
];

function HasAnyComponent(entityManager, entityId, componentTypes) {
    return componentTypes.some((componentType) =>
        entityManager.HasComponent(entityId, componentType),
    );
}

function CanAddPhysics2D({ entityManager, entityId }) {
    return !HasAnyComponent(
        entityManager,
        entityId,
        PHYSICS_3D_EXCLUSIONS,
    );
}

function CanAddPhysics3D({ entityManager, entityId }) {
    return !HasAnyComponent(
        entityManager,
        entityId,
        PHYSICS_2D_EXCLUSIONS,
    );
}

function ValidateAssetIds(assetIds) {
    if (
        !Array.isArray(assetIds) ||
        !assetIds.every(
            (assetId) =>
                typeof assetId === "string" && assetId.trim() !== "",
        )
    ) {
        throw new TypeError("Component asset references must be asset ID strings.");
    }
    return [...new Set(assetIds)];
}

function ValidateAuthoringDefinitionOptions(title, create, renderAddFields) {
    if (typeof title !== "string" || title.trim() === "") {
        throw new TypeError("Component authoring title is required.");
    }
    if (create !== null && typeof create !== "function") {
        throw new TypeError("Component factory must be a function.");
    }
    if (
        renderAddFields !== null &&
        typeof renderAddFields !== "function"
    ) {
        throw new TypeError("Component authoring fields must be a function.");
    }
}

function ValidateAuthoringPolicyOptions(canRemove, canAdd) {
    if (
        typeof canRemove !== "boolean" &&
        typeof canRemove !== "function"
    ) {
        throw new TypeError("Component removal policy is invalid.");
    }
    if (canAdd !== null && typeof canAdd !== "function") {
        throw new TypeError("Component addition policy is invalid.");
    }
}

function ValidateRequiredComponentTypes(requiredComponentTypes) {
    if (
        !Array.isArray(requiredComponentTypes) ||
        !requiredComponentTypes.every(
            (requiredType) =>
                typeof requiredType === "function" &&
                requiredType.prototype,
        )
    ) {
        throw new TypeError("Required component types must be classes.");
    }
}

function ValidateAssetIdProvider(getAssetIds) {
    if (getAssetIds !== null && typeof getAssetIds !== "function") {
        throw new TypeError("Component asset reference provider must be a function.");
    }
}

export class EditorComponentAuthoringCatalog {
    constructor() {
        this._definitionsById = new Map();
        this._definitionsByType = new Map();
        this._inspectorRegistry = new InspectorComponentRegistry();
    }

    Register(metadata, options = {}) {
        const {
            typeId,
            componentType,
            requiredComponentTypes,
        } = CreateComponentTypeMetadata(
            metadata?.typeId,
            metadata?.componentType,
            metadata?.requiredComponentTypes,
        );
        const normalizedTypeId = typeId;

        const title = options.title;
        const create = options.create ?? null;
        const renderAddFields = options.renderAddFields ?? null;
        const canRemove = options.canRemove ?? true;
        const canAdd = options.canAdd ?? null;
        const inspector = options.inspector ?? null;
        const getAssetIds = options.getAssetIds ?? null;
        ValidateAuthoringDefinitionOptions(title, create, renderAddFields);
        ValidateAuthoringPolicyOptions(canRemove, canAdd);
        ValidateRequiredComponentTypes(requiredComponentTypes);
        ValidateAssetIdProvider(getAssetIds);

        if (
            this._definitionsById.has(normalizedTypeId) ||
            this._definitionsByType.has(componentType)
        ) {
            throw new Error("Component authoring definition is already registered.");
        }

        if (inspector !== null) {
            this._inspectorRegistry.Register(componentType, inspector);
        }

        const definition = {
            typeId: normalizedTypeId,
            componentType,
            title: title.trim(),
            create,
            renderAddFields,
            canRemove,
            canAdd,
            requiredComponentTypes: [...requiredComponentTypes],
            getAssetIds,
        };
        this._definitionsById.set(definition.typeId, definition);
        this._definitionsByType.set(componentType, definition);
    }

    GetById(typeId) {
        return this._definitionsById.get(typeId);
    }

    GetByType(componentType) {
        return this._definitionsByType.get(componentType);
    }

    GetInspectorByType(componentType) {
        return this._inspectorRegistry.Get(componentType);
    }

    GetAssetIdsForComponent(componentType, component, context = {}) {
        const definition = this.GetByType(componentType);
        const source = { ...context, component, state: null };
        const references = GetSceneAssetReferences(
            definition?.typeId,
            source,
        );
        const assetIds =
            references.length > 0
                ? references.map(([, assetId]) => assetId)
                : definition?.getAssetIds?.(source) ?? [];
        return ValidateAssetIds(assetIds);
    }

    GetAssetIdsForState(componentType, state, context = {}) {
        const definition = this.GetByType(componentType);
        const source = { ...context, component: null, state };
        const references = GetSceneAssetReferences(
            definition?.typeId,
            source,
        );
        const assetIds =
            references.length > 0
                ? references.map(([, assetId]) => assetId)
                : definition?.getAssetIds?.(source) ?? [];
        return ValidateAssetIds(assetIds);
    }

    GetAssetIds(scene) {
        const entityManager = scene?.EntityManager;
        if (
            !entityManager ||
            typeof entityManager.GetEntityIds !== "function" ||
            typeof entityManager.GetComponentEntries !== "function"
        ) {
            throw new TypeError("Component asset collection requires a scene.");
        }

        const assetIds = new Set();
        for (const entityId of entityManager.GetEntityIds()) {
            for (const { componentType, component } of
                entityManager.GetComponentEntries(entityId)) {
                for (const assetId of this.GetAssetIdsForComponent(
                    componentType,
                    component,
                    { scene, entityId },
                )) {
                    assetIds.add(assetId);
                }
            }
        }
        return [...assetIds];
    }

    GetAddable(entityManager, entityId) {
        return [...this._definitionsById.values()].filter(
            (definition) =>
                definition.create !== null &&
                !entityManager.HasComponent(entityId, definition.componentType) &&
                definition.requiredComponentTypes.every((requiredType) =>
                    entityManager.HasComponent(entityId, requiredType),
                ) &&
                (!definition.canAdd ||
                    definition.canAdd({ entityManager, entityId })),
        );
    }

    async Create(typeId, context) {
        const definition = this.GetById(typeId);
        if (!definition?.create) {
            throw new Error("This component is not available to add.");
        }

        const component = await definition.create(context);
        if (!(component instanceof definition.componentType)) {
            throw new TypeError(
                `The ${definition.title} factory returned an invalid component.`,
            );
        }
        return component;
    }

    CanRemove(componentType, context) {
        const policy = this.GetByType(componentType)?.canRemove;
        if (policy === undefined || policy === false) {
            return false;
        }
        if (typeof policy === "function" && !Boolean(policy(context))) {
            return false;
        }

        const entityManager =
            context?.entityManager ?? context?.scene?.EntityManager;
        if (
            entityManager &&
            typeof entityManager.GetComponentEntries === "function"
        ) {
            const componentTypes = entityManager
                .GetComponentEntries(context.entityId)
                .map(({ componentType: currentType }) => currentType)
                .filter((currentType) => currentType !== componentType);

            try {
                ValidateComponentTypeRequirements(
                    this._definitionsById.values(),
                    componentTypes,
                );
            } catch {
                return false;
            }
        }

        return true;
    }
}

export function CreateEditorComponentAuthoringCatalog() {
    const catalog = new EditorComponentAuthoringCatalog();
    catalog.Register(SceneComponentMetadata.Transform, {
        title: "Transform",
        canRemove: false,
        inspector: TransformInspector,
    });
    catalog.Register(SceneComponentMetadata.Parent, {
        title: "Parent",
        canRemove: false,
        inspector: ParentInspector,
    });
    catalog.Register(SceneComponentMetadata.AngularVelocity, {
        title: "Angular Velocity",
        create: () => new AngularVelocity(),
        inspector: AngularVelocityInspector,
    });
    catalog.Register(SceneComponentMetadata.PhysicsBody3D, {
        title: "Physics Body 3D",
        create: () => new PhysicsBody3D(),
        inspector: PhysicsBody3DInspector,
        canAdd: ({ entityManager, entityId }) =>
            !entityManager.HasComponent(entityId, CharacterController3D) &&
            CanAddPhysics3D({ entityManager, entityId }),
    });
    catalog.Register(SceneComponentMetadata.ColliderSet3D, {
        title: "Collider Set 3D",
        create: () => new ColliderSet3D(),
        inspector: ColliderSet3DInspector,
        canAdd: CanAddPhysics3D,
    });
    catalog.Register(SceneComponentMetadata.CharacterController3D, {
        title: "Character Controller 3D",
        create: () => new CharacterController3D(),
        inspector: CharacterController3DInspector,
        canAdd: ({ entityManager, entityId }) =>
            !entityManager.HasComponent(entityId, PhysicsBody3D) &&
            CanAddPhysics3D({ entityManager, entityId }),
    });
    catalog.Register(SceneComponentMetadata.PhysicsBody2D, {
        title: "Physics Body 2D",
        create: () => new PhysicsBody2D(),
        inspector: PhysicsBody2DInspector,
        canAdd: CanAddPhysics2D,
    });
    catalog.Register(SceneComponentMetadata.ColliderSet2D, {
        title: "Collider Set 2D",
        create: () => new ColliderSet2D(),
        inspector: ColliderSet2DInspector,
        canAdd: CanAddPhysics2D,
    });
    catalog.Register(SceneComponentMetadata.Camera, {
        title: "Camera",
        create: () => new Camera(),
        canRemove: ({ scene, entityId }) =>
            scene.ActiveCameraEntityId !== entityId,
        inspector: CameraInspector,
    });
    catalog.Register(SceneComponentMetadata.CameraController, {
        title: "Camera Controller",
        create: () =>
            new CameraController({
                movementSpeed: 4,
                runMultiplier: 2,
                lookSensitivity: 0.002,
                maxPitchRadians: Math.PI * 0.495,
            }),
        inspector: CameraControllerInspector,
    });
    catalog.Register(SceneComponentMetadata.DirectionalLight, {
        title: "Directional Light",
        create: () => new DirectionalLight(),
        inspector: DirectionalLightInspector,
    });
    catalog.Register(SceneComponentMetadata.MeshRenderer, {
        title: "Mesh Renderer",
        create: CreateMeshRenderer,
        renderAddFields: RenderMeshRendererAddFields,
        inspector: MeshRendererInspector,
    });
    catalog.Register(SceneComponentMetadata.ModelRenderer, {
        title: "Model Renderer",
        create: CreateModelRenderer,
        renderAddFields: RenderModelRendererAddFields,
        inspector: ModelRendererInspector,
    });
    catalog.Register(SceneComponentMetadata.SpriteRenderer, {
        title: "Sprite Renderer",
        create: () => new SpriteRenderer(),
        inspector: SpriteRendererInspector,
    });
    catalog.Register(SceneComponentMetadata.SpriteAnimator, {
        title: "Sprite Animator",
        create: CreateSpriteAnimator,
        renderAddFields: RenderSpriteAnimatorAddFields,
        inspector: SpriteAnimatorInspector,
    });
    catalog.Register(SceneComponentMetadata.ModelAnimator, {
        title: "Model Animator",
        create: CreateModelAnimator,
        inspector: ModelAnimatorInspector,
    });
    catalog.Register(SceneComponentMetadata.AudioSource, {
        title: "Audio Source",
        create: CreateAudioSource,
        renderAddFields: RenderAudioSourceAddFields,
        inspector: AudioSourceInspector,
    });
    return catalog;
}
