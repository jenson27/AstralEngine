import assert from "node:assert/strict";
import test from "node:test";
import { EditorCameraFlyLoop } from "../../src/editor/viewport/editor-camera-fly-loop.js";

const validOptions = {
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    onFly: () => {},
};

for (const [dependency, invalidOption] of [
    ["requestAnimationFrame", { requestAnimationFrame: null }],
    ["cancelAnimationFrame", { cancelAnimationFrame: null }],
    ["onFly", { onFly: null }],
]) {
    test(`requires ${dependency} to be a function`, () => {
        assert.throws(
            () => new EditorCameraFlyLoop({
                ...validOptions,
                ...invalidOption,
            }),
            TypeError,
        );
    });
}

function CreateAnimationFrameScheduler() {
    let nextId = 1;
    const callbacks = new Map();
    const canceledIds = [];

    return {
        Request(callback) {
            const requestId = nextId++;
            callbacks.set(requestId, callback);
            return requestId;
        },
        Cancel(requestId) {
            canceledIds.push(requestId);
            callbacks.delete(requestId);
        },
        RunNextFrame(timestamp) {
            const next = callbacks.entries().next();
            assert.equal(next.done, false, "Expected a pending animation frame.");
            const [requestId, callback] = next.value;
            callbacks.delete(requestId);
            callback(timestamp);
        },
        get PendingCount() {
            return callbacks.size;
        },
        get CanceledCount() {
            return canceledIds.length;
        },
    };
}

function CreateHarness() {
    const scheduler = CreateAnimationFrameScheduler();
    const calls = [];
    const loop = new EditorCameraFlyLoop({
        requestAnimationFrame: (callback) => scheduler.Request(callback),
        cancelAnimationFrame: (requestId) => scheduler.Cancel(requestId),
        onFly: (input, deltaSeconds, isFast) =>
            calls.push({ input, deltaSeconds, isFast }),
    });

    return { loop, scheduler, calls };
}

test("waits for the first timestamp and clamps frame time", () => {
    const { loop, scheduler, calls } = CreateHarness();
    loop.Start();
    loop.HandleKey("KeyW", true);

    scheduler.RunNextFrame(1000);
    assert.equal(calls.length, 0);

    scheduler.RunNextFrame(1100);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].deltaSeconds, 0.1);

    scheduler.RunNextFrame(1600);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].deltaSeconds, 0.1);

    loop.Stop();
});

for (const [code, axis, expected] of [
    ["KeyW", "forward", 1],
    ["KeyS", "forward", -1],
    ["KeyD", "right", 1],
    ["KeyA", "right", -1],
    ["Space", "up", 1],
    ["ShiftLeft", "up", -1],
    ["ShiftRight", "up", -1],
]) {
    test(`${code} sets ${axis} to ${expected}`, () => {
        const { loop, scheduler, calls } = CreateHarness();
        loop.Start();
        assert.equal(loop.HandleKey(code, true), true);

        scheduler.RunNextFrame(1000);
        scheduler.RunNextFrame(1100);

        assert.equal(calls.length, 1);
        assert.equal(calls[0].input[axis], expected);
        loop.Stop();
    });
}

for (const shiftCode of ["ShiftLeft", "ShiftRight"]) {
    test(`Space and ${shiftCode} cancel vertical input`, () => {
        const { loop, scheduler, calls } = CreateHarness();
        loop.Start();
        assert.equal(loop.HandleKey("Space", true), true);
        assert.equal(loop.HandleKey(shiftCode, true), true);

        scheduler.RunNextFrame(1000);
        scheduler.RunNextFrame(1100);

        assert.equal(calls.length, 0);
        loop.Stop();
    });
}

test("passes fast mode while R is held", () => {
    const { loop, scheduler, calls } = CreateHarness();
    loop.Start();
    assert.equal(loop.HandleKey("KeyW", true), true);
    assert.equal(loop.HandleKey("KeyR", true), true);

    scheduler.RunNextFrame(1000);
    scheduler.RunNextFrame(1100);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].isFast, true);
    loop.Stop();
});

test("HandleKey only accepts tracked keys while running", () => {
    const { loop, scheduler, calls } = CreateHarness();
    assert.equal(loop.HandleKey("KeyW", true), false);
    assert.equal(loop.HandleKey("KeyF", true), false);

    loop.Start();
    assert.equal(loop.HandleKey("KeyF", true), false);
    scheduler.RunNextFrame(1000);
    scheduler.RunNextFrame(1100);
    assert.equal(calls.length, 0);

    assert.equal(loop.HandleKey("KeyW", true), true);
    assert.equal(loop.HandleKey("KeyW", false), true);
    loop.Stop();
});

test("Stop cancels its frame and clears keys before the next Start", () => {
    const { loop, scheduler, calls } = CreateHarness();
    loop.Start();
    assert.equal(loop.HandleKey("KeyW", true), true);
    scheduler.RunNextFrame(1000);

    loop.Stop();
    loop.Stop();
    assert.equal(scheduler.PendingCount, 0);
    assert.equal(scheduler.CanceledCount, 1);

    loop.Start();
    scheduler.RunNextFrame(2000);
    scheduler.RunNextFrame(2100);
    assert.equal(calls.length, 0);
    loop.Stop();
});

test("reuses the same input object for every onFly call", () => {
    const { loop, scheduler, calls } = CreateHarness();
    loop.Start();
    loop.HandleKey("KeyW", true);

    scheduler.RunNextFrame(1000);
    scheduler.RunNextFrame(1100);
    scheduler.RunNextFrame(1200);

    assert.equal(calls.length, 2);
    assert.strictEqual(calls[0].input, calls[1].input);
    loop.Stop();
});
