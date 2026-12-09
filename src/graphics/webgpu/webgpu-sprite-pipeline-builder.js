import {
    ALPHA_BLEND_STATE,
    LoadShaderCode,
} from "./webgpu-pipeline-helpers.js";

export async function CreateWebGpuSpritePipeline({
    device,
    format,
    depthFormat,
    shaderUrl,
    signal,
}) {
    const shaderModule = device.createShaderModule({
        code: await LoadShaderCode(shaderUrl, "sprite", signal),
    });
    const frameBindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: GPUShaderStage.VERTEX,
                buffer: { type: "uniform", minBindingSize: 128 },
            },
        ],
    });
    const spriteBindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                buffer: {
                    type: "uniform",
                    hasDynamicOffset: true,
                    minBindingSize: 96,
                },
            },
        ],
    });
    const textureBindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                texture: { sampleType: "float", viewDimension: "2d" },
            },
            {
                binding: 1,
                visibility: GPUShaderStage.FRAGMENT,
                sampler: { type: "filtering" },
            },
        ],
    });
    const pipelineLayout = device.createPipelineLayout({
        bindGroupLayouts: [
            frameBindGroupLayout,
            spriteBindGroupLayout,
            textureBindGroupLayout,
        ],
    });
    const pipeline = await device.createRenderPipelineAsync({
        layout: pipelineLayout,
        vertex: {
            module: shaderModule,
            entryPoint: "VertexMain",
            buffers: [
                {
                    arrayStride: 16,
                    attributes: [
                        { format: "float32x2", offset: 0, shaderLocation: 0 },
                        { format: "float32x2", offset: 8, shaderLocation: 1 },
                    ],
                },
            ],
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
    return {
        pipeline,
        frameBindGroupLayout,
        spriteBindGroupLayout,
        textureBindGroupLayout,
    };
}
