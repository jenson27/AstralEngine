import assert from "node:assert/strict";
import test from "node:test";
import { AudioSource } from "../../src/components/audio/audio-source.js";
import { Scene } from "../../src/core/scene/scene.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import { AudioMixer } from "../../src/audio/audio-mixer.js";
import { AudioSystem } from "../../src/systems/audio-system.js";
import {
    CreateFakeAudioBuffer,
    FakeAudioContext,
} from "../audio/fakes/fake-web-audio.js";

const BGM_ID = "00000000-0000-4000-8000-000000000001";
const SFX_ID = "00000000-0000-4000-8000-000000000002";
const LATE_ID = "00000000-0000-4000-8000-000000000003";

function CreateAudioHandle(assetId) {
    let current = { buffer: CreateFakeAudioBuffer() };
    return {
        AssetId: assetId,
        get Current() {
            return current;
        },
        Replace(clip) {
            current = clip;
        },
    };
}

function AddAudioSource(scene, entityId, assetId, settings) {
    scene.EntityManager.CreateEntity(entityId);
    const source = new AudioSource(CreateAudioHandle(assetId), settings);
    scene.EntityManager.AddComponent(entityId, AudioSource, source);
    return source;
}

function CreateAudioScene() {
    const context = new FakeAudioContext();
    const mixer = new AudioMixer(context);
    const scene = new Scene("audio-lifetime-test");
    const system = new AudioSystem({
        mixer,
        input: { WasActionPressed: () => false },
    });
    scene.AddSystem(SystemPhase.FixedUpdate, system);
    return { context, mixer, scene, system };
}

test("destroying an entity stops its loops and leaves one-shots playing", () => {
    const { context, mixer, scene, system } = CreateAudioScene();
    const source = AddAudioSource(scene, BGM_ID, "audio:bgm", {
        loop: true,
        playOnStart: true,
    });
    scene.Initialize();
    try {
        scene.FixedUpdate(1 / 60, 1 / 60);
        source.SetSettings({ loop: false });
        system.API.Play(BGM_ID);
        const [loop, oneShot] = context.CreatedSources;
        const loopGain = loop.Connections[0];
        scene.DestroyEntity(BGM_ID);
        scene.FixedUpdate(1 / 60, 2 / 60);
        assert.equal(loop.IsStopped, true);
        assert.equal(loop.IsConnected, false);
        assert.equal(loopGain.IsConnected, false);
        assert.equal(oneShot.IsStopped, false);
        assert.equal(oneShot.IsConnected, true);
        assert.equal(mixer.ActiveVoiceCount, 1);
    } finally {
        scene.Dispose();
        mixer.Dispose();
    }
});

test("removing an AudioSource stops its loops", () => {
    const { context, mixer, scene, system } = CreateAudioScene();
    AddAudioSource(scene, BGM_ID, "audio:bgm", { loop: true });
    scene.Initialize();
    try {
        system.API.Play(BGM_ID);
        system.API.Play(BGM_ID);
        scene.EntityManager.RemoveComponent(BGM_ID, AudioSource);
        scene.FixedUpdate(1 / 60, 1 / 60);
        assert.equal(mixer.ActiveVoiceCount, 0);
        assert.ok(context.CreatedSources.every((source) =>
            source.IsStopped && !source.IsConnected));
    } finally {
        scene.Dispose();
        mixer.Dispose();
    }
});

test("inactive entities stop loops and restart them when active again", () => {
    const { context, mixer, scene } = CreateAudioScene();
    AddAudioSource(scene, BGM_ID, "audio:bgm", {
        loop: true,
        playOnStart: true,
    });
    scene.Initialize();
    try {
        scene.FixedUpdate(1 / 60, 1 / 60);
        const firstLoop = context.CreatedSources[0];
        scene.SetEntityActive(BGM_ID, false);
        scene.FixedUpdate(1 / 60, 2 / 60);
        assert.equal(firstLoop.IsStopped, true);
        assert.equal(firstLoop.IsConnected, false);
        assert.equal(mixer.ActiveVoiceCount, 0);
        scene.SetEntityActive(BGM_ID, true);
        scene.FixedUpdate(1 / 60, 3 / 60);
        assert.equal(context.CreatedSources.length, 2);
        assert.equal(context.CreatedSources[1].IsStarted, true);
        assert.equal(mixer.ActiveVoiceCount, 1);
    } finally {
        scene.Dispose();
        mixer.Dispose();
    }
});

test("stopping a loop before removing its source does not stop it twice", () => {
    const { context, mixer, scene, system } = CreateAudioScene();
    AddAudioSource(scene, BGM_ID, "audio:bgm", { loop: true });
    const stop = mixer.Stop.bind(mixer);
    let stopCalls = 0;
    mixer.Stop = (voiceId) => {
        stopCalls += 1;
        return stop(voiceId);
    };
    scene.Initialize();
    try {
        const voiceId = system.API.Play(BGM_ID);
        assert.equal(system.API.Stop(voiceId), true);
        scene.EntityManager.RemoveComponent(BGM_ID, AudioSource);
        scene.FixedUpdate(1 / 60, 1 / 60);
        assert.equal(stopCalls, 1);
        assert.equal(context.CreatedSources[0].IsStopped, true);
        assert.equal(mixer.ActiveVoiceCount, 0);
    } finally {
        scene.Dispose();
        mixer.Dispose();
    }
});

test("a destroyed entity can wait for removal dispatch during an update", () => {
    const { context, mixer, scene } = CreateAudioScene();
    AddAudioSource(scene, BGM_ID, "audio:bgm", {
        loop: true,
        playOnStart: true,
    });
    scene.Initialize();
    try {
        scene.FixedUpdate(1 / 60, 1 / 60);
        const loop = context.CreatedSources[0];
        scene.EntityManager.DestroyEntity(BGM_ID);
        assert.doesNotThrow(() => scene.FixedUpdate(1 / 60, 2 / 60));
        assert.equal(loop.IsStopped, true);
        assert.equal(mixer.ActiveVoiceCount, 0);
    } finally {
        scene.Dispose();
        mixer.Dispose();
    }
});

test("starts configured sources while suspended and skips action one-shots", () => {
    const context = new FakeAudioContext({ state: "suspended" });
    const mixer = new AudioMixer(context);
    const scene = new Scene("suspended-audio-test");
    AddAudioSource(scene, BGM_ID, "audio:start", { playOnStart: true });
    AddAudioSource(scene, SFX_ID, "audio:loop", {
        loop: true,
        playOnStart: true,
    });
    AddAudioSource(scene, LATE_ID, "audio:action", {
        playOnAction: "jump",
    });
    let pressed = false;
    const system = new AudioSystem({
        mixer,
        input: { WasActionPressed: () => pressed },
    });
    scene.AddSystem(SystemPhase.FixedUpdate, system);
    scene.Initialize();
    try {
        pressed = true;
        scene.FixedUpdate(1 / 60, 1 / 60);
        pressed = false;
        scene.FixedUpdate(1 / 60, 2 / 60);
        assert.equal(mixer.ActiveVoiceCount, 2);
        assert.equal(context.CreatedSources.length, 2);
        assert.equal(context.CreatedSources[0].loop, false);
        assert.equal(context.CreatedSources[1].loop, true);
        assert.ok(context.CreatedSources.every((source) => source.IsStarted));
    } finally {
        scene.Dispose();
        mixer.Dispose();
    }
});

test("plays scene audio once or per action press and stops its voices on shutdown", () => {
    const context = new FakeAudioContext();
    const mixer = new AudioMixer(context);
    const scene = new Scene("audio-system-test");
    AddAudioSource(scene, BGM_ID, "audio:bgm", {
        loop: true,
        playOnStart: true,
    });
    AddAudioSource(scene, SFX_ID, "audio:jump", {
        playOnAction: "jump",
    });
    const pressedActions = new Set();
    const input = {
        WasActionPressed(action) {
            return pressedActions.has(action);
        },
    };
    const system = new AudioSystem({ mixer, input });
    const audioApi = system.API;

    system.Initialize(scene);
    system.FixedUpdate(scene);
    system.FixedUpdate(scene);
    AddAudioSource(scene, LATE_ID, "audio:late-bgm", {
        loop: true,
        playOnStart: true,
    });
    system.FixedUpdate(scene);

    for (let index = 0; index < 3; index += 1) {
        pressedActions.add("jump");
        system.FixedUpdate(scene);
        pressedActions.delete("jump");
    }

    assert.ok(Object.isFrozen(audioApi));
    assert.equal(mixer.ActiveVoiceCount, 5);
    assert.equal(context.CreatedSources.length, 5);
    assert.ok(context.CreatedSources.every((source) => source.IsStarted));
    assert.ok(context.CreatedSources.every((source) => !source.IsStopped));
    assert.equal(context.CreatedSources[0].loop, true);
    assert.equal(context.CreatedSources[1].loop, true);

    const unrelatedVoiceId = mixer.Play({ buffer: CreateFakeAudioBuffer() });
    system.Shutdown(scene);

    assert.equal(mixer.ActiveVoiceCount, 1);
    assert.ok(context.CreatedSources.slice(0, 5).every((source) => source.IsStopped));
    assert.equal(context.CreatedSources[5].IsStopped, false);
    assert.equal(audioApi.Stop(unrelatedVoiceId), true);
    mixer.Dispose();
});

test("the audio API reads the current clip and reports missing audio sources", () => {
    const context = new FakeAudioContext();
    const mixer = new AudioMixer(context);
    const scene = new Scene("audio-api-test");
    const handle = CreateAudioHandle("audio:reloadable");
    scene.EntityManager.CreateEntity(SFX_ID);
    scene.EntityManager.AddComponent(
        SFX_ID,
        AudioSource,
        new AudioSource(handle, { volume: 0.4, loop: true }),
    );
    scene.EntityManager.CreateEntity(LATE_ID);
    const system = new AudioSystem({
        mixer,
        input: { WasActionPressed: () => false },
    });
    system.Initialize(scene);

    const firstClip = { buffer: CreateFakeAudioBuffer() };
    handle.Replace(firstClip);
    const firstVoiceId = system.API.Play(SFX_ID);
    const replacementClip = { buffer: CreateFakeAudioBuffer({ duration: 2 }) };
    handle.Replace(replacementClip);
    const secondVoiceId = system.API.Play(SFX_ID);

    assert.equal(context.CreatedSources[0].buffer, firstClip.buffer);
    assert.equal(context.CreatedSources[1].buffer, replacementClip.buffer);
    assert.equal(context.CreatedSources[0].loop, true);
    assert.equal(context.CreatedGains[1].gain.value, 0.4);
    assert.equal(system.API.Stop(firstVoiceId), true);
    assert.equal(system.API.Stop(firstVoiceId), false);
    assert.throws(
        () => system.API.Play(LATE_ID),
        {
            name: "Error",
            message: `Entity "${LATE_ID}" has no AudioSource component.`,
        },
    );

    system.Shutdown(scene);
    mixer.Dispose();
    assert.equal(mixer.Stop(secondVoiceId), false);
});

test("initialization identifies an unknown PlayOnAction with its entity", () => {
    const scene = new Scene("unknown-audio-action-test");
    AddAudioSource(scene, SFX_ID, "audio:jump", {
        playOnAction: "missing-action",
    });
    const system = new AudioSystem({
        mixer: new AudioMixer(new FakeAudioContext()),
        input: {
            WasActionPressed(action) {
                if (action !== "jump") {
                    throw new RangeError(`Unknown action: ${action}`);
                }
                return false;
            },
        },
    });

    assert.throws(
        () => system.Initialize(scene),
        {
            name: "Error",
            message: `AudioSource on entity "${SFX_ID}" uses unknown input action "missing-action".`,
        },
    );
});
