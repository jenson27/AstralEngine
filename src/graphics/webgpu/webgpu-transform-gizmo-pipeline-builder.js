import { LoadShaderCode } from "./webgpu-pipeline-helpers.js";

export async function CreateWebGpuTransformGizmoPipeline({
    device,
    format,
    depthFormat,
    frameUniformSize,
    shaderUrl,
    signal,
}) {
    const shaderModule = device.createShaderModule({
        code: await LoadShaderCode(shaderUrl, "transform gizmo", signal),
    });
    const frameBindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                buffer: {
                    type: "uniform",
                    minBindingSize: frameUniformSize,
                },
            },
        ],
    });
    const pipelineLayout = device.createPipelineLayout({
        bindGroupLayouts: [frameBindGroupLayout],
    });
    const pipeline = await device.createRenderPipelineAsync({
        label: "Transform gizmo pipeline",
        layout: pipelineLayout,
        vertex: {
            module: shaderModule,
            entryPoint: "VertexMain",
            buffers: [
                {
                    arrayStride: 12,
                    attributes: [
                        {
                            format: "float32x3",
                            offset: 0,
                            shaderLocation: 0,
                        },
                    ],
                },
            ],
        },
        fragment: {
            module: shaderModule,
            entryPoint: "FragmentMain",
            targets: [{ format }],
        },
        primitive: {
            topology: "triangle-list",
            cullMode: "none",
        },
        depthStencil: {
            format: depthFormat,
            depthWriteEnabled: false,
            depthCompare: "always",
        },
    });
    return { pipeline, frameBindGroupLayout };
}
