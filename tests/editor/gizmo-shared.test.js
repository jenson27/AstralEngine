import assert from "node:assert/strict";
import test from "node:test";
import { RequireGizmoAxis } from "../../src/editor/viewport/gizmo-shared.js";

test("RequireGizmoAxis accepts the center handle only when enabled", () => {
    assert.throws(
        () => RequireGizmoAxis(3, "Editor scale gizmo"),
        {
            name: "RangeError",
            message: "Editor scale gizmo axis must be null, 0, 1, or 2.",
        },
    );
    assert.doesNotThrow(() =>
        RequireGizmoAxis(3, "Editor scale gizmo", { allowCenter: true }),
    );
});
