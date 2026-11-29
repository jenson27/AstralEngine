const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const MAX_REQUEST_BYTES = 10 * 1024 * 1024;
const projectJsonSaveQueues = new Map();

function CreateApiError(statusCode, message, details = {}) {
    const error = new Error(message);
    error.statusCode = statusCode;
    Object.assign(error, details);
    return error;
}

function NormalizeProjectJsonPath(relativePath) {
    if (
        typeof relativePath !== "string" ||
        relativePath.trim() === "" ||
        relativePath.includes("\0") ||
        relativePath.includes("\\") ||
        relativePath.startsWith("/") ||
        path.win32.isAbsolute(relativePath)
    ) {
        throw CreateApiError(400, "File path must be relative to assets/.");
    }

    const segments = relativePath.split("/");
    if (
        segments.length < 2 ||
        segments.some((segment) => segment === "" || segment === "." || segment === "..") ||
        !["animations", "scenes"].includes(segments[0]) ||
        path.extname(relativePath).toLowerCase() !== ".json"
    ) {
        throw CreateApiError(403, "Only JSON files under assets/animations or assets/scenes can be saved.");
    }

    return segments.join("/");
}

function IsPathWithinRoot(rootPath, candidatePath) {
    const relativePath = path.relative(rootPath, candidatePath);
    return (
        relativePath === "" ||
        (relativePath !== ".." &&
            !relativePath.startsWith(`..${path.sep}`) &&
            !path.isAbsolute(relativePath))
    );
}

async function ResolveProjectFile(assetRoot, relativePath) {
    const normalizedPath = NormalizeProjectJsonPath(relativePath);
    const realAssetRoot = await fs.realpath(assetRoot);
    const candidatePath = path.resolve(realAssetRoot, normalizedPath);
    if (!IsPathWithinRoot(realAssetRoot, candidatePath)) {
        throw CreateApiError(403, "File path is outside assets/.");
    }

    let stats;
    try {
        stats = await fs.lstat(candidatePath);
    } catch (error) {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") {
            throw CreateApiError(404, "Project JSON file was not found.");
        }
        throw error;
    }

    if (!stats.isFile() || stats.isSymbolicLink()) {
        throw CreateApiError(403, "Project JSON path must reference a regular file.");
    }

    const realFilePath = await fs.realpath(candidatePath);
    if (!IsPathWithinRoot(realAssetRoot, realFilePath)) {
        throw CreateApiError(403, "File path resolves outside assets/.");
    }

    return { filePath: realFilePath, relativePath: normalizedPath };
}

function GetHash(content) {
    return crypto.createHash("sha256").update(content).digest("hex");
}

function QueueProjectJsonSave(filePath, save) {
    const previous = projectJsonSaveQueues.get(filePath) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(save);
    const queueEntry = current.catch(() => {});
    projectJsonSaveQueues.set(filePath, queueEntry);

    return current.finally(() => {
        if (projectJsonSaveQueues.get(filePath) === queueEntry) {
            projectJsonSaveQueues.delete(filePath);
        }
    });
}

function SendJson(response, statusCode, value) {
    response.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(value));
}

async function ReadRequestBody(request) {
    const chunks = [];
    let byteCount = 0;

    for await (const chunk of request) {
        byteCount += chunk.byteLength;
        if (byteCount > MAX_REQUEST_BYTES) {
            throw CreateApiError(413, "Project JSON request is too large.");
        }
        chunks.push(chunk);
    }

    return Buffer.concat(chunks).toString("utf8");
}

function ValidateSameOrigin(request) {
    const origin = request.headers.origin;
    if (!origin) {
        return;
    }

    try {
        const parsedOrigin = new URL(origin);
        if (
            parsedOrigin.protocol !== "http:" ||
            parsedOrigin.host !== request.headers.host
        ) {
            throw CreateApiError(403, "Project JSON writes must use the editor origin.");
        }
    } catch (error) {
        if (error.statusCode) {
            throw error;
        }
        throw CreateApiError(403, "Project JSON writes must use the editor origin.");
    }
}

async function ReadProjectJson(assetRoot, relativePath) {
    const resolvedFile = await ResolveProjectFile(assetRoot, relativePath);
    const content = await fs.readFile(resolvedFile.filePath, "utf8");
    return {
        path: resolvedFile.relativePath,
        content,
        hash: GetHash(content),
    };
}

async function SaveProjectJson(assetRoot, { path: relativePath, content, expectedHash }) {
    if (typeof content !== "string") {
        throw CreateApiError(400, "Project JSON content must be a string.");
    }
    if (!/^[a-f0-9]{64}$/.test(expectedHash ?? "")) {
        throw CreateApiError(400, "Expected file hash is invalid.");
    }

    try {
        JSON.parse(content);
    } catch {
        throw CreateApiError(400, "Project JSON content is invalid.");
    }

    const resolvedFile = await ResolveProjectFile(assetRoot, relativePath);
    return QueueProjectJsonSave(resolvedFile.filePath, async () => {
        const currentContent = await fs.readFile(resolvedFile.filePath, "utf8");
        const currentHash = GetHash(currentContent);
        if (currentHash !== expectedHash) {
            throw CreateApiError(409, "Project JSON file changed outside the editor.", {
                currentHash,
            });
        }

        const temporaryPath = path.join(
            path.dirname(resolvedFile.filePath),
            `.astral-save-${process.pid}-${crypto.randomUUID()}.tmp`,
        );

        try {
            const fileHandle = await fs.open(temporaryPath, "wx");
            try {
                await fileHandle.writeFile(content, "utf8");
                await fileHandle.sync();
            } finally {
                await fileHandle.close();
            }

            const latestContent = await fs.readFile(resolvedFile.filePath, "utf8");
            const latestHash = GetHash(latestContent);
            if (latestHash !== expectedHash) {
                throw CreateApiError(409, "Project JSON file changed while saving.", {
                    currentHash: latestHash,
                });
            }

            await fs.rename(temporaryPath, resolvedFile.filePath);
            return {
                path: resolvedFile.relativePath,
                hash: GetHash(content),
            };
        } finally {
            await fs.rm(temporaryPath, { force: true }).catch(() => {});
        }
    });
}

async function HandleProjectJsonRequest(request, response, requestUrl, assetRoot) {
    try {
        if (request.method === "GET") {
            const result = await ReadProjectJson(
                assetRoot,
                requestUrl.searchParams.get("path"),
            );
            SendJson(response, 200, result);
            return;
        }

        if (request.method !== "POST") {
            SendJson(response, 405, { error: { message: "Method not allowed." } });
            return;
        }

        ValidateSameOrigin(request);
        if (!request.headers["content-type"]?.startsWith("application/json")) {
            throw CreateApiError(415, "Project JSON writes require application/json.");
        }

        let payload;
        try {
            payload = JSON.parse(await ReadRequestBody(request));
        } catch (error) {
            if (error.statusCode) {
                throw error;
            }
            throw CreateApiError(400, "Project JSON request body is invalid.");
        }

        const result = await SaveProjectJson(assetRoot, payload);
        SendJson(response, 200, result);
    } catch (error) {
        SendJson(response, error.statusCode ?? 500, {
            error: { message: error.message },
            ...(error.currentHash ? { currentHash: error.currentHash } : {}),
        });
    }
}

module.exports = {
    HandleProjectJsonRequest,
    NormalizeProjectJsonPath,
    ReadProjectJson,
    SaveProjectJson,
};
