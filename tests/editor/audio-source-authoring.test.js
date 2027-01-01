import assert from "node:assert/strict";
import test from "node:test";
import { AudioSource } from "../../src/components/audio/audio-source.js";
import { Transform } from "../../src/components/transform.js";
import { CreateEditorComponentAuthoringCatalog } from "../../src/editor/component-authoring/catalog.js";

const ASSET_FIELD_ID = "audioSource.audioAssetId";
const VOLUME_FIELD_ID = "audioSource.volume";
const LOOP_FIELD_ID = "audioSource.loop";
const PLAY_ON_START_FIELD_ID = "audioSource.playOnStart";
const PLAY_ON_ACTION_FIELD_ID = "audioSource.playOnAction";

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName;
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.attributes = new Map();
        this.className = "";
        this.value = "";
        this.checked = false;
        this.disabled = false;
        this.required = false;
        this.type = "";
        this.isConnected = true;
        this.textContent = "";
    }

    append(...elements) {
        for (const element of elements) {
            element.parentElement = this;
            this.children.push(element);
        }
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }
}

function WithFakeDocument(callback) {
    const previousDocument = Object.getOwnPropertyDescriptor(
        globalThis,
        "document",
    );
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
            createElement: (tagName) => new FakeElement(tagName),
        },
    });

    try {
        return callback();
    } finally {
        if (previousDocument) {
            Object.defineProperty(globalThis, "document", previousDocument);
        } else {
            Reflect.deleteProperty(globalThis, "document");
        }
    }
}

function FindElements(root, predicate) {
    const matches = [];
    const visit = (element) => {
        if (predicate(element)) {
            matches.push(element);
        }
        for (const child of element.children) {
            visit(child);
        }
    };
    visit(root);
    return matches;
}

function CreateAssetCatalog(descriptors) {
    return {
        GetAll: () => descriptors,
        GetRequired(assetId) {
            const descriptor = descriptors.find(({ id }) => id === assetId);
            if (!descriptor) {
                throw new Error(`Unknown asset ID: ${assetId}`);
            }
            return descriptor;
        },
    };
}

function CreateHandle(assetId) {
    return { AssetId: assetId };
}

test("offers Audio Source only when Transform requirements are met and tracks its handle", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const componentTypes = new Set();
    const entityManager = {
        HasComponent: (_entityId, componentType) =>
            componentTypes.has(componentType),
    };

    assert.equal(catalog.GetById("audioSource").title, "Audio Source");
    assert.equal(
        catalog.GetInspectorByType(AudioSource).title,
        "Audio Source",
    );
    assert.equal(
        catalog.GetAddable(entityManager, "entity").some(
            ({ typeId }) => typeId === "audioSource",
        ),
        false,
    );

    componentTypes.add(Transform);
    assert.equal(
        catalog.GetAddable(entityManager, "entity").some(
            ({ typeId }) => typeId === "audioSource",
        ),
        true,
    );

    const component = new AudioSource(CreateHandle("audio:bgm"));
    assert.deepEqual(
        catalog.GetAssetIdsForComponent(AudioSource, component),
        ["audio:bgm"],
    );

    componentTypes.add(AudioSource);
    assert.equal(
        catalog.GetAddable(entityManager, "entity").some(
            ({ typeId }) => typeId === "audioSource",
        ),
        false,
    );
});

test("creates AudioSource from audio assets and rejects other asset types", async () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const audioHandle = CreateHandle("audio:music");
    const assetCatalog = CreateAssetCatalog([
        { id: "audio:music", typeId: "audio" },
        { id: "image:icon", typeId: "texture" },
    ]);
    const component = await catalog.Create("audioSource", {
        values: { audioAssetId: "audio:music" },
        getAssetMetadata: () => assetCatalog,
        acquireAssetHandle: async (assetId) => {
            assert.equal(assetId, "audio:music");
            return audioHandle;
        },
    });

    assert.ok(component instanceof AudioSource);
    assert.strictEqual(component.AudioHandle, audioHandle);

    await assert.rejects(
        catalog.Create("audioSource", {
            values: { audioAssetId: "image:icon" },
            getAssetMetadata: () => assetCatalog,
            acquireAssetHandle: async () => CreateHandle("image:icon"),
        }),
        {
            name: "TypeError",
            message: 'Asset "image:icon" is not an audio asset.',
        },
    );
});

test("renders audio-only add choices and disables the empty selector", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const addFields = catalog.GetById("audioSource").renderAddFields;

    WithFakeDocument(() => {
        const container = new FakeElement("div");
        addFields(container, {
            getAssetMetadata: () => CreateAssetCatalog([
                { id: "audio:music", typeId: "audio" },
                { id: "image:icon", typeId: "texture" },
            ]),
        });

        const select = FindElements(
            container,
            ({ dataset }) => dataset.componentCreateField === "audioAssetId",
        )[0];
        assert.ok(select);
        assert.equal(select.disabled, false);
        assert.equal(select.required, true);
        assert.deepEqual(
            select.children.map(({ value }) => value),
            ["", "audio:music"],
        );

        const emptyContainer = new FakeElement("div");
        addFields(emptyContainer, {
            getAssetMetadata: () => CreateAssetCatalog([]),
        });
        const emptySelect = FindElements(
            emptyContainer,
            ({ dataset }) => dataset.componentCreateField === "audioAssetId",
        )[0];
        const hint = FindElements(
            emptyContainer,
            ({ className }) => className === "inspector-authoring-hint",
        )[0];

        assert.equal(emptySelect.disabled, true);
        assert.equal(
            hint.textContent,
            "Add an audio asset to the manifest before creating this component.",
        );
    });
});

test("prepares AudioSource inspector edits and restores captured state", async () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const inspector = catalog.GetInspectorByType(AudioSource);
    const oldHandle = CreateHandle("audio:old");
    const nextHandle = CreateHandle("audio:new");
    const component = new AudioSource(oldHandle, {
        volume: 0.6,
        loop: true,
        playOnStart: true,
        playOnAction: "jump",
    });
    const previousState = inspector.capture({ component });
    const acquiredAssetIds = [];
    const assetAccess = {
        GetOptions(assetType) {
            assert.equal(assetType, "audio");
            return [[oldHandle.AssetId, oldHandle.AssetId]];
        },
        RequireType(assetId, assetType) {
            assert.equal(assetId, nextHandle.AssetId);
            assert.equal(assetType, "audio");
        },
        async AcquireHandle(assetId) {
            acquiredAssetIds.push(assetId);
            return nextHandle;
        },
    };

    const preparedAssetChange = await inspector.prepareApply({
        component,
        input: { value: nextHandle.AssetId },
        fieldId: ASSET_FIELD_ID,
        assetAccess,
    });
    preparedAssetChange.Commit();

    const preparedVolumeChange = await inspector.prepareApply({
        component,
        input: { value: "0.25" },
        fieldId: VOLUME_FIELD_ID,
        readNumber: (input) => Number(input.value),
    });
    preparedVolumeChange.Commit();

    const preparedLoopChange = await inspector.prepareApply({
        component,
        input: { checked: false },
        fieldId: LOOP_FIELD_ID,
    });
    preparedLoopChange.Commit();

    const preparedStartChange = await inspector.prepareApply({
        component,
        input: { checked: false },
        fieldId: PLAY_ON_START_FIELD_ID,
    });
    preparedStartChange.Commit();

    const preparedActionChange = await inspector.prepareApply({
        component,
        input: { value: "" },
        fieldId: PLAY_ON_ACTION_FIELD_ID,
    });
    preparedActionChange.Commit();

    assert.deepEqual(acquiredAssetIds, ["audio:new"]);
    assert.equal(component.AudioHandle, nextHandle);
    assert.equal(component.Volume, 0.25);
    assert.equal(component.Loop, false);
    assert.equal(component.PlayOnStart, false);
    assert.equal(component.PlayOnAction, null);

    const nextState = inspector.capture({ component });
    assert.equal(inspector.equals(previousState, nextState), false);
    assert.deepEqual(inspector.sync({ component }), {
        [ASSET_FIELD_ID]: "audio:new",
        [VOLUME_FIELD_ID]: 0.25,
        [LOOP_FIELD_ID]: false,
        [PLAY_ON_START_FIELD_ID]: false,
        [PLAY_ON_ACTION_FIELD_ID]: "",
    });
    assert.equal(inspector.getEditLabel(VOLUME_FIELD_ID), "Change audio volume");

    inspector.restore({ component, value: previousState });
    assert.strictEqual(component.AudioHandle, oldHandle);
    assert.equal(component.Volume, 0.6);
    assert.equal(component.Loop, true);
    assert.equal(component.PlayOnStart, true);
    assert.equal(component.PlayOnAction, "jump");
    assert.deepEqual(
        catalog.GetAssetIdsForComponent(AudioSource, component),
        ["audio:old"],
    );
});

test("renders editable inspector fields and keeps validation errors recoverable", async () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const inspector = catalog.GetInspectorByType(AudioSource);
    const component = new AudioSource(CreateHandle("audio:music"));
    const container = new FakeElement("div");
    const fieldIds = [
        ASSET_FIELD_ID,
        VOLUME_FIELD_ID,
        LOOP_FIELD_ID,
        PLAY_ON_START_FIELD_ID,
        PLAY_ON_ACTION_FIELD_ID,
    ];

    WithFakeDocument(() => {
        inspector.render(container, {
            component,
            assetAccess: {
                GetOptions: () => [["audio:music", "audio:music"]],
            },
            getInputActionNames: () => [],
        });
    });

    const fields = FindElements(
        container,
        ({ dataset }) => fieldIds.includes(dataset.inspectorField),
    );
    const fieldErrors = FindElements(
        container,
        ({ dataset }) => fieldIds.includes(dataset.errorFor),
    );
    assert.deepEqual(
        fields.map(({ dataset }) => dataset.inspectorField).sort(),
        [...fieldIds].sort(),
    );
    assert.deepEqual(
        fieldErrors.map(({ dataset }) => dataset.errorFor).sort(),
        [...fieldIds].sort(),
    );

    const previousState = inspector.capture({ component });
    const invalidVolumeEdit = await inspector.prepareApply({
        component,
        input: { value: "1.5" },
        fieldId: VOLUME_FIELD_ID,
        readNumber: (input) => Number(input.value),
    });
    assert.throws(
        () => invalidVolumeEdit.Commit(),
        {
            name: "RangeError",
            message: "AudioSource volume must be a number from 0 to 1.",
        },
    );
    assert.deepEqual(inspector.capture({ component }), previousState);

    const inputs = new Map(
        fieldIds.map((fieldId) => [
            fieldId,
            { isConnected: true, value: "", checked: false },
        ]),
    );
    inspector.restoreInput({
        component,
        input: inputs.get(ASSET_FIELD_ID),
        fieldId: ASSET_FIELD_ID,
    });
    inspector.restoreInput({
        component,
        input: inputs.get(VOLUME_FIELD_ID),
        fieldId: VOLUME_FIELD_ID,
    });
    inspector.restoreInput({
        component,
        input: inputs.get(LOOP_FIELD_ID),
        fieldId: LOOP_FIELD_ID,
    });
    inspector.restoreInput({
        component,
        input: inputs.get(PLAY_ON_START_FIELD_ID),
        fieldId: PLAY_ON_START_FIELD_ID,
    });
    inspector.restoreInput({
        component,
        input: inputs.get(PLAY_ON_ACTION_FIELD_ID),
        fieldId: PLAY_ON_ACTION_FIELD_ID,
    });

    assert.equal(inputs.get(ASSET_FIELD_ID).value, "audio:music");
    assert.equal(inputs.get(VOLUME_FIELD_ID).value, "1");
    assert.equal(inputs.get(LOOP_FIELD_ID).checked, false);
    assert.equal(inputs.get(PLAY_ON_START_FIELD_ID).checked, false);
    assert.equal(inputs.get(PLAY_ON_ACTION_FIELD_ID).value, "");
});

test("renders input actions with None first and the current action selected", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const inspector = catalog.GetInspectorByType(AudioSource);
    const component = new AudioSource(CreateHandle("audio:music"), {
        playOnAction: "jump",
    });

    WithFakeDocument(() => {
        const container = new FakeElement("div");
        inspector.render(container, {
            component,
            assetAccess: { GetOptions: () => [] },
            getInputActionNames: () => ["run", "jump"],
        });
        const [select] = FindElements(
            container,
            ({ dataset }) => dataset.inspectorField === PLAY_ON_ACTION_FIELD_ID,
        );
        assert.equal(select.tagName, "select");
        assert.deepEqual(
            select.children.map(({ value, textContent }) => [value, textContent]),
            [["", "None"], ["run", "run"], ["jump", "jump"]],
        );
        assert.equal(select.value, "jump");
    });
});

test("keeps an unknown current action selected", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const inspector = catalog.GetInspectorByType(AudioSource);
    const component = new AudioSource(CreateHandle("audio:music"), {
        playOnAction: "atack",
    });

    WithFakeDocument(() => {
        const container = new FakeElement("div");
        inspector.render(container, {
            component,
            assetAccess: { GetOptions: () => [] },
            getInputActionNames: () => ["jump"],
        });
        const [select] = FindElements(
            container,
            ({ dataset }) => dataset.inspectorField === PLAY_ON_ACTION_FIELD_ID,
        );
        assert.deepEqual(
            select.children.map(({ value, textContent }) => [value, textContent]),
            [["", "None"], ["jump", "jump"], ["atack", "atack (not in input map)"]],
        );
        assert.equal(select.value, "atack");
    });
});

test("commits and restores play on action selections", async () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const inspector = catalog.GetInspectorByType(AudioSource);
    const component = new AudioSource(CreateHandle("audio:music"), {
        playOnAction: "jump",
    });
    const previousState = inspector.capture({ component });

    for (const [value, expected] of [["jump", "jump"], ["", null]]) {
        const edit = await inspector.prepareApply({
            component,
            input: { value },
            fieldId: PLAY_ON_ACTION_FIELD_ID,
        });
        edit.Commit();
        assert.equal(component.PlayOnAction, expected);
        assert.equal(inspector.sync({ component })[PLAY_ON_ACTION_FIELD_ID], value);
    }

    inspector.restore({ component, value: previousState });
    const input = { isConnected: true, value: "jump" };
    inspector.restoreInput({ component, input, fieldId: PLAY_ON_ACTION_FIELD_ID });
    assert.equal(component.PlayOnAction, "jump");
    assert.equal(input.value, "jump");
});
