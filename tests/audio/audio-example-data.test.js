import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AudioSource } from "../../src/components/audio/audio-source.js";
import { CreateSceneComponentRegistry } from "../../src/components/register-scene-components.js";
import { AssetCatalog } from "../../src/core/assets/asset-catalog.js";
import { SceneLoader } from "../../src/core/scene/scene-loader.js";

const CAMERA_ID = "10203040-aaaa-4aaa-8aaa-102030405060";
const AUDIO_ENTITY_ID = "20304050-bbbb-4bbb-9bbb-203040506070";

function CreateAudioScene(assets = []) {
    const transform = {
        typeId: "transform",
        version: 1,
        data: {
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
        },
    };

    return {
        format: "astral-scene",
        version: 1,
        name: "audio-source-validation",
        activeCameraEntityId: CAMERA_ID,
        assets,
        entities: [
            {
                id: CAMERA_ID,
                components: [
                    transform,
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
                id: AUDIO_ENTITY_ID,
                components: [
                    transform,
                    {
                        typeId: "audioSource",
                        version: 1,
                        data: { audioAssetId: "audio:sfx-jump" },
                    },
                ],
            },
        ],
    };
}

async function ReadFixture(name) {
    return JSON.parse(
        await readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8"),
    );
}

test("requires audio source assets in the scene asset list", () => {
    const loader = new SceneLoader(CreateSceneComponentRegistry());

    assert.throws(
        () => loader.LoadData(CreateAudioScene()),
        {
            name: "Error",
            message:
                'AudioSource asset "audio:sfx-jump" is not listed in scene assets.',
        },
    );
});

test("labels missing scene assets by component type", () => {
    const loader = new SceneLoader(CreateSceneComponentRegistry());
    const cases = [
        [
            "modelRenderer",
            { modelAssetId: "model:test" },
            'ModelRenderer asset "model:test" is not listed in scene assets.',
        ],
        [
            "meshRenderer",
            {
                meshAssetId: "mesh:test",
                defaultMaterialAssetId: "material:test",
            },
            'MeshRenderer asset "mesh:test" is not listed in scene assets.',
        ],
        [
            "spriteAnimator",
            { animationAssetId: "animation:test" },
            'SpriteAnimator asset "animation:test" is not listed in scene assets.',
        ],
        [
            "colliderSet3D",
            { shapes: [{ physicsAssetId: "physics:test" }] },
            'ColliderSet3D asset "physics:test" is not listed in scene assets.',
        ],
        [
            "audioSource",
            { audioAssetId: "audio:test" },
            'AudioSource asset "audio:test" is not listed in scene assets.',
        ],
    ];

    for (const [typeId, componentData, message] of cases) {
        const sceneData = CreateAudioScene();
        sceneData.entities[1].components[1] = {
            typeId,
            version: 1,
            data: componentData,
        };

        assert.throws(
            () => loader.LoadData(sceneData),
            { name: "Error", message },
        );
    }
});

test("registers the example audio manifest in an asset catalog", async () => {
    const manifest = await ReadFixture("audio-example.asset-manifest.json");
    const catalog = new AssetCatalog();
    catalog.RegisterManifest(manifest);

    assert.equal(catalog.GetAll().length, 9);
    assert.equal(
        catalog.GetRequired("audio:bgm-main").source.url,
        "/assets/audios/bgm-main.ogg",
    );
    for (const soundName of [
        "sfx-jump",
        "sfx-land",
        "sfx-attack",
        "sfx-hit",
        "sfx-pickup",
        "sfx-explosion",
        "sfx-ui-click",
        "sfx-footstep",
    ]) {
        const descriptor = catalog.GetRequired(`audio:${soundName}`);
        assert.equal(descriptor.typeId, "audio");
        assert.equal(descriptor.loaderId, "audio:clip");
        assert.equal(
            descriptor.source.url,
            `/assets/audios/${soundName}.wav`,
        );
    }
});

test("builds the example scene with one BGM source and eight SFX sources", async () => {
    const [manifest, sceneData] = await Promise.all([
        ReadFixture("audio-example.asset-manifest.json"),
        ReadFixture("audio-example.scene.json"),
    ]);
    const catalog = new AssetCatalog();
    catalog.RegisterManifest(manifest);
    const loader = new SceneLoader(CreateSceneComponentRegistry());
    const acquiredAssetIds = [];
    const scene = await loader.LoadDataAsync(sceneData, {
        assetScope: {
            async Acquire(assetId) {
                assert.ok(catalog.Has(assetId));
                acquiredAssetIds.push(assetId);
            },
        },
        componentServices: {
            ResolveAssetHandle(assetId, expectedTypeId) {
                assert.equal(expectedTypeId, "audio");
                return { AssetId: catalog.GetRequired(assetId).id };
            },
        },
    });

    try {
        const audioSources = [...scene.EntityManager.Query(AudioSource)].map(
            (entityId) =>
                scene.EntityManager.GetComponent(entityId, AudioSource),
        );
        const bgm = audioSources.find(
            ({ AudioHandle }) => AudioHandle.AssetId === "audio:bgm-main",
        );
        const soundEffects = audioSources.filter(
            ({ AudioHandle }) => AudioHandle.AssetId.startsWith("audio:sfx-"),
        );
        const actionsByAssetId = new Map(
            soundEffects.map(({ AudioHandle, PlayOnAction }) => [
                AudioHandle.AssetId,
                PlayOnAction,
            ]),
        );

        assert.equal(acquiredAssetIds.length, 9);
        assert.equal(audioSources.length, 9);
        assert.ok(bgm);
        assert.equal(bgm.Volume, 0.6);
        assert.equal(bgm.Loop, true);
        assert.equal(bgm.PlayOnStart, true);
        assert.equal(soundEffects.length, 8);
        assert.equal(actionsByAssetId.get("audio:sfx-jump"), "jump");
        assert.equal(actionsByAssetId.get("audio:sfx-attack"), "attack");
        for (const [assetId, playOnAction] of actionsByAssetId) {
            if (assetId !== "audio:sfx-jump" && assetId !== "audio:sfx-attack") {
                assert.equal(playOnAction, null);
            }
        }
    } finally {
        scene.Dispose();
    }
});
