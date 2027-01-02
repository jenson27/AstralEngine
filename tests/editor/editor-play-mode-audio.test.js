import assert from "node:assert/strict";
import test from "node:test";
import { AudioMixer } from "../../src/audio/audio-mixer.js";
import { CreateBrowserAudioRuntime } from "../../src/browser/browser-audio-runtime.js";
import { CreateBrowserSceneManager } from "../../src/browser/browser-scene-runtime.js";
import { AssetCatalog } from "../../src/core/assets/asset-catalog.js";
import { AssetLoaderRegistry } from "../../src/core/assets/asset-loader-registry.js";
import { AssetManager } from "../../src/core/assets/asset-manager.js";
import { EditorSceneWorkspace } from "../../src/editor/scene/editor-scene-workspace.js";
import {
    EditorPlayModeController,
    IsPlayModeAudioPaused,
    PlayModeState,
} from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { EditorSelection } from "../../src/editor/state/editor-selection.js";
import {
    CreateFakeAudioBuffer,
    FakeAudioContext,
} from "../audio/fakes/fake-web-audio.js";
import { SpriteActionRegistry } from "../../src/systems/sprite-action-registry.js";

const CAMERA_ID = "00000000-0000-4000-8000-000000000001";
const LOOP_ID = "00000000-0000-4000-8000-000000000002";
const CHIME_ID = "00000000-0000-4000-8000-000000000003";
const LOOP_ASSET_ID = "audio:test-loop";
const CHIME_ASSET_ID = "audio:test-chime";

function CreateSceneData() {
    return {
        format: "astral-scene",
        version: 1,
        name: "play-mode-audio-scene",
        assets: [LOOP_ASSET_ID, CHIME_ASSET_ID],
        activeCameraEntityId: CAMERA_ID,
        entities: [
            {
                id: CAMERA_ID,
                name: "Main Camera",
                components: [
                    {
                        typeId: "transform",
                        version: 1,
                        data: {
                            position: [0, 0, 5],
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
                id: LOOP_ID,
                name: "Loop",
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
                        typeId: "audioSource",
                        version: 1,
                        data: {
                            audioAssetId: LOOP_ASSET_ID,
                            loop: true,
                            playOnStart: true,
                        },
                    },
                ],
            },
            {
                id: CHIME_ID,
                name: "Chime",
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
                        typeId: "audioSource",
                        version: 1,
                        data: {
                            audioAssetId: CHIME_ASSET_ID,
                            playOnStart: true,
                        },
                    },
                ],
            },
        ],
    };
}

function CreateAssetRuntime() {
    const catalog = new AssetCatalog();
    catalog.RegisterManifest({
        format: "astral-assets",
        version: 1,
        assets: [LOOP_ASSET_ID, CHIME_ASSET_ID].map((id) => ({
            id,
            typeId: "audio",
            loaderId: "audio:clip",
            source: {
                kind: "audio",
                url: "/assets/audios/x.wav",
            },
            version: 1,
            dependencies: [],
        })),
    });
    const loaderRegistry = new AssetLoaderRegistry();
    loaderRegistry.Register("audio:clip", {
        Load: async () => ({
            buffer: CreateFakeAudioBuffer({ duration: 10 }),
        }),
    });
    return {
        catalog,
        manager: new AssetManager(catalog, loaderRegistry),
    };
}

function CreateCountingAudioRuntime() {
    class CountingAudioContext extends FakeAudioContext {
        constructor() {
            super();
            this.SuspendCount = 0;
            this.ResumeCount = 0;
        }

        async suspend() {
            this.SuspendCount += 1;
            return super.suspend();
        }

        async resume() {
            this.ResumeCount += 1;
            return super.resume();
        }
    }

    return CreateBrowserAudioRuntime({
        AudioContextClass: CountingAudioContext,
        gestureTarget: null,
    });
}

async function CreateHarness(context, { audioRuntime = null } = {}) {
    const audioContext = audioRuntime?.Context ?? new FakeAudioContext();
    const mixer = audioRuntime?.Mixer ?? new AudioMixer(audioContext);
    const assetRuntime = CreateAssetRuntime();
    let controller = null;
    const sceneManager = CreateBrowserSceneManager({
        renderer: {
            ClearRenderItems() {},
            SetRenderItems() {},
        },
        inputManager: {
            IsActionDown: () => false,
            GetPointerDelta: () => ({ x: 0, y: 0 }),
            IsPointerLocked: () => false,
            WasActionPressed: () => false,
        },
        audioMixer: mixer,
        assetRuntime,
        spriteActionRegistry: new SpriteActionRegistry(),
        game: {
            RegisterSceneTypes() {},
            CreateSystems: () => [],
        },
        isSimulationEnabled: (scene) =>
            controller?.IsSimulationEnabled(scene) ?? false,
    });
    const commandHistory = new EditorCommandHistory();
    const selection = new EditorSelection();
    const sceneWorkspace = new EditorSceneWorkspace({
        sceneManager,
        commandHistory,
        selection,
    });
    await sceneWorkspace.OpenImportedScene(
        CreateSceneData(),
        "play-mode-audio.scene.json",
    );
    const documentAdapter = {
        Serialize: () => CreateSceneData(),
    };
    controller = new EditorPlayModeController({
        sceneWorkspace,
        sceneManager,
        documentAdapter,
        selection,
    });
    if (audioRuntime) {
        controller.Subscribe((_playMode, change) => {
            if (change.type === "state") {
                audioRuntime.SetPaused(IsPlayModeAudioPaused(change.state));
            }
        });
    }

    context.after(async () => {
        controller.Dispose();
        sceneWorkspace.Dispose();
        await sceneManager.Dispose();
        if (audioRuntime) {
            await audioRuntime.Dispose();
        } else {
            mixer.Dispose();
        }
    });

    return {
        audioContext,
        controller,
        mixer,
        sceneManager,
        sceneWorkspace,
    };
}

async function PlayAndStartSources(harness) {
    assert.equal(await harness.controller.Play(), true);
    harness.sceneManager.FixedUpdate(1 / 60, 1 / 60);
    assert.equal(harness.mixer.ActiveVoiceCount, 2);
    assert.equal(harness.audioContext.CreatedSources.length, 2);
}

function AssertSourcesStopped(sources) {
    assert.equal(sources.length, 2);
    assert.ok(sources.every((source) => source.IsStopped));
    assert.ok(sources.every((source) => !source.IsConnected));
}

test("play-mode audio is paused while Starting or Paused", () => {
    assert.deepEqual(
        [
            IsPlayModeAudioPaused(PlayModeState.Edit),
            IsPlayModeAudioPaused(PlayModeState.Starting),
            IsPlayModeAudioPaused(PlayModeState.Playing),
            IsPlayModeAudioPaused(PlayModeState.Paused),
        ],
        [false, true, false, true],
    );
});

test("Stop silences play-mode audio and disconnects both sources", async (context) => {
    const harness = await CreateHarness(context);
    await PlayAndStartSources(harness);
    const sources = [...harness.audioContext.CreatedSources];

    assert.equal(await harness.controller.Stop(), true);

    assert.equal(harness.mixer.ActiveVoiceCount, 0);
    AssertSourcesStopped(sources);
});

test("Stop after Pause silences play-mode audio and disconnects both sources", async (context) => {
    const harness = await CreateHarness(context);
    await PlayAndStartSources(harness);
    const sources = [...harness.audioContext.CreatedSources];

    assert.equal(harness.controller.Pause(), true);
    assert.equal(await harness.controller.Stop(), true);

    assert.equal(harness.mixer.ActiveVoiceCount, 0);
    AssertSourcesStopped(sources);
});

test("Restart stops old voices and starts two voices on the new copy", async (context) => {
    const harness = await CreateHarness(context);
    await PlayAndStartSources(harness);
    const oldSources = [...harness.audioContext.CreatedSources];

    assert.equal(await harness.controller.Restart(), true);

    assert.equal(harness.mixer.ActiveVoiceCount, 0);
    AssertSourcesStopped(oldSources);

    harness.sceneManager.FixedUpdate(1 / 60, 2 / 60);

    assert.equal(harness.mixer.ActiveVoiceCount, 2);
    assert.equal(harness.audioContext.CreatedSources.length, 4);
    const newSources = harness.audioContext.CreatedSources.slice(2);
    assert.ok(newSources.every((source) => source.IsStarted));
    assert.ok(newSources.every((source) => !source.IsStopped));
    assert.ok(newSources.every((source) => source.IsConnected));
});

test("Edit mode does not start authored scene audio", async (context) => {
    const harness = await CreateHarness(context);

    harness.sceneManager.FixedUpdate(1 / 60, 1 / 60);

    assert.equal(harness.mixer.ActiveVoiceCount, 0);
    assert.equal(harness.audioContext.CreatedSources.length, 0);
});

test("Pause suspends play-mode audio and Resume restores it", async (context) => {
    const audioRuntime = CreateCountingAudioRuntime();
    const harness = await CreateHarness(context, { audioRuntime });
    assert.equal(await harness.controller.Play(), true);
    audioRuntime.Context.SuspendCount = 0;
    audioRuntime.Context.ResumeCount = 0;

    harness.sceneManager.FixedUpdate(1 / 60, 1 / 60);
    const sources = [...audioRuntime.Context.CreatedSources];
    assert.equal(harness.mixer.ActiveVoiceCount, 2);

    assert.equal(harness.controller.Pause(), true);

    assert.equal(audioRuntime.Context.SuspendCount, 1);
    assert.equal(harness.mixer.ActiveVoiceCount, 2);
    assert.ok(sources.every((source) => !source.IsStopped));

    assert.equal(harness.controller.Resume(), true);

    assert.equal(audioRuntime.Context.ResumeCount, 1);
    assert.equal(harness.mixer.ActiveVoiceCount, 2);
    assert.ok(sources.every((source) => !source.IsStopped));
});

test("Stop after Pause stops voices and resumes the paused context", async (context) => {
    const audioRuntime = CreateCountingAudioRuntime();
    const harness = await CreateHarness(context, { audioRuntime });
    assert.equal(await harness.controller.Play(), true);
    audioRuntime.Context.SuspendCount = 0;
    audioRuntime.Context.ResumeCount = 0;

    harness.sceneManager.FixedUpdate(1 / 60, 1 / 60);
    const sources = [...audioRuntime.Context.CreatedSources];

    assert.equal(harness.controller.Pause(), true);
    assert.equal(audioRuntime.Context.SuspendCount, 1);

    assert.equal(await harness.controller.Stop(), true);

    assert.equal(harness.mixer.ActiveVoiceCount, 0);
    AssertSourcesStopped(sources);
    assert.equal(audioRuntime.Context.ResumeCount, 1);
});
