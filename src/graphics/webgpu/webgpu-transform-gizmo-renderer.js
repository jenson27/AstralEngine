import { AstralLogger } from "../../diagnostics/logger.js";
import { CreateArrowPositions } from "../primitives/arrow.js";
import { CreateRingPositions } from "../primitives/ring.js";
import {
    CreateCenterCubePositions,
    CreateScaleHandlePositions,
} from "../primitives/scale-handle.js";
import { Matrix3 } from "../../math/matrix3.js";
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
const CAMERA_CLIP_OFFSET = 52;
const ORIENTATION_OFFSET = 56;
const FRAME_FLOAT_COUNT = 68;
const FRAME_UNIFORM_SIZE =
    FRAME_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT;
const AXIS_COLORS = Object.freeze([
    Object.freeze([0.9, 0.25, 0.25, 1]),
    Object.freeze([0.35, 0.85, 0.35, 1]),
    Object.freeze([0.3, 0.5, 0.95, 1]),
    Object.freeze([0.85, 0.85, 0.85, 1]),
]);
const HIGHLIGHT_COLOR = Object.freeze([1, 0.85, 0.2, 1]);
const CENTER_INSTANCE = 3;
// One row per gizmo shape. clipBackHalf discards the half that faces away from the camera.
const GIZMO_SHAPES = Object.freeze({
    arrow: Object.freeze({
        createAxisPositions: CreateArrowPositions,
        createCenterPositions: null,
        clipBackHalf: false,
    }),
    ring: Object.freeze({
        createAxisPositions: CreateRingPositions,
        createCenterPositions: null,
        clipBackHalf: true,
    }),
    scale: Object.freeze({
        createAxisPositions: CreateScaleHandlePositions,
        createCenterPositions: CreateCenterCubePositions,
        clipBackHalf: false,
    }),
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
        this._drawAxisPart = null;
        this._drawCenterPart = null;
        this._drawCenter = false;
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

        for (const [name, shape] of Object.entries(GIZMO_SHAPES)) {
            const shapeParts = { axisPart: null, centerPart: null };
            this._shapeBuffers.set(name, shapeParts);
            shapeParts.axisPart = this._CreatePart(
                `Transform gizmo ${name} vertex buffer`,
                shape.createAxisPositions(),
            );
            if (shape.createCenterPositions) {
                shapeParts.centerPart = this._CreatePart(
                    `Transform gizmo ${name} center vertex buffer`,
                    shape.createCenterPositions(),
                );
            }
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

    _CreatePart(label, positions) {
        const buffer = this._device.createBuffer({
            size: positions.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
        const memoryToken = this._trackGpuResource(
            label,
            "GPUBuffer",
            positions.byteLength,
        );
        this._device.queue.writeBuffer(buffer, 0, positions);

        return {
            buffer,
            memoryToken,
            vertexCount: positions.length / 3,
        };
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
        const shapeParts = this._shapeBuffers.get(state.shape);
        if (!shapeParts) {
            this._logger.Error(
                "Transform gizmo draw state has an unknown shape.",
            );
            this._source = null;
            return;
        }
        if (!(state.orientation instanceof Matrix3)) {
            this._logger.Error(
                "Transform gizmo draw state has no orientation.",
            );
            this._source = null;
            return;
        }
        this._drawAxisPart = shapeParts.axisPart;
        this._drawCenterPart = shapeParts.centerPart;
        this._drawCenter =
            shapeParts.centerPart !== null && state.visibleAxes[3] === true;

        const orientationElements = this._WriteFrameData(
            viewMatrix,
            projectionMatrix,
            cameraPosition,
            state,
        );
        this._UpdateDrawOrder(state, cameraPosition, orientationElements);
        this._hasFrame = this._drawCount > 0 || this._drawCenter;
    }

    _WriteFrameData(viewMatrix, projectionMatrix, cameraPosition, state) {
        viewMatrix.WriteTo(this._frameData, VIEW_OFFSET);
        projectionMatrix.WriteTo(this._frameData, PROJECTION_OFFSET);
        state.origin.WriteTo(this._frameData, ORIGIN_LENGTH_OFFSET);
        this._frameData[ORIGIN_LENGTH_OFFSET + 3] = state.axisLength;
        cameraPosition.WriteTo(this._frameData, CAMERA_CLIP_OFFSET);
        this._frameData[CAMERA_CLIP_OFFSET + 3] =
            GIZMO_SHAPES[state.shape].clipBackHalf ? 1 : 0;

        const orientationElements = state.orientation.elements;
        for (let column = 0; column < 3; column += 1) {
            const columnOffset = ORIENTATION_OFFSET + column * 4;
            const elementOffset = column * 3;
            for (let row = 0; row < 3; row += 1) {
                this._frameData[columnOffset + row] =
                    orientationElements[elementOffset + row];
            }
            this._frameData[columnOffset + 3] = 0;
        }

        for (let axis = 0; axis < 4; axis += 1) {
            const color = state.highlightedAxis === axis
                ? HIGHLIGHT_COLOR
                : AXIS_COLORS[axis];
            for (let channel = 0; channel < 4; channel += 1) {
                this._frameData[AXIS_COLORS_OFFSET + axis * 4 + channel] =
                    color[channel];
            }
        }
        this._device.queue.writeBuffer(this._frameBuffer, 0, this._frameData);
        return orientationElements;
    }

    _UpdateDrawOrder(state, cameraPosition, orientationElements) {
        this._drawCount = 0;
        for (let axis = 0; axis < 3; axis += 1) {
            if (state.visibleAxes[axis]) {
                this._drawOrder[this._drawCount] = axis;
                this._drawCount += 1;
            }
        }
        for (let axis = 0; axis < 3; axis += 1) {
            let sortKey = 0;
            const elementOffset = axis * 3;
            for (let row = 0; row < 3; row += 1) {
                sortKey += (
                    state.origin.GetAxis(row) - cameraPosition.GetAxis(row)
                ) * orientationElements[elementOffset + row];
            }
            this._sortKeys[axis] = sortKey;
        }
        // Midpoint distances differ by the origin-camera projection onto each oriented axis.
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
        renderPass.setVertexBuffer(0, this._drawAxisPart.buffer);
        for (let index = 0; index < this._drawCount; index += 1) {
            renderPass.draw(
                this._drawAxisPart.vertexCount,
                1,
                0,
                this._drawOrder[index],
            );
        }
        if (this._drawCenter) {
            renderPass.setVertexBuffer(0, this._drawCenterPart.buffer);
            renderPass.draw(
                this._drawCenterPart.vertexCount,
                1,
                0,
                CENTER_INSTANCE,
            );
        }
    }

    Dispose() {
        this._destroyGpuResource(
            this._frameBuffer,
            this._frameMemoryToken,
        );
        for (const { axisPart, centerPart } of this._shapeBuffers.values()) {
            for (const part of [axisPart, centerPart]) {
                if (!part) {
                    continue;
                }
                this._destroyGpuResource(part.buffer, part.memoryToken);
            }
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
        this._drawAxisPart = null;
        this._drawCenterPart = null;
        this._drawCenter = false;
    }
}
