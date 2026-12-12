import { CreateCubeMesh } from "./cube.js";
import { CreateCylinderMesh } from "./cylinder.js";
import {
    RequirePositiveNumber,
    RequireSegmentCount,
    WriteStackedPart,
} from "./primitive-utils.js";

export function CreateScaleHandlePositions({
    shaftRadius = 0.02,
    shaftLength = 0.85,
    cubeSize = 0.15,
    radialSegments = 16,
} = {}) {
    RequirePositiveNumber(shaftRadius, "Scale handle shaft radius");
    RequirePositiveNumber(shaftLength, "Scale handle shaft length");
    RequirePositiveNumber(cubeSize, "Scale handle cube size");
    RequireSegmentCount(radialSegments, "Scale handle radial segments");

    const shaftPositions = CreateCylinderMesh(
        shaftRadius,
        shaftLength,
        radialSegments,
    ).GetPositions();
    const cubePositions = CreateCubeMesh(cubeSize).GetPositions();
    const positions = new Float32Array(
        shaftPositions.length + cubePositions.length,
    );
    const handleTip = shaftLength + cubeSize;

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
        cubePositions,
        shaftLength,
        handleTip,
        shaftLength + cubeSize / 2,
    );

    return positions;
}

export function CreateCenterCubePositions({ size = 0.16 } = {}) {
    return CreateCubeMesh(size).GetPositions();
}
