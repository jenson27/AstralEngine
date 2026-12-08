import assert from "node:assert/strict";
import test from "node:test";
import { MeshRenderer } from "../../src/components/graphics/mesh-renderer.js";
import { CreateComponentTypeMetadata } from "../../src/core/ecs/component-type-metadata.js";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { EditorSelection } from "../../src/editor/state/editor-selection.js";
import {
    CreateEditorComponentAuthoringCatalog,
    EditorComponentAuthoringCatalog,
} from "../../src/editor/component-authoring/catalog.js";
import { EditorSceneAssetTracker } from "../../src/editor/scene/editor-scene-asset-tracker.js";
import { InspectorEditController } from "../../src/editor/panels/inspector/edit-controller.js";

const ENTITY_ID = "10203040-aaaa-4aaa-8aaa-102030405060";
const OTHER_ENTITY_ID = "20304050-bbbb-4bbb-9bbb-203040506070";
const COMPONENT_KEY = "component-0";

class AssetComponent {
    constructor(assetId) {
        this.assetId = assetId;
    }
}

function CreateHarness(inspector) {
    const componentsByEntity = new Map([
        [ENTITY_ID, new AssetComponent("mesh:old")],
        [OTHER_ENTITY_ID, new AssetComponent("mesh:other")],
    ]);
    const scene = {
        EntityManager: {
            GetEntityName(entityId) {
                if (!componentsByEntity.has(entityId)) {
                    throw new Error("Entity does not exist.");
                }
                return entityId;
            },
            GetComponent(entityId, componentType) {
                return componentType === AssetComponent
                    ? componentsByEntity.get(entityId)
                    : undefined;
            },
        },
    };
    const sceneManager = {
        ActiveScene: scene,
    };
    const selection = new EditorSelection();
    selection.Select(scene, ENTITY_ID);
    const history = new EditorCommandHistory();
    history.SetScene(scene);
    const componentCatalog = new EditorComponentAuthoringCatalog();
    componentCatalog.Register(
        CreateComponentTypeMetadata("assetComponent", AssetComponent),
        {
            title: "Asset Component",
            inspector,
            getAssetIds: ({ component, state }) => {
                const assetId = state?.assetId ?? component?.assetId;
                return assetId ? [assetId] : [];
            },
        },
    );
    const controller = new InspectorEditController({
        sceneManager,
        selection,
        history,
        componentCatalog,
        componentTypesByKey: new Map([[COMPONENT_KEY, AssetComponent]]),
    });
    const input = {
        dataset: { inspectorField: "assetComponent.assetId" },
        value: "mesh:new",
        isConnected: true,
        closest: () => ({ dataset: { componentKey: COMPONENT_KEY } }),
    };

    return {
        component: componentsByEntity.get(ENTITY_ID),
        controller,
        history,
        input,
        scene,
        selection,
    };
}

function CreateEditableInspector() {
    return {
        title: "Asset Component",
        fieldPrefix: "assetComponent.",
        capture: ({ component }) => ({ assetId: component.assetId }),
        restore: ({ component, value }) => {
            component.assetId = value.assetId;
        },
        apply: ({ component, input }) => {
            component.assetId = input.value;
        },
        equals: (left, right) => left.assetId === right.assetId,
        getEditLabel: () => "Change asset",
    };
}

test("retains both asset references across inspector undo and redo", async () => {
    const harness = CreateHarness(CreateEditableInspector());

    await harness.controller.ApplyInput(
        harness.scene,
        ENTITY_ID,
        harness.input,
    );

    assert.equal(harness.component.assetId, "mesh:new");
    assert.deepEqual(harness.history.GetRetainedAssetIds(), [
        "mesh:old",
        "mesh:new",
    ]);

    await harness.history.Undo();
    assert.equal(harness.component.assetId, "mesh:old");
    await harness.history.Redo();
    assert.equal(harness.component.assetId, "mesh:new");
});

test("does not commit a prepared inspector edit after selection changes", async () => {
    let resolvePreparation;
    let didCommit = false;
    const preparation = new Promise((resolve) => {
        resolvePreparation = resolve;
    });
    const inspector = {
        ...CreateEditableInspector(),
        apply: undefined,
        prepareApply: () => preparation,
    };
    const harness = CreateHarness(inspector);

    const apply = harness.controller.ApplyInput(
        harness.scene,
        ENTITY_ID,
        harness.input,
    );
    harness.selection.Select(harness.scene, OTHER_ENTITY_ID);
    resolvePreparation({
        Commit() {
            didCommit = true;
        },
    });

    await assert.rejects(apply, /Scene, selection, or Inspector field changed/);
    assert.equal(didCommit, false);
    assert.equal(harness.history.CanUndo, false);
});

test("tracks live component assets and history-only asset references", async () => {
    const scene = {};
    const history = new EditorCommandHistory();
    history.SetScene(scene);
    let liveAssetIds = ["mesh:live"];
    const retainedSnapshots = [];
    const tracker = new EditorSceneAssetTracker({
        sceneManager: {
            ActiveScene: scene,
            async RetainActiveAssetHandles(activeScene, assetIds) {
                assert.strictEqual(activeScene, scene);
                retainedSnapshots.push(assetIds);
                return true;
            },
        },
        history,
        componentCatalog: {
            GetAssetIds: () => liveAssetIds,
        },
    });

    await tracker.Refresh();
    assert.deepEqual(retainedSnapshots.at(-1), ["mesh:live"]);

    liveAssetIds = [];
    history.RecordApplied({
        scene,
        label: "Keep asset for undo",
        undo: () => {},
        redo: () => {},
        retainedAssetIds: ["mesh:history"],
    });
    await tracker.Refresh();
    assert.deepEqual(retainedSnapshots.at(-1), ["mesh:history"]);

    history.SetScene(null);
    await tracker.Refresh();
    assert.deepEqual(retainedSnapshots.at(-1), []);
    tracker.Dispose();
});

test("combines built-in inspector metadata and Mesh Renderer asset references", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const component = {
        MeshHandle: { AssetId: "mesh:cube" },
        MaterialHandlesBySlot: {
            body: { AssetId: "material:stone" },
        },
    };
    const scene = {
        EntityManager: {
            GetEntityIds: () => [ENTITY_ID],
            GetComponentEntries: () => [
                { componentType: MeshRenderer, component },
            ],
        },
    };

    assert.equal(catalog.GetInspectorByType(MeshRenderer).title, "Mesh Renderer");
    assert.deepEqual(catalog.GetAssetIds(scene), [
        "mesh:cube",
        "material:stone",
    ]);
    assert.deepEqual(
        catalog.GetAssetIdsForState(MeshRenderer, {
            meshHandle: { AssetId: "mesh:sphere" },
            materialHandlesBySlot: {
                body: { AssetId: "material:wood" },
            },
        }),
        ["mesh:sphere", "material:wood"],
    );
});

test("applies built-in name and active fields through history", async () => {
    const harness = CreateHarness(CreateEditableInspector());
    let entityName = "Entity";
    let isActive = true;
    harness.scene.EntityManager.GetEntityName = () => entityName;
    harness.scene.EntityManager.SetEntityName = (_entityId, value) => {
        entityName = value.trim();
        return entityName;
    };
    harness.scene.EntityManager.IsEntityActive = () => isActive;
    harness.scene.SetEntityActive = (_entityId, value) => {
        isActive = value;
        return true;
    };

    const nameInput = {
        ...harness.input,
        dataset: { inspectorField: "entity.name" },
        type: "text",
        value: "  Player  ",
    };
    await harness.controller.ApplyInput(harness.scene, ENTITY_ID, nameInput);
    assert.equal(entityName, "Player");
    assert.equal(nameInput.value, "Player");
    assert.equal(harness.history.UndoLabel, "Rename entity");
    await harness.history.Undo();
    assert.equal(entityName, "Entity");
    await harness.history.Redo();
    assert.equal(entityName, "Player");

    const activeInput = {
        ...harness.input,
        dataset: { inspectorField: "entity.active" },
        type: "checkbox",
        checked: false,
    };
    await harness.controller.ApplyInput(harness.scene, ENTITY_ID, activeInput);
    assert.equal(isActive, false);
    assert.equal(harness.history.UndoLabel, "Change entity active state");
    await harness.history.Undo();
    assert.equal(isActive, true);
    await harness.history.Redo();
    assert.equal(isActive, false);

    activeInput.checked = true;
    harness.controller.RestoreRejectedInput(
        harness.scene,
        ENTITY_ID,
        activeInput,
        "entity.active",
    );
    assert.equal(activeInput.checked, false);
});

test("applies enabled toggles through history and restores rejected input", async () => {
    const harness = CreateHarness(CreateEditableInspector());
    let isEnabled = true;
    harness.scene.EntityManager.IsComponentEnabled = (_entityId, componentType) => {
        assert.equal(componentType, AssetComponent);
        return isEnabled;
    };
    harness.scene.SetComponentEnabled = (_entityId, componentType, value) => {
        assert.equal(componentType, AssetComponent);
        isEnabled = value;
    };
    const input = {
        ...harness.input,
        dataset: { inspectorField: `component.enabled.${COMPONENT_KEY}` },
        type: "checkbox",
        checked: false,
    };

    await harness.controller.ApplyInput(harness.scene, ENTITY_ID, input);
    assert.equal(isEnabled, false);
    assert.equal(harness.history.UndoLabel, "Toggle AssetComponent");
    await harness.history.Undo();
    assert.equal(isEnabled, true);
    await harness.history.Redo();
    assert.equal(isEnabled, false);

    input.checked = true;
    harness.controller.RestoreRejectedInput(
        harness.scene,
        ENTITY_ID,
        input,
        `component.enabled.${COMPONENT_KEY}`,
    );
    assert.equal(input.checked, false);

    const missingComponentInput = {
        ...input,
        dataset: { inspectorField: "component.enabled.missing" },
    };
    await assert.rejects(
        harness.controller.ApplyInput(
            harness.scene,
            ENTITY_ID,
            missingComponentInput,
        ),
        { message: "Inspector component is no longer available." },
    );
});

test("restores component input and keeps validation errors visible", () => {
    const harness = CreateHarness({
        ...CreateEditableInspector(),
        restoreInput: ({ component, input }) => {
            input.value = component.assetId;
        },
    });
    harness.input.value = "rejected value";
    harness.controller.RestoreRejectedInput(
        harness.scene,
        ENTITY_ID,
        harness.input,
        "assetComponent.assetId",
    );
    assert.equal(harness.input.value, "mesh:old");

    const failingHarness = CreateHarness({
        ...CreateEditableInspector(),
        restoreInput() {
            throw new Error("The component was removed.");
        },
    });
    assert.doesNotThrow(() =>
        failingHarness.controller.RestoreRejectedInput(
            failingHarness.scene,
            ENTITY_ID,
            failingHarness.input,
            "assetComponent.assetId",
        ),
    );
    failingHarness.input.isConnected = false;
    failingHarness.input.value = "still rejected";
    failingHarness.controller.RestoreRejectedInput(
        failingHarness.scene,
        ENTITY_ID,
        failingHarness.input,
        "assetComponent.assetId",
    );
    assert.equal(failingHarness.input.value, "still rejected");
});

test("keeps preparation validation and non-editable field errors", async () => {
    const invalidPreparationHarness = CreateHarness({
        ...CreateEditableInspector(),
        apply: undefined,
        prepareApply: () => null,
    });
    await assert.rejects(
        invalidPreparationHarness.controller.ApplyInput(
            invalidPreparationHarness.scene,
            ENTITY_ID,
            invalidPreparationHarness.input,
        ),
        {
            name: "TypeError",
            message: "Inspector preparation must return a Commit function.",
        },
    );

    const nonEditableHarness = CreateHarness({
        ...CreateEditableInspector(),
        apply: undefined,
    });
    await assert.rejects(
        nonEditableHarness.controller.ApplyInput(
            nonEditableHarness.scene,
            ENTITY_ID,
            nonEditableHarness.input,
        ),
        { message: "This Inspector field cannot be edited." },
    );
});

test("commits prepared inspector edits only when the component is still current", async () => {
    let resolvePreparation;
    let didCommit = false;
    const preparation = new Promise((resolve) => {
        resolvePreparation = resolve;
    });
    const preparedHarness = CreateHarness({
        ...CreateEditableInspector(),
        apply: undefined,
        prepareApply: () => preparation,
    });
    const preparedApply = preparedHarness.controller.ApplyInput(
        preparedHarness.scene,
        ENTITY_ID,
        preparedHarness.input,
    );
    resolvePreparation({
        Commit() {
            didCommit = true;
            preparedHarness.component.assetId = preparedHarness.input.value;
        },
    });

    await preparedApply;
    assert.equal(didCommit, true);
    assert.equal(preparedHarness.component.assetId, "mesh:new");
    assert.equal(preparedHarness.history.UndoLabel, "Change asset");
    await preparedHarness.history.Undo();
    assert.equal(preparedHarness.component.assetId, "mesh:old");

    let resolveStalePreparation;
    let staleCommitCalled = false;
    const stalePreparation = new Promise((resolve) => {
        resolveStalePreparation = resolve;
    });
    const staleHarness = CreateHarness({
        ...CreateEditableInspector(),
        apply: undefined,
        prepareApply: () => stalePreparation,
    });
    const getComponent = staleHarness.scene.EntityManager.GetComponent;
    let isComponentChanged = false;
    staleHarness.scene.EntityManager.GetComponent = (...args) =>
        isComponentChanged
            ? new AssetComponent("mesh:replacement")
            : getComponent(...args);
    const staleApply = staleHarness.controller.ApplyInput(
        staleHarness.scene,
        ENTITY_ID,
        staleHarness.input,
    );
    isComponentChanged = true;
    resolveStalePreparation({
        Commit() {
            staleCommitCalled = true;
        },
    });

    await assert.rejects(
        staleApply,
        { message: "Inspector component changed before the edit completed." },
    );
    assert.equal(staleCommitCalled, false);
});
