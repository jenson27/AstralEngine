import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AudioSource } from "../../src/components/audio/audio-source.js";
import { CreateBrowserAssetRuntime } from "../../src/browser/browser-asset-runtime.js";
import { CreateBrowserAudioRuntime } from "../../src/browser/browser-audio-runtime.js";
import { CreateBrowserSceneManager } from "../../src/browser/browser-scene-runtime.js";
import { SpriteActionRegistry } from "../../src/systems/sprite-action-registry.js";
import { CreateFakeAudioBuffer, FakeAudioContext } from "./fakes/fake-web-audio.js";

class FakeEventTarget {
    addEventListener() {}

    removeEventListener() {}
}

async function ReadFixture(name) {
    return JSON.parse(
        await readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8"),
    );
}

test("scene playback mixes BGM and overlapping SFX and stops voices on shutdown", async () => {
    const [manifest, sceneData] = await Promise.all([
        ReadFixture("audio-example.asset-manifest.json"),
        ReadFixture("audio-example.scene.json"),
    ]);
    let context = null;
    const audioRuntime = CreateBrowserAudioRuntime({
        AudioContextClass: class extends FakeAudioContext {
            constructor() {
                super();
                context = this;
            }
        },
        gestureTarget: new FakeEventTarget(),
    });
    const originalFetch = globalThis.fetch;
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    const pressedActions = new Set();
    let simulationEnabled = false;
    let audioApi = null;

    globalThis.fetch = async (url) => {
        if (url === "fixture-manifest.json") {
            return {
                ok: true,
                json: async () => manifest,
            };
        }
        return {
            ok: true,
            arrayBuffer: async () => new ArrayBuffer(4),
        };
    };
    globalThis.createImageBitmap = async () => ({
        width: 1,
        height: 1,
        close() {},
    });

    try {
        const game = {
            AssetManifestUrl: "fixture-manifest.json",
            RegisterSceneTypes() {},
            CreateSystems({ audio }) {
                audioApi = audio;
                return [];
            },
        };
        const assetRuntime = await CreateBrowserAssetRuntime({
            game,
            decodeAudio: (arrayBuffer) => audioRuntime.DecodeAudio(arrayBuffer),
        });
        const sceneManager = CreateBrowserSceneManager({
            renderer: {
                ClearRenderItems() {},
                SetRenderItems() {},
            },
            inputManager: {
                IsActionDown: () => false,
                WasActionPressed: (action) => pressedActions.has(action),
                GetPointerDelta: () => ({ x: 0, y: 0 }),
                IsPointerLocked: () => false,
            },
            audioMixer: audioRuntime.Mixer,
            assetRuntime,
            spriteActionRegistry: new SpriteActionRegistry(),
            game,
            isSimulationEnabled: () => simulationEnabled,
        });

        try {
            const scene = await sceneManager.LoadSceneData(sceneData);
            const entityByAssetId = new Map(
                [...scene.EntityManager.Query(AudioSource)].map((entityId) => {
                    const source = scene.EntityManager.GetComponent(
                        entityId,
                        AudioSource,
                    );
                    return [source.AudioHandle.AssetId, entityId];
                }),
            );
            sceneManager.FixedUpdate(1 / 60, 1 / 60);
            assert.equal(audioRuntime.Mixer.ActiveVoiceCount, 0);

            simulationEnabled = true;
            sceneManager.FixedUpdate(1 / 60, 2 / 60);

            const bgmSource = context.CreatedSources[0];
            assert.equal(bgmSource.loop, true);
            assert.equal(audioRuntime.Mixer.ActiveVoiceCount, 1);

            for (let index = 0; index < 3; index += 1) {
                pressedActions.add("jump");
                sceneManager.FixedUpdate(1 / 60, (index + 3) / 60);
                pressedActions.delete("jump");
            }

            pressedActions.add("attack");
            sceneManager.FixedUpdate(1 / 60, 6 / 60);
            pressedActions.delete("attack");

            const otherSfxIds = [
                "audio:sfx-land",
                "audio:sfx-hit",
                "audio:sfx-pickup",
                "audio:sfx-explosion",
                "audio:sfx-ui-click",
                "audio:sfx-footstep",
            ];
            const otherVoiceIds = otherSfxIds.map((assetId) =>
                audioApi.Play(entityByAssetId.get(assetId)),
            );

            assert.equal(audioRuntime.Mixer.ActiveVoiceCount, 11);
            assert.equal(context.CreatedSources.length, 11);
            assert.equal(new Set(context.CreatedSources.map((source) => source.buffer)).size, 9);
            assert.ok(context.CreatedSources.every((source) => source.IsStarted));
            assert.ok(context.CreatedSources.every((source) => !source.IsStopped));

            const finishedSource = context.CreatedSources[4];
            const finishedGain = finishedSource.Connections[0];
            finishedSource.FinishPlayback();

            assert.equal(audioRuntime.Mixer.ActiveVoiceCount, 10);
            assert.equal(finishedSource.IsConnected, false);
            assert.equal(finishedGain.IsConnected, false);
            assert.ok(context.CreatedSources.filter((source) => source !== finishedSource)
                .every((source) => source.IsConnected));

            await sceneManager.Dispose();

            assert.equal(audioRuntime.Mixer.ActiveVoiceCount, 0);
            assert.equal(bgmSource.IsStopped, true);
            assert.equal(bgmSource.IsConnected, false);
            assert.ok(otherVoiceIds.every((voiceId) => audioRuntime.Mixer.Stop(voiceId) === false));
        } finally {
            await sceneManager.Dispose();
        }
    } finally {
        globalThis.fetch = originalFetch;
        globalThis.createImageBitmap = originalCreateImageBitmap;
        await audioRuntime.Dispose();
    }
});
