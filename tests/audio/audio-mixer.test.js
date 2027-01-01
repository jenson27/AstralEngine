import assert from "node:assert/strict";
import test from "node:test";
import { AudioMixer } from "../../src/audio/audio-mixer.js";
import {
    CreateFakeAudioBuffer,
    FakeAudioContext,
} from "./fakes/fake-web-audio.js";

function CreateLogger() {
    return {
        entries: [],
        Debug(message, details) {
            this.entries.push({ level: "debug", message, details });
        },
        Warn(message, details) {
            this.entries.push({ level: "warn", message, details });
        },
        Error(message, details) {
            this.entries.push({ level: "error", message, details });
        },
    };
}

function CreateMixer(options = {}) {
    const audioContext = new FakeAudioContext(options.context);
    const logger = CreateLogger();
    const mixer = new AudioMixer(audioContext, {
        maxVoices: options.maxVoices ?? 32,
        logger,
        isResumePending: options.isResumePending,
    });
    return { audioContext, logger, mixer };
}

function CreateClip() {
    return { buffer: CreateFakeAudioBuffer() };
}

test("one looping BGM and eight SFX play as separate connected voices", () => {
    const { audioContext, mixer } = CreateMixer();
    const bgmId = mixer.Play(CreateClip(), { loop: true });
    const sfxIds = Array.from({ length: 8 }, () => mixer.Play(CreateClip()));

    assert.ok(bgmId > 0);
    assert.ok(sfxIds.every((voiceId) => voiceId > 0));
    assert.equal(mixer.ActiveVoiceCount, 9);
    assert.equal(audioContext.CreatedSources.length, 9);
    assert.ok(audioContext.CreatedSources.every((source) => source.IsStarted));
    assert.ok(audioContext.CreatedSources.every((source) => !source.IsStopped));
    assert.equal(audioContext.CreatedSources[0].loop, true);

    const masterGain = audioContext.CreatedGains[0];
    assert.ok(audioContext.CreatedSources.every((source) => {
        const voiceGain = source.Connections[0];
        return source.IsConnected && voiceGain.IsConnected &&
            voiceGain.Connections[0] === masterGain;
    }));
});

test("five quick triggers of the same SFX create five independent voices", () => {
    const { audioContext, mixer } = CreateMixer();
    const clip = CreateClip();
    const voiceIds = Array.from({ length: 5 }, () => mixer.Play(clip));

    assert.equal(new Set(voiceIds).size, 5);
    assert.equal(audioContext.CreatedSources.length, 5);
    assert.ok(audioContext.CreatedSources.every((source) => source.IsStarted));
    assert.ok(audioContext.CreatedSources.every((source) => !source.IsStopped));
});

test("finishing one SFX disconnects only its nodes and removes only its voice", () => {
    const { audioContext, mixer } = CreateMixer();
    mixer.Play(CreateClip(), { loop: true });
    const finishedId = mixer.Play(CreateClip());
    mixer.Play(CreateClip());
    const [bgmSource, finishedSource, otherSource] = audioContext.CreatedSources;
    const finishedGain = finishedSource.Connections[0];

    finishedSource.FinishPlayback();

    assert.equal(mixer.ActiveVoiceCount, 2);
    assert.equal(finishedSource.IsConnected, false);
    assert.equal(finishedGain.IsConnected, false);
    assert.equal(bgmSource.IsConnected, true);
    assert.equal(otherSource.IsConnected, true);
    assert.equal(mixer.Stop(finishedId), false);
});

test("Stop and StopOwner stop only the selected voices", () => {
    const { audioContext, mixer } = CreateMixer();
    const ownerA = {};
    const ownerB = {};
    const firstA = mixer.Play(CreateClip(), { owner: ownerA });
    const secondA = mixer.Play(CreateClip(), { owner: ownerA });
    const firstB = mixer.Play(CreateClip(), { owner: ownerB });
    mixer.Play(CreateClip());

    assert.equal(mixer.Stop(firstB), true);
    assert.equal(audioContext.CreatedSources[2].IsStopped, true);
    assert.equal(audioContext.CreatedSources[0].IsStopped, false);
    assert.equal(audioContext.CreatedSources[1].IsStopped, false);
    assert.equal(audioContext.CreatedSources[3].IsStopped, false);

    assert.equal(mixer.StopOwner(ownerA), 2);
    assert.equal(mixer.Stop(firstA), false);
    assert.equal(mixer.Stop(secondA), false);
    assert.equal(audioContext.CreatedSources[0].IsStopped, true);
    assert.equal(audioContext.CreatedSources[1].IsStopped, true);
    assert.equal(audioContext.CreatedSources[3].IsStopped, false);
});

test("Stop logs a source error and removes the voice", () => {
    const { audioContext, logger, mixer } = CreateMixer();
    const voiceId = mixer.Play(CreateClip());
    const source = audioContext.CreatedSources[0];
    const gain = source.Connections[0];
    const stopError = new Error("stop failed");
    source.StopError = stopError;

    assert.equal(mixer.Stop(voiceId), true);
    assert.deepEqual(logger.entries.at(-1), {
        level: "error",
        message: "Audio source failed to stop.",
        details: stopError,
    });
    assert.equal(mixer.ActiveVoiceCount, 0);
    assert.equal(source.IsConnected, false);
    assert.equal(gain.IsConnected, false);
    assert.equal(mixer.Stop(voiceId), false);
});

test("StopOwner continues when one source fails to stop", () => {
    const { audioContext, logger, mixer } = CreateMixer();
    const owner = {};
    const ids = Array.from({ length: 3 }, () => mixer.Play(CreateClip(), { owner }));
    const sources = audioContext.CreatedSources;
    const gains = sources.map((source) => source.Connections[0]);
    const stopError = new Error("stop failed");
    sources[0].StopError = stopError;

    assert.equal(mixer.StopOwner(owner), 3);
    assert.equal(mixer.ActiveVoiceCount, 0);
    assert.ok(ids.every((id) => mixer.Stop(id) === false));
    assert.ok(sources.every((source) => !source.IsConnected));
    assert.ok(gains.every((gain) => !gain.IsConnected));
    assert.ok(sources.slice(1).every((source) => source.IsStopped));
    assert.equal(logger.entries.at(-1).details, stopError);
});

test("the voice limit warns and leaves existing voices playing", () => {
    const { audioContext, logger, mixer } = CreateMixer({ maxVoices: 2 });
    mixer.Play(CreateClip());
    mixer.Play(CreateClip());

    assert.equal(mixer.Play(CreateClip()), null);
    assert.deepEqual(logger.entries.at(-1), {
        level: "warn",
        message: "Audio voice limit reached. The new sound was not played.",
        details: { maxVoices: 2 },
    });
    assert.ok(audioContext.CreatedSources.every((source) => !source.IsStopped));
    assert.equal(audioContext.CreatedSources.length, 2);
});

test("a suspended context skips one-shots and starts looping voices", () => {
    const { audioContext, logger, mixer } = CreateMixer({
        context: { state: "suspended" },
    });

    assert.equal(mixer.Play(CreateClip()), null);
    assert.equal(logger.entries[0].level, "debug");
    assert.equal(logger.entries[0].message,
        "Audio context is not running. The one-shot sound was skipped.");

    const loopId = mixer.Play(CreateClip(), { loop: true });
    assert.ok(loopId > 0);
    assert.equal(audioContext.CreatedSources.length, 1);
    assert.equal(audioContext.CreatedSources[0].IsStarted, true);
});

test("a suspended context starts a one-shot when requested", () => {
    const { audioContext, mixer } = CreateMixer({
        context: { state: "suspended" },
    });

    assert.ok(mixer.Play(CreateClip(), { startWhenSuspended: true }) > 0);
    assert.equal(audioContext.CreatedSources[0].IsStarted, true);
});

test("a suspended context starts a one-shot while resume is pending", () => {
    let resumePending = true;
    const { audioContext, mixer } = CreateMixer({
        context: { state: "suspended" },
        isResumePending: () => resumePending,
    });

    assert.ok(mixer.Play(CreateClip()) > 0);
    assert.equal(audioContext.CreatedSources[0].IsStarted, true);
    resumePending = false;
    assert.equal(mixer.Play(CreateClip()), null);
});

test("the mixer validates the context and playback options", () => {
    const validContext = new FakeAudioContext();
    const contextError = {
        name: "TypeError",
        message: "AudioMixer requires an AudioContext with createBufferSource(), createGain(), destination, and state.",
    };
    for (const context of [
        null,
        {},
        Object.assign(Object.create(validContext), { createBufferSource: null }),
        Object.assign(Object.create(validContext), { createGain: null }),
        Object.assign(Object.create(validContext), { destination: null }),
        Object.assign(Object.create(validContext), { state: 1 }),
    ]) {
        assert.throws(() => new AudioMixer(context), contextError);
    }
    assert.throws(() => new AudioMixer(validContext, { isResumePending: true }), {
        name: "TypeError",
        message: "AudioMixer isResumePending must be a function.",
    });

    const { mixer } = CreateMixer();
    assert.throws(() => mixer.Play(CreateClip(), { startWhenSuspended: "yes" }), {
        name: "TypeError",
        message: "AudioMixer startWhenSuspended must be a boolean.",
    });
});

test("Dispose stops voices, disconnects the master, and rejects later playback", () => {
    const { audioContext, mixer } = CreateMixer();
    mixer.Play(CreateClip());
    mixer.Play(CreateClip());
    const masterGain = audioContext.CreatedGains[0];

    mixer.Dispose();

    assert.equal(mixer.ActiveVoiceCount, 0);
    assert.ok(audioContext.CreatedSources.every((source) => source.IsStopped));
    assert.ok(audioContext.CreatedSources.every((source) => !source.IsConnected));
    assert.equal(masterGain.IsConnected, false);
    assert.throws(
        () => mixer.Play(CreateClip()),
        { name: "Error", message: "AudioMixer has been disposed." },
    );
    assert.equal(mixer.Stop(1), false);
    assert.equal(mixer.StopOwner({}), 0);
});

test("voice IDs increase and are not reused after playback ends", () => {
    const { audioContext, mixer } = CreateMixer();
    const firstId = mixer.Play(CreateClip());
    audioContext.CreatedSources[0].FinishPlayback();
    const secondId = mixer.Play(CreateClip());

    assert.equal(secondId, firstId + 1);
});

test("a start error cleans up the voice, logs the error, and rethrows", () => {
    const { audioContext, logger, mixer } = CreateMixer();
    const startError = new Error("start failed");
    const createBufferSource = audioContext.createBufferSource.bind(audioContext);
    audioContext.createBufferSource = () => {
        const source = createBufferSource();
        source.StartError = startError;
        return source;
    };

    assert.throws(() => mixer.Play(CreateClip()), (error) => error === startError);
    assert.equal(mixer.ActiveVoiceCount, 0);
    assert.equal(audioContext.CreatedSources[0].IsConnected, false);
    assert.equal(audioContext.CreatedGains[1].IsConnected, false);
    assert.deepEqual(logger.entries[0], {
        level: "error",
        message: "Audio source failed to start.",
        details: startError,
    });
});

test("Play validates clips, volumes, and loop values", () => {
    const { mixer } = CreateMixer();

    for (const clip of [undefined, null, {}, { buffer: null }]) {
        assert.throws(() => mixer.Play(clip), TypeError);
    }
    for (const volume of [-0.1, 1.1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(() => mixer.Play(CreateClip(), { volume }), RangeError);
    }
    for (const loop of [0, 1, "false", null]) {
        assert.throws(() => mixer.Play(CreateClip(), { loop }), TypeError);
    }
});

test("constructor requires a positive safe integer voice limit", () => {
    const audioContext = new FakeAudioContext();

    for (const maxVoices of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
        assert.throws(() => new AudioMixer(audioContext, { maxVoices }), RangeError);
    }
});
