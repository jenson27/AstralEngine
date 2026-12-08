function HasInvalidSpriteFrameInputs(texture, grid, frameIndex, columns) {
    return (
        !texture ||
        !grid ||
        !Number.isSafeInteger(frameIndex) ||
        frameIndex < 0 ||
        !Number.isSafeInteger(columns) ||
        columns <= 0 ||
        !Number.isSafeInteger(grid.frameWidth) ||
        grid.frameWidth <= 0 ||
        !Number.isSafeInteger(grid.frameHeight) ||
        grid.frameHeight <= 0
    );
}

export function GetSpriteFrameRect(texture, grid, frameIndex) {
    const columns = grid?.columns;
    if (HasInvalidSpriteFrameInputs(texture, grid, frameIndex, columns)) {
        return null;
    }
    const margin = Array.isArray(grid.margin) ? grid.margin : [0, 0];
    const spacing = Array.isArray(grid.spacing) ? grid.spacing : [0, 0];
    const rect = {
        x: margin[0] + (frameIndex % columns) * (grid.frameWidth + spacing[0]),
        y: margin[1] + Math.floor(frameIndex / columns) * (grid.frameHeight + spacing[1]),
        width: grid.frameWidth,
        height: grid.frameHeight,
    };
    return rect.x + rect.width <= texture.width && rect.y + rect.height <= texture.height
        ? rect
        : null;
}

function DrawCheckerboard(context, width, height, checkerSize) {
    for (let y = 0; y < height; y += checkerSize) {
        for (let x = 0; x < width; x += checkerSize) {
            context.fillStyle = ((x / checkerSize + y / checkerSize) % 2) < 1
                ? "#252b34"
                : "#1a1f27";
            context.fillRect(x, y, checkerSize, checkerSize);
        }
    }
}

export function DrawSpriteFrame(canvas, texture, grid, frameIndex, small) {
    const rectangle = canvas.getBoundingClientRect();
    const pixelRatio = globalThis.devicePixelRatio || 1;
    const width = small ? canvas.width : Math.max(1, Math.floor(rectangle.width * pixelRatio));
    const height = small ? canvas.height : Math.max(1, Math.floor(rectangle.height * pixelRatio));
    if (canvas.width !== width) {
        canvas.width = width;
    }
    if (canvas.height !== height) {
        canvas.height = height;
    }
    const context = canvas.getContext("2d");
    if (!context) {
        return;
    }
    context.clearRect(0, 0, width, height);
    const checkerSize = small ? 12 : 18 * pixelRatio;
    DrawCheckerboard(context, width, height, checkerSize);
    const source = GetSpriteFrameRect(texture, grid, frameIndex);
    if (!texture?.bitmap || !source) {
        return;
    }
    const inset = small ? 5 : 28 * pixelRatio;
    const scale = Math.min(
        (width - inset * 2) / source.width,
        (height - inset * 2) / source.height,
    );
    if (!Number.isFinite(scale) || scale <= 0) {
        return;
    }
    const drawWidth = source.width * scale;
    const drawHeight = source.height * scale;
    context.imageSmoothingEnabled = false;
    context.drawImage(
        texture.bitmap,
        source.x,
        source.y,
        source.width,
        source.height,
        (width - drawWidth) / 2,
        (height - drawHeight) / 2,
        drawWidth,
        drawHeight,
    );
}
