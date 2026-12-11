// Removes floating-point noise from a value.
export function RemoveFloatNoise(value) {
    return Number(value.toPrecision(12));
}

// Rounds value to the nearest multiple of step. toPrecision(12) removes
// floating-point noise, so a 0.1 step gives 0.3 instead of 0.30000000000000004.
export function SnapToStep(value, step) {
    if (!Number.isFinite(step) || step <= 0) {
        throw new RangeError("Snap step must be a positive finite number.");
    }
    if (!Number.isFinite(value)) {
        throw new RangeError("Snapped value must be finite.");
    }
    return RemoveFloatNoise(Math.round(value / step) * step);
}
