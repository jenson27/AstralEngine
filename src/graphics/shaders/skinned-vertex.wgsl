@group(3) @binding(0)
var<storage, read> jointMatrices: array<mat4x4<f32>>;

struct SkinnedVertexInput {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv0: vec2f,
    @location(3) uv1: vec2f,
    @location(4) color: vec4f,
    @location(5) joints: vec4u,
    @location(6) weights: vec4f,
};

@vertex
fn SkinnedVertexMain(input: SkinnedVertexInput) -> VertexOutput {
    let skinMatrix =
        jointMatrices[input.joints.x] * input.weights.x +
        jointMatrices[input.joints.y] * input.weights.y +
        jointMatrices[input.joints.z] * input.weights.z +
        jointMatrices[input.joints.w] * input.weights.w;
    let skinnedPosition = skinMatrix * vec4f(input.position, 1.0);
    let worldPosition = transform.modelMatrix * skinnedPosition;

    var output: VertexOutput;
    output.position = frame.projectionMatrix * frame.viewMatrix * worldPosition;
    output.worldPosition = worldPosition.xyz;
    let skinnedNormal = (skinMatrix * vec4f(input.normal, 0.0)).xyz;
    output.normal = normalize(
        (transform.normalMatrix * vec4f(skinnedNormal, 0.0)).xyz,
    );
    output.uv0 = input.uv0;
    output.uv1 = input.uv1;
    output.color = input.color;
    return output;
}
