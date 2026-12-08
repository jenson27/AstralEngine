import { SHA256_HEX_PATTERN } from "../shared/project-constants.js";

export class ProjectJsonConflictError extends Error {
    constructor(message, currentHash) {
        super(message);
        this.name = "ProjectJsonConflictError";
        this.currentHash = currentHash;
    }
}

export class ProjectJsonFileStore {
    constructor(fetcher = globalThis.fetch?.bind(globalThis)) {
        if (typeof fetcher !== "function") {
            throw new TypeError("ProjectJsonFileStore requires a fetch function.");
        }
        this._fetcher = fetcher;
    }

    async Read(relativePath) {
        const response = await this._fetcher(
            "/api/project-json?path=" + encodeURIComponent(relativePath),
            { cache: "no-store" },
        );
        const result = await response.json();
        if (!response.ok) {
            throw new Error(
                result?.error?.message ??
                    `Could not read project JSON. HTTP ${response.status}.`,
            );
        }
        if (
            result?.path !== relativePath ||
            typeof result.content !== "string" ||
            !SHA256_HEX_PATTERN.test(result.hash ?? "")
        ) {
            throw new Error("Project JSON response is invalid.");
        }
        return { content: result.content, hash: result.hash };
    }

    async Exists(relativePath) {
        const response = await this._fetcher(
            "/api/project-json?path=" + encodeURIComponent(relativePath),
            { cache: "no-store" },
        );
        if (response.status === 404) {
            return false;
        }
        const result = await response.json();
        if (!response.ok) {
            throw new Error(
                result?.error?.message ??
                    `Could not check project JSON. HTTP ${response.status}.`,
            );
        }
        return true;
    }

    async Save(relativePath, content, expectedHash) {
        return this._WriteJson({ path: relativePath, content, expectedHash });
    }

    async Create(relativePath, content) {
        return this._WriteJson({ path: relativePath, content, expectedHash: null });
    }

    async SaveAssetTransaction({ files, manifestUpserts }) {
        const response = await this._fetcher("/api/project-assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ files, manifestUpserts }),
            cache: "no-store",
        });
        const result = await response.json();
        if (response.status === 409) {
            throw new ProjectJsonConflictError(
                result?.error?.message ?? "Project asset changed outside the editor.",
                result.currentHash,
            );
        }
        if (!response.ok) {
            const recoveryFiles = Array.isArray(result?.recoveryFiles)
                ? result.recoveryFiles
                : [];
            const recoveryMessage = recoveryFiles.length > 0
                ? ` Recovery files: ${recoveryFiles.join(", ")}.`
                : "";
            throw new Error(
                (result?.error?.message ??
                    `Could not save project assets. HTTP ${response.status}.`) +
                    recoveryMessage,
            );
        }
        if (
            !Array.isArray(result.files) ||
            !SHA256_HEX_PATTERN.test(result.manifestHash ?? "")
        ) {
            throw new Error("Project asset transaction response is invalid.");
        }
        return result;
    }

    async _WriteJson(payload) {
        const response = await this._fetcher("/api/project-json", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            cache: "no-store",
        });
        const result = await response.json();
        if (response.status === 409) {
            throw new ProjectJsonConflictError(
                result?.error?.message ?? "Project file changed outside the editor.",
                result.currentHash,
            );
        }
        if (!response.ok) {
            throw new Error(
                result?.error?.message ??
                    `Could not save project JSON. HTTP ${response.status}.`,
            );
        }
        if (
            result?.path !== payload.path ||
            !SHA256_HEX_PATTERN.test(result.hash ?? "")
        ) {
            throw new Error("Project JSON save response is invalid.");
        }
        return { hash: result.hash };
    }
}
