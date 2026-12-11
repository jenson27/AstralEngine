import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
    CreateWebGpuTransformGizmoPipeline,
} from "../../src/graphics/webgpu/webgpu-transform-gizmo-pipeline-builder.js";

const shaderStages = { VERTEX: 1, FRAGMENT: 2 };

function InstallWebGpuEnvironment(context, fetchResponse = {
    ok: true,
    status: 200,
    text: async () => "shader code",
}) {
    const previous = new Map(
        ["fetch", "GPUShaderStage"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const fetchCalls = [];
    const bindGroupLayoutDescriptors = [];
    const shaderModule = {};
    const frameBindGroupLayout = {};
    const pipelineLayout = {};
    const pipeline = {};
    let pipelineLayoutDescriptor;
    let pipelineDescriptor;

    Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: async (url, options) => {
            fetchCalls.push({ url, options });
            return fetchResponse;
        },
    });
    Object.defineProperty(globalThis, "GPUShaderStage", {
        configurable: true,
        value: shaderStages,
    });

    context.after(() => {
        for (const [name, descriptor] of previous) {
            if (descriptor) {
                Object.defineProperty(globalThis, name, descriptor);
            } else {
                Reflect.deleteProperty(globalThis, name);
            }
        }
    });

    const device = {
        createShaderModule() {
            return shaderModule;
        },
        createBindGroupLayout(descriptor) {
            bindGroupLayoutDescriptors.push(descriptor);
            return frameBindGroupLayout;
        },
        createPipelineLayout(descriptor) {
            pipelineLayoutDescriptor = descriptor;
            return pipelineLayout;
        },
        async createRenderPipelineAsync(descriptor) {
            pipelineDescriptor = descriptor;
            return pipeline;
        },
    };

    return {
        bindGroupLayoutDescriptors,
        device,
        fetchCalls,
        frameBindGroupLayout,
        pipeline,
        get pipelineDescriptor() { return pipelineDescriptor; },
        get pipelineLayoutDescriptor() { return pipelineLayoutDescriptor; },
        pipelineLayout,
        shaderModule,
    };
}

function CreatePipelineOptions(environment, signal = null) {
    return {
        device: environment.device,
        format: "bgra8unorm",
        depthFormat: "depth24plus",
        frameUniformSize: 208,
        shaderUrl: "/shaders/transform-gizmo.wgsl",
        signal,
    };
}

test("transform gizmo pipeline forwards the signal and reports shader HTTP errors", async (context) => {
    const environment = InstallWebGpuEnvironment(context, {
        ok: false,
        status: 404,
        text: async () => "",
    });
    const signal = { request: "transform gizmo" };

    await assert.rejects(
        CreateWebGpuTransformGizmoPipeline(
            CreatePipelineOptions(environment, signal),
        ),
        { message: "Could not load transform gizmo shader. HTTP 404." },
    );
    assert.deepEqual(environment.fetchCalls, [
        {
            url: "/shaders/transform-gizmo.wgsl",
            options: { signal },
        },
    ]);
});

test("transform gizmo pipeline creates its uniform layout and pipeline descriptor", async (context) => {
    const environment = InstallWebGpuEnvironment(context);

    const result = await CreateWebGpuTransformGizmoPipeline(
        CreatePipelineOptions(environment),
    );

    assert.deepEqual(environment.bindGroupLayoutDescriptors, [
        {
            entries: [
                {
                    binding: 0,
                    visibility: shaderStages.VERTEX | shaderStages.FRAGMENT,
                    buffer: { type: "uniform", minBindingSize: 208 },
                },
            ],
        },
    ]);
    assert.deepEqual(environment.pipelineLayoutDescriptor, {
        bindGroupLayouts: [environment.frameBindGroupLayout],
    });
    assert.deepEqual(environment.pipelineDescriptor, {
        label: "Transform gizmo pipeline",
        layout: environment.pipelineLayout,
        vertex: {
            module: environment.shaderModule,
            entryPoint: "VertexMain",
            buffers: [
                {
                    arrayStride: 12,
                    attributes: [
                        {
                            format: "float32x3",
                            offset: 0,
                            shaderLocation: 0,
                        },
                    ],
                },
            ],
        },
        fragment: {
            module: environment.shaderModule,
            entryPoint: "FragmentMain",
            targets: [{ format: "bgra8unorm" }],
        },
        primitive: {
            topology: "triangle-list",
            cullMode: "none",
        },
        depthStencil: {
            format: "depth24plus",
            depthWriteEnabled: false,
            depthCompare: "always",
        },
    });
    assert.equal(result.pipeline, environment.pipeline);
    assert.equal(
        result.frameBindGroupLayout,
        environment.frameBindGroupLayout,
    );
});

test("transform gizmo shader declares its entry points and axis selection", () => {
    const shader = readFileSync(
        new URL(
            "../../src/graphics/shaders/transform-gizmo.wgsl",
            import.meta.url,
        ),
        "utf8",
    );

    for (const marker of [
        "fn VertexMain(",
        "fn FragmentMain(",
        "@builtin(instance_index)",
        "axisColors",
        "cameraClip",
        "discard",
    ]) {
        assert.ok(shader.includes(marker), marker);
    }
});
