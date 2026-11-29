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
            !/^[a-f0-9]{64}$/.test(result.hash ?? "")
        ) {
            throw new Error("Project JSON response is invalid.");
        }
        return { content: result.content, hash: result.hash };
    }

    async Save(relativePath, content, expectedHash) {
        const response = await this._fetcher("/api/project-json", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: relativePath, content, expectedHash }),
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
            result?.path !== relativePath ||
            !/^[a-f0-9]{64}$/.test(result.hash ?? "")
        ) {
            throw new Error("Project JSON save response is invalid.");
        }
        return { hash: result.hash };
    }
}
