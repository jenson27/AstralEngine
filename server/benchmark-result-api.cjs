const fs = require("node:fs/promises");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const MAX_REQUEST_BYTES = 10 * 1024 * 1024;
const BENCHMARK_DIMENSION_BY_ID = new Map([
    ["collision-broadphase", "3d"],
    ["query-broadphase", "3d"],
    ["collision-broadphase-2d", "2d"],
    ["query-broadphase-2d", "2d"],
]);

function CreateApiError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function SendJson(response, statusCode, value) {
    response.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(value));
}

function LogBenchmarkResultError(error) {
    void import("../src/diagnostics/logger.js")
        .then(({ AstralLogger }) => {
            AstralLogger.Error("Failed to save benchmark result.", error);
        })
        .catch((loggerError) => {
            console.error(
                "[AstralEngine] Could not load logger.js.",
                loggerError,
            );
        });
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
            throw CreateApiError(
                403,
                "Benchmark result writes must use the project origin.",
            );
        }
    } catch (error) {
        if (error.statusCode) {
            throw error;
        }
        throw CreateApiError(
            403,
            "Benchmark result writes must use the project origin.",
        );
    }
}

async function ReadRequestBody(request) {
    const chunks = [];
    let byteCount = 0;
    let isTooLarge = false;

    for await (const chunk of request) {
        byteCount += chunk.byteLength;
        if (byteCount > MAX_REQUEST_BYTES) {
            isTooLarge = true;
            chunks.length = 0;
            continue;
        }
        chunks.push(chunk);
    }

    if (isTooLarge) {
        throw CreateApiError(413, "Benchmark result request is too large.");
    }

    return Buffer.concat(chunks).toString("utf8");
}

function GetSourceMetadata(projectRoot) {
    try {
        const options = {
            cwd: projectRoot,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
            timeout: 1000,
        };
        const sourceCommit = execFileSync(
            "git",
            ["rev-parse", "HEAD"],
            options,
        ).trim();
        const changes = execFileSync(
            "git",
            [
                "status",
                "--porcelain",
                "--untracked-files=all",
                "--",
                ".",
                ":(exclude)logs/**",
                ":(exclude)benchmark-results/**",
            ],
            options,
        ).trim();

        return {
            sourceCommit: sourceCommit || null,
            sourceDirty: changes.length > 0,
        };
    } catch {
        return { sourceCommit: null, sourceDirty: null };
    }
}

async function WriteUniqueResult(directory, benchmarkId, savedAtUtc, content) {
    const timestamp = savedAtUtc.replace(/:/g, "-");
    let suffix = 1;

    while (true) {
        const numberedSuffix = suffix === 1 ? "" : `-${suffix}`;
        const fileName = `${benchmarkId}_${timestamp}${numberedSuffix}.json`;
        const filePath = path.join(directory, fileName);
        let handle;

        try {
            handle = await fs.open(filePath, "wx");
        } catch (error) {
            if (error.code === "EEXIST") {
                suffix += 1;
                continue;
            }
            throw error;
        }

        let writeError = null;
        try {
            await handle.writeFile(content, "utf8");
            await handle.sync();
        } catch (error) {
            writeError = error;
        } finally {
            await handle.close();
        }

        if (writeError) {
            await fs.rm(filePath, { force: true }).catch(() => {});
            throw writeError;
        }

        return fileName;
    }
}

async function HandleBenchmarkResultRequest(
    request,
    response,
    projectRoot,
) {
    try {
        if (request.method !== "POST") {
            SendJson(response, 405, {
                error: { message: "Method not allowed." },
            });
            return;
        }

        ValidateSameOrigin(request);
        const contentType = request.headers["content-type"]
            ?.split(";", 1)[0]
            .trim()
            .toLowerCase();
        if (contentType !== "application/json") {
            throw CreateApiError(
                415,
                "Benchmark result writes require application/json.",
            );
        }

        let payload;
        try {
            payload = JSON.parse(await ReadRequestBody(request));
        } catch (error) {
            if (error.statusCode) {
                throw error;
            }
            throw CreateApiError(
                400,
                "Benchmark result request body is invalid.",
            );
        }

        const dimension = BENCHMARK_DIMENSION_BY_ID.get(payload?.benchmarkId);
        if (!dimension) {
            throw CreateApiError(400, "Unknown benchmark ID.");
        }
        if (
            !payload.report ||
            typeof payload.report !== "object" ||
            Array.isArray(payload.report)
        ) {
            throw CreateApiError(
                400,
                "Benchmark report must be a JSON object.",
            );
        }

        const savedAtUtc = new Date().toISOString();
        const sourceMetadata = GetSourceMetadata(projectRoot);
        const result = {
            formatVersion: 1,
            benchmarkId: payload.benchmarkId,
            savedAtUtc,
            ...sourceMetadata,
            report: payload.report,
        };
        const directory = path.join(
            projectRoot,
            "benchmark-results",
            "physics",
            "run",
            dimension,
        );
        await fs.mkdir(directory, { recursive: true });
        const content = JSON.stringify(result, null, 2) + "\n";
        const fileName = await WriteUniqueResult(
            directory,
            payload.benchmarkId,
            savedAtUtc,
            content,
        );
        const relativePath = [
            "benchmark-results",
            "physics",
            "run",
            dimension,
            fileName,
        ].join("/");

        SendJson(response, 201, {
            fileName,
            path: relativePath,
            savedAtUtc,
            ...sourceMetadata,
        });
    } catch (error) {
        if ((error.statusCode ?? 500) >= 500) {
            LogBenchmarkResultError(error);
        }
        SendJson(response, error.statusCode ?? 500, {
            error: { message: error.message },
        });
    }
}

module.exports = { HandleBenchmarkResultRequest };
