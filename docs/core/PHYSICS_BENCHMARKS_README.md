# Physics Benchmarks

## Purpose

The browser benchmark pages measure CPU physics work without rendering. The 3D pages compare collision broadphase and query-index strategies. The 2D pages measure the current 2D physics implementation because its broadphase has no selectable strategy. Reports include profiler timings and workload results. A benchmark does not change the engine's default physics behavior. See [Physics 2D](PHYSICS_2D_README.md), [Physics 3D](PHYSICS_3D_README.md), and [Profiler](../diagnostics/PROFILER_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `src/physics/benchmarks/3d/physics-benchmark.js` | Creates 3D benchmark scenes and workloads, summarizes captures, and assesses broadphase results |
| `src/physics/benchmarks/2d/physics-benchmark-2d.js` | Creates 2D benchmark scenes and query workloads, runs captures, and summarizes results |
| `RunAlternatingPhysicsBenchmarkCaptures()` | Alternates strategy order across repeated captures; the 2D runner uses one current implementation |
| `src/physics/benchmarks/3d/collision-broadphase.html` | Compares 3D collision broadphase performance |
| `src/physics/benchmarks/3d/query-broadphase.html` | Compares 3D raycast, overlap, and shape-cast query strategies |
| `src/physics/benchmarks/2d/collision-broadphase-2d.html` | Measures 2D fixed-step collision performance |
| `src/physics/benchmarks/2d/query-broadphase-2d.html` | Measures 2D raycast, overlap, and shape-cast performance |
| `src/physics/benchmarks/benchmark-result-client.js` | Sends a completed report to the local server |
| `server/benchmark-result-api.cjs` | Validates and saves reports with source metadata |

## Run the browser benchmarks

- Start the local server with `npx pm2 start server.cjs --name astral-engine`
- Open `/src/physics/benchmarks/3d/collision-broadphase.html` or `/src/physics/benchmarks/3d/query-broadphase.html` for 3D comparisons
- Open `/src/physics/benchmarks/2d/collision-broadphase-2d.html` or `/src/physics/benchmarks/2d/query-broadphase-2d.html` for 2D measurements
- The pages run the physics engine without a renderer, display progress and the completed JSON report, and save the report automatically

## Workloads and captures

- 3D synthetic scenes use `stack`, `sparse`, and `clustered` layouts with `16`, `64`, or `256` dynamic bodies
- 3D pages also measure the 200-body performance and physics stress scene documents
- 2D pages generate `stack`, `sparse`, and `clustered` layouts with `16`, `64`, or `256` dynamic bodies, plus one 200-body clustered workload
- 2D stacks use circles; sparse and clustered layouts alternate circles and boxes. Sparse layouts include static obstacles and every layout has a static ground
- 3D collision compares sweep and prune with the dynamic AABB tree. 3D query captures keep collision broadphase on sweep and prune and compare query-index strategies
- 2D pages measure the current implementation. They report body and collider counts, stage timings, query timings, and query hit counts. They do not add counters to the 2D runtime
- 3D and 2D query captures run `256` raycasts, `256` overlaps, and `256` shape casts per workload
- Captures warm up for `60` fixed updates. Collision captures sample the next `240` updates; query captures sample the next `60`
- Each workload receives five captures. The 3D pages alternate strategy order between captures
- Reports include p50, p95, and maximum timings. The 3D reports also include physics counters, dropped simulation time, and query-result parity

## 3D broadphase recommendation

- `AssessPhysicsBroadphaseBenchmark()` returns a recommendation; it does not select or install a strategy
- The dynamic AABB tree must stay within the sweep-and-prune stack baseline at `16`, `64`, and `256` bodies
- It must be no more than five percent slower in any workload
- It must be at least ten percent faster in a sparse or clustered workload at `64` or `256` bodies and in the 200-body performance scene
- Captures must report no dropped simulation frames or time
- The recommendation is the dynamic AABB tree only when every condition passes; otherwise it remains sweep and prune

## Save benchmark results

- A completed page posts its report as JSON to `/api/benchmark-results`
- The server accepts `collision-broadphase` and `query-broadphase` for 3D, and `collision-broadphase-2d` and `query-broadphase-2d` for 2D
- Successful saves create a unique JSON file under `benchmark-results/physics/run/3d/` or `benchmark-results/physics/run/2d/`
- Existing 3D reports are stored under `benchmark-results/physics/run/3d/`
- Each file records format version, benchmark ID, UTC save time, source commit, source dirty state, and report
- Source commit and dirty-state metadata are `null` if Git metadata cannot be read
- The server accepts same-origin requests and limits request bodies to 10 MiB
- Run files are ignored by Git; failed saves show an error and allow a retry

## Current scope

- These pages measure CPU physics work and do not measure rendering or GPU time
- 2D results describe one implementation; they do not compare alternate broadphase strategies
- The 3D broadphase recommendation does not change the engine's selected default
- Saved reports remain local JSON files; there is no results browser or historical comparison UI

## Source

- `src/physics/benchmarks/3d/physics-benchmark.js`
- `src/physics/benchmarks/2d/physics-benchmark-2d.js`
- `src/physics/benchmarks/physics-benchmark-capture-runner.js`
- `src/physics/benchmarks/benchmark-result-client.js`
- `src/physics/benchmarks/3d/collision-broadphase.html`
- `src/physics/benchmarks/3d/query-broadphase.html`
- `src/physics/benchmarks/2d/collision-broadphase-2d.html`
- `src/physics/benchmarks/2d/query-broadphase-2d.html`
- `server/benchmark-result-api.cjs`
- `server.cjs`
