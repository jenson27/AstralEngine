import assert from "node:assert/strict";
import test from "node:test";
import { WebGPURenderer } from "../../src/graphics/webgpu/webgpu-renderer.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Matrix3 } from "../../src/math/matrix3.js";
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

test("default renderer does not load the gizmo shader or accept its source", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment);
    await renderer.Initialize();

    try {
        assert.equal(
            environment.fetchUrls.some((url) =>
                url.endsWith("transform-gizmo.wgsl"),
            ),
            false,
        );
        assert.throws(
            () => renderer.SetTransformGizmoSource(() => null),
            { message: "Editor overlays are not enabled for this renderer." },
        );
    } finally {
        renderer.Shutdown();
    }
});

test("enabled renderer requires initialization before setting a gizmo source", (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });

    assert.throws(
        () => renderer.SetTransformGizmoSource(() => null),
        { message: "Renderer is not initialized." },
    );
});

test("transform gizmo draws after the grid and sprites", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();
    renderer.SetSceneGridVisible(true);
    renderer.SetTransformGizmoSource(() => ({
        shape: "arrow",
        origin: new Vector3(0, 0, 0),
        orientation: Matrix3.Identity(),
        axisLength: 1,
        visibleAxes: [true, true, true],
        highlightedAxis: null,
    }));

    try {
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
            renderer._transformGizmoRenderer._pipeline,
        ]);
    } finally {
        renderer.Shutdown();
    }
});

test("clearing render items prevents the gizmo from drawing", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();
    renderer.SetTransformGizmoSource(() => ({
        shape: "arrow",
        origin: new Vector3(0, 0, 0),
        axisLength: 1,
        visibleAxes: [true, true, true],
        highlightedAxis: null,
    }));
    renderer.SetRenderItems([], identityMatrix, identityMatrix, {
        cameraPosition: new Vector3(0, 0, 5),
    });

    try {
        renderer.ClearRenderItems();
        renderer.Render();

        assert.equal(
            GetSetPipelines(environment).includes(
                renderer._transformGizmoRenderer._pipeline,
            ),
            false,
        );
    } finally {
        renderer.Shutdown();
    }
});

test("shutdown releases all tracked gizmo resources", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = CreateRenderer(environment, { enableEditorOverlays: true });
    await renderer.Initialize();

    renderer.Shutdown();

    assert.equal(environment.memoryTracker.ActiveResources.length, 0);
});
