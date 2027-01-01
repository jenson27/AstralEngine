const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const MAX_REQUEST_BYTES = 10 * 1024 * 1024;
let projectWriteQueue = Promise.resolve();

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
    const isPhysicsLayerSettings =
        relativePath === "settings/physics-layers.json";
    const isPhysicsColliderAsset =
        segments.length === 3 &&
        segments[0] === "physics" &&
        segments[1] === "colliders" &&
        segments[2].endsWith(".physics-collider.json");
    const isPrefabFile =
        segments[0] === "prefabs" &&
        relativePath.toLowerCase().endsWith(".prefab.json");
    if (
        segments.length < 2 ||
        segments.some((segment) => segment === "" || segment === "." || segment === "..") ||
        (!isPhysicsLayerSettings &&
            !isPhysicsColliderAsset &&
            !isPrefabFile &&
            !["animations", "scenes"].includes(segments[0])) ||
        path.extname(relativePath).toLowerCase() !== ".json"
    ) {
        throw CreateApiError(
            403,
            "Only scene, animation, prefab, physics collider, and physics layer settings JSON can be saved.",
        );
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

function QueueProjectJsonSave(save) {
    const current = projectWriteQueue.catch(() => {}).then(save);
    projectWriteQueue = current.catch(() => {});
    return current;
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
    return QueueProjectJsonSave(async () => {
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

async function ResolveProjectDestination(assetRoot, relativePath) {
    const normalizedPath = NormalizeProjectJsonPath(relativePath);
    const realAssetRoot = await fs.realpath(assetRoot);
    const segments = normalizedPath.split("/");
    let currentPath = realAssetRoot;

    for (let index = 0; index < segments.length - 1; index += 1) {
        currentPath = path.join(currentPath, segments[index]);
        if (!IsPathWithinRoot(realAssetRoot, currentPath)) {
            throw CreateApiError(403, "File path is outside assets/.");
        }

        try {
            const stats = await fs.lstat(currentPath);
            if (!stats.isDirectory() || stats.isSymbolicLink()) {
                throw CreateApiError(403, "Project JSON folders must be regular directories.");
            }
            const realDirectoryPath = await fs.realpath(currentPath);
            if (!IsPathWithinRoot(realAssetRoot, realDirectoryPath)) {
                throw CreateApiError(403, "Project JSON path resolves outside assets/.");
            }
            currentPath = realDirectoryPath;
        } catch (error) {
            if (error.statusCode || error.code !== "ENOENT") {
                throw error;
            }
            await fs.mkdir(currentPath);
        }
    }

    const filePath = path.join(currentPath, segments.at(-1));
    if (!IsPathWithinRoot(realAssetRoot, filePath)) {
        throw CreateApiError(403, "File path is outside assets/.");
    }
    return { filePath, relativePath: normalizedPath };
}

async function CreateTemporaryFile(filePath, content) {
    const temporaryPath = path.join(
        path.dirname(filePath),
        `.astral-save-${process.pid}-${crypto.randomUUID()}.tmp`,
    );
    const fileHandle = await fs.open(temporaryPath, "wx");
    try {
        await fileHandle.writeFile(content, "utf8");
        await fileHandle.sync();
    } finally {
        await fileHandle.close();
    }
    return temporaryPath;
}

async function ReplaceFileAtomically(filePath, content) {
    const temporaryPath = await CreateTemporaryFile(filePath, content);
    try {
        await fs.rename(temporaryPath, filePath);
    } finally {
        await fs.rm(temporaryPath, { force: true }).catch(() => {});
    }
}

async function CreateProjectJson(assetRoot, { path: relativePath, content }) {
    if (typeof content !== "string") {
        throw CreateApiError(400, "Project JSON content must be a string.");
    }
    try {
        JSON.parse(content);
    } catch {
        throw CreateApiError(400, "Project JSON content is invalid.");
    }

    const destination = await ResolveProjectDestination(assetRoot, relativePath);
    return QueueProjectJsonSave(async () => {
        try {
            await fs.lstat(destination.filePath);
            throw CreateApiError(409, "A project file already exists at this path.");
        } catch (error) {
            if (error.statusCode || error.code !== "ENOENT") {
                throw error;
            }
        }

        const temporaryPath = await CreateTemporaryFile(
            destination.filePath,
            content,
        );
        try {
            await fs.link(temporaryPath, destination.filePath);
            return {
                path: destination.relativePath,
                hash: GetHash(content),
            };
        } catch (error) {
            if (error.code === "EEXIST") {
                throw CreateApiError(409, "A project file already exists at this path.");
            }
            throw error;
        } finally {
            await fs.rm(temporaryPath, { force: true }).catch(() => {});
        }
    });
}

function CanonicalJson(value) {
    if (Array.isArray(value)) {
        return `[${value.map(CanonicalJson).join(",")}]`;
    }
    if (value && typeof value === "object") {
        return `{${Object.keys(value).sort().map((key) =>
            `${JSON.stringify(key)}:${CanonicalJson(value[key])}`,
        ).join(",")}}`;
    }
    return JSON.stringify(value);
}

function ValidateManifestUpsert(upsert) {
    if (
        !upsert ||
        typeof upsert !== "object" ||
        typeof upsert.id !== "string" ||
        upsert.id.trim() === "" ||
        !upsert.descriptor ||
        upsert.descriptor.id !== upsert.id
    ) {
        throw CreateApiError(400, "Manifest asset update is invalid.");
    }
    const descriptor = upsert.descriptor;
    if (
        !["texture", "sprite-animation", "physics-collider"].includes(descriptor.typeId) ||
        !["image:texture", "sprite:animation", "physics:collider"].includes(descriptor.loaderId) ||
        descriptor.version !== 1 ||
        !Array.isArray(descriptor.dependencies) ||
        !descriptor.source ||
        typeof descriptor.source !== "object"
    ) {
        throw CreateApiError(400, "Manifest asset descriptor is invalid.");
    }
    if (
        descriptor.typeId === "texture" &&
        (descriptor.loaderId !== "image:texture" ||
            descriptor.source.kind !== "image" ||
            typeof descriptor.source.url !== "string")
    ) {
        throw CreateApiError(400, "Texture manifest descriptor is invalid.");
    }
    if (
        descriptor.typeId === "sprite-animation" &&
        (descriptor.loaderId !== "sprite:animation" ||
            descriptor.source.kind !== "sprite-animation" ||
            typeof descriptor.source.url !== "string" ||
            typeof descriptor.source.textureAssetId !== "string")
    ) {
        throw CreateApiError(400, "Sprite animation manifest descriptor is invalid.");
    }
    if (
        descriptor.typeId === "physics-collider" &&
        (descriptor.loaderId !== "physics:collider" ||
            descriptor.source.kind !== "physics-collider" ||
            typeof descriptor.source.url !== "string" ||
            !descriptor.source.url.startsWith("/assets/physics/colliders/") ||
            !descriptor.source.url.endsWith(".physics-collider.json"))
    ) {
        throw CreateApiError(400, "Physics collider manifest descriptor is invalid.");
    }
}

async function ReadAssetManifest(assetRoot) {
    const root = await fs.realpath(assetRoot);
    const filePath = path.join(root, "asset-manifest.json");
    const stats = await fs.lstat(filePath);
    if (!stats.isFile() || stats.isSymbolicLink()) {
        throw CreateApiError(403, "Asset manifest must be a regular file.");
    }
    const content = await fs.readFile(filePath, "utf8");
    let manifest;
    try {
        manifest = JSON.parse(content);
    } catch {
        throw CreateApiError(400, "Asset manifest is not valid JSON.");
    }
    if (
        manifest?.format !== "astral-assets" ||
        manifest.version !== 1 ||
        !Array.isArray(manifest.assets)
    ) {
        throw CreateApiError(400, "Asset manifest format or version is invalid.");
    }
    return { filePath, content, manifest };
}

function MergeManifestUpserts(manifest, manifestUpserts) {
    const nextManifest = JSON.parse(JSON.stringify(manifest));
    const savedEntries = [];
    for (const upsert of manifestUpserts) {
        const index = nextManifest.assets.findIndex(
            (entry) => entry.id === upsert.id,
        );
        const currentDescriptor = index < 0 ? null : nextManifest.assets[index];
        const expectedDescriptor = upsert.expectedDescriptor ?? null;
        if (CanonicalJson(currentDescriptor) !== CanonicalJson(expectedDescriptor)) {
            throw CreateApiError(409, `Asset manifest entry changed: ${upsert.id}.`);
        }
        if (index < 0) {
            nextManifest.assets.push(upsert.descriptor);
        } else {
            nextManifest.assets[index] = upsert.descriptor;
        }
        savedEntries.push(upsert.descriptor);
    }

    const ids = new Set();
    for (const descriptor of nextManifest.assets) {
        if (ids.has(descriptor.id)) {
            throw CreateApiError(409, `Asset ID already exists: ${descriptor.id}.`);
        }
        ids.add(descriptor.id);
    }
    for (const descriptor of nextManifest.assets) {
        for (const dependency of descriptor.dependencies ?? []) {
            if (!ids.has(dependency)) {
                throw CreateApiError(400, `Unknown asset dependency: ${dependency}.`);
            }
        }
    }

    return { manifest: nextManifest, savedEntries };
}

async function SaveProjectAssetTransaction(assetRoot, payload) {
    if (
        !payload ||
        !Array.isArray(payload.files) ||
        !Array.isArray(payload.manifestUpserts)
    ) {
        throw CreateApiError(400, "Project asset transaction is invalid.");
    }
    const upsertIds = new Set();
    for (const upsert of payload.manifestUpserts) {
        ValidateManifestUpsert(upsert);
        if (upsertIds.has(upsert.id)) {
            throw CreateApiError(400, "Project asset transaction has duplicate asset IDs.");
        }
        upsertIds.add(upsert.id);
    }

    const filePaths = new Set();
    const destinations = [];
    for (const file of payload.files) {
        if (typeof file?.content !== "string") {
            throw CreateApiError(400, "Project asset file content must be text.");
        }
        let content;
        try {
            content = JSON.parse(file.content);
        } catch {
            throw CreateApiError(400, "Project asset file content is invalid JSON.");
        }
        const destination = await ResolveProjectDestination(assetRoot, file.path);
        const isAnimationFile =
            destination.relativePath.startsWith("animations/") &&
            destination.relativePath.endsWith(".sprite-animation.json");
        const isPhysicsColliderFile =
            destination.relativePath.startsWith("physics/colliders/") &&
            destination.relativePath.endsWith(".physics-collider.json");
        if (!isAnimationFile && !isPhysicsColliderFile) {
            throw CreateApiError(403, "Project asset transactions can only write supported animation or physics collider JSON files.");
        }
        if (isPhysicsColliderFile) {
            const encodedPath = destination.relativePath
                .split("/")
                .map((segment) => encodeURIComponent(segment))
                .join("/");
            const expectedUrl = `/assets/${encodedPath}`;
            const matchingUpsert = payload.manifestUpserts.find(
                (upsert) =>
                    upsert.descriptor.typeId === "physics-collider" &&
                    upsert.descriptor.source.url === expectedUrl,
            );
            if (
                content?.type !== "astral-physics-collider" ||
                content.version !== 1 ||
                !matchingUpsert
            ) {
                throw CreateApiError(400, "Physics collider file and manifest update must identify the same version 1 asset.");
            }
        }
        if (filePaths.has(destination.relativePath)) {
            throw CreateApiError(400, "Project asset transaction has duplicate file paths.");
        }
        if (file.expectedHash !== null && !/^[a-f0-9]{64}$/.test(file.expectedHash ?? "")) {
            throw CreateApiError(400, "Expected file hash is invalid.");
        }
        filePaths.add(destination.relativePath);
        destinations.push({ ...destination, content: file.content, expectedHash: file.expectedHash });
    }

    const root = await fs.realpath(assetRoot);
    const manifestPath = path.join(root, "asset-manifest.json");
    return QueueProjectJsonSave(async () => {
        const staged = [];
        const backups = [];
        const previousValues = [];
        const committedFiles = [];
        const recoveryFiles = [];
        let savedEntries = [];
        let manifestChanged = false;
        let manifestHash = null;
        try {
            for (const destination of destinations) {
                let previousContent = null;
                try {
                    const stats = await fs.lstat(destination.filePath);
                    if (!stats.isFile() || stats.isSymbolicLink()) {
                        throw CreateApiError(403, "Project asset path must be a regular file.");
                    }
                    previousContent = await fs.readFile(destination.filePath, "utf8");
                    if (destination.expectedHash === null) {
                        throw CreateApiError(409, "A project file already exists at this path.");
                    }
                    if (GetHash(previousContent) !== destination.expectedHash) {
                        throw CreateApiError(409, "Project asset file changed outside the editor.", {
                            currentHash: GetHash(previousContent),
                        });
                    }
                } catch (error) {
                    if (error.statusCode || error.code !== "ENOENT") {
                        throw error;
                    }
                    if (destination.expectedHash !== null) {
                        throw CreateApiError(404, "Project asset file was not found.");
                    }
                }
                previousValues.push(previousContent);
                committedFiles.push(false);
                staged.push(await CreateTemporaryFile(destination.filePath, destination.content));
                backups.push(previousContent === null
                    ? null
                    : await CreateTemporaryFile(destination.filePath, previousContent));
            }

            for (let index = 0; index < destinations.length; index += 1) {
                const destination = destinations[index];
                const currentContent = previousValues[index];
                if (currentContent === null) {
                    try {
                        await fs.link(staged[index], destination.filePath);
                    } catch (error) {
                        if (error.code === "EEXIST") {
                            throw CreateApiError(409, "A project file already exists at this path.");
                        }
                        throw error;
                    }
                    committedFiles[index] = true;
                } else {
                    const latestContent = await fs.readFile(
                        destination.filePath,
                        "utf8",
                    );
                    if (GetHash(latestContent) !== destination.expectedHash) {
                        throw CreateApiError(409, "Project asset file changed while saving.", {
                            currentHash: GetHash(latestContent),
                        });
                    }
                    await fs.rename(staged[index], destination.filePath);
                    committedFiles[index] = true;
                }
            }

            for (let attempt = 0; attempt < 8; attempt += 1) {
                const latestManifest = await ReadAssetManifest(assetRoot);
                const mergedManifest = MergeManifestUpserts(
                    latestManifest.manifest,
                    payload.manifestUpserts,
                );
                savedEntries = mergedManifest.savedEntries;
                const nextManifestContent =
                    JSON.stringify(mergedManifest.manifest, null, 4) + "\n";
                if (latestManifest.content === nextManifestContent) {
                    manifestHash = GetHash(latestManifest.content);
                    break;
                }

                const stagedManifest = await CreateTemporaryFile(
                    manifestPath,
                    nextManifestContent,
                );
                const latestBeforeCommit = await ReadAssetManifest(assetRoot);
                if (latestBeforeCommit.content !== latestManifest.content) {
                    await fs.rm(stagedManifest, { force: true }).catch(() => {});
                    continue;
                }
                staged.push(stagedManifest);
                await fs.rename(stagedManifest, manifestPath);
                manifestHash = GetHash(nextManifestContent);
                manifestChanged = true;
                break;
            }
            if (manifestHash === null) {
                throw CreateApiError(409, "Asset manifest is changing. Retry the save.");
            }
        } catch (error) {
            const rollbackErrors = [];
            for (let index = destinations.length - 1; index >= 0; index -= 1) {
                const destination = destinations[index];
                if (!committedFiles[index]) {
                    continue;
                }
                try {
                    const currentContent = await fs.readFile(destination.filePath, "utf8");
                    if (GetHash(currentContent) !== GetHash(destination.content)) {
                        throw new Error("The file changed after the transaction wrote it.");
                    }
                    if (previousValues[index] === null) {
                        await fs.rm(destination.filePath);
                    } else {
                        await ReplaceFileAtomically(
                            destination.filePath,
                            previousValues[index],
                        );
                    }
                } catch (rollbackError) {
                    rollbackErrors.push({
                        path: destination.relativePath,
                        backup: backups[index],
                        message: rollbackError.message,
                    });
                    if (backups[index]) {
                        recoveryFiles.push(backups[index]);
                    }
                }
            }
            if (rollbackErrors.length > 0) {
                throw CreateApiError(
                    500,
                    `${error.message} Rollback was incomplete: ${rollbackErrors.map((item) => item.path).join(", ")}.`,
                    { recoveryFiles, cause: error },
                );
            }
            throw error;
        } finally {
            await Promise.all(staged.map((temporaryPath) =>
                fs.rm(temporaryPath, { force: true }).catch(() => {}),
            ));
            await Promise.all(backups
                .filter((backupPath) => backupPath && !recoveryFiles.includes(backupPath))
                .map((backupPath) => fs.rm(backupPath, { force: true }).catch(() => {})));
        }

        return {
            files: destinations.map((destination) => ({
                path: destination.relativePath,
                hash: GetHash(destination.content),
            })),
            manifestHash,
            manifestUpserts: savedEntries,
            manifestChanged,
        };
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

        const result = payload?.expectedHash === null
            ? await CreateProjectJson(assetRoot, payload)
            : await SaveProjectJson(assetRoot, payload);
        SendJson(response, 200, result);
    } catch (error) {
        SendJson(response, error.statusCode ?? 500, {
            error: { message: error.message },
            ...(error.currentHash ? { currentHash: error.currentHash } : {}),
            ...(error.recoveryFiles?.length ? { recoveryFiles: error.recoveryFiles } : {}),
        });
    }
}

async function HandleProjectAssetTransactionRequest(request, response, assetRoot) {
    try {
        if (request.method !== "POST") {
            SendJson(response, 405, { error: { message: "Method not allowed." } });
            return;
        }
        ValidateSameOrigin(request);
        if (!request.headers["content-type"]?.startsWith("application/json")) {
            throw CreateApiError(415, "Project asset writes require application/json.");
        }
        let payload;
        try {
            payload = JSON.parse(await ReadRequestBody(request));
        } catch (error) {
            if (error.statusCode) {
                throw error;
            }
            throw CreateApiError(400, "Project asset request body is invalid.");
        }
        SendJson(response, 200, await SaveProjectAssetTransaction(assetRoot, payload));
    } catch (error) {
        SendJson(response, error.statusCode ?? 500, {
            error: { message: error.message },
            ...(error.currentHash ? { currentHash: error.currentHash } : {}),
            ...(error.recoveryFiles?.length ? { recoveryFiles: error.recoveryFiles } : {}),
        });
    }
}

module.exports = {
    HandleProjectJsonRequest,
    HandleProjectAssetTransactionRequest,
    NormalizeProjectJsonPath,
    ReadProjectJson,
    SaveProjectJson,
    CreateProjectJson,
    SaveProjectAssetTransaction,
};
