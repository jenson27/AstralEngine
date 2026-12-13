# 2D Physics Agent Rules

Every agent that works on the 2D physics port follows these rules.

Reference: Box2D v3.2.0 (MIT license), https://github.com/erincatto/box2d/tree/v3.2.0. If the tag does not exist, use the v3.2 release commit. Read the C files that your task lists. Port the algorithms, not the C API. Do not port SIMD, threads, graph coloring, recording, replay, or snapshots.

1. Read AGENTS.md and CONTEXT.md first.
2. Change only the files that your task lists under "Files you own". If you must change another file, or a contract in src/physics/2d/physics-types-2d.js, stop and report why.
3. The simulation plane is XY. Angles are in radians. Counterclockwise is positive. The default gravity is [0, -9.81].
4. Internal vectors are plain {x, y} objects. Rotations are {c, s} (cosine and sine). Transforms are {p, q}. Public results use Vector2 from src/math/vector2.js.
5. Code that runs every step must not allocate. Write into out parameters or reused scratch objects.
6. Pure physics modules throw TypeError or RangeError with sentence-style messages, like the code in src/physics/3d.
7. The same inputs in the same order must give the same outputs. Iterate arrays, or Maps in insertion order. Sort only by keys that do not depend on object identity or time.
8. Put this header at the top of each file that contains ported Box2D code:
   // Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
   // Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
9. Use CRLF line endings and the naming rules in AGENTS.md.
10. Load the tdd skill. The test seams that your task lists are approved. Do not write tests at other seams. Expected values must come from math, physics, or documented Box2D behavior. They must not come from the output of your own code.
11. Run npm test. All old and new tests must pass.
12. Load the requesting-code-review skill before you report that you are done. Report the changed files, the test results, and each place where you did not follow Box2D, with the reason.
13. If Box2D disagrees with these rules or with your task, follow the task and report the difference.
