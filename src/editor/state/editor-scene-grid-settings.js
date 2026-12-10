export class EditorSceneGridSettings {
    constructor() {
        this._isVisible = true;
        this._cellSize = 1;
        this._isSnapEnabled = false;
        this._listeners = new Set();
    }

    get IsVisible() {
        return this._isVisible;
    }

    get IsSnapEnabled() {
        return this._isSnapEnabled;
    }

    get CellSize() {
        return this._cellSize;
    }

    SetVisible(visible) {
        if (typeof visible !== "boolean") {
            throw new TypeError("Scene grid visibility must be a boolean.");
        }
        if (visible === this._isVisible) {
            return false;
        }

        this._isVisible = visible;
        this._Notify();
        return true;
    }

    SetSnapEnabled(enabled) {
        if (typeof enabled !== "boolean") {
            throw new TypeError("Scene snap setting must be a boolean.");
        }
        if (enabled === this._isSnapEnabled) {
            return false;
        }

        this._isSnapEnabled = enabled;
        this._Notify();
        return true;
    }

    SetCellSize(cellSize) {
        if (!Number.isFinite(cellSize) || cellSize <= 0) {
            throw new RangeError(
                "Scene grid cell size must be a positive finite number.",
            );
        }
        if (cellSize === this._cellSize) {
            return false;
        }

        this._cellSize = cellSize;
        this._Notify();
        return true;
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError("Scene grid settings listener must be a function.");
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
