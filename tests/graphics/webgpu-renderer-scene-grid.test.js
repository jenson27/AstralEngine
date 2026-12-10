import assert from "node:assert/strict";
import test from "node:test";
import { WebGPURenderer } from "../../src/graphics/webgpu/webgpu-renderer.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector3 } from "../../src/math/vector3.js";

function InstallWebGpuEnvironment(context) {
    const previous = new Map(
        ["navigator", "fetch", "GPUBufferUsage", "GPUTextureUsage", "GPUShaderStage"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const fetchUrls = [];
    const writeBufferCalls = [];
    const renderPassCalls = [];
    const destroyedTextures = [];
    let nextPipelineId = 0;
    const device = {
        features: new Set(),
        limits: { minUniformBufferOffsetAlignment: 256 },
        lost: Promise.resolve({ reason: "destroyed" }),
        queue: {
            writeBuffer(buffer, offset, data) {
                writeBufferCalls.push({ buffer, offset, data: Array.from(data) });
            },
            writeTexture() {},
            copyExternalImageToTexture() {},
            submit() {},
        },
        addEventListener() {},
        createBuffer(descriptor) {
            return { descriptor, destroy() {} };
        },
        createTexture(descriptor) {
            return {
                descriptor,
                createView() { return {}; },
                destroy() { destroyedTextures.push(descriptor); },
            };
        },
        createShaderModule() { return {}; },
        createBindGroupLayout() { return {}; },
        createPipelineLayout() { return {}; },
        async createRenderPipelineAsync() {
            return {
                id: nextPipelineId++,
                getBindGroupLayout: () => ({}),
            };
        },
        createBindGroup() { return {}; },
        createSampler() { return {}; },
        createCommandEncoder() {
            return {
                beginRenderPass() {
                    return {
                        setPipeline(pipeline) {
                            renderPassCalls.push(["setPipeline", pipeline]);
                        },
                        setBindGroup(index, bindGroup, dynamicOffsets) {
                            renderPassCalls.push([
                                "setBindGroup",
                                index,
                                bindGroup,
                                dynamicOffsets,
                            ]);
                        },
                        setVertexBuffer(slot, buffer, offset) {
                            renderPassCalls.push(["setVertexBuffer", slot, buffer, offset]);
                        },
                        setIndexBuffer(buffer, indexFormat, offset) {
                            renderPassCalls.push(["setIndexBuffer", buffer, indexFormat, offset]);
                        },
                        draw(vertexCount, instanceCount, firstVertex, firstInstance) {
                            renderPassCalls.push([
                                "draw",
                                vertexCount,
                                instanceCount,
                                firstVertex,
                                firstInstance,
                            ]);
                        },
                        drawIndexed(indexCount, instanceCount, firstIndex, baseVertex, firstInstance) {
                            renderPassCalls.push([
                                "drawIndexed",
                                indexCount,
                                instanceCount,
                                firstIndex,
                                baseVertex,
                                firstInstance,
                            ]);
                        },
                        end() {
                            renderPassCalls.push(["end"]);
                        },
                    };
                },
                finish() { return {}; },
            };
        },
        destroy() {},
    };
    const contextObject = {
        configured: false,
        unconfigured: false,
        configure() { this.configured = true; },
        unconfigure() { this.unconfigured = true; },
        getCurrentTexture() {
            return { createView() { return {}; } };
        },
    };
    const activeResources = new Map();
    const memoryTracker = {
        TrackResource(resource) {
            const token = {};
            activeResources.set(token, resource);
            return token;
        },
        ReleaseResource(token) { activeResources.delete(token); },
        get ActiveResources() { return [...activeResources.values()]; },
    };

    Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
            gpu: {
                requestAdapter: async () => ({
                    features: new Set(),
                    requestDevice: async () => device,
                }),
                getPreferredCanvasFormat: () => "bgra8unorm",
            },
        },
    });
    Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: async (url) => {
            fetchUrls.push(String(url));
            return { ok: true, text: async () => "shader" };
        },
    });
    Object.defineProperty(globalThis, "GPUBufferUsage", {
        configurable: true,
        value: {
            UNIFORM: 1,
            COPY_DST: 2,
            VERTEX: 4,
            INDEX: 8,
            QUERY_RESOLVE: 16,
            COPY_SRC: 32,
            MAP_READ: 64,
        },
    });
    Object.defineProperty(globalThis, "GPUTextureUsage", {
        configurable: true,
        value: { RENDER_ATTACHMENT: 1, TEXTURE_BINDING: 2, COPY_DST: 4 },
    });
    Object.defineProperty(globalThis, "GPUShaderStage", {
        configurable: true,
        value: { VERTEX: 1, FRAGMENT: 2 },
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

    return {
        activeResources,
        contextObject,
        destroyedTextures,
        device,
        fetchUrls,
        memoryTracker,
        renderPassCalls,
        writeBufferCalls,
    };
}

function CreateCanvas(contextObject) {
    return {
        width: 64,
        height: 64,
        getContext: (kind) => kind === "webgpu" ? contextObject : null,
    };
}

function CreateRenderer(environment, options = undefined) {
    return new WebGPURenderer(
        CreateCanvas(environment.contextObject),
        environment.memoryTracker,
        null,
        options,
    );
}

function CreateSpriteItem(texture) {
    return {
        texture,
        uvRect: [0, 0, 1, 1],
        position: new Vector3(0, 0, 0),
        width: 1,
        right: new Vector3(1, 0, 0),
        height: 1,
        up: new Vector3(0, 1, 0),
        pivot: [0.5, 0.5],
        tint: [1, 1, 1, 1],
    };
}

function GetSetPipelines(environment) {
    return environment.renderPassCalls
        .filter(([name]) => name === "setPipeline")
        .map(([, pipeline]) => pipeline);
}

const identityMatrix = Matrix4.FromArray([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
]);

test("default renderer does not load the grid shader and rejects grid settings", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment);

    await renderer.Initialize();

    assert.equal(
        environment.fetchUrls.some((url) => url.endsWith("scene-grid.wgsl")),
        false,
    );
    assert.throws(
        () => renderer.SetSceneGridVisible(true),
        { message: "Editor overlays are not enabled for this renderer." },
    );
    assert.throws(
        () => renderer.SetSceneGridCellSize(1),
        { message: "Editor overlays are not enabled for this renderer." },
    );

    renderer.Shutdown();
});

test("enabled renderer requires its grid renderer before setting grid values", (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });

    assert.throws(
        () => renderer.SetSceneGridVisible(true),
        { message: "Renderer is not initialized." },
    );
    assert.throws(
        () => renderer.SetSceneGridCellSize(1),
        { message: "Renderer is not initialized." },
    );
});

test("renderer validates the grid option and setter values", async (context) => {
    const environment = InstallWebGpuEnvironment(context);

    assert.throws(
        () => new WebGPURenderer(
            CreateCanvas(environment.contextObject),
            environment.memoryTracker,
            null,
            { enableEditorOverlays: 1 },
        ),
        {
            message: "WebGPURenderer enableEditorOverlays must be a boolean.",
        },
    );

    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();
    assert.throws(
        () => renderer.SetSceneGridVisible("true"),
        {
            name: "TypeError",
            message: "Scene grid visibility must be a boolean.",
        },
    );

    for (const cellSize of [0, -1, NaN, Infinity, "1"]) {
        assert.throws(
            () => renderer.SetSceneGridCellSize(cellSize),
            {
                name: "RangeError",
                message: "Scene grid cell size must be a positive finite number.",
            },
        );
    }
    renderer.Shutdown();
});

test("SetRenderItems rejects a view matrix that is not a Matrix4", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment);
    await renderer.Initialize();

    try {
        assert.throws(
            () => renderer.SetRenderItems(
                [],
                new Float32Array(16),
                identityMatrix,
            ),
            { name: "TypeError", message: /must be a Matrix4/ },
        );
    } finally {
        renderer.Shutdown();
    }
});

test("enabled but hidden grid is not drawn", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();

    renderer.SetRenderItems([], identityMatrix, identityMatrix, {
        cameraPosition: new Vector3(0, 0, 5),
    });
    renderer.Render();

    assert.equal(
        GetSetPipelines(environment).includes(renderer._sceneGridRenderer._pipeline),
        false,
    );
    renderer.Shutdown();
});

test("visible grid draws between meshes and sprites", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();
    renderer.SetSceneGridVisible(true);

    renderer.SetRenderItems(
        [],
        identityMatrix,
        identityMatrix,
        { cameraPosition: new Vector3(0, 0, 5) },
        [CreateSpriteItem({ bitmap: {}, width: 1, height: 1 })],
    );
    renderer.Render();

    assert.deepEqual(GetSetPipelines(environment), [
        renderer._pipeline,
        renderer._sceneGridRenderer._pipeline,
        renderer._spriteRenderer._pipeline,
    ]);
    renderer.Shutdown();
});

test("scene grid uses the default cell size when no size is set", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();

    renderer.SetRenderItems([], identityMatrix, identityMatrix, {
        cameraPosition: new Vector3(0, 0, 5),
    });

    const gridBuffer = renderer._sceneGridRenderer._frameBuffer;
    const gridWrite = environment.writeBufferCalls
        .filter(({ buffer }) => buffer === gridBuffer)
        .at(-1);
    assert.equal(gridWrite.data[36], 1);
    assert.equal(gridWrite.data[37], 10);
    renderer.Shutdown();
});

test("scene grid cell size can be set after initialization", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();
    renderer.SetSceneGridCellSize(0.5);

    renderer.SetRenderItems([], identityMatrix, identityMatrix, {
        cameraPosition: new Vector3(0, 0, 5),
    });

    const gridBuffer = renderer._sceneGridRenderer._frameBuffer;
    const gridWrite = environment.writeBufferCalls
        .filter(({ buffer }) => buffer === gridBuffer)
        .at(-1);
    assert.equal(gridWrite.data[36], 0.5);
    assert.equal(gridWrite.data[37], 10);
    renderer.Shutdown();
});

test("clearing render items prevents the visible grid from drawing", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();
    renderer.SetSceneGridVisible(true);
    renderer.SetRenderItems([], identityMatrix, identityMatrix, {
        cameraPosition: new Vector3(0, 0, 5),
    });

    renderer.ClearRenderItems();
    renderer.Render();

    assert.equal(
        GetSetPipelines(environment).includes(renderer._sceneGridRenderer._pipeline),
        false,
    );
    renderer.Shutdown();
});

test("shutdown releases all tracked resources when the grid is enabled", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();

    renderer.Shutdown();

    assert.equal(environment.memoryTracker.ActiveResources.length, 0);
});
