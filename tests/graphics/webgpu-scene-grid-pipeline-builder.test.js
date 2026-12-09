import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CreateWebGpuSceneGridPipeline } from "../../src/graphics/webgpu/webgpu-scene-grid-pipeline-builder.js";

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
        frameUniformSize: 160,
        shaderUrl: "/shaders/scene-grid.wgsl",
        signal,
    };
}

test("scene grid pipeline fetches the shader with the provided signal", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const signal = { request: "scene grid" };

    await CreateWebGpuSceneGridPipeline(CreatePipelineOptions(environment, signal));

    assert.deepEqual(environment.fetchCalls, [
        {
            url: "/shaders/scene-grid.wgsl",
            options: { signal },
        },
    ]);
});

test("scene grid pipeline reports a shader HTTP error", async (context) => {
    const environment = InstallWebGpuEnvironment(context, {
        ok: false,
        status: 404,
        text: async () => "",
    });

    await assert.rejects(
        CreateWebGpuSceneGridPipeline(CreatePipelineOptions(environment)),
        { message: "Could not load scene grid shader. HTTP 404." },
    );
});

test("scene grid pipeline creates one uniform bind group layout", async (context) => {
    const environment = InstallWebGpuEnvironment(context);

    const result = await CreateWebGpuSceneGridPipeline(CreatePipelineOptions(environment));

    assert.deepEqual(environment.bindGroupLayoutDescriptors, [
        {
            entries: [
                {
                    binding: 0,
                    visibility: shaderStages.VERTEX | shaderStages.FRAGMENT,
                    buffer: { type: "uniform", minBindingSize: 160 },
                },
            ],
        },
    ]);
    assert.deepEqual(environment.pipelineLayoutDescriptor, {
        bindGroupLayouts: [environment.frameBindGroupLayout],
    });
    assert.equal(result.frameBindGroupLayout, environment.frameBindGroupLayout);
});

test("scene grid pipeline uses the provided frame uniform size", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const options = CreatePipelineOptions(environment);
    options.frameUniformSize = 256;

    await CreateWebGpuSceneGridPipeline(options);

    assert.equal(
        environment.bindGroupLayoutDescriptors[0].entries[0].buffer.minBindingSize,
        256,
    );
});

test("scene grid pipeline uses the required render pipeline descriptor", async (context) => {
    const environment = InstallWebGpuEnvironment(context);

    const result = await CreateWebGpuSceneGridPipeline(CreatePipelineOptions(environment));

    assert.deepEqual(environment.pipelineDescriptor, {
        label: "Scene grid pipeline",
        layout: environment.pipelineLayout,
        vertex: {
            module: environment.shaderModule,
            entryPoint: "VertexMain",
            buffers: [],
        },
        fragment: {
            module: environment.shaderModule,
            entryPoint: "FragmentMain",
            targets: [
                {
                    format: "bgra8unorm",
                    blend: {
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
                    },
                },
            ],
        },
        primitive: {
            topology: "triangle-list",
            cullMode: "none",
        },
        depthStencil: {
            format: "depth24plus",
            depthWriteEnabled: false,
            depthCompare: "less-equal",
        },
    });
    assert.equal(result.pipeline, environment.pipeline);
});

test("scene grid shader declares its entry points and uniform binding", () => {
    const shader = readFileSync(
        new URL("../../src/graphics/shaders/scene-grid.wgsl", import.meta.url),
        "utf8",
    );

    for (const marker of [
        "fn VertexMain(",
        "fn FragmentMain(",
        "@group(0) @binding(0)",
        "gridParams",
    ]) {
        assert.ok(shader.includes(marker), `Expected scene-grid.wgsl to contain ${marker}`);
    }
});
