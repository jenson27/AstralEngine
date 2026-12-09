import { CreateWebGpuSceneGridPipeline } from "./webgpu-scene-grid-pipeline-builder.js";

const sceneGridShaderUrl = new URL("../shaders/scene-grid.wgsl", import.meta.url);
// Float offsets in GridUniforms. Keep them in sync with scene-grid.wgsl.
const VIEW_MATRIX_OFFSET = 0;
const PROJECTION_MATRIX_OFFSET = 16;
const CAMERA_POSITION_OFFSET = 32;
const GRID_PARAMS_OFFSET = 36;
const FRAME_FLOAT_COUNT = 40;
const FRAME_UNIFORM_SIZE = FRAME_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT;
const CELLS_PER_MAJOR_LINE = 10;

export class WebGpuSceneGridRenderer {
    constructor({
        device,
        format,
        depthFormat,
        trackGpuResource,
        destroyGpuResource,
    }) {
        this._device = device;
        this._format = format;
        this._depthFormat = depthFormat;
        this._trackGpuResource = trackGpuResource;
        this._destroyGpuResource = destroyGpuResource;
        this._pipeline = null;
        this._frameBuffer = null;
        this._frameMemoryToken = null;
        this._frameBindGroup = null;
        this._isVisible = false;
        this._frameData = new Float32Array(FRAME_FLOAT_COUNT);
        this._frameData[CAMERA_POSITION_OFFSET + 3] = 1;
        this._frameData[GRID_PARAMS_OFFSET] = 1;
        this._frameData[GRID_PARAMS_OFFSET + 1] = CELLS_PER_MAJOR_LINE;
        this._hasFrame = false;
    }

    async Initialize({ signal } = {}) {
        const resources = await CreateWebGpuSceneGridPipeline({
            device: this._device,
            format: this._format,
            depthFormat: this._depthFormat,
            frameUniformSize: FRAME_UNIFORM_SIZE,
            shaderUrl: sceneGridShaderUrl,
            signal,
        });
        if (signal?.aborted) {
            throw signal.reason ?? new Error("Scene grid initialization was aborted.");
        }
        this._pipeline = resources.pipeline;
        this._frameBuffer = this._device.createBuffer({
            size: FRAME_UNIFORM_SIZE,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this._frameMemoryToken = this._trackGpuResource(
            "Scene grid frame uniform buffer",
            "GPUBuffer",
            FRAME_UNIFORM_SIZE,
        );
        this._frameBindGroup = this._device.createBindGroup({
            layout: resources.frameBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this._frameBuffer, size: FRAME_UNIFORM_SIZE },
                },
            ],
        });
    }

    SetVisible(visible) {
        if (typeof visible !== "boolean") {
            throw new TypeError("Scene grid visibility must be a boolean.");
        }
        this._isVisible = visible;
    }

    SetCellSize(cellSize) {
        if (!Number.isFinite(cellSize) || cellSize <= 0) {
            throw new RangeError(
                "Scene grid cell size must be a positive finite number.",
            );
        }
        this._frameData[GRID_PARAMS_OFFSET] = cellSize;
    }

    SetFrame(viewMatrix, projectionMatrix, cameraPosition) {
        viewMatrix.WriteTo(this._frameData, VIEW_MATRIX_OFFSET);
        projectionMatrix.WriteTo(this._frameData, PROJECTION_MATRIX_OFFSET);
        cameraPosition.WriteTo(this._frameData, CAMERA_POSITION_OFFSET);
        this._device.queue.writeBuffer(this._frameBuffer, 0, this._frameData);
        this._hasFrame = true;
    }

    ClearFrame() {
        this._hasFrame = false;
    }

    Draw(renderPass) {
        if (!this._isVisible || !this._hasFrame || !this._pipeline) {
            return;
        }
        renderPass.setPipeline(this._pipeline);
        renderPass.setBindGroup(0, this._frameBindGroup);
        renderPass.draw(6);
    }

    Dispose() {
        this._destroyGpuResource(this._frameBuffer, this._frameMemoryToken);
        this._pipeline = null;
        this._frameBuffer = null;
        this._frameMemoryToken = null;
        this._frameBindGroup = null;
        this._hasFrame = false;
    }
}
