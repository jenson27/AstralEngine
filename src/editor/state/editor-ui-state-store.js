import { AstralLogger } from "../../diagnostics/logger.js";

const STORAGE_UNAVAILABLE_MESSAGE =
    "Editor UI state storage is not available. Layout and section states will not be saved.";

export class EditorUiStateStore {
    constructor(storage, { keyPrefix = "astral.editor.", logger = AstralLogger } = {}) {
        this._storage = storage;
        this._keyPrefix = keyPrefix;
        this._logger = logger;
        this._hasWarnedStorageUnavailable = false;

        if (!storage) {
            this._WarnStorageUnavailable();
        }
    }

    Read(key, fallbackValue) {
        if (!this._storage) {
            return fallbackValue;
        }

        try {
            const storedValue = this._storage.getItem(`${this._keyPrefix}${key}`);

            if (storedValue === null || storedValue === undefined) {
                return fallbackValue;
            }

            try {
                return JSON.parse(storedValue);
            } catch {
                return fallbackValue;
            }
        } catch {
            this._WarnStorageUnavailable();
            return fallbackValue;
        }
    }

    Write(key, value) {
        if (!this._storage) {
            return;
        }

        try {
            this._storage.setItem(
                `${this._keyPrefix}${key}`,
                JSON.stringify(value),
            );
        } catch {
            this._WarnStorageUnavailable();
        }
    }

    _WarnStorageUnavailable() {
        if (this._hasWarnedStorageUnavailable) {
            return;
        }

        this._hasWarnedStorageUnavailable = true;
        this._logger?.Warn?.(STORAGE_UNAVAILABLE_MESSAGE);
    }
}

export function GetBrowserStorage(windowObject = globalThis.window) {
    try {
        return windowObject?.localStorage ?? null;
    } catch {
        return null;
    }
}
