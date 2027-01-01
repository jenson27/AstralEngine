import assert from "node:assert/strict";
import test from "node:test";

import { AabbMarginFraction2D, MaxAabbMargin2D, SpeculativeDistance2D } from "../../../src/physics/2d/physics-constants-2d.js";
import { CreateBroadphase2D } from "../../../src/physics/2d/collision/physics-broadphase-2d.js";

function MakeAabb() {
    return {
        lowerBound: { x: 0, y: 0 },
        upperBound: { x: 0, y: 0 },
    };
}

function AssertAabbNear(actual, expected) {
    for (const bound of ["lowerBound", "upperBound"]) {
        for (const axis of ["x", "y"]) {
            assert.ok(Math.abs(actual[bound][axis] - expected[bound][axis]) < 1e-12);
        }
    }
}

function MakeCollider(id, bodyType, x, layer = 0, collisionMask = 0xffffffff) {
    return {
        id,
        body: {
            entityId: `entity-${id}`,
            bodyType,
            transform: { p: { x, y: 0 }, q: { c: 1, s: 0 } },
            center: { x, y: 0 },
            localCenter: { x: 0, y: 0 },
            isAwake: true,
        },
        geometry: {
            type: "circle",
            center: { x: 0, y: 0 },
            radius: 0.5,
        },
        layer,
        collisionMask,
        aabb: MakeAabb(),
        fatAabb: MakeAabb(),
        aabbMargin: 0.05,
        proxyKey: -1,
        enlarged: false,
    };
}

test("adds colliders with speculative bounds and body-type margins", () => {
    const broadphase = CreateBroadphase2D();
    const staticCollider = MakeCollider(1, "static", 0);
    const dynamicCollider = MakeCollider(2, "dynamic", 3);

    broadphase.AddCollider(staticCollider);
    broadphase.AddCollider(dynamicCollider);

    assert.deepEqual(staticCollider.aabb, {
        lowerBound: { x: -0.52, y: -0.52 },
        upperBound: { x: 0.52, y: 0.52 },
    });
    assert.deepEqual(staticCollider.fatAabb, {
        lowerBound: { x: -0.54, y: -0.54 },
        upperBound: { x: 0.54, y: 0.54 },
    });
    assert.deepEqual(dynamicCollider.aabb, {
        lowerBound: { x: 2.48, y: -0.52 },
        upperBound: { x: 3.52, y: 0.52 },
    });
    assert.equal(dynamicCollider.fatAabb.lowerBound.x, 2.43);
    assert.ok(Math.abs(dynamicCollider.fatAabb.lowerBound.y + 0.57) < 1e-12);
    assert.equal(dynamicCollider.fatAabb.upperBound.x, 3.57);
    assert.ok(Math.abs(dynamicCollider.fatAabb.upperBound.y - 0.57) < 1e-12);

    const [staticTree, , dynamicTree] = broadphase.GetTrees();
    assert.equal(staticTree.GetProxyCount(), 1);
    assert.equal(dynamicTree.GetProxyCount(), 1);
    assert.deepEqual(staticTree.GetFatAabb(staticCollider.proxyKey), staticCollider.fatAabb);
    assert.deepEqual(dynamicTree.GetFatAabb(dynamicCollider.proxyKey), dynamicCollider.fatAabb);
});

test("reports an overlapping fat-AABB pair once when both proxies move", () => {
    const broadphase = CreateBroadphase2D();
    const dynamicCollider = MakeCollider(2, "dynamic", 0);
    const kinematicCollider = MakeCollider(1, "kinematic", 1.1);
    const pairs = [];

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(kinematicCollider);

    assert.ok(
        dynamicCollider.aabb.upperBound.x < kinematicCollider.aabb.lowerBound.x,
    );
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);

    assert.deepEqual(pairs, [[1, 2]]);

    pairs.length = 0;
    dynamicCollider.body.transform.p.x = 0.1;
    kinematicCollider.body.transform.p.x = 1.2;
    broadphase.MoveCollider(dynamicCollider);
    broadphase.MoveCollider(kinematicCollider);
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);

    assert.deepEqual(pairs, [[1, 2]]);

    pairs.length = 0;
    dynamicCollider.body.transform.p.x = 0;
    kinematicCollider.body.transform.p.x = 3;
    broadphase.MoveCollider(dynamicCollider);
    broadphase.MoveCollider(kinematicCollider);
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);
    assert.deepEqual(pairs, []);

    dynamicCollider.body.transform.p.x = 0.1;
    kinematicCollider.body.transform.p.x = 1.2;
    broadphase.MoveCollider(dynamicCollider);
    broadphase.MoveCollider(kinematicCollider);
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);
    assert.deepEqual(pairs, [[1, 2]]);
});

test("applies mutual layer filters and skips static pairs", () => {
    const broadphase = CreateBroadphase2D();
    const staticA = MakeCollider(1, "static", 0);
    const staticB = MakeCollider(2, "static", 1.1);
    const dynamicCollider = MakeCollider(3, "dynamic", 10, 0, 0);
    const kinematicCollider = MakeCollider(4, "kinematic", 11.1, 1);
    const pairs = [];

    broadphase.AddCollider(staticA);
    broadphase.AddCollider(staticB);
    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(kinematicCollider);
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);

    assert.deepEqual(pairs, []);

    dynamicCollider.collisionMask = 1 << kinematicCollider.layer;
    broadphase.MoveCollider(dynamicCollider);
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);

    assert.deepEqual(pairs, [[3, 4]]);
});

test("keeps contained proxies still on refresh and removes their tree proxy", () => {
    const broadphase = CreateBroadphase2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 1.1);
    const pairs = [];

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);
    assert.deepEqual(pairs, [[1, 2]]);

    pairs.length = 0;
    const [, , dynamicTree] = broadphase.GetTrees();
    const oldFatAabb = {
        lowerBound: { ...dynamicTree.GetFatAabb(dynamicCollider.proxyKey).lowerBound },
        upperBound: { ...dynamicTree.GetFatAabb(dynamicCollider.proxyKey).upperBound },
    };
    dynamicCollider.body.transform.p.x = 0.01;
    broadphase.RefreshCollider(dynamicCollider);

    assert.deepEqual(
        dynamicTree.GetFatAabb(dynamicCollider.proxyKey),
        oldFatAabb,
    );
    broadphase.FindNewPairs((colliderA, colliderB) => {
        pairs.push([colliderA.id, colliderB.id]);
    }, null);
    assert.deepEqual(pairs, []);

    broadphase.RemoveCollider(dynamicCollider);
    assert.equal(dynamicTree.GetProxyCount(), 0);
    assert.equal(dynamicCollider.proxyKey, -1);
    assert.throws(() => broadphase.RemoveCollider(dynamicCollider), RangeError);
});

test("replaces collider and tree fat AABBs when refresh exits old bounds", () => {
    const broadphase = CreateBroadphase2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    broadphase.AddCollider(dynamicCollider);
    const [, , dynamicTree] = broadphase.GetTrees();

    dynamicCollider.body.transform.p.x = 1.2;
    broadphase.RefreshCollider(dynamicCollider);

    const halfSize = 0.5 + SpeculativeDistance2D;
    const margin = Math.min(MaxAabbMargin2D, AabbMarginFraction2D * 0.5);
    const expected = {
        lowerBound: { x: 1.2 - halfSize - margin, y: -halfSize - margin },
        upperBound: { x: 1.2 + halfSize + margin, y: halfSize + margin },
    };
    AssertAabbNear(dynamicCollider.fatAabb, expected);
    assert.deepEqual(dynamicTree.GetFatAabb(dynamicCollider.proxyKey), dynamicCollider.fatAabb);
});

test("keeps a moving circle's fat AABB at its shape size plus margins", () => {
    const broadphase = CreateBroadphase2D();
    const collider = MakeCollider(1, "dynamic", 0);
    broadphase.AddCollider(collider);
    const [, , tree] = broadphase.GetTrees();

    for (let step = 1; step <= 20; step += 1) {
        collider.body.transform.p.y = step;
        broadphase.RefreshCollider(collider);

        const halfSize = 0.5 + SpeculativeDistance2D
            + Math.min(MaxAabbMargin2D, AabbMarginFraction2D * 0.5);
        const expected = {
            lowerBound: { x: -halfSize, y: step - halfSize },
            upperBound: { x: halfSize, y: step + halfSize },
        };
        AssertAabbNear(collider.fatAabb, expected);
        assert.deepEqual(tree.GetFatAabb(collider.proxyKey), collider.fatAabb);
    }
});
