import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CreateArrowPositions } from "../../src/graphics/primitives/arrow.js";
import { CreateRingPositions } from "../../src/graphics/primitives/ring.js";
import {
    CreateCenterCubePositions,
    CreateScaleHandlePositions,
} from "../../src/graphics/primitives/scale-handle.js";
import {
    WebGpuTransformGizmoRenderer,
} from "../../src/graphics/webgpu/webgpu-transform-gizmo-renderer.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Matrix3 } from "../../src/math/matrix3.js";
import { Vector3 } from "../../src/math/vector3.js";

test("transform gizmo shader declares orientation and four colour slots", async () => {
    const shader = await readFile(
        new URL("../../src/graphics/shaders/transform-gizmo.wgsl", import.meta.url),
        "utf8",
    );

    assert.match(shader, /orientation/);
    assert.match(shader, /array<vec4<f32>, 4>/);
});

function InstallWebGpuEnvironment(context) {
    const previous = new Map(
        ["fetch", "GPUBufferUsage", "GPUShaderStage"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const bufferDescriptors = [];
    const bindGroupDescriptors = [];
    const buffers = [];
    const destroyCalls = [];
    const fetchCalls = [];
    const pipeline = {};
    const pipelineLayout = {};
    const frameBindGroupLayout = {};
    const frameBindGroup = {};
    const shaderModule = {};
    const trackCalls = [];
    const writeCalls = [];

    Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: async (url, options) => {
            fetchCalls.push({ url, options });
            return { ok: true, status: 200, text: async () => "shader code" };
        },
    });
    Object.defineProperty(globalThis, "GPUBufferUsage", {
        configurable: true,
        value: { UNIFORM: 1, COPY_DST: 2, VERTEX: 4 },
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
                writeCalls.push({
                    buffer,
                    offset,
                    data: new Float32Array(data),
                });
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
            const buffer = { id: buffers.length };
            buffers.push(buffer);
            return buffer;
        },
        createBindGroup(descriptor) {
            bindGroupDescriptors.push(descriptor);
            return frameBindGroup;
        },
    };

    return {
        bindGroupDescriptors,
        bufferDescriptors,
        buffers,
        destroyCalls,
        device,
        fetchCalls,
        frameBindGroup,
        frameBindGroupLayout,
        pipeline,
        pipelineLayout,
        shaderModule,
        trackCalls,
        writeCalls,
    };
}

function CreateRenderer(environment, logger = { Error() {} }) {
    const memoryTokens = [];
    const renderer = new WebGpuTransformGizmoRenderer({
        device: environment.device,
        format: "bgra8unorm",
        depthFormat: "depth24plus",
        trackGpuResource(...args) {
            environment.trackCalls.push(args);
            const token = { index: memoryTokens.length };
            memoryTokens.push(token);
            return token;
        },
        destroyGpuResource(buffer, token) {
            environment.destroyCalls.push([buffer, token]);
        },
        logger,
    });
    return { memoryTokens, renderer };
}

function CreateRenderPass(calls) {
    return {
        setPipeline(pipeline) {
            calls.push(["setPipeline", pipeline]);
        },
        setBindGroup(index, bindGroup) {
            calls.push(["setBindGroup", index, bindGroup]);
        },
        setVertexBuffer(slot, buffer) {
            calls.push(["setVertexBuffer", slot, buffer]);
        },
        draw(...args) {
            calls.push(["draw", ...args]);
        },
    };
}

test("initialization creates and tracks four shape parts", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { memoryTokens, renderer } = CreateRenderer(environment);

    await renderer.Initialize();

    const arrowPositions = CreateArrowPositions();
    const ringPositions = CreateRingPositions();
    const scalePositions = CreateScaleHandlePositions();
    const centerPositions = CreateCenterCubePositions();
    assert.deepEqual(environment.bufferDescriptors, [
        {
            size: 272,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        },
        {
            size: arrowPositions.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        },
        {
            size: ringPositions.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        },
        {
            size: scalePositions.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        },
        {
            size: centerPositions.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        },
    ]);
    assert.deepEqual(environment.trackCalls, [
        ["Transform gizmo frame uniform buffer", "GPUBuffer", 272],
        [
            "Transform gizmo arrow vertex buffer",
            "GPUBuffer",
            arrowPositions.byteLength,
        ],
        [
            "Transform gizmo ring vertex buffer",
            "GPUBuffer",
            ringPositions.byteLength,
        ],
        [
            "Transform gizmo scale vertex buffer",
            "GPUBuffer",
            scalePositions.byteLength,
        ],
        [
            "Transform gizmo scale center vertex buffer",
            "GPUBuffer",
            centerPositions.byteLength,
        ],
    ]);
    assert.equal(environment.writeCalls.length, 4);
    assert.equal(environment.writeCalls[0].buffer, environment.buffers[1]);
    assert.equal(environment.writeCalls[0].offset, 0);
    assert.deepEqual(
        Array.from(environment.writeCalls[0].data),
        Array.from(arrowPositions),
    );
    assert.equal(environment.writeCalls[1].buffer, environment.buffers[2]);
    assert.deepEqual(
        Array.from(environment.writeCalls[1].data),
        Array.from(ringPositions),
    );
    assert.equal(environment.writeCalls[2].buffer, environment.buffers[3]);
    assert.deepEqual(
        Array.from(environment.writeCalls[2].data),
        Array.from(scalePositions),
    );
    assert.equal(environment.writeCalls[3].buffer, environment.buffers[4]);
    assert.deepEqual(
        Array.from(environment.writeCalls[3].data),
        Array.from(centerPositions),
    );
    assert.deepEqual(environment.bindGroupDescriptors, [
        {
            layout: environment.frameBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer: environment.buffers[0],
                        size: 272,
                    },
                },
            ],
        },
    ]);

    renderer.Dispose();
    assert.equal(memoryTokens.length, 5);
});

test("initialization rejects an aborted signal before creating buffers", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    const reason = new Error("cancelled");

    await assert.rejects(
        renderer.Initialize({ signal: { aborted: true, reason } }),
        (error) => error === reason,
    );
    await assert.rejects(
        renderer.Initialize({ signal: { aborted: true } }),
        { message: "Transform gizmo initialization was aborted." },
    );
    assert.deepEqual(environment.bufferDescriptors, []);
});

test("dispose destroys the uniform and all shape parts", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { memoryTokens, renderer } = CreateRenderer(environment);
    await renderer.Initialize();

    renderer.Dispose();

    assert.deepEqual(environment.destroyCalls, [
        [environment.buffers[0], memoryTokens[0]],
        [environment.buffers[1], memoryTokens[1]],
        [environment.buffers[2], memoryTokens[2]],
        [environment.buffers[3], memoryTokens[3]],
        [environment.buffers[4], memoryTokens[4]],
    ]);
});

test("dispose does not throw before initialization", (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);

    assert.doesNotThrow(() => renderer.Dispose());
});

test("dispose cleans up after partial initialization", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { memoryTokens, renderer } = CreateRenderer(environment);
    const createBuffer = environment.device.createBuffer;
    const failure = new Error("vertex buffer allocation failed");
    let createCount = 0;
    environment.device.createBuffer = (descriptor) => {
        createCount += 1;
        if (createCount === 2) {
            throw failure;
        }
        return createBuffer(descriptor);
    };

    await assert.rejects(renderer.Initialize(), (error) => error === failure);
    assert.doesNotThrow(() => renderer.Dispose());
    assert.deepEqual(environment.destroyCalls, [
        [environment.buffers[0], memoryTokens[0]],
    ]);
});

test("source must be a function or null", (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);

    assert.doesNotThrow(() => renderer.SetSource(() => null));
    assert.doesNotThrow(() => renderer.SetSource(null));
    assert.throws(() => renderer.SetSource({}), { name: "TypeError" });
});

test("draw does nothing without a source or before a frame is set", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    const calls = [];

    renderer.Draw(CreateRenderPass(calls));
    renderer.SetSource(() => ({ shape: "arrow" }));
    renderer.Draw(CreateRenderPass(calls));

    assert.deepEqual(calls, []);
});

test("a null draw state hides the gizmo", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    let sourceCalls = 0;
    renderer.SetSource(() => {
        sourceCalls += 1;
        return null;
    });

    renderer.SetFrame(
        Matrix4.Identity(),
        Matrix4.Identity(),
        new Vector3(),
    );
    const calls = [];
    renderer.Draw(CreateRenderPass(calls));

    assert.equal(sourceCalls, 1);
    assert.equal(environment.writeCalls.length, 4);
    assert.deepEqual(calls, []);
});

test("frame data is uploaded and axes draw farthest first", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    const viewValues = Array.from({ length: 16 }, (_, index) => index + 1);
    const projectionValues = Array.from({ length: 16 }, (_, index) => index + 101);
    renderer.SetSource(() => ({
        shape: "arrow",
        origin: new Vector3(1, 2, 3),
        orientation: Matrix3.Identity(),
        axisLength: 0.5,
        visibleAxes: [true, true, true],
        highlightedAxis: 1,
    }));

    renderer.SetFrame(
        Matrix4.FromArray(viewValues),
        Matrix4.FromArray(projectionValues),
        new Vector3(10, 0, 0),
    );
    const calls = [];
    renderer.Draw(CreateRenderPass(calls));

    assert.equal(environment.writeCalls.length, 5);
    const frame = environment.writeCalls[4].data;
    assert.deepEqual(Array.from(frame.slice(0, 16)), viewValues);
    assert.deepEqual(Array.from(frame.slice(16, 32)), projectionValues);
    assert.deepEqual(Array.from(frame.slice(32, 36)), [1, 2, 3, 0.5]);
    assert.deepEqual(Array.from(frame.slice(36, 40)), [
        Math.fround(0.9), 0.25, 0.25, 1,
    ]);
    assert.deepEqual(Array.from(frame.slice(40, 44)), [
        1, Math.fround(0.85), Math.fround(0.2), 1,
    ]);
    assert.deepEqual(Array.from(frame.slice(44, 48)), [
        Math.fround(0.3), 0.5, Math.fround(0.95), 1,
    ]);
    assert.deepEqual(Array.from(frame.slice(52, 56)), [10, 0, 0, 0]);

    assert.deepEqual(calls.slice(0, 3), [
        ["setPipeline", environment.pipeline],
        ["setBindGroup", 0, environment.frameBindGroup],
        ["setVertexBuffer", 0, environment.buffers[1]],
    ]);
    const draws = calls.filter(([name]) => name === "draw");
    assert.deepEqual(draws, [
        ["draw", CreateArrowPositions().length / 3, 1, 0, 2],
        ["draw", CreateArrowPositions().length / 3, 1, 0, 1],
        ["draw", CreateArrowPositions().length / 3, 1, 0, 0],
    ]);
});

test("frame uniforms include identity orientation and centre highlight", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetSource(() => ({
        shape: "arrow",
        origin: new Vector3(),
        orientation: Matrix3.Identity(),
        axisLength: 1,
        visibleAxes: [false, false, false],
        highlightedAxis: 3,
    }));

    renderer.SetFrame(
        Matrix4.Identity(),
        Matrix4.Identity(),
        new Vector3(),
    );

    const frame = environment.writeCalls.at(-1).data;
    assert.equal(frame.length, 68);
    assert.deepEqual(Array.from(frame.slice(56, 68)), [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
    ]);
    assert.deepEqual(Array.from(frame.slice(48, 52)), [
        1, Math.fround(0.85), Math.fround(0.2), 1,
    ]);
});

test("equal X and Y sort keys keep X first and Z draws last", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetSource(() => ({
        shape: "arrow",
        origin: new Vector3(0, 0, 0),
        orientation: Matrix3.Identity(),
        axisLength: 1,
        visibleAxes: [true, true, true],
        highlightedAxis: null,
    }));
    const calls = [];

    renderer.SetFrame(
        Matrix4.Identity(),
        Matrix4.Identity(),
        new Vector3(1, 1, 10),
    );
    renderer.Draw(CreateRenderPass(calls));

    const draws = calls.filter(([name]) => name === "draw");
    assert.deepEqual(draws.map((call) => call[4]), [0, 1, 2]);
});

test("axis draw order follows the rotated orientation columns", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetSource(() => ({
        shape: "arrow",
        origin: new Vector3(),
        orientation: Matrix3.FromArray([
            0, 0, -1,
            0, 1, 0,
            1, 0, 0,
        ]),
        axisLength: 1,
        visibleAxes: [true, true, true],
        highlightedAxis: null,
    }));
    const calls = [];

    renderer.SetFrame(
        Matrix4.Identity(),
        Matrix4.Identity(),
        new Vector3(10, 0, 1),
    );
    renderer.Draw(CreateRenderPass(calls));

    const draws = calls.filter(([name]) => name === "draw");
    assert.deepEqual(draws.map((call) => call[4]), [0, 1, 2]);
});

test("hidden axes are omitted and an all hidden frame does not draw", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    const state = {
        shape: "arrow",
        origin: new Vector3(),
        orientation: Matrix3.Identity(),
        axisLength: 1,
        visibleAxes: [true, false, true],
        highlightedAxis: null,
    };
    renderer.SetSource(() => state);
    const identity = Matrix4.Identity();
    const cameraPosition = new Vector3();
    const calls = [];
    const renderPass = CreateRenderPass(calls);

    renderer.SetFrame(identity, identity, cameraPosition);
    renderer.Draw(renderPass);
    state.visibleAxes = [false, false, false];
    renderer.SetFrame(identity, identity, cameraPosition);
    renderer.Draw(renderPass);

    const draws = calls.filter(([name]) => name === "draw");
    assert.deepEqual(draws.map((call) => call[4]), [0, 2]);
});

test("a throwing source is logged once and then disabled", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const errors = [];
    const { renderer } = CreateRenderer(environment, {
        Error(...args) {
            errors.push(args);
        },
    });
    await renderer.Initialize();
    const sourceError = new Error("editor state unavailable");
    let sourceCalls = 0;
    renderer.SetSource(() => {
        sourceCalls += 1;
        throw sourceError;
    });
    const identity = Matrix4.Identity();
    const cameraPosition = new Vector3();

    renderer.SetFrame(identity, identity, cameraPosition);
    renderer.SetFrame(identity, identity, cameraPosition);

    assert.equal(sourceCalls, 1);
    assert.deepEqual(errors, [["Transform gizmo source failed.", sourceError]]);
});

test("clearing the frame prevents later draws", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetSource(() => ({
        shape: "arrow",
        origin: new Vector3(),
        orientation: Matrix3.Identity(),
        axisLength: 1,
        visibleAxes: [true, false, false],
        highlightedAxis: null,
    }));
    const identity = Matrix4.Identity();
    const cameraPosition = new Vector3();
    const calls = [];
    const renderPass = CreateRenderPass(calls);

    renderer.SetFrame(identity, identity, cameraPosition);
    renderer.Draw(renderPass);
    const drawsBeforeClear = calls.filter(([name]) => name === "draw").length;
    renderer.ClearFrame();
    renderer.Draw(renderPass);

    assert.equal(drawsBeforeClear, 1);
    assert.equal(calls.filter(([name]) => name === "draw").length, 1);
});

test("ring states upload the camera clip flag and draw from the ring buffer", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    renderer.SetSource(() => ({
        shape: "ring",
        origin: new Vector3(1, 2, 3),
        orientation: Matrix3.Identity(),
        axisLength: 0.5,
        visibleAxes: [true, false, false],
        highlightedAxis: null,
    }));
    const cameraPosition = new Vector3(4, 5, 6);
    const calls = [];

    renderer.SetFrame(
        Matrix4.Identity(),
        Matrix4.Identity(),
        cameraPosition,
    );
    renderer.Draw(CreateRenderPass(calls));

    assert.deepEqual(
        Array.from(environment.writeCalls[4].data.slice(52, 56)),
        [4, 5, 6, 1],
    );
    assert.deepEqual(calls.slice(0, 3), [
        ["setPipeline", environment.pipeline],
        ["setBindGroup", 0, environment.frameBindGroup],
        ["setVertexBuffer", 0, environment.buffers[2]],
    ]);
    assert.deepEqual(
        calls.filter(([name]) => name === "draw"),
        [["draw", CreateRingPositions().length / 3, 1, 0, 0]],
    );
});

test("scale states draw three axes and then the centre part", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const { renderer } = CreateRenderer(environment);
    await renderer.Initialize();
    const scalePositions = CreateScaleHandlePositions();
    const centerPositions = CreateCenterCubePositions();
    renderer.SetSource(() => ({
        shape: "scale",
        origin: new Vector3(),
        orientation: Matrix3.Identity(),
        axisLength: 1,
        visibleAxes: [true, true, true, true],
        highlightedAxis: null,
    }));
    const calls = [];

    renderer.SetFrame(
        Matrix4.Identity(),
        Matrix4.Identity(),
        new Vector3(),
    );
    renderer.Draw(CreateRenderPass(calls));

    assert.deepEqual(calls, [
        ["setPipeline", environment.pipeline],
        ["setBindGroup", 0, environment.frameBindGroup],
        ["setVertexBuffer", 0, environment.buffers[3]],
        ["draw", scalePositions.length / 3, 1, 0, 0],
        ["draw", scalePositions.length / 3, 1, 0, 1],
        ["draw", scalePositions.length / 3, 1, 0, 2],
        ["setVertexBuffer", 0, environment.buffers[4]],
        ["draw", centerPositions.length / 3, 1, 0, 3],
    ]);
});

test("a draw state without orientation is logged once and draws nothing", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const errors = [];
    const { renderer } = CreateRenderer(environment, {
        Error(...args) {
            errors.push(args);
        },
    });
    await renderer.Initialize();
    let sourceCalls = 0;
    renderer.SetSource(() => {
        sourceCalls += 1;
        return {
            shape: "arrow",
            origin: new Vector3(),
            axisLength: 1,
            visibleAxes: [true, true, true],
            highlightedAxis: null,
        };
    });
    const identity = Matrix4.Identity();
    const calls = [];

    renderer.SetFrame(identity, identity, new Vector3());
    renderer.Draw(CreateRenderPass(calls));
    renderer.SetFrame(identity, identity, new Vector3());

    assert.equal(sourceCalls, 1);
    assert.deepEqual(errors, [[
        "Transform gizmo draw state has no orientation.",
    ]]);
    assert.deepEqual(calls, []);
});

test("an unknown shape is logged once, clears the source, and draws nothing", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const errors = [];
    const { renderer } = CreateRenderer(environment, {
        Error(...args) {
            errors.push(args);
        },
    });
    await renderer.Initialize();
    let sourceCalls = 0;
    renderer.SetSource(() => {
        sourceCalls += 1;
        return {
            shape: "circle",
            origin: new Vector3(),
            axisLength: 1,
            visibleAxes: [true, true, true],
            highlightedAxis: null,
        };
    });
    const identity = Matrix4.Identity();
    const cameraPosition = new Vector3();
    const calls = [];

    renderer.SetFrame(identity, identity, cameraPosition);
    renderer.Draw(CreateRenderPass(calls));
    renderer.SetFrame(identity, identity, cameraPosition);

    assert.equal(sourceCalls, 1);
    assert.deepEqual(errors, [[
        "Transform gizmo draw state has an unknown shape.",
    ]]);
    assert.deepEqual(calls, []);
});
