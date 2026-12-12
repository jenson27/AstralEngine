// Draws editor transform gizmo handles in flat colors.
// Instance 0-2 picks an axis; instance 3 is the centre part.

struct GizmoUniforms {
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
    // xyz = gizmo origin in world space, w = handle size in world units.
    originLength: vec4<f32>,
    axisColors: array<vec4<f32>, 4>,
    // xyz = camera position in world space, w = clip the far half of rings.
    cameraClip: vec4<f32>,
    // Columns of the handle rotation. xyz used.
    orientation: array<vec4<f32>, 3>,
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
    // Columns map local x, y, z to world. Column 1 (local +Y) is the handle axis; index 3 is the centre part.
    var bases = array<mat3x3<f32>, 4>(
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
        mat3x3<f32>(
            vec3<f32>(1.0, 0.0, 0.0),
            vec3<f32>(0.0, 1.0, 0.0),
            vec3<f32>(0.0, 0.0, 1.0),
        ),
    );
    let orientation = mat3x3<f32>(
        gizmo.orientation[0].xyz,
        gizmo.orientation[1].xyz,
        gizmo.orientation[2].xyz,
    );
    let worldPosition = gizmo.originLength.xyz +
        orientation * (bases[axis] * localPosition) * gizmo.originLength.w;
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
