import assert from "node:assert/strict";
import test from "node:test";
import { Material } from "../../src/graphics/material.js";
import { Mesh } from "../../src/graphics/mesh.js";
import { WebGPURenderer } from "../../src/graphics/webgpu/webgpu-renderer.js";
import { Matrix4 } from "../../src/math/matrix4.js";

function InstallWebGpuEnvironment(context, limitOverrides = {}) {
    const previous = new Map(
        ["navigator", "fetch", "GPUBufferUsage", "GPUTextureUsage", "GPUShaderStage"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const buffers = [];
    const bindGroups = [];
    const pipelines = [];
    const renderCalls = [];
    const activeResources = new Map();
    const device = {
        features: new Set(),
        limits: {
            minUniformBufferOffsetAlignment: 256,
            minStorageBufferOffsetAlignment: 256,
            maxStorageBufferBindingSize: 4096,
            maxBufferSize: 4096,
            ...limitOverrides,
        },
        lost: Promise.resolve({ reason: "destroyed" }),
        queue: {
            writeBuffer(buffer, offset, data, dataOffset = 0, size = undefined) {
                const dataBytes = data instanceof ArrayBuffer
                    ? new Uint8Array(
                        data,
                        dataOffset,
                        size ?? data.byteLength - dataOffset,
                    )
                    : new Uint8Array(
                        data.buffer,
                        data.byteOffset,
                        data.byteLength,
                    );
                buffer.writes.push({ offset, data: dataBytes.slice() });
            },
            writeTexture() {},
            copyExternalImageToTexture() {},
            submit() {},
        },
        addEventListener() {},
        createBuffer(descriptor) {
            const buffer = {
                descriptor,
                writes: [],
                destroyed: false,
                destroy() { this.destroyed = true; },
            };
            buffers.push(buffer);
            return buffer;
        },
        createTexture(descriptor) {
            return {
                descriptor,
                createView() { return {}; },
                destroy() {},
            };
        },
        createShaderModule({ code }) { return { code }; },
        createBindGroupLayout(descriptor) { return { descriptor }; },
        createPipelineLayout(descriptor) { return { descriptor }; },
        async createRenderPipelineAsync(descriptor) {
            const pipeline = {
                descriptor,
                getBindGroupLayout(index) { return { pipeline, index }; },
            };
            pipelines.push(pipeline);
            return pipeline;
        },
        createBindGroup(descriptor) {
            const bindGroup = { descriptor };
            bindGroups.push(bindGroup);
            return bindGroup;
        },
        createSampler() { return {}; },
        createCommandEncoder() {
            return {
                beginRenderPass() {
                    return {
                        setPipeline: (...args) => renderCalls.push(["pipeline", ...args]),
                        setBindGroup(index, bindGroup, offsets) {
                            renderCalls.push([
                                "bindGroup",
                                index,
                                bindGroup,
                                offsets ? [...offsets] : undefined,
                            ]);
                        },
                        setVertexBuffer: (...args) => renderCalls.push(["vertexBuffer", ...args]),
                        setIndexBuffer: (...args) => renderCalls.push(["indexBuffer", ...args]),
                        draw: (...args) => renderCalls.push(["draw", ...args]),
                        drawIndexed: (...args) => renderCalls.push(["drawIndexed", ...args]),
                        end() {},
                    };
                },
                finish() { return {}; },
            };
        },
        destroy() {},
    };
    const contextObject = {
        configure() {},
        unconfigure() {},
        getCurrentTexture() { return { createView() { return {}; } }; },
    };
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
        value: async (url) => ({
            ok: true,
            text: async () => String(url).includes("triangle.wgsl")
                ? "triangle shader"
                : String(url).includes("skinned-vertex.wgsl")
                    ? "skinned shader"
                    : "other shader",
        }),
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
            STORAGE: 128,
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

    return { activeResources, bindGroups, buffers, contextObject, device, memoryTracker, pipelines, renderCalls };
}

function CreateCanvas(contextObject) {
    return {
        width: 64,
        height: 64,
        getContext: (kind) => kind === "webgpu" ? contextObject : null,
    };
}

function CreateMesh(isSkinned = false) {
    return new Mesh(
        new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        new Float32Array([0, 0, 1, 0, 0, 1]),
        null,
        null,
        isSkinned
            ? {
                joints: new Uint16Array(12),
                weights: new Float32Array([
                    1, 0, 0, 0,
                    1, 0, 0, 0,
                    1, 0, 0, 0,
                ]),
            }
            : {},
    );
}

function CreateItem(mesh, jointMatrices) {
    return {
        mesh,
        materialsBySlot: { default: new Material() },
        modelMatrix: Matrix4.Identity(),
        ...(jointMatrices === undefined ? {} : { jointMatrices }),
    };
}

test("skinned items use the skinned pipeline and bind joint data", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = new WebGPURenderer(
        CreateCanvas(environment.contextObject),
        environment.memoryTracker,
    );
    await renderer.Initialize();
    try {
        const jointMatrices = new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            2, 3, 4, 1,
        ]);
        renderer.SetRenderItems(
            [CreateItem(CreateMesh(true), jointMatrices)],
            Matrix4.Identity(),
            Matrix4.Identity(),
        );
        renderer.Render();

        const skinnedPipeline = environment.pipelines.find(
            ({ descriptor }) => descriptor.vertex?.buffers?.length === 2,
        );
        assert.ok(skinnedPipeline);
        assert.equal(skinnedPipeline.descriptor.vertex.entryPoint, "SkinnedVertexMain");
        assert.equal(
            skinnedPipeline.descriptor.vertex.module.code,
            "triangle shader\nskinned shader",
        );
        assert.deepEqual(skinnedPipeline.descriptor.vertex.buffers[1], {
            arrayStride: 24,
            attributes: [
                { format: "uint16x4", offset: 0, shaderLocation: 5 },
                { format: "float32x4", offset: 8, shaderLocation: 6 },
            ],
        });
        const jointBinding =
            skinnedPipeline.descriptor.layout.descriptor.bindGroupLayouts[3]
                .descriptor.entries[0];
        const staticPipeline = environment.pipelines.find(
            ({ descriptor }) =>
                descriptor.vertex?.buffers?.length === 1 &&
                descriptor.vertex.module.code === "triangle shader",
        );
        for (let groupIndex = 0; groupIndex < 3; groupIndex += 1) {
            assert.strictEqual(
                skinnedPipeline.descriptor.layout.descriptor.bindGroupLayouts[
                    groupIndex
                ],
                staticPipeline.descriptor.layout.descriptor.bindGroupLayouts[
                    groupIndex
                ],
            );
        }
        assert.equal(jointBinding.visibility, 1);
        assert.equal(jointBinding.buffer.type, "read-only-storage");
        assert.equal(jointBinding.buffer.hasDynamicOffset, true);
        assert.ok(environment.renderCalls.some(
            ([kind, pipeline]) => kind === "pipeline" && pipeline === skinnedPipeline,
        ));
        assert.ok(environment.renderCalls.some(
            ([kind, slot]) => kind === "vertexBuffer" && slot === 1,
        ));
        assert.ok(environment.renderCalls.some(
            ([kind, slot, , offsets]) => kind === "bindGroup" && slot === 3 && offsets[0] === 0,
        ));
        const jointBuffer = environment.buffers.find(
            ({ descriptor }) => descriptor.usage === 130,
        );
        assert.ok(jointBuffer);
        assert.equal(jointBuffer.writes.length, 1);
        assert.deepEqual(
            new Float32Array(
                jointBuffer.writes[0].data.buffer,
                jointBuffer.writes[0].data.byteOffset,
                jointBuffer.writes[0].data.byteLength / Float32Array.BYTES_PER_ELEMENT,
            ),
            jointMatrices,
        );
        const skinnedVertexBuffer = environment.buffers.find(
            ({ descriptor }) => descriptor.usage === 6 && descriptor.size === 72,
        );
        assert.ok(skinnedVertexBuffer);
        const skinData = new DataView(skinnedVertexBuffer.writes[0].data.buffer);
        for (let vertexIndex = 0; vertexIndex < 3; vertexIndex += 1) {
            const vertexOffset = vertexIndex * 24;
            assert.deepEqual(
                Array.from({ length: 4 }, (_, component) =>
                    skinData.getUint16(vertexOffset + component * 2, true)),
                [0, 0, 0, 0],
            );
            assert.deepEqual(
                Array.from({ length: 4 }, (_, component) =>
                    skinData.getFloat32(vertexOffset + 8 + component * 4, true)),
                [1, 0, 0, 0],
            );
        }
        const jointBindCall = environment.renderCalls.find(
            ([kind, slot]) => kind === "bindGroup" && slot === 3,
        );
        assert.equal(
            jointBindCall[2].descriptor.entries[0].resource.size,
            jointMatrices.byteLength,
        );
    } finally {
        renderer.Shutdown();
    }
});

test("joint offsets align, upload once, and grow the storage buffer", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = new WebGPURenderer(
        CreateCanvas(environment.contextObject),
        environment.memoryTracker,
    );
    await renderer.Initialize();
    try {
        const mesh = CreateMesh(true);
        const firstMatrices = new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            1, 2, 3, 1,
        ]);
        const secondMatrices = new Float32Array([
            2, 0, 0, 0,
            0, 2, 0, 0,
            0, 0, 2, 0,
            4, 5, 6, 1,
            3, 0, 0, 0,
            0, 3, 0, 0,
            0, 0, 3, 0,
            7, 8, 9, 1,
        ]);
        renderer.SetRenderItems(
            [CreateItem(mesh, firstMatrices)],
            Matrix4.Identity(),
            Matrix4.Identity(),
        );
        const initialJointBuffer = environment.buffers.find(
            ({ descriptor }) => descriptor.usage === 130,
        );
        assert.equal(initialJointBuffer.descriptor.size, 256);

        environment.renderCalls.length = 0;
        renderer.SetRenderItems(
            [
                CreateItem(mesh, firstMatrices),
                CreateItem(CreateMesh(), undefined),
                CreateItem(mesh, secondMatrices),
            ],
            Matrix4.Identity(),
            Matrix4.Identity(),
        );
        renderer.Render();

        const jointBuffers = environment.buffers.filter(
            ({ descriptor }) => descriptor.usage === 130,
        );
        const grownJointBuffer = jointBuffers.at(-1);
        assert.equal(grownJointBuffer.descriptor.size, 512);
        assert.equal(initialJointBuffer.destroyed, true);
        assert.equal(grownJointBuffer.writes.length, 1);
        const uploadedMatrices = new Float32Array(
            grownJointBuffer.writes[0].data.buffer,
            grownJointBuffer.writes[0].data.byteOffset,
            grownJointBuffer.writes[0].data.byteLength / Float32Array.BYTES_PER_ELEMENT,
        );
        assert.deepEqual(uploadedMatrices.slice(0, 16), firstMatrices);
        assert.deepEqual(uploadedMatrices.slice(64, 96), secondMatrices);

        const jointOffsets = environment.renderCalls
            .filter(([kind, slot]) => kind === "bindGroup" && slot === 3)
            .map(([, , , offsets]) => offsets[0]);
        assert.deepEqual(jointOffsets, [0, 256]);
        assert.ok(jointOffsets.every((offset) => offset % 256 === 0));
        const jointBindGroups = environment.bindGroups.filter(
            ({ descriptor }) =>
                descriptor.layout.descriptor.entries[0].buffer?.type ===
                    "read-only-storage",
        );
        assert.deepEqual(
            jointBindGroups.map(
                ({ descriptor }) => descriptor.entries[0].resource.size,
            ),
            [64, 128],
        );
        assert.ok(
            environment.memoryTracker.ActiveResources.some(
                ({ label, bytes }) =>
                    label === "Joint storage buffer" && bytes === 512,
            ),
        );
        assert.equal(
            environment.renderCalls.filter(([kind]) => kind === "pipeline").length,
            3,
        );
        const skinnedPipeline = environment.pipelines.find(
            ({ descriptor }) => descriptor.vertex?.buffers?.length === 2,
        );
        const staticPipeline = environment.pipelines.find(
            ({ descriptor }) =>
                descriptor.vertex?.buffers?.length === 1 &&
                descriptor.vertex.module.code === "triangle shader",
        );
        assert.deepEqual(
            environment.renderCalls
                .filter(([kind]) => kind === "pipeline")
                .map(([, pipeline]) => pipeline),
            [skinnedPipeline, staticPipeline, skinnedPipeline],
        );
        const skinnedVertexBuffer = environment.buffers.find(
            ({ descriptor }) => descriptor.usage === 6 && descriptor.size === 72,
        );
        assert.ok(skinnedVertexBuffer);
        renderer.ClearRenderItems();
        assert.equal(skinnedVertexBuffer.destroyed, true);
        assert.equal(
            environment.memoryTracker.ActiveResources.some(
                ({ label }) => label === "Mesh skin vertex buffer",
            ),
            false,
        );
    } finally {
        renderer.Shutdown();
    }
});

test("static-only render calls keep the static pipeline call order", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = new WebGPURenderer(
        CreateCanvas(environment.contextObject),
        environment.memoryTracker,
    );
    await renderer.Initialize();
    try {
        renderer.SetRenderItems(
            [CreateItem(CreateMesh()), CreateItem(CreateMesh())],
            Matrix4.Identity(),
            Matrix4.Identity(),
        );
        renderer.Render();

        assert.deepEqual(
            environment.renderCalls.map(([kind]) => kind),
            [
                "pipeline",
                "bindGroup",
                "bindGroup",
                "bindGroup",
                "vertexBuffer",
                "draw",
                "bindGroup",
                "bindGroup",
                "vertexBuffer",
                "draw",
            ],
        );
        assert.equal(
            environment.renderCalls.filter(
                ([kind, slot]) => kind === "bindGroup" && slot === 3,
            ).length,
            0,
        );
        assert.equal(
            environment.renderCalls.filter(
                ([kind, slot]) => kind === "vertexBuffer" && slot === 1,
            ).length,
            0,
        );
        assert.equal(
            environment.buffers.filter(({ descriptor }) => descriptor.usage === 130).length,
            0,
        );
    } finally {
        renderer.Shutdown();
    }
});

test("SetRenderItems rejects missing, invalid, or static joint matrices", async (context) => {
    const environment = InstallWebGpuEnvironment(context);
    const renderer = new WebGPURenderer(
        CreateCanvas(environment.contextObject),
        environment.memoryTracker,
    );
    await renderer.Initialize();
    try {
        const skinnedMesh = CreateMesh(true);
        const staticMesh = CreateMesh();
        const setItems = (items) => renderer.SetRenderItems(
            items,
            Matrix4.Identity(),
            Matrix4.Identity(),
        );

        assert.throws(
            () => setItems([CreateItem(skinnedMesh)]),
            TypeError,
        );
        assert.throws(
            () => setItems([CreateItem(skinnedMesh, new Float64Array(16))]),
            TypeError,
        );
        assert.throws(
            () => setItems([CreateItem(skinnedMesh, new Float32Array(15))]),
            TypeError,
        );
        assert.throws(
            () => setItems([CreateItem(staticMesh, new Float32Array(16))]),
            TypeError,
        );
        const staticItemWithUndefinedJoints = CreateItem(staticMesh);
        staticItemWithUndefinedJoints.jointMatrices = undefined;
        assert.throws(
            () => setItems([staticItemWithUndefinedJoints]),
            TypeError,
        );
    } finally {
        renderer.Shutdown();
    }
});

test("joint storage checks device limits and caps its last growth step", async (context) => {
    const environment = InstallWebGpuEnvironment(context, {
        maxStorageBufferBindingSize: 128,
        maxBufferSize: 384,
    });
    const renderer = new WebGPURenderer(
        CreateCanvas(environment.contextObject),
        environment.memoryTracker,
    );
    await renderer.Initialize();
    try {
        const mesh = CreateMesh(true);
        const setItems = (items) => renderer.SetRenderItems(
            items,
            Matrix4.Identity(),
            Matrix4.Identity(),
        );

        assert.throws(
            () => setItems([CreateItem(mesh, new Float32Array(48))]),
            RangeError,
        );
        assert.throws(
            () => setItems([
                CreateItem(mesh, new Float32Array(16)),
                CreateItem(mesh, new Float32Array(16)),
                CreateItem(mesh, new Float32Array(16)),
            ]),
            RangeError,
        );
        assert.equal(
            environment.buffers.filter(({ descriptor }) => descriptor.usage === 130).length,
            0,
        );

        setItems([
            CreateItem(mesh, new Float32Array(16)),
            CreateItem(mesh, new Float32Array(16)),
        ]);
        const jointBuffer = environment.buffers.find(
            ({ descriptor }) => descriptor.usage === 130,
        );
        assert.equal(jointBuffer.descriptor.size, 384);
    } finally {
        renderer.Shutdown();
    }
});
