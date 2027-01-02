import assert from "node:assert/strict";
import test from "node:test";
import { AstralLogger } from "../../src/diagnostics/logger.js";
import { CreateBrowserAudioRuntime } from "../../src/browser/browser-audio-runtime.js";
import {
    CreateFakeAudioBuffer,
    FakeAudioContext,
} from "./fakes/fake-web-audio.js";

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

test("SetPaused validates its input and ignores calls after disposal", async () => {
    let suspendCount = 0;
    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: class extends FakeAudioContext {
            async suspend() {
                suspendCount += 1;
                return super.suspend();
            }
        },
        gestureTarget: new FakeEventTarget(),
    });

    assert.throws(
        () => runtime.SetPaused("true"),
        {
            name: "TypeError",
            message: "Browser audio runtime paused state must be a boolean.",
        },
    );

    await runtime.Dispose();
    runtime.SetPaused(true);

    assert.equal(suspendCount, 0);
});

test("SetPaused suspends and resumes a running context once", async () => {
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

    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: CountingAudioContext,
        gestureTarget: new FakeEventTarget(),
    });

    try {
        runtime.SetPaused(true);
        runtime.SetPaused(true);
        assert.equal(runtime.Context.SuspendCount, 1);

        runtime.SetPaused(false);
        runtime.SetPaused(false);
        assert.equal(runtime.Context.ResumeCount, 1);
    } finally {
        await runtime.Dispose();
    }
});

test("SetPaused leaves a context suspended by autoplay locked", async () => {
    class LockedAudioContext extends FakeAudioContext {
        constructor() {
            super({ state: "suspended" });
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

    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: LockedAudioContext,
        gestureTarget: new FakeEventTarget(),
    });

    try {
        runtime.SetPaused(true);
        runtime.SetPaused(false);

        assert.equal(runtime.Context.SuspendCount, 0);
        assert.equal(runtime.Context.ResumeCount, 0);
        assert.equal(runtime.Context.state, "suspended");
    } finally {
        await runtime.Dispose();
    }
});

test("paused playback ignores gestures until it is unpaused", async () => {
    class LockedAudioContext extends FakeAudioContext {
        constructor() {
            super({ state: "suspended" });
            this.ResumeCount = 0;
        }

        async resume() {
            this.ResumeCount += 1;
            return super.resume();
        }
    }

    const gestureTarget = new FakeEventTarget();
    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: LockedAudioContext,
        gestureTarget,
    });

    try {
        runtime.SetPaused(true);
        gestureTarget.Dispatch("pointerdown");

        assert.equal(runtime.Context.ResumeCount, 0);
        assert.equal(
            runtime.Mixer.Play({ buffer: CreateFakeAudioBuffer() }),
            null,
        );

        runtime.SetPaused(false);
        gestureTarget.Dispatch("pointerdown");
        assert.equal(runtime.Context.ResumeCount, 1);
    } finally {
        await runtime.Dispose();
    }
});

test("logs failures when pausing or resuming after pause", async () => {
    const suspendError = new Error("suspend failed");
    const resumeError = new Error("resume failed");
    const loggerEntries = [];
    const originalWarn = AstralLogger.Warn;
    AstralLogger.Warn = (message, details) => {
        loggerEntries.push({ message, details });
    };

    class FailingPauseAudioContext extends FakeAudioContext {
        async suspend() {
            throw suspendError;
        }

        async resume() {
            throw resumeError;
        }
    }

    const runtime = CreateBrowserAudioRuntime({
        AudioContextClass: FailingPauseAudioContext,
        gestureTarget: new FakeEventTarget(),
    });

    try {
        runtime.SetPaused(true);
        runtime.SetPaused(false);
        await new Promise((resolve) => setImmediate(resolve));

        assert.deepEqual(
            loggerEntries.map(({ message }) => message),
            [
                "Could not suspend the Web Audio context.",
                "Could not resume the Web Audio context after pause.",
            ],
        );
        assert.strictEqual(loggerEntries[0].details, suspendError);
        assert.strictEqual(loggerEntries[1].details, resumeError);
    } finally {
        await runtime.Dispose();
        AstralLogger.Warn = originalWarn;
    }
});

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
