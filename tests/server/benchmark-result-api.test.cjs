const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const test = require("node:test");
const {
    HandleBenchmarkResultRequest,
} = require("../../server/benchmark-result-api.cjs");

function RunGit(projectRoot, args) {
    return execFileSync("git", args, {
        cwd: projectRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
    }).trim();
}

function CreateRequest(payload, { body, origin = "http://localhost:8000" } = {}) {
    const requestBody =
        body ?? (typeof payload === "string" ? payload : JSON.stringify(payload));
    const request = Readable.from([Buffer.from(requestBody)]);
    request.method = "POST";
    request.headers = {
        host: "localhost:8000",
        origin,
        "content-type": "application/json",
    };
    return request;
}

function CreateResponse() {
    return {
        statusCode: null,
        body: "",
        writeHead(statusCode) {
            this.statusCode = statusCode;
        },
        end(body = "") {
            this.body = body;
        },
    };
}

async function SubmitResult(projectRoot, payload) {
    const request = CreateRequest(payload);
    const response = CreateResponse();
    await HandleBenchmarkResultRequest(request, response, projectRoot);
    return { statusCode: response.statusCode, body: JSON.parse(response.body) };
}

test("saves a 3D benchmark report with metadata under physics runs", async (context) => {
    const projectRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-benchmark-result-"),
    );
    context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));
    const logPath = path.join(projectRoot, "logs", "runtime.txt");
    await fs.mkdir(path.dirname(logPath), { recursive: true });
    await fs.writeFile(path.join(projectRoot, "source.txt"), "source\n");
    await fs.writeFile(logPath, "original log\n");
    RunGit(projectRoot, ["init", "--quiet"]);
    RunGit(projectRoot, ["config", "user.email", "benchmark-test@example.com"]);
    RunGit(projectRoot, ["config", "user.name", "Benchmark Test"]);
    RunGit(projectRoot, ["add", "source.txt", "logs/runtime.txt"]);
    RunGit(projectRoot, ["commit", "--quiet", "-m", "Test benchmark metadata"]);
    const expectedSourceCommit = RunGit(projectRoot, ["rev-parse", "HEAD"]);
    await fs.writeFile(logPath, "updated log\n");
    const report = { scenarios: [{ bodyCount: 16 }] };

    const result = await SubmitResult(projectRoot, {
        benchmarkId: "collision-broadphase",
        report,
    });

    assert.equal(result.statusCode, 201);
    assert.match(result.body.fileName, /^collision-broadphase_.*\.json$/);
    assert.equal(
        result.body.path.startsWith("benchmark-results/physics/run/3d/"),
        true,
    );

    const saved = JSON.parse(
        await fs.readFile(
            path.join(projectRoot, result.body.path),
            "utf8",
        ),
    );
    assert.equal(saved.formatVersion, 1);
    assert.equal(saved.benchmarkId, "collision-broadphase");
    assert.equal(Number.isNaN(Date.parse(saved.savedAtUtc)), false);
    assert.equal(saved.sourceCommit, expectedSourceCommit);
    assert.equal(saved.sourceDirty, false);
    assert.equal(saved.report.scenarios[0].bodyCount, 16);
});

test("saves 2D benchmark reports under physics 2D runs", async (context) => {
    const projectRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-benchmark-2d-result-"),
    );
    context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));

    for (const benchmarkId of [
        "collision-broadphase-2d",
        "query-broadphase-2d",
    ]) {
        const result = await SubmitResult(projectRoot, {
            benchmarkId,
            report: { dimension: "2d", scenarios: [{ bodyCount: 16 }] },
        });

        assert.equal(result.statusCode, 201);
        assert.match(result.body.fileName, new RegExp(`^${benchmarkId}_.*\\.json$`));
        assert.equal(
            result.body.path.startsWith("benchmark-results/physics/run/2d/"),
            true,
        );

        const saved = JSON.parse(
            await fs.readFile(path.join(projectRoot, result.body.path), "utf8"),
        );
        assert.equal(saved.benchmarkId, benchmarkId);
        assert.equal(saved.report.dimension, "2d");
    }
});

test("keeps separate files for repeated benchmark runs", async (context) => {
    const projectRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-benchmark-repeat-"),
    );
    context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));
    const payload = {
        benchmarkId: "query-broadphase",
        report: { queryResultsMatch: true },
    };

    const first = await SubmitResult(projectRoot, payload);
    const second = await SubmitResult(projectRoot, payload);

    assert.equal(first.statusCode, 201);
    assert.equal(second.statusCode, 201);
    assert.equal(first.body.path.startsWith("benchmark-results/physics/run/3d/"), true);
    assert.notEqual(first.body.path, second.body.path);
    assert.equal(
        (await fs.readdir(path.dirname(path.join(projectRoot, first.body.path))))
            .length,
        2,
    );
});

test("rejects unknown benchmark IDs", async (context) => {
    const projectRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-benchmark-invalid-"),
    );
    context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));

    const result = await SubmitResult(projectRoot, {
        benchmarkId: "../other-file",
        report: {},
    });

    assert.equal(result.statusCode, 400);
    assert.match(result.body.error.message, /benchmark/i);
    await assert.rejects(
        fs.access(path.join(projectRoot, "benchmark-results")),
    );
});

test("rejects cross-origin benchmark result writes", async (context) => {
    const projectRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-benchmark-origin-"),
    );
    context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));
    const request = CreateRequest(
        { benchmarkId: "collision-broadphase", report: {} },
        { origin: "http://other.example" },
    );
    const response = CreateResponse();

    await HandleBenchmarkResultRequest(request, response, projectRoot);

    assert.equal(response.statusCode, 403);
    await assert.rejects(
        fs.access(path.join(projectRoot, "benchmark-results")),
    );
});

test("rejects benchmark result requests larger than 10 MiB", async (context) => {
    const projectRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-benchmark-large-"),
    );
    context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));

    const request = CreateRequest(null, {
        body: " ".repeat(10 * 1024 * 1024 + 1),
    });
    const response = CreateResponse();
    await HandleBenchmarkResultRequest(request, response, projectRoot);

    assert.equal(response.statusCode, 413);
    assert.match(JSON.parse(response.body).error.message, /large/i);
});

test("drains oversized request chunks before returning 413", async () => {
    const chunks = [
        Buffer.alloc(10 * 1024 * 1024 + 1, 0x20),
        Buffer.from("{}"),
    ];
    let chunkIndex = 0;
    let chunksRead = 0;
    const request = {
        method: "POST",
        headers: {
            host: "localhost:8000",
            origin: "http://localhost:8000",
            "content-type": "application/json",
        },
        [Symbol.asyncIterator]() {
            return {
                async next() {
                    if (chunkIndex >= chunks.length) {
                        return { done: true };
                    }
                    chunksRead += 1;
                    return {
                        done: false,
                        value: chunks[chunkIndex++],
                    };
                },
                async return() {
                    return { done: true };
                },
            };
        },
    };
    const response = CreateResponse();

    await HandleBenchmarkResultRequest(request, response, "unused-root");

    assert.equal(response.statusCode, 413);
    assert.equal(chunksRead, 2);
});

test("rejects non-JSON media types", async (context) => {
    const projectRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-benchmark-media-type-"),
    );
    context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));
    const request = CreateRequest({
        benchmarkId: "collision-broadphase",
        report: {},
    });
    request.headers["content-type"] = "application/jsonp";
    const response = CreateResponse();

    await HandleBenchmarkResultRequest(request, response, projectRoot);

    assert.equal(response.statusCode, 415);
});
