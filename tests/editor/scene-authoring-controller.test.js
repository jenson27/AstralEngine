import assert from "node:assert/strict";
import test from "node:test";
import { AngularVelocity } from "../../src/components/angular-velocity.js";
import { ModelRenderer } from "../../src/components/graphics/model-renderer.js";
import { Parent } from "../../src/components/parent.js";
import { Transform } from "../../src/components/transform.js";
import { AssetHandle } from "../../src/core/assets/asset-handle.js";
import { CreateComponentTypeMetadata } from "../../src/core/ecs/component-type-metadata.js";
import { CreateSceneComponentRegistry } from "../../src/components/register-scene-components.js";
import { SceneLoader } from "../../src/core/scene/scene-loader.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { EditorSelection } from "../../src/editor/state/editor-selection.js";
import { Material } from "../../src/graphics/material.js";
import { ModelAsset } from "../../src/graphics/model-asset.js";
import { CreateCubeMesh } from "../../src/graphics/primitives/cube.js";
import {
    CreateEditorComponentAuthoringCatalog,
    EditorComponentAuthoringCatalog,
} from "../../src/editor/component-authoring/catalog.js";
import { EditorSceneAuthoringController } from "../../src/editor/scene/scene-authoring-controller.js";
import { EcsDocumentAdapter } from "../../src/serialization/adapters/ecs-document-adapter.js";
import { RadiansToDegrees } from "../../src/editor/panels/inspector/component-value-utils.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";
import { TransformHierarchySystem } from "../../src/systems/transform-hierarchy-system.js";

const CAMERA_ENTITY_ID = "10203040-aaaa-4aaa-8aaa-102030405060";
const ROOT_ENTITY_ID = "20304050-bbbb-4bbb-9bbb-203040506070";
const CHILD_ENTITY_ID = "30405060-cccc-4ccc-accc-304050607080";
const EMPTY_ENTITY_ID = "40506070-dddd-4ddd-8ddd-405060708090";

function CreateTransformRecord() {
    return {
        typeId: "transform",
        version: 1,
        data: {
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
        },
    };
}

function CreateSceneDocument() {
    return {
        format: "astral-scene",
        version: 1,
        name: "authoring-test",
        assets: [],
        activeCameraEntityId: CAMERA_ENTITY_ID,
        entities: [
            {
                id: CAMERA_ENTITY_ID,
                name: "Main Camera",
                components: [
                    CreateTransformRecord(),
                    {
                        typeId: "camera",
                        version: 1,
                        data: {
                            fieldOfView: Math.PI / 3,
                            nearPlane: 0.1,
                            farPlane: 100,
                        },
                    },
                ],
            },
            {
                id: ROOT_ENTITY_ID,
                name: "Root",
                active: false,
                components: [
                    CreateTransformRecord(),
                    {
                        typeId: "angularVelocity",
                        version: 1,
                        enabled: false,
                        data: { x: 1, y: 2, z: 3 },
                    },
                ],
            },
            {
                id: CHILD_ENTITY_ID,
                name: "Child",
                components: [
                    CreateTransformRecord(),
                    {
                        typeId: "parent",
                        version: 1,
                        data: { parentEntityId: ROOT_ENTITY_ID },
                    },
                ],
            },
            {
                id: EMPTY_ENTITY_ID,
                name: "Empty",
                components: [],
            },
        ],
    };
}

function CreateHarness(
    context,
    componentCatalog = CreateEditorComponentAuthoringCatalog(),
    systems = [],
    options = {},
) {
    const {
        componentRegistry = CreateSceneComponentRegistry(),
        acquireAssetHandle = async () => {
            throw new Error("Asset acquisition is not used by this test.");
        },
        getAssetMetadata = null,
        assetTracker = null,
    } = options;
    const scene = new SceneLoader(componentRegistry).LoadData(
        CreateSceneDocument(),
        { systems },
    );
    const history = new EditorCommandHistory();
    const selection = new EditorSelection();
    const sceneManager = {
        ActiveScene: scene,
        AcquireAssetHandle: acquireAssetHandle,
    };
    const controller = new EditorSceneAuthoringController({
        sceneManager,
        selection,
        history,
        componentCatalog,
        componentRegistry,
        getAssetMetadata,
        assetTracker,
    });

    selection.Select(scene, ROOT_ENTITY_ID);
    context.after(() => scene.Dispose());

    return {
        scene,
        history,
        selection,
        sceneManager,
        controller,
        componentCatalog,
        componentRegistry,
    };
}

function CreateModelHandle(assetId = "model:prefab-test") {
    const handle = new AssetHandle(assetId);
    handle._Replace(
        new ModelAsset([
            {
                mesh: CreateCubeMesh(1),
                material: new Material(null),
                transform: Matrix4.Identity(),
            },
        ]),
    );
    return handle;
}

function CreatePrefabData(scene, componentRegistry, modelHandle = null) {
    if (modelHandle) {
        scene.EntityManager.AddComponent(
            CHILD_ENTITY_ID,
            ModelRenderer,
            new ModelRenderer(modelHandle),
        );
    }

    const adapter = new EcsDocumentAdapter(componentRegistry);
    const prefabData = adapter.SerializePrefab(
        scene,
        ROOT_ENTITY_ID,
        { ResolveAssetId: (handle) => handle.AssetId },
    );
    return { prefabData, adapter };
}

function MapPrefabEntityIds(serializedPrefab, sourcePrefab) {
    const sourceIdByPlacedId = new Map(
        serializedPrefab.entities.map((entity, index) => [
            entity.id,
            sourcePrefab.entities[index].id,
        ]),
    );
    serializedPrefab.rootEntityId = sourceIdByPlacedId.get(
        serializedPrefab.rootEntityId,
    );

    for (const entity of serializedPrefab.entities) {
        const placedId = entity.id;
        entity.id = sourceIdByPlacedId.get(placedId);
        const parent = entity.components.find(
            ({ typeId }) => typeId === "parent",
        );
        if (parent) {
            parent.data.parentEntityId = sourceIdByPlacedId.get(
                parent.data.parentEntityId,
            );
        }
    }

    return serializedPrefab;
}

function GetPlacedChildId(scene, rootId) {
    return scene.EntityManager.GetEntityIds().find(
        (entityId) =>
            scene.EntityManager.GetComponent(entityId, Parent)
                ?.ParentEntityId === rootId,
    );
}

function CreateDeferred() {
    let resolve;
    const promise = new Promise((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

test("places a prefab with its hierarchy, state, assets, and history", async (context) => {
    const modelHandle = CreateModelHandle();
    const harness = CreateHarness(context, undefined, [], {
        acquireAssetHandle: async (assetId) => {
            assert.equal(assetId, modelHandle.AssetId);
            return modelHandle;
        },
        getAssetMetadata: () => ({
            GetRequired: () => ({ typeId: "model" }),
        }),
    });
    const { scene, history, selection, controller, componentRegistry } =
        harness;
    const { prefabData, adapter } = CreatePrefabData(
        scene,
        componentRegistry,
        modelHandle,
    );

    const rootId = await controller.PlacePrefab(scene, prefabData);
    scene.FixedUpdate(1 / 60, 1 / 60);
    const childId = GetPlacedChildId(scene, rootId);

    assert.notEqual(rootId, ROOT_ENTITY_ID);
    assert.equal(scene.EntityManager.GetEntityName(rootId), "Root");
    assert.equal(scene.EntityManager.GetEntityName(childId), "Child");
    assert.equal(
        scene.EntityManager.GetComponent(childId, Parent).ParentEntityId,
        rootId,
    );
    assert.equal(scene.EntityManager.IsEntityActive(rootId), false);
    assert.equal(
        scene.EntityManager.IsComponentEnabled(rootId, AngularVelocity),
        false,
    );
    assert.strictEqual(
        scene.EntityManager.GetComponent(childId, ModelRenderer).ModelHandle,
        modelHandle,
    );
    assert.deepEqual(selection.Current, { scene, entityId: rootId });
    assert.equal(history.UndoLabel, "Place Root");
    assert.deepEqual(history.GetRetainedAssetIds(), [modelHandle.AssetId]);

    const placedPrefab = adapter.SerializePrefab(
        scene,
        rootId,
        { ResolveAssetId: (handle) => handle.AssetId },
    );
    assert.deepEqual(
        MapPrefabEntityIds(placedPrefab, prefabData),
        prefabData,
    );
});

test("places the same prefab twice with separate entity IDs", async (context) => {
    const modelHandle = CreateModelHandle();
    const harness = CreateHarness(context, undefined, [], {
        acquireAssetHandle: async () => modelHandle,
    });
    const { scene, controller, componentRegistry } = harness;
    const { prefabData } = CreatePrefabData(
        scene,
        componentRegistry,
        modelHandle,
    );

    const firstRootId = await controller.PlacePrefab(scene, prefabData);
    scene.FixedUpdate(1 / 60, 1 / 60);
    const firstChildId = GetPlacedChildId(scene, firstRootId);
    const secondRootId = await controller.PlacePrefab(scene, prefabData);
    scene.FixedUpdate(1 / 60, 2 / 60);
    const secondChildId = GetPlacedChildId(scene, secondRootId);

    assert.notEqual(firstRootId, secondRootId);
    assert.notEqual(firstChildId, secondChildId);
    assert.equal(scene.EntityManager.GetEntityName(firstRootId), "Root");
    assert.equal(scene.EntityManager.GetEntityName(secondRootId), "Root");
    assert.equal(scene.EntityManager.GetEntityName(firstChildId), "Child");
    assert.equal(scene.EntityManager.GetEntityName(secondChildId), "Child");
});

test("undoes and redoes prefab placement with the same IDs", async (context) => {
    const { scene, history, selection, controller, componentRegistry } =
        CreateHarness(context);
    const { prefabData } = CreatePrefabData(scene, componentRegistry);

    const rootId = await controller.PlacePrefab(scene, prefabData);
    scene.FixedUpdate(1 / 60, 1 / 60);
    const childId = GetPlacedChildId(scene, rootId);
    await history.Undo();
    scene.FixedUpdate(1 / 60, 2 / 60);

    assert.equal(scene.EntityManager.GetEntityIds().includes(rootId), false);
    assert.equal(scene.EntityManager.GetEntityIds().includes(childId), false);
    assert.equal(selection.Current, null);

    await history.Redo();
    scene.FixedUpdate(1 / 60, 3 / 60);

    assert.equal(scene.EntityManager.GetEntityName(rootId), "Root");
    assert.equal(scene.EntityManager.GetEntityName(childId), "Child");
    assert.equal(
        scene.EntityManager.GetComponent(childId, Parent).ParentEntityId,
        rootId,
    );
    assert.equal(selection.Current.entityId, rootId);
});

test("keeps the scene and history unchanged when prefab data is invalid", async (context) => {
    const { scene, history, controller, componentRegistry } =
        CreateHarness(context);
    const { prefabData } = CreatePrefabData(scene, componentRegistry);
    const entityCount = scene.EntityManager.GetEntityIds().length;

    await assert.rejects(
        controller.PlacePrefab(scene, { ...prefabData, version: 2 }),
        /Unsupported prefab format or version/,
    );

    assert.equal(scene.EntityManager.GetEntityIds().length, entityCount);
    assert.equal(history.CanUndo, false);
    assert.equal(controller.IsBusy, false);
});

test("keeps the scene and history unchanged when prefab asset loading fails", async (context) => {
    const harness = CreateHarness(context, undefined, [], {
        acquireAssetHandle: async () => {
            throw new Error("Asset load failed.");
        },
    });
    const { scene, history, controller, componentRegistry } = harness;
    const { prefabData } = CreatePrefabData(
        scene,
        componentRegistry,
        CreateModelHandle(),
    );
    const entityCount = scene.EntityManager.GetEntityIds().length;

    await assert.rejects(
        controller.PlacePrefab(scene, prefabData),
        /Asset load failed/,
    );

    assert.equal(scene.EntityManager.GetEntityIds().length, entityCount);
    assert.equal(history.CanUndo, false);
    assert.equal(controller.IsBusy, false);
});

test("keeps the scene and history unchanged when a prefab component fails to build", async (context) => {
    const { scene, history, controller, componentRegistry } =
        CreateHarness(context);
    const { prefabData } = CreatePrefabData(scene, componentRegistry);
    const invalidPrefab = structuredClone(prefabData);
    invalidPrefab.entities[0].components.find(
        ({ typeId }) => typeId === "transform",
    ).data.scale = [1, 2];
    const entityCount = scene.EntityManager.GetEntityIds().length;

    await assert.rejects(
        controller.PlacePrefab(scene, invalidPrefab),
        (error) =>
            error.message ===
                'Failed to load component "transform" for prefab entity "Root".' &&
            error.cause instanceof Error,
    );

    assert.equal(scene.EntityManager.GetEntityIds().length, entityCount);
    assert.equal(history.CanUndo, false);
    assert.equal(controller.IsBusy, false);
});

test("rejects prefab placement if the active scene changes while loading assets", async (context) => {
    const deferred = CreateDeferred();
    const harness = CreateHarness(context, undefined, [], {
        acquireAssetHandle: () => deferred.promise,
    });
    const { scene, history, controller, sceneManager, componentRegistry } =
        harness;
    const { prefabData } = CreatePrefabData(
        scene,
        componentRegistry,
        CreateModelHandle(),
    );
    const entityCount = scene.EntityManager.GetEntityIds().length;
    const placement = controller.PlacePrefab(scene, prefabData);

    assert.equal(controller.IsBusy, true);
    sceneManager.ActiveScene = null;
    deferred.resolve(CreateModelHandle());

    await assert.rejects(
        placement,
        /Scene changed before the prefab was placed/,
    );
    sceneManager.ActiveScene = scene;

    assert.equal(scene.EntityManager.GetEntityIds().length, entityCount);
    assert.equal(history.CanUndo, false);
    assert.equal(controller.IsBusy, false);
});

test("rejects prefab asset handles with the wrong metadata type", async (context) => {
    const harness = CreateHarness(context, undefined, [], {
        acquireAssetHandle: async () => CreateModelHandle(),
        getAssetMetadata: () => ({
            GetRequired: () => ({ typeId: "mesh" }),
        }),
    });
    const { scene, history, controller, componentRegistry } = harness;
    const { prefabData } = CreatePrefabData(
        scene,
        componentRegistry,
        CreateModelHandle(),
    );
    const entityCount = scene.EntityManager.GetEntityIds().length;

    await assert.rejects(
        controller.PlacePrefab(scene, prefabData),
        (error) =>
            error.message ===
                'Failed to load component "modelRenderer" for prefab entity "Child".' &&
            error.cause instanceof TypeError &&
            error.cause.message ===
                'Asset "model:prefab-test" must have type "model".',
    );

    assert.equal(scene.EntityManager.GetEntityIds().length, entityCount);
    assert.equal(history.CanUndo, false);
    assert.equal(controller.IsBusy, false);
});

test("requires a component registry to place a prefab", async (context) => {
    const harness = CreateHarness(context);
    const {
        scene,
        history,
        selection,
        sceneManager,
        componentCatalog,
        componentRegistry,
    } = harness;
    const controller = new EditorSceneAuthoringController({
        sceneManager,
        selection,
        history,
        componentCatalog,
        componentRegistry: null,
    });
    const { prefabData } = CreatePrefabData(scene, componentRegistry);

    await assert.rejects(
        controller.PlacePrefab(scene, prefabData),
        {
            message: "Prefab placement requires a component registry.",
        },
    );
    assert.throws(
        () =>
            new EditorSceneAuthoringController({
                sceneManager,
                selection,
                history,
                componentCatalog,
                componentRegistry: {},
            }),
        {
            name: "TypeError",
            message:
                "Editor scene authoring requires scene, selection, history, and component services.",
        },
    );
});

test("moves transforms live and stays busy during a drag", (context) => {
    const { scene, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const drag = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");

    assert.equal(controller.IsBusy, true);
    drag.UpdatePosition(new Vector3(2, 3, 4));

    assert.deepEqual(transform.position.ToArray(), [2, 3, 4]);
    assert.equal(controller.IsBusy, true);

    drag.Commit();
    assert.equal(controller.IsBusy, false);
});

test("rotates an unparented entity and shows exact Inspector degrees", (context) => {
    const { scene, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const startPosition = transform.position.Clone();
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );

    try {
        drag.UpdateRotation(Vector3.UnitY, Math.PI / 2);

        assert.deepEqual(
            [
                RadiansToDegrees(transform.rotation.x),
                RadiansToDegrees(transform.rotation.y),
                RadiansToDegrees(transform.rotation.z),
            ],
            [0, 90, 0],
        );
        assert.deepEqual(transform.position.ToArray(), startPosition.ToArray());
    } finally {
        drag.Cancel();
    }
});

test("keeps rotation values continuous past 180 degrees", (context) => {
    const { scene, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: new Vector3(0, (170 * Math.PI) / 180, 0),
        scale: new Vector3(1, 1, 1),
    });
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );

    try {
        drag.UpdateRotation(Vector3.UnitY, (20 * Math.PI) / 180);

        assert.deepEqual(
            [
                RadiansToDegrees(transform.rotation.x),
                RadiansToDegrees(transform.rotation.y),
                RadiansToDegrees(transform.rotation.z),
            ],
            [0, 190, 0],
        );
    } finally {
        drag.Cancel();
    }
});

test("stores exact radians when rotating a child under a rotated parent", (context) => {
    const { scene, controller } = CreateHarness(context);
    const childTransform = scene.EntityManager.GetComponent(
        CHILD_ENTITY_ID,
        Transform,
    );
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(5, 0, 0),
        rotation: new Vector3(0, Math.PI / 2, 0),
        scale: new Vector3(1, 1, 1),
    });
    const drag = controller.BeginTransformDrag(
        scene,
        CHILD_ENTITY_ID,
        "Rotate Transform",
    );

    try {
        drag.UpdateRotation(Vector3.UnitY, Math.PI / 12);

        assert.equal(childTransform.rotation.y, (15 * Math.PI) / 180);
    } finally {
        drag.Cancel();
    }
});

test("applies world-axis rotation to the starting quaternion", (context) => {
    const { scene, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const startRotation = new Vector3((30 * Math.PI) / 180, 0, 0);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: startRotation,
        scale: new Vector3(1, 1, 1),
    });
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );

    try {
        drag.UpdateRotation(Vector3.UnitY, Math.PI / 4);

        const expected = Quaternion.FromAxisAngle(
            Vector3.UnitY,
            Math.PI / 4,
        ).Multiply(Quaternion.FromEuler(startRotation));
        const actual = Quaternion.FromEuler(transform.rotation);
        for (const component of ["x", "y", "z", "w"]) {
            assert.ok(
                Math.abs(actual[component] - expected[component]) < 1e-9,
                `Quaternion ${component} differs by more than 1e-9.`,
            );
        }
    } finally {
        drag.Cancel();
    }
});

test("rotates a parented entity around a world axis", (context) => {
    const { scene, controller } = CreateHarness(context);
    const parentTransform = scene.EntityManager.GetComponent(
        ROOT_ENTITY_ID,
        Transform,
    );
    const childTransform = scene.EntityManager.GetComponent(
        CHILD_ENTITY_ID,
        Transform,
    );
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: new Vector3(0, Math.PI / 2, 0),
        scale: new Vector3(1, 1, 1),
    });
    const parentRotation = Quaternion.FromEuler(parentTransform.rotation);
    const childStartRotation = Quaternion.FromEuler(childTransform.rotation);
    const drag = controller.BeginTransformDrag(
        scene,
        CHILD_ENTITY_ID,
        "Rotate Transform",
    );

    try {
        drag.UpdateRotation(Vector3.UnitX, Math.PI / 2);

        const expected = Quaternion.FromAxisAngle(
            Vector3.UnitX,
            Math.PI / 2,
        ).Multiply(parentRotation.Multiply(childStartRotation));
        const actual = parentRotation.Multiply(
            Quaternion.FromEuler(childTransform.rotation),
        );
        for (const component of ["x", "y", "z", "w"]) {
            assert.ok(
                Math.abs(actual[component] - expected[component]) < 1e-9,
                `Quaternion ${component} differs by more than 1e-9.`,
            );
        }
    } finally {
        drag.Cancel();
    }
});

test("commits rotation with one labeled history entry and supports undo and redo", async (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const startRotation = new Vector3(Math.PI / 6, 0, 0);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: startRotation,
        scale: new Vector3(1, 1, 1),
    });
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );

    drag.UpdateRotation(Vector3.UnitY, Math.PI / 2);
    const endRotation = transform.rotation.Clone();
    drag.Commit();

    assert.equal(history.CanUndo, true);
    assert.equal(history.UndoLabel, "Rotate Transform");
    assert.equal(await history.Undo(), true);
    assert.deepEqual(transform.rotation.ToArray(), startRotation.ToArray());
    assert.equal(await history.Redo(), true);
    assert.deepEqual(transform.rotation.ToArray(), endRotation.ToArray());
});

test("does not record history for a zero-angle rotation", (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: new Vector3(0.2, 0, 0),
        scale: new Vector3(1, 1, 1),
    });
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );

    drag.UpdateRotation(Vector3.UnitY, 0);
    drag.Commit();

    assert.equal(history.CanUndo, false);
    assert.deepEqual(transform.rotation.ToArray(), [0.2, 0, 0]);
});

test("rejects rotation updates after commit or cancel", (context) => {
    const { scene, controller } = CreateHarness(context);
    const committed = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );

    committed.UpdateRotation(Vector3.UnitY, Math.PI / 2);
    committed.Commit();
    assert.throws(
        () => committed.UpdateRotation(Vector3.UnitY, Math.PI / 2),
        /drag has ended/,
    );

    const cancelled = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );
    cancelled.UpdateRotation(Vector3.UnitY, Math.PI / 2);
    cancelled.Cancel();
    assert.throws(
        () => cancelled.UpdateRotation(Vector3.UnitY, Math.PI / 2),
        /drag has ended/,
    );
});

test("keeps exact world positions when dragging unparented entities", (context) => {
    const { scene, controller } = CreateHarness(
        context,
        undefined,
        [
            {
                phase: SystemPhase.PrepareRender,
                system: new TransformHierarchySystem(),
            },
        ],
    );
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(0.1, 2, 3),
        rotation: new Vector3(),
        scale: new Vector3(1, 1, 1),
    });
    scene.PrepareRender(1, 1);

    const drag = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");
    drag.UpdatePosition(new Vector3(0.3, 2, 3));

    assert.equal(transform.position.x, 0.3);
    assert.equal(transform.position.y, 2);
    assert.equal(transform.position.z, 3);
    drag.Cancel();
});

test("commits one labeled transform history entry", async (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const drag = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Rotate Transform");

    drag.UpdatePosition(new Vector3(1, 0, 0));
    drag.Commit();

    assert.equal(history.CanUndo, true);
    assert.equal(history.UndoLabel, "Rotate Transform");
    assert.equal(await history.Undo(), true);
    assert.deepEqual(transform.position.ToArray(), [0, 0, 0]);
    assert.equal(history.CanUndo, false);
    assert.equal(await history.Redo(), true);
    assert.deepEqual(transform.position.ToArray(), [1, 0, 0]);
});

test("transform drag label is required", (context) => {
    const { scene, controller } = CreateHarness(context);

    for (const label of ["", null, 1]) {
        assert.throws(
            () => controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, label),
            TypeError,
        );
    }
});

test("transform history restores full start and end states", async (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Rotate Transform",
    );
    drag.UpdatePosition(new Vector3(2, 0, 0));
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(2, 0, 0),
        rotation: new Vector3(0, Math.PI / 2, 0),
        scale: new Vector3(2, 3, 4),
    });
    drag.Commit();
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(7, 8, 9),
        rotation: new Vector3(1, 2, 3),
        scale: new Vector3(5, 6, 7),
    });

    assert.equal(history.UndoLabel, "Rotate Transform");
    assert.equal(await history.Undo(), true);
    assert.deepEqual(transform.position.ToArray(), [0, 0, 0]);
    assert.deepEqual(transform.rotation.ToArray(), [0, 0, 0]);
    assert.deepEqual(transform.scale.ToArray(), [1, 1, 1]);
    assert.equal(await history.Redo(), true);
    assert.deepEqual(transform.position.ToArray(), [2, 0, 0]);
    assert.deepEqual(transform.rotation.ToArray(), [0, Math.PI / 2, 0]);
    assert.deepEqual(transform.scale.ToArray(), [2, 3, 4]);
});

test("records scale-only transform history", (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: new Vector3(),
        scale: new Vector3(2, 3, 4),
    });
    drag.Commit();

    assert.equal(history.CanUndo, true);
    assert.equal(history.UndoLabel, "Scale Transform");
});

test("updates scale while preserving position and rotation", (context) => {
    const { scene, controller } = CreateHarness(context);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(3, 4, 5),
        rotation: new Vector3(0.2, 0.4, 0.6),
        scale: new Vector3(1, 1, 1),
    });
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );

    drag.UpdateScale(new Vector3(2, 1, 1));

    assert.deepEqual(transform.scale.ToArray(), [2, 1, 1]);
    assert.deepEqual(transform.position.ToArray(), [3, 4, 5]);
    assert.deepEqual(transform.rotation.ToArray(), [0.2, 0.4, 0.6]);
    drag.Cancel();
});

test("commits one labeled scale history entry with undo and redo", async (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );

    drag.UpdateScale(new Vector3(2, 1, 1));
    drag.Commit();

    assert.equal(history.CanUndo, true);
    assert.equal(history.UndoLabel, "Scale Transform");
    assert.equal(await history.Undo(), true);
    assert.deepEqual(transform.scale.ToArray(), [1, 1, 1]);
    assert.equal(history.CanUndo, false);
    assert.equal(await history.Redo(), true);
    assert.deepEqual(transform.scale.ToArray(), [2, 1, 1]);
});

test("does not record scale when an update returns to the start value", (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );

    drag.UpdateScale(new Vector3(2, 1, 1));
    drag.UpdateScale(new Vector3(1, 1, 1));
    drag.Commit();

    assert.equal(history.CanUndo, false);
});

test("keeps untouched scale axes exact", (context) => {
    const { scene, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: new Vector3(),
        scale: new Vector3(1, 1 / 3, 1),
    });
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );

    drag.UpdateScale(new Vector3(2, 1 / 3, 1));

    assert.equal(transform.scale.y, 1 / 3);
    drag.Cancel();
});

test("does not record history for an unchanged precise scale", (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const startScale = new Vector3(0.1234567890123456, 1, 1);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: new Vector3(),
        scale: startScale,
    });
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );

    drag.UpdateScale(new Vector3(0.1234567890123456, 1, 1));
    drag.Commit();

    assert.equal(history.CanUndo, false);
});

test("cleans scale values before storing them", (context) => {
    const { scene, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const drag = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );

    drag.UpdateScale(new Vector3(0.1 + 0.2, 1, 1));

    assert.equal(transform.scale.x, 0.3);
    drag.Cancel();
});

test("rejects scale updates after commit or cancel", (context) => {
    const { scene, controller } = CreateHarness(context);
    const committed = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );

    committed.UpdateScale(new Vector3(2, 1, 1));
    committed.Commit();
    assert.throws(
        () => committed.UpdateScale(new Vector3(3, 1, 1)),
        /Transform drag has ended\./,
    );

    const cancelled = controller.BeginTransformDrag(
        scene,
        ROOT_ENTITY_ID,
        "Scale Transform",
    );
    cancelled.UpdateScale(new Vector3(4, 1, 1));
    cancelled.Cancel();
    assert.throws(
        () => cancelled.UpdateScale(new Vector3(5, 1, 1)),
        /Transform drag has ended\./,
    );
});

test("releases the busy state before transform history listeners are notified", (context) => {
    const { scene, history, controller } = CreateHarness(context);
    let observedEdit = false;
    const unsubscribe = history.Subscribe((_history, change) => {
        if (change?.type !== "edit") {
            return;
        }

        observedEdit = true;
        assert.equal(controller.IsBusy, false);
    });
    context.after(unsubscribe);

    const drag = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");
    drag.UpdatePosition(new Vector3(1, 0, 0));
    drag.Commit();

    assert.equal(observedEdit, true);
});

test("cancels a transform drag without recording history", (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const transform = scene.EntityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const drag = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");

    drag.UpdatePosition(new Vector3(5, 6, 7));
    drag.Cancel();

    assert.deepEqual(transform.position.ToArray(), [0, 0, 0]);
    assert.equal(history.CanUndo, false);
    assert.equal(controller.IsBusy, false);
});

test("commits an unchanged transform drag without history", (context) => {
    const { scene, history, controller } = CreateHarness(context);
    const drag = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");

    drag.Commit();

    assert.equal(history.CanUndo, false);
    assert.equal(controller.IsBusy, false);
});

test("finishes transform drags once and rejects later updates", (context) => {
    const { scene, controller } = CreateHarness(context);
    const committed = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");

    committed.UpdatePosition(new Vector3(2, 0, 0));
    committed.Commit();
    committed.Commit();
    assert.throws(() => committed.UpdatePosition(new Vector3(3, 0, 0)), /drag has ended/);

    const cancelled = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");
    cancelled.UpdatePosition(new Vector3(4, 0, 0));
    cancelled.Cancel();
    cancelled.Cancel();
    assert.throws(
        () => cancelled.UpdatePosition(new Vector3(5, 0, 0)),
        /drag has ended/,
    );
    assert.equal(controller.IsBusy, false);
});

test("rejects transform drags while busy, for inactive scenes, and without a transform", (context) => {
    const { scene, controller } = CreateHarness(context);
    const openDrag = controller.BeginTransformDrag(scene, ROOT_ENTITY_ID, "Move Transform");
    assert.throws(
        () => controller.BeginTransformDrag(scene, CHILD_ENTITY_ID, "Move Transform"),
        /current editor action/,
    );
    openDrag.Cancel();

    const inactiveScene = new SceneLoader(
        CreateSceneComponentRegistry(),
    ).LoadData(CreateSceneDocument());
    context.after(() => inactiveScene.Dispose());
    assert.throws(
        () => controller.BeginTransformDrag(inactiveScene, ROOT_ENTITY_ID, "Move Transform"),
        /active scene/,
    );
    assert.throws(
        () => controller.BeginTransformDrag(scene, EMPTY_ENTITY_ID, "Move Transform"),
        /Entity must have a Transform component/,
    );
});

test("moves parented entities by the requested world-space delta", (context) => {
    const { scene, controller } = CreateHarness(
        context,
        undefined,
        [
            {
                phase: SystemPhase.PrepareRender,
                system: new TransformHierarchySystem(),
            },
        ],
    );
    const entityManager = scene.EntityManager;
    const parentTransform = entityManager.GetComponent(ROOT_ENTITY_ID, Transform);
    const childTransform = entityManager.GetComponent(CHILD_ENTITY_ID, Transform);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(5, 0, 0),
        rotation: new Vector3(0, Math.PI / 2, 0),
        scale: new Vector3(2, 2, 2),
    });
    scene.PrepareRender(1, 1);

    const startWorld = [
        childTransform.WorldMatrix.elements[12],
        childTransform.WorldMatrix.elements[13],
        childTransform.WorldMatrix.elements[14],
    ];
    const drag = controller.BeginTransformDrag(scene, CHILD_ENTITY_ID, "Move Transform");
    drag.UpdatePosition(new Vector3(startWorld[0] + 1, startWorld[1], startWorld[2]));

    const parentWorld = parentTransform.WorldMatrix.elements;
    const localPosition = childTransform.position;
    const movedWorld = [
        parentWorld[0] * localPosition.x +
            parentWorld[4] * localPosition.y +
            parentWorld[8] * localPosition.z +
            parentWorld[12],
        parentWorld[1] * localPosition.x +
            parentWorld[5] * localPosition.y +
            parentWorld[9] * localPosition.z +
            parentWorld[13],
        parentWorld[2] * localPosition.x +
            parentWorld[6] * localPosition.y +
            parentWorld[10] * localPosition.z +
            parentWorld[14],
    ];

    assert.ok(Math.abs(movedWorld[0] - startWorld[0] - 1) < 1e-10);
    assert.ok(Math.abs(movedWorld[1] - startWorld[1]) < 1e-10);
    assert.ok(Math.abs(movedWorld[2] - startWorld[2]) < 1e-10);
    drag.Cancel();
});

test("writes clean local coordinates when moving a parented entity", (context) => {
    const { scene, controller } = CreateHarness(context);
    const childTransform = scene.EntityManager.GetComponent(
        CHILD_ENTITY_ID,
        Transform,
    );
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(5, 0, 0),
        rotation: new Vector3(),
        scale: new Vector3(1, 1, 1),
    });

    const drag = controller.BeginTransformDrag(scene, CHILD_ENTITY_ID, "Move Transform");
    drag.UpdatePosition(new Vector3(5.3, 2, 3));

    assert.equal(childTransform.position.x, 0.3);
    assert.equal(childTransform.position.y, 2);
    assert.equal(childTransform.position.z, 3);
    drag.Cancel();
});

test("keeps zero local axes exact when moving under a rotated parent", (context) => {
    const { scene, controller } = CreateHarness(context);
    const childTransform = scene.EntityManager.GetComponent(
        CHILD_ENTITY_ID,
        Transform,
    );
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(5, 0, 0),
        rotation: new Vector3(0, Math.PI / 2, 0),
        scale: new Vector3(1, 1, 1),
    });
    const drag = controller.BeginTransformDrag(
        scene,
        CHILD_ENTITY_ID,
        "Move Transform",
    );

    try {
        drag.UpdatePosition(new Vector3(6, 0, 0));

        assert.equal(Object.is(childTransform.position.x, 0), true);
        assert.equal(Object.is(childTransform.position.y, 0), true);
        assert.equal(childTransform.position.z, 1);
    } finally {
        drag.Cancel();
    }
});

test("rejects a drag when the parent transform cannot be inverted", (context) => {
    const { scene, controller } = CreateHarness(context);
    scene.SetTransform(ROOT_ENTITY_ID, {
        position: new Vector3(),
        rotation: new Vector3(),
        scale: new Vector3(0, 1, 1),
    });

    assert.throws(
        () => controller.BeginTransformDrag(scene, CHILD_ENTITY_ID, "Move Transform"),
        (error) =>
            error instanceof Error &&
            error.message === "Parent transform cannot be inverted.",
    );
    assert.equal(controller.IsBusy, false);
});

test("creates entities and supports undo and redo", async (context) => {
    const { scene, history, selection, controller } = CreateHarness(context);
    const entityId = controller.CreateEntity();

    assert.equal(scene.EntityManager.GetEntityName(entityId), "Entity");
    assert.ok(scene.EntityManager.GetComponent(entityId, Transform));
    assert.equal(selection.Current.entityId, entityId);

    await history.Undo();
    assert.equal(scene.EntityManager.GetEntityIds().includes(entityId), false);
    assert.equal(selection.Current, null);

    await history.Redo();
    assert.equal(scene.EntityManager.GetEntityName(entityId), "Entity");
    assert.ok(scene.EntityManager.GetComponent(entityId, Transform));
    assert.equal(selection.Current.entityId, entityId);
});

test("adds and removes components with validation and undo history", async (context) => {
    const { scene, history, selection, controller } = CreateHarness(context);
    const entityManager = scene.EntityManager;
    selection.Select(scene, CHILD_ENTITY_ID);

    await controller.AddComponent(scene, CHILD_ENTITY_ID, "angularVelocity");
    const component = entityManager.GetComponent(
        CHILD_ENTITY_ID,
        AngularVelocity,
    );
    assert.ok(component);

    await assert.rejects(
        controller.AddComponent(scene, CHILD_ENTITY_ID, "angularVelocity"),
        /already on this entity/,
    );
    await assert.rejects(
        controller.AddComponent(scene, EMPTY_ENTITY_ID, "angularVelocity"),
        /requires additional components/,
    );

    await history.Undo();
    assert.equal(entityManager.HasComponent(CHILD_ENTITY_ID, AngularVelocity), false);
    await history.Redo();
    assert.equal(
        entityManager.GetComponent(CHILD_ENTITY_ID, AngularVelocity),
        component,
    );

    controller.RemoveComponent(scene, CHILD_ENTITY_ID, "angularVelocity");
    assert.equal(entityManager.HasComponent(CHILD_ENTITY_ID, AngularVelocity), false);
    await history.Undo();
    assert.equal(
        entityManager.GetComponent(CHILD_ENTITY_ID, AngularVelocity),
        component,
    );
    await history.Redo();
    assert.equal(entityManager.HasComponent(CHILD_ENTITY_ID, AngularVelocity), false);
});

test("deletes a subtree and restores its hierarchy and component state", async (context) => {
    const { scene, history, selection, controller } = CreateHarness(context);
    const entityManager = scene.EntityManager;
    const angularVelocity = entityManager.GetComponent(
        ROOT_ENTITY_ID,
        AngularVelocity,
    );

    selection.Select(scene, CHILD_ENTITY_ID);
    controller.DeleteEntity(scene, ROOT_ENTITY_ID);
    assert.equal(selection.Current, null);

    scene.FixedUpdate(1 / 60, 1 / 60);
    assert.equal(entityManager.GetEntityIds().includes(ROOT_ENTITY_ID), false);
    assert.equal(entityManager.GetEntityIds().includes(CHILD_ENTITY_ID), false);

    await history.Undo();
    scene.FixedUpdate(1 / 60, 2 / 60);

    assert.equal(entityManager.GetEntityName(ROOT_ENTITY_ID), "Root");
    assert.equal(entityManager.GetEntityName(CHILD_ENTITY_ID), "Child");
    assert.equal(entityManager.IsEntityActive(ROOT_ENTITY_ID), false);
    assert.equal(entityManager.IsComponentEnabled(ROOT_ENTITY_ID, AngularVelocity), false);
    assert.equal(
        entityManager.GetComponent(ROOT_ENTITY_ID, AngularVelocity),
        angularVelocity,
    );
    assert.equal(
        entityManager.GetComponent(CHILD_ENTITY_ID, Parent).ParentEntityId,
        ROOT_ENTITY_ID,
    );
    assert.equal(selection.Current.entityId, ROOT_ENTITY_ID);

    await history.Redo();
    scene.FixedUpdate(1 / 60, 3 / 60);
    assert.equal(entityManager.GetEntityIds().includes(ROOT_ENTITY_ID), false);
    assert.equal(entityManager.GetEntityIds().includes(CHILD_ENTITY_ID), false);
});

test("rejects deletion of the active camera", (context) => {
    const { scene, history, controller } = CreateHarness(context);

    assert.throws(
        () => controller.DeleteEntity(scene, CAMERA_ENTITY_ID),
        /Switch to another camera/,
    );
    assert.equal(
        scene.EntityManager.GetEntityIds().includes(CAMERA_ENTITY_ID),
        true,
    );
    assert.equal(history.CanUndo, false);
});

test("catalog prevents removing a type required by another type", () => {
    class RequiredType {}
    class DependentType {}

    const catalog = new EditorComponentAuthoringCatalog();
    catalog.Register(
        CreateComponentTypeMetadata("required", RequiredType),
        { title: "Required" },
    );
    catalog.Register(
        CreateComponentTypeMetadata("dependent", DependentType, [RequiredType]),
        { title: "Dependent" },
    );
    const entityManager = {
        GetComponentEntries: () => [
            { componentType: RequiredType },
            { componentType: DependentType },
        ],
    };
    const context = { entityId: "test-entity", entityManager };

    assert.equal(catalog.CanRemove(RequiredType, context), false);
    assert.equal(catalog.CanRemove(DependentType, context), true);
});

test("guards pending component creation and rejects stale async targets", async (context) => {
    class DeferredComponent {}

    let deferred = CreateDeferred();
    const componentCatalog = new EditorComponentAuthoringCatalog();
    componentCatalog.Register(
        CreateComponentTypeMetadata("deferred", DeferredComponent, [Transform]),
        {
            title: "Deferred",
            create: () => deferred.promise,
        },
    );
    const harness = CreateHarness(context, componentCatalog);
    const { scene, history, selection, sceneManager, controller } = harness;

    const pendingAdd = controller.AddComponent(
        scene,
        ROOT_ENTITY_ID,
        "deferred",
    );
    assert.equal(controller.IsBusy, true);
    assert.throws(() => controller.CreateEntity(), /current editor action/);
    assert.throws(
        () => controller.DeleteEntity(scene, ROOT_ENTITY_ID),
        /current editor action/,
    );

    deferred.resolve(new DeferredComponent());
    await pendingAdd;
    assert.equal(controller.IsBusy, false);

    await history.Undo();
    assert.equal(
        scene.EntityManager.HasComponent(ROOT_ENTITY_ID, DeferredComponent),
        false,
    );

    deferred = CreateDeferred();
    const staleSelectionAdd = controller.AddComponent(
        scene,
        ROOT_ENTITY_ID,
        "deferred",
    );
    selection.Select(scene, CHILD_ENTITY_ID);
    deferred.resolve(new DeferredComponent());
    await assert.rejects(staleSelectionAdd, /selection changed/i);
    assert.equal(
        scene.EntityManager.HasComponent(ROOT_ENTITY_ID, DeferredComponent),
        false,
    );

    selection.Select(scene, ROOT_ENTITY_ID);
    deferred = CreateDeferred();
    const staleSceneAdd = controller.AddComponent(
        scene,
        ROOT_ENTITY_ID,
        "deferred",
    );
    sceneManager.ActiveScene = null;
    deferred.resolve(new DeferredComponent());
    await assert.rejects(staleSceneAdd, /scene or selection changed/i);

    sceneManager.ActiveScene = scene;
    assert.equal(controller.IsBusy, false);
    assert.equal(
        scene.EntityManager.HasComponent(ROOT_ENTITY_ID, DeferredComponent),
        false,
    );
});
