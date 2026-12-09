// Shared helpers for WebGPU pipeline creation.

export async function LoadShaderCode(url, shaderName, signal) {
    const response = await fetch(url, { signal });
    if (!response.ok) {
        throw new Error(
            `Could not load ${shaderName} shader. HTTP ${response.status}.`,
        );
    }
    return response.text();
}

export const ALPHA_BLEND_STATE = Object.freeze({
    color: Object.freeze({
        srcFactor: "src-alpha",
        dstFactor: "one-minus-src-alpha",
        operation: "add",
    }),
    alpha: Object.freeze({
        srcFactor: "one",
        dstFactor: "one-minus-src-alpha",
        operation: "add",
    }),
});
