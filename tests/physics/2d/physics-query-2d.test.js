import assert from "node:assert/strict";
import test from "node:test";

import { Vector2 } from "../../../src/math/vector2.js";
import { BuildColliderGeometry2D, ComputeShapeAabb2D } from "../../../src/physics/2d/shapes/physics-geometry-2d.js";
import { NormalizeColliderShape2D } from "../../../src/physics/2d/physics-collider-rules-2d.js";
import { CreateDynamicTree2D } from "../../../src/physics/2d/collision/physics-dynamic-tree-2d.js";
import {
    OverlapPhysics2D,
    RaycastPhysics2D,
    ShapeCastPhysics2D,
} from "../../../src/physics/2d/query/physics-query-2d.js";

function CreateAabb() {
    return {
        lowerBound: { x: 0, y: 0 },
        upperBound: { x: 0, y: 0 },
    };
}

function AddCollider(tree, { entityId, shape, position = [0, 0], rotation = 0, colliderIndex = 0 }) {
    const definition = NormalizeColliderShape2D(shape);
    const geometry = BuildColliderGeometry2D(definition);
    const body = {
        entityId,
        transform: {
            p: { x: position[0], y: position[1] },
            q: { c: Math.cos(rotation), s: Math.sin(rotation) },
        },
    };
    const collider = {
        id: colliderIndex,
        body,
        colliderIndex,
        definition,
        geometry,
        isTrigger: definition.isTrigger,
        layer: definition.layer,
        collisionMask: definition.collisionMask,
    };
    const aabb = ComputeShapeAabb2D(geometry, body.transform, CreateAabb());
    tree.CreateProxy(aabb, (1 << collider.layer) >>> 0, collider);
    return collider;
}

test("raycast returns the nearer circle at its analytic distance", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "far",
        position: [3, 0],
        shape: { shape: "circle", radius: 1 },
    });
    AddCollider(tree, {
        entityId: "near",
        position: [0, 0],
        shape: { shape: "circle", radius: 1 },
    });

    const hit = RaycastPhysics2D([tree], {
        origin: new Vector2(-5, 0),
        direction: [2, 0],
        maxDistance: 20,
    });

    assert.equal(hit.entityId, "near");
    assert.equal(hit.distance, 4);
    assert.deepEqual(hit.point, new Vector2(-1, 0));
    assert.deepEqual(hit.normal, new Vector2(-1, 0));
    assert.equal(hit.isTrigger, false);
});

test("raycast returns null when the ray misses", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "target",
        shape: { shape: "circle", radius: 1 },
    });

    const hit = RaycastPhysics2D([tree], {
        origin: [-5, 4],
        direction: [1, 0],
        maxDistance: 10,
    });

    assert.equal(hit, null);
});

test("raycast respects maxDistance", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "target",
        shape: { shape: "circle", radius: 1 },
    });

    const hit = RaycastPhysics2D([tree], {
        origin: [-5, 0],
        direction: [1, 0],
        maxDistance: 3,
    });

    assert.equal(hit, null);
});

test("raycast filters by layerMask", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "target",
        shape: { shape: "circle", radius: 1, layer: 2 },
    });

    const hit = RaycastPhysics2D([tree], {
        origin: [-5, 0],
        direction: [1, 0],
        maxDistance: 10,
        layerMask: 1 << 1,
    });

    assert.equal(hit, null);
});

test("raycast skips triggers by default and includes them on request", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "trigger",
        shape: { shape: "circle", radius: 1, isTrigger: true },
    });

    const options = {
        origin: [-5, 0],
        direction: [1, 0],
        maxDistance: 10,
    };

    assert.equal(RaycastPhysics2D([tree], options), null);
    const hit = RaycastPhysics2D([tree], {
        ...options,
        includeTriggers: true,
    });
    assert.equal(hit.entityId, "trigger");
    assert.equal(hit.isTrigger, true);
});

test("raycast skips ignoreEntityId", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "ignored",
        shape: { shape: "circle", radius: 1 },
    });
    AddCollider(tree, {
        entityId: "farther",
        position: [3, 0],
        shape: { shape: "circle", radius: 1 },
    });

    const hit = RaycastPhysics2D([tree], {
        origin: [-5, 0],
        direction: [1, 0],
        maxDistance: 10,
        ignoreEntityId: "ignored",
    });

    assert.equal(hit.entityId, "farther");
    assert.equal(hit.distance, 7);
});

test("overlap returns colliders sorted by entity ID and collider index", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "zeta",
        shape: { shape: "circle", radius: 1 },
    });
    AddCollider(tree, {
        entityId: "alpha",
        colliderIndex: 2,
        shape: { shape: "circle", radius: 1 },
    });
    AddCollider(tree, {
        entityId: "alpha",
        colliderIndex: 0,
        shape: { shape: "circle", radius: 1 },
    });

    const hits = OverlapPhysics2D([tree], {
        shape: { shape: "circle", radius: 0.25 },
        position: [0, 0],
    });

    assert.deepEqual(
        hits.map(({ entityId, colliderIndex }) => [entityId, colliderIndex]),
        [["alpha", 0], ["alpha", 2], ["zeta", 0]],
    );
    assert.ok(hits.every((hit) => hit.distance === 0));
    assert.ok(hits.every((hit) => hit.point instanceof Vector2));
    assert.ok(hits.every((hit) => hit.normal instanceof Vector2));
});

test("overlap applies the query box rotation", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "above",
        position: [0, 1.5],
        shape: { shape: "circle", radius: 0.1 },
    });

    const hits = OverlapPhysics2D([tree], {
        shape: { shape: "box", halfExtents: [2, 0.25], radius: 0 },
        position: [0, 0],
        rotation: Math.PI / 2,
    });

    assert.deepEqual(hits.map((hit) => hit.entityId), ["above"]);
});

test("overlap finds colliders within the 3D tolerance", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "near-touching",
        position: [2.0000005, 0],
        shape: { shape: "circle", radius: 1 },
    });

    const hits = OverlapPhysics2D([tree], {
        shape: { shape: "circle", radius: 1 },
        position: [0, 0],
    });

    assert.deepEqual(hits.map((hit) => hit.entityId), ["near-touching"]);
});

test("circle shape cast returns the analytic distance to a box", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "box",
        shape: { shape: "box", halfExtents: [0.5, 0.5], radius: 0 },
    });

    const hit = ShapeCastPhysics2D([tree], {
        shape: { shape: "circle", radius: 0.5 },
        position: [-3, 0],
        displacement: [4, 0],
    });

    assert.equal(hit.entityId, "box");
    assert.ok(Math.abs(hit.distance - 2) <= 0.01);
    assert.ok(hit.point instanceof Vector2);
    assert.ok(hit.normal instanceof Vector2);
});

test("shape cast breaks equal-distance ties by entity ID", () => {
    const tree = CreateDynamicTree2D();
    AddCollider(tree, {
        entityId: "zeta",
        shape: { shape: "box", halfExtents: [0.5, 0.5], radius: 0 },
    });
    AddCollider(tree, {
        entityId: "alpha",
        shape: { shape: "box", halfExtents: [0.5, 0.5], radius: 0 },
    });

    const hit = ShapeCastPhysics2D([tree], {
        shape: { shape: "circle", radius: 0.5 },
        position: [-3, 0],
        displacement: [4, 0],
    });

    assert.equal(hit.entityId, "alpha");
});
