// Shared by RenderSystem and editor viewport picking, so a sprite's pickable rectangle matches what is drawn.

import { Vector3 } from "../math/vector3.js";

// Writes one quad corner. u and v are 0 or 1; the quad goes from (0, 0) to (1, 1) around the pivot.
export function WriteSpriteBillboardCornerInto(billboard, u, v, out) {
    const horizontal = (u - billboard.pivot[0]) * billboard.width;
    const vertical = (v - billboard.pivot[1]) * billboard.height;
    return out.Set(
        billboard.position.x + billboard.right.x * horizontal + billboard.up.x * vertical,
        billboard.position.y + billboard.right.y * horizontal + billboard.up.y * vertical,
        billboard.position.z + billboard.right.z * horizontal + billboard.up.z * vertical,
    );
}

function NormalizeVector3(vector, fallback) {
    const length = Math.hypot(vector.x, vector.y, vector.z);
    if (!Number.isFinite(length) || length < 1e-8) {
        return fallback.Clone();
    }
    return new Vector3(
        vector.x / length,
        vector.y / length,
        vector.z / length,
    );
}

export function GetBillboardCameraAxes(cameraWorld) {
    return {
        right: NormalizeVector3(
            Vector3.FromArray(cameraWorld.elements, 0),
            Vector3.UnitX,
        ),
        up: NormalizeVector3(
            Vector3.FromArray(cameraWorld.elements, 4),
            Vector3.UnitY,
        ),
        forward: NormalizeVector3(
            new Vector3(
                -cameraWorld.elements[8],
                -cameraWorld.elements[9],
                -cameraWorld.elements[10],
            ),
            new Vector3(0, 0, -1),
        ),
    };
}

export function ComputeSpriteBillboard(
    cameraAxes,
    spriteRenderer,
    animation,
    worldMatrix,
) {
    let right = cameraAxes.right;
    let up = cameraAxes.up;
    if (spriteRenderer.billboardMode === "cylindrical") {
        right = NormalizeVector3(
            new Vector3(cameraAxes.right.x, 0, cameraAxes.right.z),
            Vector3.UnitX,
        );
        up = new Vector3(0, 1, 0);
    }

    const position = Vector3.FromArray(worldMatrix.elements, 12);
    const scaleX = Math.hypot(
        worldMatrix.elements[0],
        worldMatrix.elements[1],
        worldMatrix.elements[2],
    );
    const scaleY = Math.hypot(
        worldMatrix.elements[4],
        worldMatrix.elements[5],
        worldMatrix.elements[6],
    );

    return {
        position,
        right,
        up,
        width:
            (animation.Grid.frameWidth / animation.PixelsPerUnit) * scaleX,
        height:
            (animation.Grid.frameHeight / animation.PixelsPerUnit) * scaleY,
        pivot: animation.Pivot,
    };
}
