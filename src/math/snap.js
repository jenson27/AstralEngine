// Rounds value to the nearest multiple of step. toPrecision(12) removes
// floating-point noise, so a 0.1 step gives 0.3 instead of 0.30000000000000004.
export function SnapToStep(value, step) {
    if (!Number.isFinite(step) || step <= 0) {
        throw new RangeError("Snap step must be a positive finite number.");
    }
    if (!Number.isFinite(value)) {
        throw new RangeError("Snapped value must be finite.");
    }
    return Number((Math.round(value / step) * step).toPrecision(12));
}
