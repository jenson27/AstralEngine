import assert from "node:assert/strict";
import test from "node:test";
import {
    ALPHA_BLEND_STATE,
    LoadShaderCode,
} from "../../src/graphics/webgpu/webgpu-pipeline-helpers.js";

function StubFetch(context, response) {
    const previousFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    const calls = [];

    Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: async (url, options) => {
            calls.push({ url, options });
            return response;
        },
    });

    context.after(() => {
        if (previousFetch) {
            Object.defineProperty(globalThis, "fetch", previousFetch);
        } else {
            Reflect.deleteProperty(globalThis, "fetch");
        }
    });

    return calls;
}

test("LoadShaderCode fetches and returns shader text", async (context) => {
    const signal = new AbortController().signal;
    const calls = StubFetch(context, {
        ok: true,
        text: async () => "shader code",
    });

    const code = await LoadShaderCode(
        "/shaders/sprite.wgsl",
        "sprite",
        signal,
    );

    assert.equal(code, "shader code");
    assert.deepEqual(calls, [
        {
            url: "/shaders/sprite.wgsl",
            options: { signal },
        },
    ]);
});

test("LoadShaderCode reports the shader HTTP error", async (context) => {
    StubFetch(context, {
        ok: false,
        status: 404,
    });

    await assert.rejects(
        LoadShaderCode("/shaders/sprite.wgsl", "sprite"),
        { message: "Could not load sprite shader. HTTP 404." },
    );
});

test("alpha blend state has the expected values and is frozen", () => {
    assert.deepEqual(ALPHA_BLEND_STATE, {
        color: {
            srcFactor: "src-alpha",
            dstFactor: "one-minus-src-alpha",
            operation: "add",
        },
        alpha: {
            srcFactor: "one",
            dstFactor: "one-minus-src-alpha",
            operation: "add",
        },
    });
    assert.ok(Object.isFrozen(ALPHA_BLEND_STATE));
    assert.ok(Object.isFrozen(ALPHA_BLEND_STATE.color));
    assert.ok(Object.isFrozen(ALPHA_BLEND_STATE.alpha));
});
