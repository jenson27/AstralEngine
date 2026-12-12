export class EditorTransformSnapSettings {
    constructor() {
        this._isEnabled = false;
        this._rotationStepDegrees = 15;
        this._scaleStep = 0.1;
        this._listeners = new Set();
    }

    get IsEnabled() {
        return this._isEnabled;
    }

    get RotationStepDegrees() {
        return this._rotationStepDegrees;
    }

    get ScaleStep() {
        return this._scaleStep;
    }

    SetEnabled(enabled) {
        if (typeof enabled !== "boolean") {
            throw new TypeError("Scene snap setting must be a boolean.");
        }
        if (enabled === this._isEnabled) {
            return false;
        }

        this._isEnabled = enabled;
        this._Notify();
        return true;
    }

    SetRotationStepDegrees(degrees) {
        if (!Number.isFinite(degrees) || degrees <= 0) {
            throw new RangeError(
                "Rotation snap step must be a positive finite number.",
            );
        }
        if (degrees === this._rotationStepDegrees) {
            return false;
        }

        this._rotationStepDegrees = degrees;
        this._Notify();
        return true;
    }

    SetScaleStep(step) {
        if (!Number.isFinite(step) || step <= 0) {
            throw new RangeError(
                "Scale snap step must be a positive finite number.",
            );
        }
        if (step === this._scaleStep) {
            return false;
        }

        this._scaleStep = step;
        this._Notify();
        return true;
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError(
                "Scene snap settings listener must be a function.",
            );
        }

        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    _Notify() {
        for (const listener of [...this._listeners]) {
            listener(this);
        }
    }
}
