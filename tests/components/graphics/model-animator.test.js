import assert from "node:assert/strict";
import test from "node:test";
import { ModelAnimator } from "../../../src/components/graphics/model-animator.js";
import { CreateSceneComponentRegistry } from "../../../src/components/register-scene-components.js";
import { AssetHandle } from "../../../src/core/assets/asset-handle.js";
import { SceneLoader } from "../../../src/core/scene/scene-loader.js";
import { EcsDocumentAdapter } from "../../../src/serialization/adapters/ecs-document-adapter.js";
import { Material } from "../../../src/graphics/material.js";
import { ModelAsset } from "../../../src/graphics/model-asset.js";
import { CreateCubeMesh } from "../../../src/graphics/primitives/cube.js";
import { Matrix4 } from "../../../src/math/matrix4.js";

const cameraId = "10203040-aaaa-4aaa-8aaa-102030405060";
const modelId = "20304050-bbbb-4bbb-9bbb-203040506070";

function CreateDocument(data) {
    return {
        format: "astral-scene",
        version: 1,
        name: "model-animator-test",
        assets: ["model:test"],
        activeCameraEntityId: cameraId,
        entities: [
            {
                id: cameraId,
                components: [
                    {
                        typeId: "transform",
                        version: 1,
                        data: {
                            position: [0, 0, 3],
                            rotation: [0, 0, 0],
                            scale: [1, 1, 1],
                        },
                    },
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
                id: modelId,
                components: [
                    {
                        typeId: "transform",
                        version: 1,
                        data: {
                            position: [0, 0, 0],
                            rotation: [0, 0, 0],
                            scale: [1, 1, 1],
                        },
                    },
                    {
                        typeId: "modelRenderer",
                        version: 1,
                        data: { modelAssetId: "model:test" },
                    },
                    { typeId: "modelAnimator", version: 1, data },
                ],
            },
        ],
    };
}

function CreateLoadOptions() {
    const handle = new AssetHandle("model:test");
    handle._Replace(new ModelAsset([
        {
            mesh: CreateCubeMesh(),
            material: new Material(null),
            transform: new Matrix4(),
        },
    ]));

    return {
        assetScope: { async Acquire() {} },
        componentServices: {
            ResolveAssetHandle(assetId, typeId) {
                assert.equal(assetId, "model:test");
                assert.equal(typeId, "model");
                return handle;
            },
        },
    };
}

test("round trips model animator settings through the registry", () => {
    const registry = CreateSceneComponentRegistry();
    for (const data of [
        { loop: true, speed: 1 },
        { loop: false, speed: 0.5, initialClip: "Walk" },
    ]) {
        const record = { typeId: "modelAnimator", version: 1, data };
        const { component } = registry.DeserializeComponent(record);
        assert.ok(component instanceof ModelAnimator);
        assert.deepEqual(registry.SerializeComponent(component), record);
    }
});

test("defaults missing model animator settings", () => {
    const registry = CreateSceneComponentRegistry();
    const { component } = registry.DeserializeComponent({
        typeId: "modelAnimator",
        version: 1,
        data: {},
    });
    assert.equal(component.InitialClip, null);
    assert.equal(component.Loop, true);
    assert.equal(component.Speed, 1);
    assert.deepEqual(registry.SerializeComponent(component).data, {
        loop: true,
        speed: 1,
    });
});

test("validates model animator settings", () => {
    const component = new ModelAnimator();
    for (const value of ["", "  ", 1, false, {}]) {
        assert.throws(() => { component.InitialClip = value; }, TypeError);
    }
    for (const value of [null, 0, "true", {}]) {
        assert.throws(() => { component.Loop = value; }, TypeError);
    }
    for (const value of [null, "1", false, {}]) {
        assert.throws(() => { component.Speed = value; }, TypeError);
    }
    for (const value of [NaN, Infinity, -Infinity, -1]) {
        assert.throws(() => { component.Speed = value; }, RangeError);
    }
    component.Speed = 0;
    assert.equal(component.Speed, 0);
});

test("requires ModelRenderer when the scene initializes", () => {
    const document = CreateDocument({});
    document.entities[1].components.splice(1, 1);
    document.assets = [];
    const loader = new SceneLoader(CreateSceneComponentRegistry());
    assert.throws(
        () => loader.LoadData(document),
        /Component "modelAnimator" requires "ModelRenderer"\./,
    );
});

test("loads and saves model animator JSON with an unknown clip", () => {
    const registry = CreateSceneComponentRegistry();
    const data = { loop: false, speed: 2, initialClip: "Missing" };
    const document = JSON.parse(JSON.stringify(CreateDocument(data)));
    const scene = new SceneLoader(registry).LoadData(document, CreateLoadOptions());
    try {
        const saved = new EcsDocumentAdapter(registry).Serialize(scene);
        const record = saved.entities.find(({ id }) => id === modelId)
            .components.find(({ typeId }) => typeId === "modelAnimator");
        assert.deepEqual(record, { typeId: "modelAnimator", version: 1, data });
        assert.deepEqual(saved.assets, ["model:test"]);
    } finally {
        scene.Dispose();
    }
});
