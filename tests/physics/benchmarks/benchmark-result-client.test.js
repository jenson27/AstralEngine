import assert from "node:assert/strict";
import test from "node:test";
import { SavePhysicsBenchmarkResult } from "../../../src/physics/benchmarks/benchmark-result-client.js";

test("sends a completed report and returns its saved path", async (context) => {
    const originalFetch = globalThis.fetch;
    context.after(() => {
        globalThis.fetch = originalFetch;
    });

    globalThis.fetch = async (url, options) => {
        assert.equal(url, "/api/benchmark-results");
        assert.equal(options.method, "POST");
        assert.equal(options.headers["Content-Type"], "application/json");
        assert.deepEqual(JSON.parse(options.body), {
            benchmarkId: "collision-broadphase",
            report: { scenarios: [] },
        });
        return new Response(
            JSON.stringify({
                fileName: "collision-broadphase_run.json",
                path: "benchmark-results/physics/run/3d/collision-broadphase_run.json",
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
        );
    };

    const result = await SavePhysicsBenchmarkResult(
        "collision-broadphase",
        { scenarios: [] },
    );

    assert.equal(
        result.path,
        "benchmark-results/physics/run/3d/collision-broadphase_run.json",
    );
});

test("reports server errors while saving a benchmark result", async (context) => {
    const originalFetch = globalThis.fetch;
    context.after(() => {
        globalThis.fetch = originalFetch;
    });

    globalThis.fetch = async () =>
        new Response(
            JSON.stringify({
                error: { message: "Benchmark result request is too large." },
            }),
            { status: 413, headers: { "Content-Type": "application/json" } },
        );

    await assert.rejects(
        SavePhysicsBenchmarkResult("query-broadphase", {}),
        /too large/i,
    );
});
