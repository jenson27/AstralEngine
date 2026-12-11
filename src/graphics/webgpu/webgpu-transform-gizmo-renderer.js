import { AstralLogger } from "../../diagnostics/logger.js";
import { CreateArrowPositions } from "../primitives/arrow.js";
import { CreateRingPositions } from "../primitives/ring.js";
import {
    CreateWebGpuTransformGizmoPipeline,
} from "./webgpu-transform-gizmo-pipeline-builder.js";

const transformGizmoShaderUrl = new URL(
    "../shaders/transform-gizmo.wgsl",
    import.meta.url,
);
// These offsets must match GizmoUniforms in transform-gizmo.wgsl.
const VIEW_OFFSET = 0;
const PROJECTION_OFFSET = 16;
const ORIGIN_LENGTH_OFFSET = 32;
const AXIS_COLORS_OFFSET = 36;
const CAMERA_CLIP_OFFSET = 48;
const FRAME_FLOAT_COUNT = 52;
const FRAME_UNIFORM_SIZE =
    FRAME_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT;
const AXIS_COLORS = Object.freeze([
    Object.freeze([0.9, 0.25, 0.25, 1]),
    Object.freeze([0.35, 0.85, 0.35, 1]),
    Object.freeze([0.3, 0.5, 0.95, 1]),
]);
const HIGHLIGHT_COLOR = Object.freeze([1, 0.85, 0.2, 1]);
// One row per gizmo shape. clipBackHalf discards the half that faces away from the camera.
const GIZMO_SHAPES = Object.freeze({
    arrow: Object.freeze({ createPositions: CreateArrowPositions, clipBackHalf: false }),
    ring: Object.freeze({ createPositions: CreateRingPositions, clipBackHalf: true }),
});

export class WebGpuTransformGizmoRenderer {
    constructor({
        device,
        format,
        depthFormat,
        trackGpuResource,
        destroyGpuResource,
        logger = AstralLogger,
    }) {
        this._device = device;
        this._format = format;
        this._depthFormat = depthFormat;
        this._trackGpuResource = trackGpuResource;
        this._destroyGpuResource = destroyGpuResource;
        this._logger = logger;

        this._pipeline = null;
        this._frameBindGroupLayout = null;
        this._frameBuffer = null;
        this._frameMemoryToken = null;
        this._shapeBuffers = new Map();
        this._frameBindGroup = null;

        this._frameData = new Float32Array(FRAME_FLOAT_COUNT);
        this._drawOrder = [0, 1, 2];
        this._sortKeys = new Float64Array(3);
        this._drawCount = 0;
        this._source = null;
        this._hasFrame = false;
        this._drawShapeBuffer = null;
    }

    async Initialize({ signal } = {}) {
        const resources = await CreateWebGpuTransformGizmoPipeline({
            device: this._device,
            format: this._format,
            depthFormat: this._depthFormat,
            frameUniformSize: FRAME_UNIFORM_SIZE,
            shaderUrl: transformGizmoShaderUrl,
            signal,
        });
        if (signal?.aborted) {
            throw signal.reason ??
                new Error("Transform gizmo initialization was aborted.");
        }

        this._pipeline = resources.pipeline;
        this._frameBindGroupLayout = resources.frameBindGroupLayout;
        this._frameBuffer = this._device.createBuffer({
            size: FRAME_UNIFORM_SIZE,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this._frameMemoryToken = this._trackGpuResource(
            "Transform gizmo frame uniform buffer",
            "GPUBuffer",
            FRAME_UNIFORM_SIZE,
        );

        for (const [name] of Object.entries(GIZMO_SHAPES)) {
            this._shapeBuffers.set(name, {
                buffer: null,
                memoryToken: null,
                vertexCount: 0,
            });
        }
        for (const [name, shape] of Object.entries(GIZMO_SHAPES)) {
            this._shapeBuffers.set(
                name,
                this._CreateShapeBuffer(name, shape),
            );
        }

        this._frameBindGroup = this._device.createBindGroup({
            layout: this._frameBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer: this._frameBuffer,
                        size: FRAME_UNIFORM_SIZE,
                    },
                },
            ],
        });
    }

    _CreateShapeBuffer(name, shape) {
        const positions = shape.createPositions();
        const shapeBuffer = this._shapeBuffers.get(name);
        shapeBuffer.vertexCount = positions.length / 3;
        shapeBuffer.buffer = this._device.createBuffer({
            size: positions.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
        shapeBuffer.memoryToken = this._trackGpuResource(
            `Transform gizmo ${name} vertex buffer`,
            "GPUBuffer",
            positions.byteLength,
        );
        this._device.queue.writeBuffer(shapeBuffer.buffer, 0, positions);

        return shapeBuffer;
    }

    SetSource(source) {
        if (source !== null && typeof source !== "function") {
            throw new TypeError(
                "Transform gizmo source must be a function or null.",
            );
        }
        this._source = source;
    }

    SetFrame(viewMatrix, projectionMatrix, cameraPosition) {
        this._hasFrame = false;
        if (!this._source || !this._pipeline) {
            return;
        }

        let state;
        try {
            state = this._source();
        } catch (error) {
            this._logger.Error("Transform gizmo source failed.", error);
            this._source = null;
            return;
        }
        if (state === null) {
            return;
        }
        const shapeBuffer = this._shapeBuffers.get(state.shape);
        if (!shapeBuffer) {
            this._logger.Error(
                "Transform gizmo draw state has an unknown shape.",
            );
            this._source = null;
            return;
        }
        this._drawShapeBuffer = shapeBuffer;

        viewMatrix.WriteTo(this._frameData, VIEW_OFFSET);
        projectionMatrix.WriteTo(this._frameData, PROJECTION_OFFSET);
        state.origin.WriteTo(this._frameData, ORIGIN_LENGTH_OFFSET);
        this._frameData[ORIGIN_LENGTH_OFFSET + 3] = state.axisLength;
        cameraPosition.WriteTo(this._frameData, CAMERA_CLIP_OFFSET);
        this._frameData[CAMERA_CLIP_OFFSET + 3] =
            GIZMO_SHAPES[state.shape].clipBackHalf ? 1 : 0;

        for (let axis = 0; axis < 3; axis += 1) {
            const color = state.highlightedAxis === axis
                ? HIGHLIGHT_COLOR
                : AXIS_COLORS[axis];
            for (let channel = 0; channel < 4; channel += 1) {
                this._frameData[AXIS_COLORS_OFFSET + axis * 4 + channel] =
                    color[channel];
            }
        }
        this._device.queue.writeBuffer(this._frameBuffer, 0, this._frameData);

        this._drawCount = 0;
        for (let axis = 0; axis < 3; axis += 1) {
            if (state.visibleAxes[axis]) {
                this._drawOrder[this._drawCount] = axis;
                this._drawCount += 1;
            }
        }
        for (let axis = 0; axis < 3; axis += 1) {
            this._sortKeys[axis] =
                state.origin.GetAxis(axis) - cameraPosition.GetAxis(axis);
        }
        // Midpoint distances differ only by (origin − camera)[axis], so a larger key is farther.
        for (let index = 1; index < this._drawCount; index += 1) {
            const axis = this._drawOrder[index];
            const sortKey = this._sortKeys[axis];
            let previous = index - 1;
            while (previous >= 0) {
                const previousAxis = this._drawOrder[previous];
                const previousKey = this._sortKeys[previousAxis];
                if (previousKey >= sortKey) {
                    break;
                }
                this._drawOrder[previous + 1] = previousAxis;
                previous -= 1;
            }
            this._drawOrder[previous + 1] = axis;
        }
        this._hasFrame = this._drawCount > 0;
    }

    ClearFrame() {
        this._hasFrame = false;
    }

    Draw(renderPass) {
        if (!this._hasFrame) {
            return;
        }
        renderPass.setPipeline(this._pipeline);
        renderPass.setBindGroup(0, this._frameBindGroup);
        renderPass.setVertexBuffer(0, this._drawShapeBuffer.buffer);
        for (let index = 0; index < this._drawCount; index += 1) {
            renderPass.draw(
                this._drawShapeBuffer.vertexCount,
                1,
                0,
                this._drawOrder[index],
            );
        }
    }

    Dispose() {
        this._destroyGpuResource(
            this._frameBuffer,
            this._frameMemoryToken,
        );
        for (const shapeBuffer of this._shapeBuffers.values()) {
            this._destroyGpuResource(
                shapeBuffer.buffer,
                shapeBuffer.memoryToken,
            );
        }
        this._shapeBuffers.clear();

        this._pipeline = null;
        this._frameBindGroupLayout = null;
        this._frameBuffer = null;
        this._frameMemoryToken = null;
        this._frameBindGroup = null;
        this._drawCount = 0;
        this._source = null;
        this._hasFrame = false;
        this._drawShapeBuffer = null;
    }
}
