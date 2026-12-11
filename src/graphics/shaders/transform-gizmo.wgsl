// Draws editor transform gizmo arrows and rings in flat colors.
// Shapes point along local +Y; the instance index picks the world axis.

struct GizmoUniforms {
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
    // xyz = gizmo origin in world space, w = shape size in world units (arrow length or ring radius).
    originLength: vec4<f32>,
    axisColors: array<vec4<f32>, 3>,
    // xyz = camera position in world space, w = clip the far half of rings.
    cameraClip: vec4<f32>,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
    @location(1) worldPosition: vec3<f32>,
};

@group(0) @binding(0) var<uniform> gizmo: GizmoUniforms;

@vertex
fn VertexMain(
    @location(0) localPosition: vec3<f32>,
    @builtin(instance_index) axis: u32,
) -> VertexOutput {
    // Columns map local x, y, z to world. Column 1 (local +Y) is the arrow axis.
    var bases = array<mat3x3<f32>, 3>(
        mat3x3<f32>(
            vec3<f32>(0.0, 1.0, 0.0),
            vec3<f32>(1.0, 0.0, 0.0),
            vec3<f32>(0.0, 0.0, 1.0),
        ),
        mat3x3<f32>(
            vec3<f32>(1.0, 0.0, 0.0),
            vec3<f32>(0.0, 1.0, 0.0),
            vec3<f32>(0.0, 0.0, 1.0),
        ),
        mat3x3<f32>(
            vec3<f32>(1.0, 0.0, 0.0),
            vec3<f32>(0.0, 0.0, 1.0),
            vec3<f32>(0.0, 1.0, 0.0),
        ),
    );
    let worldPosition = gizmo.originLength.xyz +
        bases[axis] * localPosition * gizmo.originLength.w;
    var output: VertexOutput;
    output.position = gizmo.projectionMatrix * gizmo.viewMatrix *
        vec4<f32>(worldPosition, 1.0);
    output.color = gizmo.axisColors[axis];
    output.worldPosition = worldPosition;
    return output;
}

@fragment
fn FragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
    if (gizmo.cameraClip.w > 0.5) {
        let cameraDirection = normalize(
            gizmo.cameraClip.xyz - gizmo.originLength.xyz,
        );
        if (dot(
            input.worldPosition - gizmo.originLength.xyz,
            cameraDirection,
        ) < -0.02 * gizmo.originLength.w) {
            discard;
        }
    }
    return input.color;
}
