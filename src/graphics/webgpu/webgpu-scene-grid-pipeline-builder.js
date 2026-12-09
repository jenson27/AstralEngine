import {
    ALPHA_BLEND_STATE,
    LoadShaderCode,
} from "./webgpu-pipeline-helpers.js";

export async function CreateWebGpuSceneGridPipeline({
    device,
    format,
    depthFormat,
    frameUniformSize,
    shaderUrl,
    signal,
}) {
    const shaderModule = device.createShaderModule({
        code: await LoadShaderCode(shaderUrl, "scene grid", signal),
    });
    const frameBindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                buffer: { type: "uniform", minBindingSize: frameUniformSize },
            },
        ],
    });
    const pipelineLayout = device.createPipelineLayout({
        bindGroupLayouts: [frameBindGroupLayout],
    });
    const pipeline = await device.createRenderPipelineAsync({
        label: "Scene grid pipeline",
        layout: pipelineLayout,
        vertex: {
            module: shaderModule,
            entryPoint: "VertexMain",
            buffers: [],
        },
        fragment: {
            module: shaderModule,
            entryPoint: "FragmentMain",
            targets: [
                {
                    format,
                    blend: ALPHA_BLEND_STATE,
                },
            ],
        },
        primitive: {
            topology: "triangle-list",
            cullMode: "none",
        },
        depthStencil: {
            format: depthFormat,
            depthWriteEnabled: false,
            depthCompare: "less-equal",
        },
    });
    return { pipeline, frameBindGroupLayout };
}
