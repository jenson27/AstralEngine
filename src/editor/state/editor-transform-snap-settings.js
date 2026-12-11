export class EditorTransformSnapSettings {
    constructor() {
        this._isEnabled = false;
        this._rotationStepDegrees = 15;
        this._listeners = new Set();
    }

    get IsEnabled() {
        return this._isEnabled;
    }

    get RotationStepDegrees() {
        return this._rotationStepDegrees;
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
