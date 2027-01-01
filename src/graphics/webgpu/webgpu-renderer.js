// WebGPURenderer is a class that encapsulates the functionality of rendering graphics using the WebGPU API.
// It initializes GPU resources, including a vertex buffer, and draws a mesh to the canvas.

import { AstralLogger } from "../../diagnostics/logger.js";
import { Material } from "../material.js";
import { GpuTimingTracker } from "./gpu-timing-tracker.js";
import { WebGpuResourceCache } from "./webgpu-resource-cache.js";
import { WebGpuSpriteRenderer } from "./webgpu-sprite-renderer.js";
import { WebGpuSceneGridRenderer } from "./webgpu-scene-grid-renderer.js";
import { WebGpuTransformGizmoRenderer } from "./webgpu-transform-gizmo-renderer.js";
import { CreateWebGpuPipeline } from "./webgpu-pipeline-builder.js";
import { LoadShaderCode } from "./webgpu-pipeline-helpers.js";
import { Matrix4 } from "../../math/matrix4.js";
import { Vector3 } from "../../math/vector3.js";

const shaderUrl = new URL("../shaders/triangle.wgsl", import.meta.url);
const skinnedShaderUrl = new URL("../shaders/skinned-vertex.wgsl", import.meta.url);
const mipmapShaderUrl = new URL("../shaders/mipmap.wgsl", import.meta.url);
const EMPTY_RESOURCE_SET = new Set();

function ThrowIfAborted(signal) {
    if (signal?.aborted) {
        throw signal.reason ?? new Error("WebGPU initialization was aborted.");
    }
}

export class WebGPURenderer {
    constructor(
        canvas,
        memoryTracker = null,
        profiler = null,
        { enableEditorOverlays = false } = {},
    ) {
        if (typeof enableEditorOverlays !== "boolean") {
            throw new TypeError(
                "WebGPURenderer enableEditorOverlays must be a boolean.",
            );
        }

        if (
            memoryTracker !== null &&
            (typeof memoryTracker.TrackResource !== "function" ||
                typeof memoryTracker.ReleaseResource !== "function")
        ) {
            throw new TypeError(
                "WebGPURenderer memory tracker must track and release resources.",
            );
        }

        if (
            profiler !== null &&
            (typeof profiler.RecordGpuFrameTime !== "function" ||
                typeof profiler.IsEnabled !== "boolean")
        ) {
            throw new TypeError(
                "WebGPURenderer profiler must record GPU frame timings.",
            );
        }

        this._canvas = canvas;
        this._memoryTracker = memoryTracker;
        this._gpuResourceCallbacks = Object.freeze({
            trackGpuResource: (label, resourceType, bytes) =>
                this._TrackGpuResource(label, resourceType, bytes),
            destroyGpuResource: (resource, memoryToken) =>
                this._DestroyTrackedResource(resource, memoryToken),
        });
        this._profiler = profiler;
        this._gpuTimingTracker = new GpuTimingTracker(
            profiler,
            memoryTracker,
        );
        this._context = null;
        this._device = null;
        this._format = null;
        this._pipeline = null;
        this._skinnedPipeline = null;
        this._gpuResourceCache = null;
        this._spriteRenderer = null;
        this._sceneGridRenderer = null;
        this._transformGizmoRenderer = null;
        this._areEditorOverlaysEnabled = enableEditorOverlays;
        this._drawItems = [];
        this._frameBindGroupLayout = null;
        this._transformBindGroupLayout = null;
        this._materialBindGroupLayout = null;
        this._skinnedBindGroupLayout = null;
        this._textureSampler = null;
        this._linearTextureSampler = null;
        this._frameBuffer = null;
        this._frameBufferMemoryToken = null;
        this._frameBindGroup = null;
        this._frameData = new Float32Array(44);
        this._frameUniformBlockSize = 44 * Float32Array.BYTES_PER_ELEMENT;
        this._transformBuffer = null;
        this._transformBufferMemoryToken = null;
        this._transformBindGroup = null;
        this._jointBuffer = null;
        this._jointBufferMemoryToken = null;
        this._jointBindGroup = null;
        this._jointBufferCapacity = 0;
        this._jointBindingSize = 0;
        this._jointFrameStride = 0;
        this._jointFrameUsedSize = 0;
        this._jointData = new Float32Array(0);
        this._jointDynamicOffsets = new Uint32Array(1);
        this._matrixBlockSize = 32 * Float32Array.BYTES_PER_ELEMENT;
        this._uniformStride = 0;
        this._drawCapacity = 0;
        this._matrixData = new Float32Array(0);
        this._depthTexture = null;
        this._depthTextureMemoryToken = null;
        this._depthView = null;
        this._depthWidth = 0;
        this._depthHeight = 0;
        this._depthFormat = "depth24plus";
        this._deviceLostInfo = null;
    }

    get GpuTimingSupported() {
        return this._gpuTimingTracker.IsSupported;
    }

    // Initialize the WebGPU renderer by requesting a GPU adapter and device, and configuring the canvas context.
    async Initialize({ signal } = {}) {
        ThrowIfAborted(signal);
        await this._InitializeDevice(signal);
        ThrowIfAborted(signal);
        this._ConfigureCanvasContext();
        const pipelineResources = await this._CreateMainPipeline(signal);
        this._CreateTextureSamplers();
        this._CreateResourceCache(pipelineResources);
        // Sequential, so Shutdown() never runs while a sub-renderer is still creating buffers.
        await this._InitializeSpriteRenderer(signal);
        await this._InitializeEditorOverlayRenderers(signal);
        this._InitializeFrameResources();
        this._InitializeTransformResources();
    }

    async _CreateMainPipeline(signal) {
        const [shaderCode, skinnedShaderCode, mipmapShaderCode] = await Promise.all([
            LoadShaderCode(shaderUrl, "triangle", signal),
            LoadShaderCode(skinnedShaderUrl, "skinned vertex", signal),
            LoadShaderCode(mipmapShaderUrl, "mipmap", signal),
        ]);
        ThrowIfAborted(signal);

        const pipelineResources = await CreateWebGpuPipeline({
            device: this._device,
            format: this._format,
            depthFormat: this._depthFormat,
            frameUniformSize: this._frameUniformBlockSize,
            transformUniformSize: this._matrixBlockSize,
            shaderCode,
            skinnedShaderCode: `${shaderCode}\n${skinnedShaderCode}`,
            mipmapShaderCode,
        });
        ThrowIfAborted(signal);
        this._pipeline = pipelineResources.pipeline;
        this._skinnedPipeline = pipelineResources.skinnedPipeline;
        this._frameBindGroupLayout =
            pipelineResources.frameBindGroupLayout;
        this._transformBindGroupLayout =
            pipelineResources.transformBindGroupLayout;
        this._materialBindGroupLayout =
            pipelineResources.materialBindGroupLayout;
        this._skinnedBindGroupLayout =
            pipelineResources.skinnedBindGroupLayout;
        return pipelineResources;
    }

    _CreateTextureSamplers() {
        this._textureSampler = this._device.createSampler({
            addressModeU: "repeat",
            addressModeV: "repeat",
            magFilter: "linear",
            minFilter: "linear",
            mipmapFilter: "linear",
        });
        this._linearTextureSampler = this._device.createSampler({
            addressModeU: "repeat",
            addressModeV: "repeat",
            magFilter: "linear",
            minFilter: "linear",
            mipmapFilter: "nearest",
            lodMaxClamp: 0,
        });
    }

    _CreateResourceCache(pipelineResources) {
        this._gpuResourceCache = new WebGpuResourceCache({
            device: this._device,
            materialBindGroupLayout: this._materialBindGroupLayout,
            textureSampler: this._textureSampler,
            linearTextureSampler: this._linearTextureSampler,
            mipmapPipeline: pipelineResources.mipmapPipeline,
            linearMipmapPipeline: pipelineResources.linearMipmapPipeline,
            ...this._gpuResourceCallbacks,
        });
    }

    async _InitializeSpriteRenderer(signal) {
        this._spriteRenderer = new WebGpuSpriteRenderer({
            device: this._device,
            format: this._format,
            depthFormat: this._depthFormat,
            resourceCache: this._gpuResourceCache,
            memoryTracker: this._memoryTracker,
            ...this._gpuResourceCallbacks,
        });
        await this._spriteRenderer.Initialize({ signal });
        ThrowIfAborted(signal);
    }

    async _InitializeEditorOverlayRenderers(signal) {
        if (!this._areEditorOverlaysEnabled) {
            return;
        }

        this._sceneGridRenderer = new WebGpuSceneGridRenderer({
            device: this._device,
            format: this._format,
            depthFormat: this._depthFormat,
            ...this._gpuResourceCallbacks,
        });
        await this._sceneGridRenderer.Initialize({ signal });
        ThrowIfAborted(signal);

        this._transformGizmoRenderer = new WebGpuTransformGizmoRenderer({
            device: this._device,
            format: this._format,
            depthFormat: this._depthFormat,
            ...this._gpuResourceCallbacks,
        });
        await this._transformGizmoRenderer.Initialize({ signal });
        ThrowIfAborted(signal);
    }

    async _InitializeDevice(signal) {
        ThrowIfAborted(signal);
        if (!navigator.gpu) {
            throw new Error("WebGPU is not available in this browser.");
        }

        const adapter = await navigator.gpu.requestAdapter();
        ThrowIfAborted(signal);

        if (!adapter) {
            throw new Error("The browser could not access a GPU adapter.");
        }

        const requiredFeatures = adapter.features.has("timestamp-query")
            ? ["timestamp-query"]
            : [];
        this._device = await adapter.requestDevice(
            requiredFeatures.length > 0 ? { requiredFeatures } : undefined,
        );
        ThrowIfAborted(signal);
        this._deviceLostInfo = null;
        this._gpuTimingTracker.Initialize(this._device);

        const device = this._device;

        device.lost.then((lostInfo) => {
            if (lostInfo.reason === "destroyed") {
                return;
            }

            this._deviceLostInfo = lostInfo;
            this._gpuTimingTracker.Destroy();
            AstralLogger.Error("WebGPU device lost.", {
                reason: lostInfo.reason,
                message: lostInfo.message,
            });
        });

        device.addEventListener("uncapturederror", (event) => {
            AstralLogger.Error("Uncaptured WebGPU error.", {
                name: event.error.constructor.name,
                message: event.error.message,
            });
        });
    }

    _ConfigureCanvasContext() {
        this._context = this._canvas.getContext("webgpu");

        if (!this._context) {
            throw new Error("Could not create a WebGPU canvas context.");
        }

        this._format = navigator.gpu.getPreferredCanvasFormat();

        this._context.configure({
            device: this._device,
            format: this._format,
            alphaMode: "opaque",
        });

        this.EnsureDepthTexture();
    }

    _InitializeTransformResources() {
        const alignment =
            this._device.limits.minUniformBufferOffsetAlignment;
        this._uniformStride =
            Math.ceil(this._matrixBlockSize / alignment) * alignment;
        this._EnsureTransformCapacity(1);
    }

    _InitializeFrameResources() {
        this._frameBuffer = this._device.createBuffer({
            size: this._frameUniformBlockSize,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this._frameBufferMemoryToken = this._TrackGpuResource(
            "Frame uniform buffer",
            "GPUBuffer",
            this._frameUniformBlockSize,
        );
        this._frameBindGroup = this._device.createBindGroup({
            layout: this._frameBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer: this._frameBuffer,
                        offset: 0,
                        size: this._frameUniformBlockSize,
                    },
                },
            ],
        });
    }

    SetRenderItems(
        renderItems,
        viewMatrix,
        projectionMatrix,
        lighting = {},
        spriteRenderItems = [],
    ) {
        if (!Array.isArray(renderItems)) {
            throw new TypeError("Render items must be an array.");
        }

        if (
            !this._device ||
            !this._transformBuffer ||
            !this._gpuResourceCache
        ) {
            throw new Error("Renderer is not initialized.");
        }

        this._RequireMatrix(viewMatrix, "View matrix");
        this._RequireMatrix(projectionMatrix, "Projection matrix");
        const frameLighting = this._ReadFrameLighting(lighting);
        const hasJointFrame = this._PrepareJointFrame(renderItems);
        this._EnsureTransformCapacity(renderItems.length);
        this._drawItems.length = 0;
        const activeResources = {
            meshes: new Set(),
            materials: new Set(),
        };

        const floatsPerDraw =
            this._uniformStride / Float32Array.BYTES_PER_ELEMENT;

        this._WriteFrameData(viewMatrix, projectionMatrix, frameLighting);

        this._BuildDrawItems(
            renderItems,
            floatsPerDraw,
            activeResources,
        );
        this._WriteFrameBuffers(renderItems.length, floatsPerDraw);
        this._WriteJointBuffer(hasJointFrame);
        this._SetSpriteRenderItems(
            spriteRenderItems,
            viewMatrix,
            projectionMatrix,
        );
        this._sceneGridRenderer?.SetFrame(
            viewMatrix,
            projectionMatrix,
            frameLighting.cameraPosition,
        );
        this._transformGizmoRenderer?.SetFrame(
            viewMatrix,
            projectionMatrix,
            frameLighting.cameraPosition,
        );
        this._PruneRenderResources(
            activeResources.meshes,
            activeResources.materials,
        );
    }

    _WriteFrameData(viewMatrix, projectionMatrix, frameLighting) {
        viewMatrix.WriteTo(this._frameData, 0);
        projectionMatrix.WriteTo(this._frameData, 16);
        frameLighting.lightDirection.WriteTo(this._frameData, 32);
        this._frameData[35] = 0;
        this._frameData.set(frameLighting.lightColor, 36);
        this._frameData[39] = frameLighting.lightIntensity;
        frameLighting.cameraPosition.WriteTo(this._frameData, 40);
        this._frameData[43] = 1;
    }

    SetSceneGridVisible(visible) {
        this._RequireEditorOverlay(this._sceneGridRenderer).SetVisible(visible);
    }

    SetSceneGridCellSize(cellSize) {
        this._RequireEditorOverlay(this._sceneGridRenderer).SetCellSize(cellSize);
    }

    SetTransformGizmoSource(source) {
        this._RequireEditorOverlay(this._transformGizmoRenderer).SetSource(source);
    }

    _RequireEditorOverlay(overlayRenderer) {
        if (!this._areEditorOverlaysEnabled) {
            throw new Error(
                "Editor overlays are not enabled for this renderer.",
            );
        }
        if (overlayRenderer === null) {
            throw new Error("Renderer is not initialized.");
        }
        return overlayRenderer;
    }

    _ReadFrameLighting(lighting) {
        const lightDirection = this._ReadVector3(
            lighting.direction ?? new Vector3(0.4, 0.8, 0.45),
            "Light direction",
        );
        if (Math.hypot(lightDirection.x, lightDirection.y, lightDirection.z) === 0) {
            throw new RangeError("Light direction cannot be zero.");
        }
        const lightColor = this._ReadColor3(
            lighting.color ?? [1, 1, 1],
            "Light color",
        );
        const cameraPosition = this._ReadVector3(
            lighting.cameraPosition ?? new Vector3(0, 0, 0),
            "Camera position",
        );
        const lightIntensity = lighting.intensity ?? 3;
        if (!Number.isFinite(lightIntensity) || lightIntensity < 0) {
            throw new RangeError("Light intensity must be non-negative.");
        }

        return {
            lightDirection,
            lightColor,
            cameraPosition,
            lightIntensity,
        };
    }

    _PrepareJointFrame(renderItems) {
        let skinnedCount = 0;
        let bindingSize = 0;

        for (const renderItem of renderItems) {
            if (!renderItem || typeof renderItem !== "object") {
                continue;
            }

            if (renderItem.mesh?.IsSkinned) {
                if (
                    !(renderItem.jointMatrices instanceof Float32Array) ||
                    renderItem.jointMatrices.length === 0 ||
                    renderItem.jointMatrices.length % 16 !== 0
                ) {
                    throw new TypeError(
                        "Skinned render items require joint matrices with sixteen floats per joint.",
                    );
                }
                skinnedCount += 1;
                bindingSize = Math.max(
                    bindingSize,
                    renderItem.jointMatrices.byteLength,
                );
            } else if (Object.hasOwn(renderItem, "jointMatrices")) {
                throw new TypeError(
                    "Static render items must not contain joint matrices.",
                );
            }
        }

        if (skinnedCount === 0) {
            this._jointFrameStride = 0;
            this._jointFrameUsedSize = 0;
            return false;
        }

        const alignment =
            this._device.limits.minStorageBufferOffsetAlignment;
        const stride = Math.ceil(bindingSize / alignment) * alignment;
        const usedSize = (skinnedCount - 1) * stride + bindingSize;
        if (
            bindingSize > this._device.limits.maxStorageBufferBindingSize
        ) {
            throw new RangeError(
                "Joint matrix block exceeds the device storage binding limit.",
            );
        }
        if (
            alignment > this._device.limits.maxBufferSize ||
            usedSize > this._device.limits.maxBufferSize
        ) {
            throw new RangeError(
                "Joint matrix data exceeds the device buffer size limit.",
            );
        }
        this._EnsureJointCapacity(usedSize, alignment);

        if (this._jointBindingSize !== bindingSize) {
            this._jointBindGroup = this._device.createBindGroup({
                layout: this._skinnedBindGroupLayout,
                entries: [
                    {
                        binding: 0,
                        resource: {
                            buffer: this._jointBuffer,
                            offset: 0,
                            size: bindingSize,
                        },
                    },
                ],
            });
            this._jointBindingSize = bindingSize;
        }

        this._jointFrameStride = stride;
        this._jointFrameUsedSize = usedSize;
        return true;
    }

    _EnsureJointCapacity(requiredSize, alignment) {
        if (requiredSize <= this._jointBufferCapacity) {
            return;
        }

        let capacity = Math.max(alignment, this._jointBufferCapacity);
        while (capacity < requiredSize) {
            capacity = Math.min(
                capacity * 2,
                this._device.limits.maxBufferSize,
            );
        }

        this._DestroyTrackedResource(
            this._jointBuffer,
            this._jointBufferMemoryToken,
        );
        this._jointBuffer = this._device.createBuffer({
            size: capacity,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        this._jointBufferMemoryToken = this._TrackGpuResource(
            "Joint storage buffer",
            "GPUBuffer",
            capacity,
        );
        this._jointBufferCapacity = capacity;
        this._jointData = new Float32Array(
            capacity / Float32Array.BYTES_PER_ELEMENT,
        );
        this._jointBindGroup = null;
        this._jointBindingSize = 0;
    }

    _WriteJointBuffer(hasJointFrame) {
        if (!hasJointFrame) {
            return;
        }

        this._device.queue.writeBuffer(
            this._jointBuffer,
            0,
            this._jointData.buffer,
            0,
            this._jointFrameUsedSize,
        );
    }

    _BuildDrawItems(renderItems, floatsPerDraw, activeResources) {
        let skinnedIndex = 0;
        for (let index = 0; index < renderItems.length; index += 1) {
            const renderItem = renderItems[index];

            if (!renderItem || typeof renderItem !== "object") {
                throw new TypeError("Each render item must be an object.");
            }

            this._RequireMatrix(renderItem.modelMatrix, "Model matrix");

            const mesh = renderItem.mesh;
            activeResources.meshes.add(mesh);
            const meshResource =
                this._gpuResourceCache.GetMeshResource(mesh);
            const transformOffset = index * this._uniformStride;
            const jointOffset = mesh.IsSkinned
                ? skinnedIndex * this._jointFrameStride
                : 0;
            if (mesh.IsSkinned) {
                this._jointData.set(
                    renderItem.jointMatrices,
                    jointOffset / Float32Array.BYTES_PER_ELEMENT,
                );
                skinnedIndex += 1;
            }

            for (const submesh of meshResource.submeshes) {
                const material =
                    renderItem.materialsBySlot?.[submesh.materialSlot];

                if (!material) {
                    throw new TypeError(
                        `Render item has no material for slot "${submesh.materialSlot}".`,
                    );
                }

                if (!(material instanceof Material)) {
                    throw new TypeError(
                        `Material for slot "${submesh.materialSlot}" must be a Material.`,
                    );
                }

                activeResources.materials.add(material);
                this._drawItems.push({
                    isSkinned: mesh.IsSkinned,
                    vertexBuffer: meshResource.vertexBuffer,
                    skinnedVertexBuffer: meshResource.skinnedVertexBuffer,
                    indexBuffer: meshResource.indexBuffer,
                    indexFormat: meshResource.indexFormat,
                    firstVertex: submesh.firstVertex,
                    vertexCount: submesh.vertexCount,
                    firstIndex: submesh.firstIndex,
                    indexCount: submesh.indexCount,
                    transformOffset,
                    jointOffset,
                    materialBindGroup:
                        this._gpuResourceCache.GetMaterialBindGroup(material),
                });
            }

            const matrixOffset = index * floatsPerDraw;
            renderItem.modelMatrix.WriteTo(this._matrixData, matrixOffset);
            Matrix4.NormalFromWorld(renderItem.modelMatrix).WriteTo(
                this._matrixData,
                matrixOffset + 16,
            );
        }
    }

    _WriteFrameBuffers(renderItemCount, floatsPerDraw) {
        this._device.queue.writeBuffer(
            this._frameBuffer,
            0,
            this._frameData,
        );

        if (renderItemCount > 0) {
            const usedFloatCount = floatsPerDraw * renderItemCount;
            this._device.queue.writeBuffer(
                this._transformBuffer,
                0,
                this._matrixData.subarray(0, usedFloatCount),
            );
        }
    }

    _SetSpriteRenderItems(spriteRenderItems, viewMatrix, projectionMatrix) {
        if (this._spriteRenderer) {
            this._spriteRenderer.SetRenderItems(
                spriteRenderItems,
                viewMatrix,
                projectionMatrix,
            );
        } else if (spriteRenderItems.length > 0) {
            throw new Error("Sprite renderer is not initialized.");
        }
    }

    ClearRenderItems() {
        this._drawItems.length = 0;
        this._spriteRenderer?.ClearRenderItems();
        this._sceneGridRenderer?.ClearFrame();
        this._transformGizmoRenderer?.ClearFrame();
        this._PruneRenderResources(
            EMPTY_RESOURCE_SET,
            EMPTY_RESOURCE_SET,
        );
    }

    _PruneRenderResources(activeMeshes, activeMaterials) {
        if (!this._gpuResourceCache) {
            return;
        }

        const activeSpriteImages =
            this._spriteRenderer?.ActiveImages ?? EMPTY_RESOURCE_SET;
        this._spriteRenderer?.Prune(activeSpriteImages);
        this._gpuResourceCache.Prune(
            activeMeshes,
            activeMaterials,
            activeSpriteImages,
        );
    }

    _RequireMatrix(matrix, name) {
        if (!(matrix instanceof Matrix4)) {
            throw new TypeError(`${name} must be a Matrix4.`);
        }
    }

    _ReadVector3(value, name) {
        if (
            !(value instanceof Vector3) ||
            !Number.isFinite(value.x) ||
            !Number.isFinite(value.y) ||
            !Number.isFinite(value.z)
        ) {
            throw new TypeError(`${name} must contain three finite values.`);
        }
        return value;
    }

    _ReadColor3(value, name) {
        if (
            !Array.isArray(value) && !(value instanceof Float32Array) ||
            value.length !== 3 || !value.every(Number.isFinite)
        ) {
            throw new TypeError(`${name} must contain three finite values.`);
        }
        return value;
    }

    _TrackGpuResource(label, resourceType, bytes) {
        if (!this._memoryTracker) {
            return null;
        }

        return this._memoryTracker.TrackResource({
            label,
            resourceType,
            category: "gpu-resource",
            bytes,
            owner:
                this._memoryTracker.CurrentOwner ?? "WebGPURenderer",
            estimated: true,
        });
    }

    _DestroyTrackedResource(resource, memoryToken) {
        resource?.destroy();
        this._memoryTracker?.ReleaseResource(memoryToken);
    }

    _EnsureTransformCapacity(requiredDrawCount) {
        if (requiredDrawCount <= this._drawCapacity) {
            return;
        }

        let drawCapacity = Math.max(1, this._drawCapacity);
        while (drawCapacity < requiredDrawCount) {
            drawCapacity *= 2;
        }

        this._DestroyTrackedResource(
            this._transformBuffer,
            this._transformBufferMemoryToken,
        );
        this._drawCapacity = drawCapacity;
        this._matrixData = new Float32Array(
            (this._uniformStride / Float32Array.BYTES_PER_ELEMENT) *
                drawCapacity,
        );

        this._transformBuffer = this._device.createBuffer({
            size: this._uniformStride * drawCapacity,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this._transformBufferMemoryToken = this._TrackGpuResource(
            "Transform uniform buffer",
            "GPUBuffer",
            this._uniformStride * drawCapacity,
        );

        this._transformBindGroup = this._device.createBindGroup({
            layout: this._transformBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer: this._transformBuffer,
                        offset: 0,
                        size: this._matrixBlockSize,
                    },
                },
            ],
        });
    }

    EnsureDepthTexture() {
        const width = this._canvas.width;
        const height = this._canvas.height;

        if (
            this._depthTexture &&
            this._depthWidth === width &&
            this._depthHeight === height
        ) {
            return;
        }

        this._DestroyTrackedResource(
            this._depthTexture,
            this._depthTextureMemoryToken,
        );

        this._depthTexture = this._device.createTexture({
            size: [width, height, 1],
            format: this._depthFormat,
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
        this._depthTextureMemoryToken = this._TrackGpuResource(
            "Depth attachment",
            "GPUTexture",
            width * height * 4,
        );

        this._depthView = this._depthTexture.createView();
        this._depthWidth = width;
        this._depthHeight = height;
    }

    // Binds each mesh and its matrix data, then submits the frame to the GPU queue.
    Render() {
        if (this._deviceLostInfo) {
            throw new Error(
                `Cannot render because the WebGPU device was lost: ${this._deviceLostInfo.message}`,
            );
        }

        this.EnsureDepthTexture();

        const frameNumber = this._profiler?.CurrentFrameNumber;
        const timingFrame = this._gpuTimingTracker.BeginFrame();
        const commandEncoder = this._device.createCommandEncoder();
        const renderPass = this._BeginFramePass(commandEncoder, timingFrame);

        // Opaque meshes, the editor grid, alpha-blended sprites, then the transform gizmo on top.
        this._DrawMeshes(renderPass);
        this._sceneGridRenderer?.Draw(renderPass);
        this._spriteRenderer?.Draw(renderPass);
        this._transformGizmoRenderer?.Draw(renderPass);
        renderPass.end();

        this._SubmitFrame(commandEncoder, timingFrame, frameNumber);
    }

    _BeginFramePass(commandEncoder, timingFrame) {
        const canvasTexture = this._context.getCurrentTexture();

        return commandEncoder.beginRenderPass({
            colorAttachments: [
                {
                    view: canvasTexture.createView(),
                    clearValue: { r: 0.04, g: 0.06, b: 0.1, a: 1 },
                    loadOp: "clear",
                    storeOp: "store",
                },
            ],
            depthStencilAttachment: {
                view: this._depthView,
                depthClearValue: 1,
                depthLoadOp: "clear",
                depthStoreOp: "store",
            },
            timestampWrites: timingFrame?.TimestampWrites,
        });
    }

    _DrawMeshes(renderPass) {
        let currentPipeline = this._drawItems[0]?.isSkinned
            ? this._skinnedPipeline
            : this._pipeline;
        renderPass.setPipeline(currentPipeline);
        renderPass.setBindGroup(0, this._frameBindGroup);

        for (const drawItem of this._drawItems) {
            const pipeline = drawItem.isSkinned
                ? this._skinnedPipeline
                : this._pipeline;
            if (pipeline !== currentPipeline) {
                renderPass.setPipeline(pipeline);
                currentPipeline = pipeline;
            }

            renderPass.setBindGroup(1, this._transformBindGroup, [
                drawItem.transformOffset,
            ]);
            renderPass.setBindGroup(2, drawItem.materialBindGroup);
            renderPass.setVertexBuffer(0, drawItem.vertexBuffer);
            if (drawItem.isSkinned) {
                this._jointDynamicOffsets[0] = drawItem.jointOffset;
                renderPass.setBindGroup(
                    3,
                    this._jointBindGroup,
                    this._jointDynamicOffsets,
                );
                renderPass.setVertexBuffer(1, drawItem.skinnedVertexBuffer);
            }
            if (drawItem.indexBuffer) {
                renderPass.setIndexBuffer(
                    drawItem.indexBuffer,
                    drawItem.indexFormat,
                );
                renderPass.drawIndexed(
                    drawItem.indexCount,
                    1,
                    drawItem.firstIndex,
                );
            } else {
                renderPass.draw(
                    drawItem.vertexCount,
                    1,
                    drawItem.firstVertex,
                );
            }
        }
    }

    _SubmitFrame(commandEncoder, timingFrame, frameNumber) {
        timingFrame?.Resolve(commandEncoder);

        try {
            this._device.queue.submit([commandEncoder.finish()]);
        } catch (error) {
            timingFrame?.Cancel();

            throw error;
        }

        timingFrame?.Read(frameNumber);
    }

    Shutdown() {
        this._context?.unconfigure();
        this._gpuTimingTracker.Destroy();
        this._spriteRenderer?.Dispose();
        this._spriteRenderer = null;
        this._transformGizmoRenderer?.Dispose();
        this._transformGizmoRenderer = null;
        this._sceneGridRenderer?.Dispose();
        this._sceneGridRenderer = null;
        this._gpuResourceCache?.Dispose();
        this._gpuResourceCache = null;
        this._drawItems.length = 0;
        this._DestroyTrackedResource(
            this._frameBuffer,
            this._frameBufferMemoryToken,
        );
        this._DestroyTrackedResource(
            this._transformBuffer,
            this._transformBufferMemoryToken,
        );
        this._DestroyTrackedResource(
            this._jointBuffer,
            this._jointBufferMemoryToken,
        );
        this._DestroyTrackedResource(
            this._depthTexture,
            this._depthTextureMemoryToken,
        );
        this._device?.destroy();

        this._context = null;
        this._device = null;
        this._format = null;
        this._pipeline = null;
        this._skinnedPipeline = null;
        this._frameBindGroupLayout = null;
        this._transformBindGroupLayout = null;
        this._materialBindGroupLayout = null;
        this._skinnedBindGroupLayout = null;
        this._textureSampler = null;
        this._linearTextureSampler = null;
        this._frameBuffer = null;
        this._frameBufferMemoryToken = null;
        this._frameBindGroup = null;
        this._frameData = new Float32Array(44);
        this._transformBuffer = null;
        this._transformBufferMemoryToken = null;
        this._transformBindGroup = null;
        this._jointBuffer = null;
        this._jointBufferMemoryToken = null;
        this._jointBindGroup = null;
        this._jointBufferCapacity = 0;
        this._jointBindingSize = 0;
        this._jointFrameStride = 0;
        this._jointFrameUsedSize = 0;
        this._jointData = new Float32Array(0);
        this._jointDynamicOffsets = new Uint32Array(1);
        this._uniformStride = 0;
        this._drawCapacity = 0;
        this._matrixData = new Float32Array(0);
        this._depthTexture = null;
        this._depthTextureMemoryToken = null;
        this._depthView = null;
        this._depthWidth = 0;
        this._depthHeight = 0;
        this._deviceLostInfo = null;
    }
}
