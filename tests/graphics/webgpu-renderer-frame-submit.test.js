import assert from "node:assert/strict";
import test from "node:test";
import { WebGPURenderer } from "../../src/graphics/webgpu/webgpu-renderer.js";

function CreateRenderer(calls, submitError = null) {
    const timingFrame = {
        Resolve() {
            calls.push("Resolve");
        },
        Cancel() {
            calls.push("Cancel");
        },
        Read(frameNumber) {
            calls.push(["Read", frameNumber]);
        },
    };
    const renderPass = {
        setPipeline() {},
        setBindGroup() {},
        end() {},
    };
    const renderer = new WebGPURenderer({ width: 1, height: 1 });

    renderer.EnsureDepthTexture = () => {};
    renderer._gpuTimingTracker = { BeginFrame: () => timingFrame };
    renderer._context = {
        getCurrentTexture: () => ({ createView: () => ({}) }),
    };
    renderer._depthView = {};
    renderer._pipeline = {};
    renderer._frameBindGroup = {};
    renderer._drawItems = [];
    renderer._device = {
        createCommandEncoder() {
            return {
                beginRenderPass: () => renderPass,
                finish: () => ({}),
            };
        },
        queue: {
            submit() {
                calls.push("submit");
                if (submitError) {
                    throw submitError;
                }
            },
        },
    };

    return renderer;
}

test("Render resolves, submits, then reads timing for the current frame", () => {
    const calls = [];
    const renderer = CreateRenderer(calls);
    renderer._profiler = { CurrentFrameNumber: 7 };

    renderer.Render();

    assert.deepEqual(calls, ["Resolve", "submit", ["Read", 7]]);
});

test("Render cancels timing and rethrows when submission fails", () => {
    const calls = [];
    const submitError = new Error("submission failed");
    const renderer = CreateRenderer(calls, submitError);

    assert.throws(() => renderer.Render(), (error) => error === submitError);
    assert.deepEqual(calls, ["Resolve", "submit", "Cancel"]);
});
