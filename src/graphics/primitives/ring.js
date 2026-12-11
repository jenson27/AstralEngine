import {
    RequirePositiveNumber,
    RequireSegmentCount,
} from "./primitive-utils.js";

function WriteVertex(
    positions,
    offset,
    radius,
    tubeRadius,
    radialAngle,
    tubeAngle,
) {
    const ringRadius = radius + tubeRadius * Math.cos(tubeAngle);
    positions[offset] = ringRadius * Math.cos(radialAngle);
    positions[offset + 1] = tubeRadius * Math.sin(tubeAngle);
    positions[offset + 2] = ringRadius * Math.sin(radialAngle);
    return offset + 3;
}

export function CreateRingPositions({
    radius = 1,
    tubeRadius = 0.02,
    radialSegments = 64,
    tubeSegments = 8,
} = {}) {
    RequirePositiveNumber(radius, "Ring radius");
    RequirePositiveNumber(tubeRadius, "Ring tube radius");
    RequireSegmentCount(radialSegments, "Ring radial segments");
    RequireSegmentCount(tubeSegments, "Ring tube segments");

    const positions = new Float32Array(
        radialSegments * tubeSegments * 6 * 3,
    );
    let offset = 0;

    for (let radial = 0; radial < radialSegments; radial += 1) {
        const firstRadialAngle =
            (radial / radialSegments) * Math.PI * 2;
        const secondRadialAngle =
            ((radial + 1) / radialSegments) * Math.PI * 2;

        for (let tube = 0; tube < tubeSegments; tube += 1) {
            const firstTubeAngle =
                (tube / tubeSegments) * Math.PI * 2;
            const secondTubeAngle =
                ((tube + 1) / tubeSegments) * Math.PI * 2;

            // Reverse the parameter order so both triangles face outward.
            offset = WriteVertex(
                positions, offset, radius, tubeRadius,
                firstRadialAngle, firstTubeAngle,
            );
            offset = WriteVertex(
                positions, offset, radius, tubeRadius,
                firstRadialAngle, secondTubeAngle,
            );
            offset = WriteVertex(
                positions, offset, radius, tubeRadius,
                secondRadialAngle, firstTubeAngle,
            );
            offset = WriteVertex(
                positions, offset, radius, tubeRadius,
                secondRadialAngle, firstTubeAngle,
            );
            offset = WriteVertex(
                positions, offset, radius, tubeRadius,
                firstRadialAngle, secondTubeAngle,
            );
            offset = WriteVertex(
                positions, offset, radius, tubeRadius,
                secondRadialAngle, secondTubeAngle,
            );
        }
    }

    return positions;
}
