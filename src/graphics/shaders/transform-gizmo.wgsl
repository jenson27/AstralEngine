// Draws the editor move gizmo: one arrow per world axis, in flat colors.
// The arrow shape points along local +Y; the instance index picks the world axis.

struct GizmoUniforms {
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
    // xyz = gizmo origin in world space, w = arrow length in world units.
    originLength: vec4<f32>,
    axisColors: array<vec4<f32>, 3>,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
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
    return output;
}

@fragment
fn FragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
    return input.color;
}
