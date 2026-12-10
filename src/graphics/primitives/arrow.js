import { CreateConeMesh } from "./cone.js";
import { CreateCylinderMesh } from "./cylinder.js";
import {
    RequirePositiveNumber,
    RequireSegmentCount,
} from "./primitive-utils.js";

// Cylinder and cone vertices sit at ±height / 2. A vertex at 0 can result
// from Float32 rounding of a tiny height, so keep the previous midpoint.
function WritePart(target, offset, source, bottomY, topY, midpointOffset) {
    for (let index = 0; index < source.length; index += 3) {
        const sourceY = source[index + 1];
        let y;

        if (sourceY < 0) {
            y = bottomY;
        } else if (sourceY > 0) {
            y = topY;
        } else {
            y = sourceY + midpointOffset;
        }

        target[offset + index] = source[index];
        target[offset + index + 1] = y;
        target[offset + index + 2] = source[index + 2];
    }
}

export function CreateArrowPositions({
    shaftRadius = 0.02,
    shaftLength = 0.8,
    headRadius = 0.07,
    headLength = 0.2,
    radialSegments = 16,
} = {}) {
    RequirePositiveNumber(shaftRadius, "Arrow shaft radius");
    RequirePositiveNumber(shaftLength, "Arrow shaft length");
    RequirePositiveNumber(headRadius, "Arrow head radius");
    RequirePositiveNumber(headLength, "Arrow head length");
    RequireSegmentCount(radialSegments, "Arrow radial segments");

    const shaftPositions = CreateCylinderMesh(
        shaftRadius,
        shaftLength,
        radialSegments,
    ).GetPositions();
    const headPositions = CreateConeMesh(
        headRadius,
        headLength,
        radialSegments,
    ).GetPositions();
    const positions = new Float32Array(
        shaftPositions.length + headPositions.length,
    );
    const arrowTip = shaftLength + headLength;

    WritePart(
        positions,
        0,
        shaftPositions,
        0,
        shaftLength,
        shaftLength / 2,
    );
    WritePart(
        positions,
        shaftPositions.length,
        headPositions,
        shaftLength,
        arrowTip,
        shaftLength + headLength / 2,
    );

    return positions;
}
