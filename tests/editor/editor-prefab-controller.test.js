import assert from "node:assert/strict";
import test from "node:test";
import { CreateSceneComponentRegistry } from "../../src/components/register-scene-components.js";
import { SceneLoader } from "../../src/core/scene/scene-loader.js";
import { ProjectJsonConflictError } from "../../src/editor/documents/project-json-file-store.js";
import { EditorSelection } from "../../src/editor/state/editor-selection.js";
import { SceneAction } from "../../src/editor/scene/editor-scene-change-policy.js";
import { PROJECT_ASSETS_CHANGED_EVENT } from "../../src/editor/shared/project-constants.js";
import { EcsDocumentAdapter } from "../../src/serialization/adapters/ecs-document-adapter.js";
import { JsonFormat } from "../../src/serialization/json-format.js";
import { ValidatePrefabDocument } from "../../src/serialization/prefab-document.js";
import { EditorPrefabController } from "../../src/editor/prefabs/editor-prefab-controller.js";

const CAMERA_ENTITY_ID = "10203040-aaaa-4aaa-8aaa-102030405060";
const ROOT_ENTITY_ID = "20304050-bbbb-4bbb-9bbb-203040506070";
const CHILD_ENTITY_ID = "30405060-cccc-4ccc-accc-304050607080";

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

function CreateCameraRecord() {
    return {
        typeId: "camera",
        version: 1,
        data: {
            fieldOfView: Math.PI / 3,
            nearPlane: 0.1,
            farPlane: 100,
        },
    };
}

function CreateSceneDocument() {
    return {
        format: "astral-scene",
        version: 1,
        name: "prefab-controller-test",
        assets: [],
        activeCameraEntityId: CAMERA_ENTITY_ID,
        entities: [
            {
                id: CAMERA_ENTITY_ID,
                name: "Main Camera",
                components: [CreateTransformRecord(), CreateCameraRecord()],
            },
            {
                id: ROOT_ENTITY_ID,
                name: "Prefab Root",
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
                name: "Camera Child",
                components: [
                    CreateTransformRecord(),
                    {
                        typeId: "parent",
                        version: 1,
                        data: { parentEntityId: ROOT_ENTITY_ID },
                    },
                    CreateCameraRecord(),
                ],
            },
        ],
    };
}

function CreateHarness(context) {
    const componentRegistry = CreateSceneComponentRegistry();
    const scene = new SceneLoader(componentRegistry).LoadData(
        CreateSceneDocument(),
    );
    const selection = new EditorSelection();
    selection.Select(scene, ROOT_ENTITY_ID);

    let isPlayModeActive = false;
    const sceneChangePolicy = {
        GetPlayModeBlockMessage(action) {
            if (!isPlayModeActive) {
                return null;
            }
            if (action === SceneAction.SavePrefab) {
                return "Stop play mode to save a prefab.";
            }
            return action === SceneAction.PlacePrefab
                ? "Stop play mode to place a prefab."
                : null;
        },
        Subscribe() {
            return () => {};
        },
        SetPlayModeActive(value) {
            isPlayModeActive = value;
        },
    };

    const fileStore = {
        createCalls: [],
        readCalls: [],
        readContent: "{}",
        readError: null,
        error: null,
        async Create(relativePath, content) {
            this.createCalls.push({ relativePath, content });
            if (this.error) {
                throw this.error;
            }
        },
        async Read(relativePath) {
            this.readCalls.push(relativePath);
            if (this.readError) {
                throw this.readError;
            }
            return { content: this.readContent };
        },
    };
    const eventTarget = {
        events: [],
        dispatchEvent(event) {
            this.events.push(event);
            return true;
        },
    };
    const logger = {
        errors: [],
        Error(message, error) {
            this.errors.push({ message, error });
        },
    };
    const statusMessages = [];
    const sceneManager = { ActiveScene: scene };
    const authoring = {
        IsBusy: false,
        placeCalls: [],
        async PlacePrefab(scene, data) {
            this.placeCalls.push({ scene, data });
            return ROOT_ENTITY_ID;
        },
    };
    const documentAdapter = new EcsDocumentAdapter(componentRegistry);
    const options = {
        sceneManager,
        selection,
        documentAdapter,
        fileStore,
        authoring,
        sceneChangePolicy,
        showStatus: (message) => statusMessages.push(message),
        eventTarget,
        logger,
    };

    context.after(() => scene.Dispose());
    return {
        scene,
        selection,
        sceneManager,
        documentAdapter,
        fileStore,
        authoring,
        sceneChangePolicy,
        eventTarget,
        logger,
        statusMessages,
        options,
        CreateController(overrides = {}) {
            return new EditorPrefabController({
                ...options,
                ...overrides,
            });
        },
    };
}

function CreateSaveDialogFixture() {
    const dialog = {
        open: false,
        selectors: new Map(),
        querySelector(selector) {
            return this.selectors.get(selector) ?? null;
        },
        addEventListener() {},
        removeEventListener() {},
        showModal() {
            this.open = true;
        },
        close() {
            this.open = false;
        },
    };
    const input = { value: "" };
    const message = { textContent: "" };
    const saveButton = {
        disabled: true,
        title: "",
        listeners: new Map(),
        addEventListener(name, handler) {
            this.listeners.set(name, handler);
        },
        removeEventListener(name, handler) {
            if (this.listeners.get(name) === handler) {
                this.listeners.delete(name);
            }
        },
        Click() {
            if (!this.disabled) {
                this.listeners.get("click")?.({ target: this });
            }
        },
    };
    dialog.selectors.set('[data-role="prefab-save-path"]', input);
    dialog.selectors.set('[data-role="prefab-save-message"]', message);
    return {
        rootElement: {
            ownerDocument: {
                getElementById: (id) => {
                    if (id === "editor-save-prefab-dialog") {
                        return dialog;
                    }
                    return id === "editor-save-prefab" ? saveButton : null;
                },
            },
        },
        dialog,
        input,
        message,
        saveButton,
    };
}

test("validates editor prefab controller options", (context) => {
    const harness = CreateHarness(context);
    const invalidOptions = [
        ["scene manager", { sceneManager: null }],
        ["selection", { selection: null }],
        ["document adapter", { documentAdapter: {} }],
        ["file store Create", { fileStore: { Read() {} } }],
        ["file store Read", { fileStore: { Create() {} } }],
        ["authoring state", { authoring: null }],
        ["authoring PlacePrefab", { authoring: { IsBusy: false } }],
        [
            "scene change policy",
            { sceneChangePolicy: { Subscribe() {} } },
        ],
        ["status callback", { showStatus: null }],
        ["event target", { eventTarget: {} }],
        ["logger", { logger: {} }],
    ];

    assert.throws(
        () => new EditorPrefabController(null),
        TypeError,
        "options object",
    );
    for (const [name, overrides] of invalidOptions) {
        assert.throws(
            () =>
                new EditorPrefabController({
                    ...harness.options,
                    ...overrides,
                }),
            TypeError,
            name,
        );
    }
});

test("blocks prefab save in play mode, while busy, and without the active selection", (context) => {
    const harness = CreateHarness(context);
    const controller = harness.CreateController();

    harness.sceneChangePolicy.SetPlayModeActive(true);
    harness.authoring.IsBusy = true;
    harness.selection.Clear();
    assert.equal(
        controller.GetSaveBlockMessage(),
        "Stop play mode to save a prefab.",
    );

    harness.sceneChangePolicy.SetPlayModeActive(false);
    assert.equal(
        controller.GetSaveBlockMessage(),
        "Wait for the current editor action to finish.",
    );

    harness.authoring.IsBusy = false;
    assert.equal(
        controller.GetSaveBlockMessage(),
        "Select an entity to save as a prefab.",
    );

    const otherScene = new SceneLoader(
        CreateSceneComponentRegistry(),
    ).LoadData(CreateSceneDocument());
    context.after(() => otherScene.Dispose());
    harness.selection.Select(otherScene, ROOT_ENTITY_ID);
    assert.equal(
        controller.GetSaveBlockMessage(),
        "Select an entity to save as a prefab.",
    );

    harness.selection.Select(harness.scene, ROOT_ENTITY_ID);
    harness.sceneManager.ActiveScene = null;
    assert.equal(
        controller.GetSaveBlockMessage(),
        "Select an entity to save as a prefab.",
    );
});

test("allows prefab save when the active scene has the selected entity", (context) => {
    const harness = CreateHarness(context);

    assert.equal(harness.CreateController().GetSaveBlockMessage(), null);
});

test("blocks prefab placement in play mode, while busy, and without an active scene", (context) => {
    const harness = CreateHarness(context);
    const controller = harness.CreateController();

    harness.sceneChangePolicy.SetPlayModeActive(true);
    harness.authoring.IsBusy = true;
    harness.sceneManager.ActiveScene = null;
    assert.equal(
        controller.GetPlaceBlockMessage(),
        "Stop play mode to place a prefab.",
    );

    harness.sceneChangePolicy.SetPlayModeActive(false);
    assert.equal(
        controller.GetPlaceBlockMessage(),
        "Wait for the current editor action to finish.",
    );

    harness.authoring.IsBusy = false;
    assert.equal(
        controller.GetPlaceBlockMessage(),
        "Open a scene to place a prefab.",
    );

    harness.sceneManager.ActiveScene = harness.scene;
    assert.equal(controller.GetPlaceBlockMessage(), null);
});

test("places a prefab and returns its root name and active scene name", async (context) => {
    const harness = CreateHarness(context);
    const relativePath = "prefabs/crate.prefab.json";
    const prefabData = { format: "astral-prefab", version: 1 };
    harness.fileStore.readContent = JsonFormat.Stringify(prefabData);

    const result = await harness.CreateController().PlacePrefab(relativePath);

    assert.deepEqual(result, {
        ok: true,
        message: "Placed Prefab Root in prefab-controller-test.",
    });
    assert.deepEqual(harness.fileStore.readCalls, [relativePath]);
    assert.deepEqual(harness.authoring.placeCalls, [
        { scene: harness.scene, data: prefabData },
    ]);
});

test("logs and reports a prefab read error", async (context) => {
    const harness = CreateHarness(context);
    const error = new Error("Disk is unavailable.");
    harness.fileStore.readError = error;

    const result = await harness.CreateController().PlacePrefab(
        "prefabs/crate.prefab.json",
    );

    assert.deepEqual(result, {
        ok: false,
        message: "Could not place prefab: Disk is unavailable.",
    });
    assert.deepEqual(harness.logger.errors, [
        { message: "Prefab placement failed.", error },
    ]);
});

test("logs and reports invalid prefab JSON", async (context) => {
    const harness = CreateHarness(context);
    harness.fileStore.readContent = "{ invalid";

    const result = await harness.CreateController().PlacePrefab(
        "prefabs/crate.prefab.json",
    );

    assert.equal(result.ok, false);
    assert.match(result.message, /^Could not place prefab: /);
    assert.equal(harness.logger.errors.length, 1);
    assert.equal(
        harness.logger.errors[0].message,
        "Prefab placement failed.",
    );
});

test("logs and reports a prefab authoring error", async (context) => {
    const harness = CreateHarness(context);
    const error = new Error("Prefab data is invalid.");
    harness.authoring.PlacePrefab = async () => {
        throw error;
    };

    const result = await harness.CreateController().PlacePrefab(
        "prefabs/crate.prefab.json",
    );

    assert.deepEqual(result, {
        ok: false,
        message: "Could not place prefab: Prefab data is invalid.",
    });
    assert.deepEqual(harness.logger.errors, [
        { message: "Prefab placement failed.", error },
    ]);
});

test("forwards prefab placement subscriptions to the scene change policy", (context) => {
    const harness = CreateHarness(context);
    const listener = () => {};
    const unsubscribe = () => {};
    let subscribedListener = null;
    harness.sceneChangePolicy.Subscribe = (callback) => {
        subscribedListener = callback;
        return unsubscribe;
    };

    const result = harness.CreateController().Subscribe(listener);

    assert.equal(subscribedListener, listener);
    assert.equal(result, unsubscribe);
});

test("saves a valid prefab, dispatches the asset event, and shows status", async (context) => {
    const harness = CreateHarness(context);
    const relativePath = "assets/prefabs/props/crate.prefab.json";
    const result = await harness.CreateController().SaveSelection(relativePath);

    assert.deepEqual(result, {
        ok: true,
        message: "Saved " + relativePath + ".",
    });
    assert.equal(harness.fileStore.createCalls.length, 1);
    assert.equal(
        harness.fileStore.createCalls[0].relativePath,
        relativePath,
    );

    const data = JsonFormat.Parse(harness.fileStore.createCalls[0].content);
    assert.deepEqual(
        [...ValidatePrefabDocument(data)],
        [ROOT_ENTITY_ID, CHILD_ENTITY_ID],
    );
    assert.equal(data.entities[0].active, false);
    assert.equal(
        data.entities[0].components.find(
            ({ typeId }) => typeId === "angularVelocity",
        ).enabled,
        false,
    );
    assert.equal(
        data.entities[1].components.some(({ typeId }) => typeId === "camera"),
        true,
    );
    assert.equal(harness.eventTarget.events.length, 1);
    assert.equal(
        harness.eventTarget.events[0].type,
        PROJECT_ASSETS_CHANGED_EVENT,
    );
    assert.deepEqual(harness.statusMessages, ["Saved " + relativePath + "."]);
});

test("returns the existing path message for a file conflict without logging", async (context) => {
    const harness = CreateHarness(context);
    harness.fileStore.error = new ProjectJsonConflictError(
        "Prefab already exists.",
        null,
    );

    const result = await harness.CreateController().SaveSelection(
        "assets/prefabs/crate.prefab.json",
    );

    assert.deepEqual(result, {
        ok: false,
        message: "A prefab already exists at this path. Choose another name.",
    });
    assert.deepEqual(harness.logger.errors, []);
});

test("logs and reports a generic prefab save error", async (context) => {
    const harness = CreateHarness(context);
    const error = new Error("Disk is read-only.");
    harness.fileStore.error = error;

    const result = await harness.CreateController().SaveSelection(
        "assets/prefabs/crate.prefab.json",
    );

    assert.deepEqual(result, {
        ok: false,
        message: "Prefab save failed: Disk is read-only.",
    });
    assert.deepEqual(harness.logger.errors, [
        { message: "Prefab save failed.", error },
    ]);
});

test("refuses to save while parent changes are pending", async (context) => {
    const harness = CreateHarness(context);
    harness.scene.SetParent(CHILD_ENTITY_ID, null);

    const result = await harness.CreateController().SaveSelection(
        "assets/prefabs/crate.prefab.json",
    );

    assert.deepEqual(result, {
        ok: false,
        message: "Wait for the scene update to finish before saving this prefab.",
    });
    assert.deepEqual(harness.fileStore.createCalls, []);
});

test("refuses to save while an entity in the prefab is pending destruction", async (context) => {
    const harness = CreateHarness(context);
    harness.scene.DestroyEntity(CHILD_ENTITY_ID);

    const result = await harness.CreateController().SaveSelection(
        "assets/prefabs/crate.prefab.json",
    );

    assert.deepEqual(result, {
        ok: false,
        message: "Wait for the scene update to finish before saving this prefab.",
    });
    assert.deepEqual(harness.fileStore.createCalls, []);
});

test("does not open the save dialog when saving is blocked", (context) => {
    const harness = CreateHarness(context);
    const dialogFixture = CreateSaveDialogFixture();
    harness.sceneChangePolicy.SetPlayModeActive(true);
    const controller = harness.CreateController({
        rootElement: dialogFixture.rootElement,
    });

    assert.equal(controller.OpenSaveDialog(), false);
    assert.equal(dialogFixture.dialog.open, false);
    assert.deepEqual(harness.statusMessages, [
        "Stop play mode to save a prefab.",
    ]);
});

test("suggests a sanitized path for the selected entity", (context) => {
    const harness = CreateHarness(context);
    const dialogFixture = CreateSaveDialogFixture();
    harness.scene.EntityManager.SetEntityName(ROOT_ENTITY_ID, "Crate: Big");
    const controller = harness.CreateController({
        rootElement: dialogFixture.rootElement,
    });

    assert.equal(controller.OpenSaveDialog(), true);
    assert.equal(dialogFixture.input.value, "prefabs/Crate_ Big.prefab.json");
    assert.equal(dialogFixture.dialog.open, true);
});

test("closes the save dialog after a successful save", async (context) => {
    const harness = CreateHarness(context);
    const dialogFixture = CreateSaveDialogFixture();
    const controller = harness.CreateController({
        rootElement: dialogFixture.rootElement,
    });
    dialogFixture.dialog.open = true;

    await controller._SaveFromDialog("prefabs/crate.prefab.json");

    assert.equal(dialogFixture.dialog.open, false);
    assert.deepEqual(harness.statusMessages, [
        "Saved prefabs/crate.prefab.json.",
    ]);
});

test("shows the save error in the dialog after a failed save", async (context) => {
    const harness = CreateHarness(context);
    const dialogFixture = CreateSaveDialogFixture();
    harness.fileStore.error = new ProjectJsonConflictError(
        "Prefab already exists.",
        null,
    );
    const controller = harness.CreateController({
        rootElement: dialogFixture.rootElement,
    });
    dialogFixture.dialog.open = true;

    await controller._SaveFromDialog("prefabs/crate.prefab.json");

    assert.equal(dialogFixture.dialog.open, true);
    assert.equal(
        dialogFixture.message.textContent,
        "A prefab already exists at this path. Choose another name.",
    );
});

test("mounts the File menu prefab action and opens the dialog", (context) => {
    const harness = CreateHarness(context);
    const dialogFixture = CreateSaveDialogFixture();
    const controller = harness.CreateController({
        rootElement: dialogFixture.rootElement,
    });
    context.after(() => controller.Dispose());

    controller.Mount();

    assert.equal(dialogFixture.saveButton.disabled, false);
    assert.equal(
        dialogFixture.saveButton.title,
        "Save the selected entity and its children as a prefab.",
    );
    dialogFixture.saveButton.Click();
    assert.equal(dialogFixture.dialog.open, true);
});

test("disables the File menu prefab action when saving is blocked", (context) => {
    const harness = CreateHarness(context);
    const dialogFixture = CreateSaveDialogFixture();
    harness.sceneChangePolicy.SetPlayModeActive(true);
    const controller = harness.CreateController({
        rootElement: dialogFixture.rootElement,
    });
    context.after(() => controller.Dispose());

    controller.Mount();

    assert.equal(dialogFixture.saveButton.disabled, true);
    assert.equal(
        dialogFixture.saveButton.title,
        "Stop play mode to save a prefab.",
    );
    dialogFixture.saveButton.Click();
    assert.equal(dialogFixture.dialog.open, false);
});
