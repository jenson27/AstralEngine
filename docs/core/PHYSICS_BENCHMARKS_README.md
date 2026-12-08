# Physics Benchmarks

## Purpose

The physics benchmark tools compare collision broadphase and query-index strategies in the browser without rendering. They report profiler timings and comparison results; they do not change the default physics strategy. See [Physics 3D](PHYSICS_3D_README.md) and [Profiler](../diagnostics/PROFILER_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `physics-benchmark.js` | Creates benchmark scenes and workloads, summarizes captures, and assesses broadphase results |
| `RunAlternatingPhysicsBenchmarkCaptures()` | Alternates strategy order across repeated captures |
| `collision-broadphase.html` | Compares collision broadphase performance |
| `query-broadphase.html` | Compares raycast, overlap, and shape-cast query performance |
| `SavePhysicsBenchmarkResult()` | Sends a completed report to the local server |
| `HandleBenchmarkResultRequest()` | Validates and saves benchmark reports with source metadata |
| `CreateNeutrophilPhysicsCorrectnessScene()` | Creates the Neutrophil physics correctness fixture |

## Run the browser benchmarks

- Start the local server with `npx pm2 start server.cjs --name astral-engine`
- Open `/src/physics/benchmarks/collision-broadphase.html` for the collision benchmark
- Open `/src/physics/benchmarks/query-broadphase.html` for the query benchmark
- Both pages run the physics engine without a renderer and display progress and the completed JSON report

## Workloads and captures

- Synthetic scenes use `stack`, `sparse`, and `clustered` layouts with `16`, `64`, or `256` dynamic bodies
- Both benchmarks also measure the 200-body performance and physics stress scene documents
- The collision benchmark compares sweep and prune with the dynamic AABB tree for collision broadphase
- The query benchmark keeps collision broadphase on sweep and prune, then compares the two query-index strategies
- Query captures run `256` raycasts, `256` overlaps, and `256` shape casts per workload
- Captures warm up for `60` fixed updates; the collision benchmark samples the next `240` updates, while the query benchmark samples the next `60`
- Each strategy receives five captures per workload; the strategy order alternates between captures
- Reports include p50, p95, and maximum timings, physics counters, dropped simulation time, and query-result parity

## Broadphase recommendation

- `AssessPhysicsBroadphaseBenchmark()` returns a recommendation; it does not select or install a strategy
- The dynamic AABB tree must stay within the sweep-and-prune stack baseline at `16`, `64`, and `256` bodies
- It must be no more than five percent slower in any workload
- It must be at least ten percent faster in a sparse or clustered workload at `64` or `256` bodies and in the 200-body performance scene
- Captures must report no dropped simulation frames or time
- The recommendation is the dynamic AABB tree only when every condition passes; otherwise it remains sweep and prune

## Save benchmark results

- A completed page posts its report as JSON to `/api/benchmark-results`
- The server accepts `collision-broadphase` and `query-broadphase` report IDs and rejects other IDs
- Successful saves create a unique JSON file under `benchmark-results/physics/runs/`
- Each file records format version, benchmark ID, UTC save time, source commit, source dirty state, and report
- Source commit and dirty-state metadata are `null` if Git metadata cannot be read
- The server accepts same-origin requests and limits request bodies to 10 MiB
- Run files are ignored by Git; failed saves show an error and allow a retry

## Neutrophil correctness fixture

- `CreateNeutrophilPhysicsCorrectnessScene()` creates a static ground, a controlled Neutrophil sphere, and a four-box stack
- It adds and initializes `PhysicsSystem3D`, then returns the scene and the player and ground entity IDs
- This helper creates a test fixture; it does not launch a browser benchmark page

## Current scope

- These pages measure CPU physics work and do not measure rendering or GPU time
- The broadphase recommendation does not change the engine's selected default
- Saved reports remain local JSON files; there is no results browser or historical comparison UI

## Source

- `src/physics/benchmarks/physics-benchmark.js`
- `src/physics/benchmarks/physics-benchmark-capture-runner.js`
- `src/physics/benchmarks/benchmark-result-client.js`
- `src/physics/benchmarks/collision-broadphase.html`
- `src/physics/benchmarks/query-broadphase.html`
- `server/benchmark-result-api.cjs`
- `server.cjs`
- `src/games/neutrophil/physics-correctness-baseline.js`
