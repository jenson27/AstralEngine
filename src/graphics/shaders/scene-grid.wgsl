// Draws the editor ground grid on the world XZ plane at y = 0.
// The quad follows the camera. Lines come from world XZ, so they do not move with the quad.

struct GridUniforms {
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
    cameraPosition: vec4<f32>,
    // x = cell size in world units, y = cells per major line.
    gridParams: vec4<f32>,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) worldXZ: vec2<f32>,
};

@group(0) @binding(0) var<uniform> grid: GridUniforms;

const GridRadius = 100.0;
const FadeStart = 50.0;
const MinorColor = vec4<f32>(0.42, 0.45, 0.5, 0.35);
const MajorColor = vec4<f32>(0.55, 0.58, 0.64, 0.6);
const XAxisColor = vec4<f32>(0.9, 0.3, 0.3, 0.9);
const ZAxisColor = vec4<f32>(0.3, 0.5, 0.95, 0.9);

@vertex
fn VertexMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(1.0, -1.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(-1.0, 1.0),
    );
    let worldXZ = grid.cameraPosition.xz + corners[vertexIndex] * GridRadius;
    var output: VertexOutput;
    output.position = grid.projectionMatrix * grid.viewMatrix *
        vec4<f32>(worldXZ.x, 0.0, worldXZ.y, 1.0);
    output.worldXZ = worldXZ;
    return output;
}

// Returns 1 on a grid line and 0 at one pixel or more from it.
// coordinate and derivative are in cell units.
fn LineAlpha(coordinate: vec2<f32>, derivative: vec2<f32>) -> f32 {
    let pixelDistance = abs(fract(coordinate - 0.5) - 0.5) / derivative;
    return 1.0 - min(min(pixelDistance.x, pixelDistance.y), 1.0);
}

// Returns 1 when cells are larger than about 10 pixels and 0 when they are smaller than 4 pixels.
fn DensityFade(unitsPerPixel: f32, spacing: f32) -> f32 {
    return 1.0 - smoothstep(0.1, 0.25, unitsPerPixel / spacing);
}

@fragment
fn FragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
    let worldXZ = input.worldXZ;
    let cellSize = grid.gridParams.x;
    let majorSize = cellSize * grid.gridParams.y;
    // World units per screen pixel along X and Z. The minimum prevents a division by zero.
    let derivative = max(fwidth(worldXZ), vec2<f32>(1e-6));
    let unitsPerPixel = max(derivative.x, derivative.y);

    let minorAlpha = LineAlpha(worldXZ / cellSize, derivative / cellSize) *
        DensityFade(unitsPerPixel, cellSize);
    let majorAlpha = LineAlpha(worldXZ / majorSize, derivative / majorSize) *
        DensityFade(unitsPerPixel, majorSize);

    let axisDistance = abs(worldXZ) / derivative;
    let zAxisAlpha = 1.0 - min(axisDistance.x, 1.0);
    let xAxisAlpha = 1.0 - min(axisDistance.y, 1.0);

    var color = vec4<f32>(MinorColor.rgb, MinorColor.a * minorAlpha);
    color = mix(color, MajorColor, majorAlpha);
    color = mix(color, XAxisColor, xAxisAlpha);
    color = mix(color, ZAxisColor, zAxisAlpha);

    let cameraDistance = distance(worldXZ, grid.cameraPosition.xz);
    color.a = color.a * (1.0 - smoothstep(FadeStart, GridRadius, cameraDistance));
    if (color.a <= 0.001) {
        discard;
    }
    return color;
}
