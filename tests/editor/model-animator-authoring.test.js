import assert from "node:assert/strict";
import test from "node:test";
import { ModelAnimator } from "../../src/components/graphics/model-animator.js";
import { ModelRenderer } from "../../src/components/graphics/model-renderer.js";
import { Transform } from "../../src/components/transform.js";
import { AssetHandle } from "../../src/core/assets/asset-handle.js";
import { AnimationClip } from "../../src/graphics/animation/animation-clip.js";
import { Material } from "../../src/graphics/material.js";
import { Mesh } from "../../src/graphics/mesh.js";
import { ModelAsset } from "../../src/graphics/model-asset.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { CreateEditorComponentAuthoringCatalog } from "../../src/editor/component-authoring/catalog.js";
import { ModelRendererInspector } from "../../src/editor/panels/inspector/components/model-renderer-inspector.js";

const ENTITY_ID = "entity";
const MODEL_ASSET_ID = "model:test";

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName;
        this.children = [];
        this.dataset = {};
        this.attributes = new Map();
        this.value = "";
        this.checked = false;
        this.textContent = "";
        this.isConnected = true;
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

    querySelector(selector) {
        const match = selector.match(/^\[data-error-for="([^"]+)"\]$/);
        if (!match) {
            return null;
        }
        return FindElement(this, (element) => element.dataset.errorFor === match[1]);
    }
}

function FindElement(root, predicate) {
    for (const child of root.children) {
        if (predicate(child)) {
            return child;
        }
        const nested = FindElement(child, predicate);
        if (nested) {
            return nested;
        }
    }
    return null;
}

function WithFakeDocument(callback) {
    const previousDocument = Object.getOwnPropertyDescriptor(
        globalThis,
        "document",
    );
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { createElement: (tagName) => new FakeElement(tagName) },
    });

    try {
        callback();
    } finally {
        if (previousDocument) {
            Object.defineProperty(globalThis, "document", previousDocument);
        } else {
            Reflect.deleteProperty(globalThis, "document");
        }
    }
}

function CreateClip(name, duration) {
    return new AnimationClip(name, [
        {
            nodeIndex: 0,
            path: "translation",
            interpolation: "LINEAR",
            times: new Float32Array([0, duration]),
            values: new Float32Array([0, 0, 0, 1, 0, 0]),
        },
    ]);
}

function CreateModelRenderer(clips = [], assetId = MODEL_ASSET_ID) {
    const model = new ModelAsset(
        [
            {
                mesh: new Mesh(
                    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
                    new Float32Array([0, 0, 1, 0, 0, 1]),
                ),
                material: new Material(null),
                transform: Matrix4.Identity(),
            },
        ],
        [],
        { clips },
    );
    const modelHandle = new AssetHandle(assetId);
    modelHandle._Replace(model);
    return new ModelRenderer(modelHandle);
}

function RenderInspector(inspector, component, modelRenderer) {
    const container = new FakeElement("div");
    const entityManager = {
        GetComponent: (entityId, componentType) => {
            assert.equal(entityId, ENTITY_ID);
            assert.equal(componentType, ModelRenderer);
            return modelRenderer;
        },
    };
    inspector.render(container, {
        component,
        entityManager,
        entityId: ENTITY_ID,
    });
    return container;
}

function FindField(root, fieldId) {
    return FindElement(root, (element) => element.dataset.inspectorField === fieldId);
}

test("Model Animator can be added only when the entity has ModelRenderer", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const componentTypes = new Set([Transform]);
    const entityManager = {
        HasComponent: (_entityId, componentType) =>
            componentTypes.has(componentType),
    };

    assert.equal(
        catalog.GetAddable(entityManager, ENTITY_ID)
            .some(({ typeId }) => typeId === "modelAnimator"),
        false,
    );

    componentTypes.add(ModelRenderer);
    assert.equal(
        catalog.GetAddable(entityManager, ENTITY_ID)
            .some(({ typeId }) => typeId === "modelAnimator"),
        true,
    );
});

test("creates Model Animator with its component defaults", async () => {
    const component = await CreateEditorComponentAuthoringCatalog().Create(
        "modelAnimator",
        {},
    );

    assert.ok(component instanceof ModelAnimator);
    assert.equal(component.InitialClip, null);
    assert.equal(component.Loop, true);
    assert.equal(component.Speed, 1);
});

test("registers the Model Animator inspector title", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();

    assert.equal(
        catalog.GetInspectorByType(ModelAnimator).title,
        "Model Animator",
    );
});

test("shows clip names with their durations in the initial clip select", () => {
    WithFakeDocument(() => {
        const component = new ModelAnimator();
        const container = RenderInspector(
            CreateEditorComponentAuthoringCatalog().GetInspectorByType(ModelAnimator),
            component,
            CreateModelRenderer([
                CreateClip("Walk", 1.25),
                CreateClip("Run", 0.75),
            ]),
        );
        const select = FindField(container, "modelAnimator.initialClip");

        assert.deepEqual(
            select.children.map(({ value, textContent }) => [value, textContent]),
            [
                ["", "None (rest pose)"],
                ["Walk", "Walk (1.25 s)"],
                ["Run", "Run (0.75 s)"],
            ],
        );
    });
});

test("shows an error when the saved clip is missing from the model", () => {
    WithFakeDocument(() => {
        const component = new ModelAnimator({ initialClip: "Missing" });
        const container = RenderInspector(
            CreateEditorComponentAuthoringCatalog().GetInspectorByType(ModelAnimator),
            component,
            CreateModelRenderer([CreateClip("Walk", 1.25)]),
        );
        const error = FindElement(
            container,
            (element) => element.dataset.errorFor === "modelAnimator.initialClip",
        );

        assert.equal(
            error.textContent,
            'Clip "Missing" is not in model "model:test".',
        );
        assert.equal(
            FindField(container, "modelAnimator.initialClip").value,
            "Missing",
        );
    });
});

test("shows the no animation clips message for a model without clips", () => {
    WithFakeDocument(() => {
        const container = RenderInspector(
            CreateEditorComponentAuthoringCatalog().GetInspectorByType(ModelAnimator),
            new ModelAnimator(),
            CreateModelRenderer(),
        );
        const message = FindElement(
            container,
            (element) =>
                element.tagName === "output" &&
                element.textContent === "This model has no animation clips.",
        );

        assert.ok(message);
    });
});

test("applies initial clip, loop, and speed changes", () => {
    const inspector = CreateEditorComponentAuthoringCatalog()
        .GetInspectorByType(ModelAnimator);
    const component = new ModelAnimator();
    const prepareApply = (
        fieldId,
        input,
        readNumber = (field) => Number(field.value),
    ) =>
        inspector.prepareApply({ component, fieldId, input, readNumber });

    prepareApply("modelAnimator.initialClip", { value: "Walk" }).Commit();
    prepareApply("modelAnimator.loop", { checked: false }).Commit();
    prepareApply("modelAnimator.speed", { value: "1.5" }).Commit();

    assert.equal(component.InitialClip, "Walk");
    assert.equal(component.Loop, false);
    assert.equal(component.Speed, 1.5);
});

test("restores initial clip, loop, and speed from captured state", () => {
    const inspector = CreateEditorComponentAuthoringCatalog()
        .GetInspectorByType(ModelAnimator);
    const component = new ModelAnimator({
        initialClip: "Walk",
        loop: false,
        speed: 0.5,
    });
    const previousState = inspector.capture({ component });

    component.InitialClip = "Run";
    component.Loop = true;
    component.Speed = 2;
    inspector.restore({ component, value: previousState });

    assert.equal(component.InitialClip, "Walk");
    assert.equal(component.Loop, false);
    assert.equal(component.Speed, 0.5);
});

test("refreshes the inspector after a ModelRenderer model change", () => {
    assert.deepEqual(
        ModelRendererInspector.refreshOnChange,
        ["modelRenderer.modelAssetId"],
    );
});
