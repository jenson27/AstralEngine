import { CreateConeMesh } from "./cone.js";
import { CreateCylinderMesh } from "./cylinder.js";
import {
    RequirePositiveNumber,
    RequireSegmentCount,
    WriteStackedPart,
} from "./primitive-utils.js";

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

    WriteStackedPart(
        positions,
        0,
        shaftPositions,
        0,
        shaftLength,
        shaftLength / 2,
    );
    WriteStackedPart(
        positions,
        shaftPositions.length,
        headPositions,
        shaftLength,
        arrowTip,
        shaftLength + headLength / 2,
    );

    return positions;
}
