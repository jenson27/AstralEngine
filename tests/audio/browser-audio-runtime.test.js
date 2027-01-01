import assert from "node:assert/strict";
import test from "node:test";
import { AstralLogger } from "../../src/diagnostics/logger.js";
import { CreateBrowserAudioRuntime } from "../../src/browser/browser-audio-runtime.js";
import { FakeAudioContext } from "./fakes/fake-web-audio.js";

class FakeEventTarget {
    constructor() {
        this.listeners = new Map();
    }

    addEventListener(type, listener) {
        if (!this.listeners.has(type)) {
            this.listeners.set(type, new Set());
        }
        this.listeners.get(type).add(listener);
    }

    removeEventListener(type, listener) {
        this.listeners.get(type)?.delete(listener);
    }

    Dispatch(type) {
        for (const listener of this.listeners.get(type) ?? []) {
            listener({ type });
        }
    }

    ListenerCount(type) {
        return this.listeners.get(type)?.size ?? 0;
    }
}

class SuspendedAudioContext extends FakeAudioContext {
    constructor() {
        super({ state: "suspended" });
        this.ResumeCount = 0;
        this.CloseCount = 0;
        this.DecodedArrayBuffer = null;
    }

    async resume() {
        this.ResumeCount += 1;
        this.state = "running";
    }

    async decodeAudioData(arrayBuffer) {
        this.DecodedArrayBuffer = arrayBuffer;
        return { duration: 2 };
    }

    async close() {
        this.CloseCount += 1;
        this.state = "closed";
    }
}

class PendingAudioContext extends SuspendedAudioContext {
    resume() {
        this.ResumeCount += 1;
        return new Promise((resolve, reject) => {
            this.RejectResume = reject;
        });
    }
}

test("a pending resume permits one-shots only during the grace window", async () => {
    const gestureTarget = new FakeEventTarget();
    let time = 1000;
    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: PendingAudioContext,
        gestureTarget,
        now: () => time,
    });
    const clip = { buffer: {} };
    try {
        gestureTarget.Dispatch("pointerdown");
        assert.equal(runtime.Context.ResumeCount, 1);
        assert.ok(runtime.Mixer.Play(clip) > 0);
        time = 1500;
        assert.equal(runtime.Mixer.Play(clip), null);
    } finally {
        await runtime.Dispose();
    }
});

test("unlocks on a gesture, decodes audio, and disposes once", async () => {
    const gestureTarget = new FakeEventTarget();
    let context;
    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: class extends SuspendedAudioContext {
            constructor() {
                super();
                context = this;
            }
        },
        gestureTarget,
    });
    const buffer = new ArrayBuffer(4);

    assert.equal(gestureTarget.ListenerCount("pointerdown"), 1);
    assert.equal(gestureTarget.ListenerCount("keydown"), 1);
    gestureTarget.Dispatch("pointerdown");
    await Promise.resolve();

    assert.equal(context.ResumeCount, 1);
    assert.equal(context.state, "running");
    assert.equal(gestureTarget.ListenerCount("pointerdown"), 0);
    assert.equal(gestureTarget.ListenerCount("keydown"), 0);
    assert.deepEqual(await runtime.DecodeAudio(buffer), { duration: 2 });
    assert.equal(context.DecodedArrayBuffer, buffer);

    const masterGain = context.CreatedGains[0];
    await Promise.all([runtime.Dispose(), runtime.Dispose()]);

    assert.equal(context.CloseCount, 1);
    assert.equal(context.state, "closed");
    assert.equal(masterGain.IsConnected, false);
    assert.equal(gestureTarget.ListenerCount("pointerdown"), 0);
    assert.equal(gestureTarget.ListenerCount("keydown"), 0);
});

test("plays during resume and skips again after resume fails", async () => {
    const gestureTarget = new FakeEventTarget();
    let time = 1000;
    const originalWarn = AstralLogger.Warn;
    AstralLogger.Warn = () => {};
    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: PendingAudioContext,
        gestureTarget,
        now: () => time,
    });
    const clip = { buffer: {} };
    try {
        gestureTarget.Dispatch("pointerdown");
        assert.ok(runtime.Mixer.Play(clip) > 0);
        time = 1200;
        gestureTarget.Dispatch("keydown");
        assert.equal(runtime.Context.ResumeCount, 2);
        time = 1600;
        assert.ok(runtime.Mixer.Play(clip) > 0);

        runtime.Context.RejectResume(new Error("resume failed"));
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(runtime.Mixer.Play(clip), null);
    } finally {
        await runtime.Dispose();
        AstralLogger.Warn = originalWarn;
    }
});

test("reports unavailable Web Audio with a clear error", () => {
    assert.throws(
        () =>
            CreateBrowserAudioRuntime({
                AudioContextClass: null,
                gestureTarget: new FakeEventTarget(),
            }),
        {
            name: "Error",
            message:
                "Web Audio is not available. AstralEngine needs AudioContext for audio playback.",
        },
    );
});

test("rejects a non-function clock", () => {
    assert.throws(
        () => CreateBrowserAudioRuntime({ now: null }),
        {
            name: "TypeError",
            message: "Browser audio runtime now must be a function.",
        },
    );
});

test("logs resume and close failures and removes gesture listeners", async () => {
    const gestureTarget = new FakeEventTarget();
    const resumeError = new Error("resume failed");
    const closeError = new Error("close failed");
    const loggerEntries = [];
    const originalWarn = AstralLogger.Warn;
    AstralLogger.Warn = (message, details) => {
        loggerEntries.push({ message, details });
    };
    class FailingAudioContext extends SuspendedAudioContext {
        async resume() {
            this.ResumeCount += 1;
            throw resumeError;
        }

        async close() {
            this.CloseCount += 1;
            throw closeError;
        }
    }

    try {
        const runtime = CreateBrowserAudioRuntime({
            AudioContextClass: FailingAudioContext,
            gestureTarget,
        });
        gestureTarget.Dispatch("keydown");
        await Promise.resolve();
        await Promise.resolve();
        await runtime.Dispose();

        assert.equal(gestureTarget.ListenerCount("pointerdown"), 0);
        assert.equal(gestureTarget.ListenerCount("keydown"), 0);
        assert.equal(loggerEntries.length, 2);
        assert.equal(loggerEntries[0].details, resumeError);
        assert.equal(loggerEntries[1].details, closeError);
    } finally {
        AstralLogger.Warn = originalWarn;
    }
});
