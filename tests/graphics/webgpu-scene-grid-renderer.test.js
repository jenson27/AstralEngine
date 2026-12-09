import assert from "node:assert/strict";
import test from "node:test";
import { WebGpuSceneGridRenderer } from "../../src/graphics/webgpu/webgpu-scene-grid-renderer.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector3 } from "../../src/math/vector3.js";

function InstallWebGpuEnvironment(context) {
    const previous = new Map(
        ["fetch", "GPUBufferUsage", "GPUShaderStage"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const fetchCalls = [];
    const bufferDescriptors = [];
    const bindGroupDescriptors = [];
    const writeCalls = [];
    const trackCalls = [];
    const destroyCalls = [];
    const shaderModule = {};
    const frameBindGroupLayout = {};
    const pipelineLayout = {};
    const pipeline = {};
    const frameBuffer = {};
    const frameBindGroup = {};

    Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: async (url, options) => {
            fetchCalls.push({ url, options });
            return { ok: true, text: async () => "shader code" };
        },
    });
    Object.defineProperty(globalThis, "GPUBufferUsage", {
        configurable: true,
        value: { UNIFORM: 1, COPY_DST: 2 },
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

    const device = {
        queue: {
            writeBuffer(buffer, offset, data) {
                writeCalls.push({ buffer, offset, data: new Float32Array(data) });
            },
        },
        createShaderModule() {
            return shaderModule;
        },
        createBindGroupLayout() {
            return frameBindGroupLayout;
        },
        createPipelineLayout() {
            return pipelineLayout;
        },
        async createRenderPipelineAsync() {
            return pipeline;
        },
        createBuffer(descriptor) {
            bufferDescriptors.push(descriptor);
            return frameBuffer;
        },
        createBindGroup(descriptor) {
            bindGroupDescriptors.push(descriptor);
            return frameBindGroup;
        },
    };

    return {
        bindGroupDescriptors,
        bufferDescriptors,
        destroyCalls,
        device,
        fetchCalls,
        frameBindGroup,
        frameBindGroupLayout,
        frameBuffer,
        pipeline,
        trackCalls,
        writeCalls,
    };
}

function CreateRenderer(environment) {
    const memoryToken = { token: "scene grid" };
    const renderer = new WebGpuSceneGridRenderer({
        device: environment.device,
        format: "bgra8unorm",
        depthFormat: "depth24plus",
        trackGpuResource(...args) {
            environment.trackCalls.push(args);
            return memoryToken;
        },
        destroyGpuResource(buffer, token) {
            environment.destroyCalls.push([buffer, token]);
        },
    });
    return { memoryToken, renderer };
}

function CreateRenderPass(calls) {
    return {
        setPipeline(pipeline) {
            calls.push(["setPipeline", pipeline]);
        },
        setBindGroup(index, bindGroup) {
            calls.push(["setBindGroup", index, bindGroup]);
        },
        draw(vertexCount) {
            calls.push(["draw", vertexCount]);
        },
    };
}

test("scene grid initialization creates and tracks its frame uniform buffer", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { memoryToken, renderer } = CreateRenderer(environment);

    await renderer.Initialize();

    assert.deepEqual(environment.bufferDescriptors, [
        { size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST },
    ]);
    assert.deepEqual(environment.trackCalls, [
        ["Scene grid frame uniform buffer", "GPUBuffer", 160],
    ]);
    assert.deepEqual(environment.bindGroupDescriptors, [
        {
            layout: environment.frameBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: environment.frameBuffer, size: 160 },
                },
            ],
        },
    ]);
    assert.notEqual(memoryToken, null);
});

test("scene grid initialization rejects an aborted signal", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);

    await assert.rejects(
        renderer.Initialize({ signal: { aborted: true } }),
        { message: "Scene grid initialization was aborted." },
    );
    assert.deepEqual(environment.bufferDescriptors, []);
});

test("scene grid visibility requires a boolean", (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);

    assert.throws(
        () => renderer.SetVisible("true"),
        {
            name: "TypeError",
            message: "Scene grid visibility must be a boolean.",
        },
    );
});

test("scene grid cell size must be a positive finite number", (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);

    for (const cellSize of [0, -1, NaN, Infinity, "1"]) {
        assert.throws(
            () => renderer.SetCellSize(cellSize),
            {
                name: "RangeError",
                message: "Scene grid cell size must be a positive finite number.",
            },
        );
    }
});

test("scene grid draw does nothing before a frame is set", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetVisible(true);
    const calls = [];

    renderer.Draw(CreateRenderPass(calls));

    assert.deepEqual(calls, []);
});

test("scene grid does not draw when a frame is set but it is hidden", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetFrame(
        Matrix4.FromArray(new Float32Array(16)),
        Matrix4.FromArray(new Float32Array(16)),
        new Vector3(1, 2, 3),
    );
    const calls = [];

    renderer.Draw(CreateRenderPass(calls));

    assert.deepEqual(calls, []);
});

test("scene grid frame data is written before drawing", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    const viewMatrix = Matrix4.FromArray([
        0, 1, 2, 3, 4, 5, 6, 7,
        8, 9, 10, 11, 12, 13, 14, 15,
    ]);
    const projectionMatrix = Matrix4.FromArray([
        16, 17, 18, 19, 20, 21, 22, 23,
        24, 25, 26, 27, 28, 29, 30, 31,
    ]);
    const calls = [];

    renderer.SetVisible(true);
    renderer.SetCellSize(0.5);
    renderer.SetFrame(viewMatrix, projectionMatrix, new Vector3(1, 2, 3));
    renderer.Draw(CreateRenderPass(calls));

    assert.equal(environment.writeCalls.length, 1);
    assert.equal(environment.writeCalls[0].buffer, environment.frameBuffer);
    assert.equal(environment.writeCalls[0].offset, 0);
    assert.deepEqual(Array.from(environment.writeCalls[0].data), [
        ...viewMatrix.ToArray(),
        ...projectionMatrix.ToArray(),
        1, 2, 3, 1, 0.5, 10, 0, 0,
    ]);
    assert.deepEqual(calls, [
        ["setPipeline", environment.pipeline],
        ["setBindGroup", 0, environment.frameBindGroup],
        ["draw", 6],
    ]);
});

test("scene grid frame data uses a unit cell size by default", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();

    renderer.SetFrame(
        Matrix4.FromArray(new Float32Array(16)),
        Matrix4.FromArray(new Float32Array(16)),
        new Vector3(1, 2, 3),
    );

    assert.equal(environment.writeCalls[0].data[36], 1);
});

test("scene grid draw does nothing after the frame is cleared", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetVisible(true);
    renderer.SetFrame(
        Matrix4.FromArray(new Float32Array(16)),
        Matrix4.FromArray(new Float32Array(16)),
        new Vector3(1, 2, 3),
    );
    renderer.ClearFrame();
    const calls = [];

    renderer.Draw(CreateRenderPass(calls));

    assert.deepEqual(calls, []);
});

test("scene grid dispose destroys its buffer and disables drawing", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { memoryToken, renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetVisible(true);
    renderer.SetFrame(
        Matrix4.FromArray(new Float32Array(16)),
        Matrix4.FromArray(new Float32Array(16)),
        new Vector3(1, 2, 3),
    );

    renderer.Dispose();
    const calls = [];
    renderer.Draw(CreateRenderPass(calls));

    assert.deepEqual(environment.destroyCalls, [
        [environment.frameBuffer, memoryToken],
    ]);
    assert.deepEqual(calls, []);
});

test("scene grid dispose is safe before initialization", (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);

    assert.doesNotThrow(() => renderer.Dispose());
    assert.deepEqual(environment.destroyCalls, [[null, null]]);
});
