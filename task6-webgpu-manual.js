import { EditorCamera } from "./src/editor/viewport/editor-camera.js";
import { Matrix4 } from "./src/math/matrix4.js";
import { Vector3 } from "./src/math/vector3.js";
import {
    WebGpuTransformGizmoRenderer,
} from "./src/graphics/webgpu/webgpu-transform-gizmo-renderer.js";

const canvas = document.querySelector("#viewport");
const status = document.querySelector("#status");
const context = canvas.getContext("webgpu");
const adapter = await navigator.gpu?.requestAdapter();
if (!context || !adapter) {
    throw new Error("This browser does not provide WebGPU.");
}

const device = await adapter.requestDevice();
const format = navigator.gpu.getPreferredCanvasFormat();
context.configure({ device, format, alphaMode: "opaque" });
const depthTexture = device.createTexture({
    size: [canvas.width, canvas.height],
    format: "depth24plus",
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
});
device.addEventListener("uncapturederror", (event) => {
    status.textContent = `WebGPU error: ${event.error.message}`;
});

const renderer = new WebGpuTransformGizmoRenderer({
    device,
    format,
    depthFormat: "depth24plus",
    trackGpuResource: (label) => ({ label }),
    destroyGpuResource: (buffer) => buffer?.destroy(),
});
await renderer.Initialize();

const distance = Math.hypot(4, 3, 5);
const camera = new EditorCamera({
    position: new Vector3(4, 3, 5),
    yaw: Math.atan2(4, 5),
    pitch: -Math.asin(3 / distance),
    focusDistance: distance,
});
const cameraView = camera.GetView();
const matrices = cameraView.camera.UpdateMatricesFromWorldMatrix(
    cameraView.worldMatrix,
    canvas.width / canvas.height,
);

function DrawShape(shape) {
    renderer.SetSource(() => ({
        shape,
        origin: new Vector3(),
        axisLength: 1.4,
        visibleAxes: [true, true, true],
        highlightedAxis: null,
    }));
    renderer.SetFrame(
        matrices.viewMatrix,
        matrices.projectionMatrix,
        camera.Position,
    );

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
        colorAttachments: [{
            view: context.getCurrentTexture().createView(),
            clearValue: [0.07, 0.08, 0.11, 1],
            loadOp: "clear",
            storeOp: "store",
        }],
        depthStencilAttachment: {
            view: depthTexture.createView(),
            depthClearValue: 1,
            depthLoadOp: "clear",
            depthStoreOp: "store",
        },
    });
    renderer.Draw(pass);
    pass.end();
    device.queue.submit([encoder.finish()]);
    status.textContent = `WebGPU draw complete: ${shape}`;
}

document.querySelector("#ring").addEventListener("click", () => DrawShape("ring"));
document.querySelector("#arrow").addEventListener("click", () => DrawShape("arrow"));
DrawShape("ring");

window.addEventListener("pagehide", () => {
    renderer.Dispose();
    depthTexture.destroy();
    device.destroy();
});
