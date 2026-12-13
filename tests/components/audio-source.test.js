import assert from "node:assert/strict";
import test from "node:test";
import { AudioSource } from "../../src/components/audio/audio-source.js";
import { CreateSceneComponentRegistry } from "../../src/components/register-scene-components.js";

function CreateHandle(assetId = "audio:test") {
    return {
        AssetId: assetId,
        get Current() {
            throw new Error("AudioSource must not read the current asset.");
        },
    };
}

test("stores an audio handle and default settings without reading Current", () => {
    const handle = CreateHandle();
    const audioSource = new AudioSource(handle);

    assert.strictEqual(audioSource.AudioHandle, handle);
    assert.equal(audioSource.Volume, 1);
    assert.equal(audioSource.Loop, false);
    assert.equal(audioSource.PlayOnStart, false);
    assert.equal(audioSource.PlayOnAction, null);
});

test("updates audio handle and settings through their public methods", () => {
    const audioSource = new AudioSource(CreateHandle());
    const nextHandle = CreateHandle("audio:next");

    audioSource.SetAudioHandle(nextHandle);
    audioSource.SetSettings({
        volume: 0.4,
        loop: true,
        playOnStart: true,
        playOnAction: "jump",
    });

    assert.strictEqual(audioSource.AudioHandle, nextHandle);
    assert.equal(audioSource.Volume, 0.4);
    assert.equal(audioSource.Loop, true);
    assert.equal(audioSource.PlayOnStart, true);
    assert.equal(audioSource.PlayOnAction, "jump");
});

test("keeps settings unchanged when a setting is invalid", () => {
    const audioSource = new AudioSource(CreateHandle(), {
        volume: 0.7,
        loop: true,
        playOnStart: true,
        playOnAction: "jump",
    });

    assert.throws(
        () => audioSource.SetSettings({ volume: 0.2, loop: "yes" }),
        {
            name: "TypeError",
            message: "AudioSource loop must be a boolean.",
        },
    );
    assert.equal(audioSource.Volume, 0.7);
    assert.equal(audioSource.Loop, true);
    assert.equal(audioSource.PlayOnStart, true);
    assert.equal(audioSource.PlayOnAction, "jump");
});

test("keeps the current handle when a replacement handle is invalid", () => {
    const handle = CreateHandle();
    const audioSource = new AudioSource(handle);

    assert.throws(
        () => audioSource.SetAudioHandle({ AssetId: 12 }),
        {
            name: "TypeError",
            message: "AudioSource requires an audio asset handle.",
        },
    );
    assert.strictEqual(audioSource.AudioHandle, handle);
});

test("rejects invalid audio settings with field-specific errors", () => {
    const handle = CreateHandle();

    assert.throws(
        () => new AudioSource(handle, { volume: 1.1 }),
        {
            name: "RangeError",
            message: "AudioSource volume must be a number from 0 to 1.",
        },
    );
    assert.throws(
        () => new AudioSource(handle, { playOnStart: 1 }),
        {
            name: "TypeError",
            message: "AudioSource playOnStart must be a boolean.",
        },
    );
    assert.throws(
        () => new AudioSource(handle, { playOnAction: "  " }),
        {
            name: "TypeError",
            message:
                "AudioSource playOnAction must be a non-empty string or null.",
        },
    );
});

test("creates and serializes version 1 audio source scene data", () => {
    const registry = CreateSceneComponentRegistry();
    const handle = CreateHandle();
    const services = {
        ResolveAssetHandle(assetId, expectedTypeId) {
            assert.equal(assetId, "audio:test");
            assert.equal(expectedTypeId, "audio");
            return handle;
        },
    };
    const { componentType, component } = registry.CreateComponent(
        "audioSource",
        { audioAssetId: "audio:test" },
        services,
    );

    assert.equal(componentType, AudioSource);
    assert.ok(component instanceof AudioSource);
    assert.deepEqual(registry.SerializeComponent(component), {
        typeId: "audioSource",
        version: 1,
        data: {
            audioAssetId: "audio:test",
            volume: 1,
            loop: false,
            playOnStart: false,
        },
    });

    const restored = registry.DeserializeComponent(
        {
            typeId: "audioSource",
            version: 1,
            data: {
                audioAssetId: "audio:test",
                volume: 0.8,
                loop: true,
                playOnStart: true,
                playOnAction: "jump",
            },
        },
        services,
    );
    assert.ok(restored.component instanceof AudioSource);
    assert.deepEqual(registry.SerializeComponent(restored.component), {
        typeId: "audioSource",
        version: 1,
        data: {
            audioAssetId: "audio:test",
            volume: 0.8,
            loop: true,
            playOnStart: true,
            playOnAction: "jump",
        },
    });
});

test("rejects unknown and invalid audio source scene data", () => {
    const registry = CreateSceneComponentRegistry();
    const services = {
        ResolveAssetHandle: () => CreateHandle(),
    };
    const create = (data) =>
        registry.CreateComponent("audioSource", data, services);

    assert.throws(
        () => create({ audioAssetId: "audio:test", playOnstart: true }),
        {
            name: "TypeError",
            message:
                'AudioSource data has unknown field "playOnstart". Allowed fields: audioAssetId, volume, loop, playOnStart, playOnAction.',
        },
    );
    assert.throws(
        () => create({ volume: 1 }),
        {
            name: "TypeError",
            message:
                "AudioSource audioAssetId must be a non-empty asset ID.",
        },
    );
    assert.throws(
        () => create({ audioAssetId: "audio:test", volume: -0.1 }),
        {
            name: "RangeError",
            message: "AudioSource volume must be a number from 0 to 1.",
        },
    );
    assert.throws(
        () => create({ audioAssetId: "audio:test", loop: 1 }),
        {
            name: "TypeError",
            message: "AudioSource loop must be a boolean.",
        },
    );
    assert.throws(
        () => create({ audioAssetId: "audio:test", playOnAction: " " }),
        {
            name: "TypeError",
            message:
                "AudioSource playOnAction must be a non-empty string or null.",
        },
    );
});
