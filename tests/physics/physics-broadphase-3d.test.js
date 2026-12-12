import assert from "node:assert/strict";
import test from "node:test";
import {
    CreateDynamicAabbTreeBroadphase,
    CreateSweepAndPruneBroadphase,
} from "../../src/physics/3d/collision/physics-broadphase-3d.js";
import { Vector3 } from "../../src/math/vector3.js";

function CreateProxy(
    entityId,
    {
        bodyType = "dynamic",
        minimum = [0, 0, 0],
        maximum = [1, 1, 1],
        collider = {},
    } = {},
) {
    return {
        body: { entityId, bodyType },
        collider: {
            shape: "box",
            layer: 0,
            collisionMask: 0xffffffff,
            isTrigger: false,
            ...collider,
        },
        colliderIndex: 0,
        minimum: Vector3.FromArray(minimum),
        maximum: Vector3.FromArray(maximum),
    };
}

function PairIds(pairs) {
    return pairs.map(([left, right]) => [
        left.body.entityId,
        right.body.entityId,
    ]);
}

test("dynamic tree omits pairs when current bounds separate inside fat bounds", () => {
    const broadphase = CreateDynamicAabbTreeBroadphase();
    const first = CreateProxy("a");
    const nearby = CreateProxy("b", {
        bodyType: "static",
        minimum: [1.15, 0, 0],
        maximum: [2.15, 1, 1],
    });

    assert.deepEqual(PairIds(broadphase.FindPairs([first, nearby])), []);

    const movedWithinFatBounds = CreateProxy("b", {
        bodyType: "static",
        minimum: [1.2, 0, 0],
        maximum: [2.2, 1, 1],
    });
    assert.deepEqual(
        PairIds(broadphase.FindPairs([first, movedWithinFatBounds])),
        [],
    );

    const movedOutsideFatBounds = CreateProxy("b", {
        bodyType: "static",
        minimum: [4, 0, 0],
        maximum: [5, 1, 1],
    });
    assert.deepEqual(
        PairIds(broadphase.FindPairs([first, movedOutsideFatBounds])),
        [],
    );
});

test("broadphases report pairs only when current bounds touch", () => {
    const tree = CreateDynamicAabbTreeBroadphase();
    const sweep = CreateSweepAndPruneBroadphase();
    const first = CreateProxy("a");
    const separated = CreateProxy("b", {
        bodyType: "static",
        minimum: [1.05, 0, 0],
        maximum: [2.05, 1, 1],
    });

    assert.deepEqual(PairIds(tree.FindPairs([first, separated])), []);
    assert.deepEqual(PairIds(sweep.FindPairs([first, separated])), []);

    const touching = CreateProxy("b", {
        bodyType: "static",
        minimum: [1, 0, 0],
        maximum: [2, 1, 1],
    });
    assert.deepEqual(PairIds(tree.FindPairs([first, touching])), [["a", "b"]]);
    assert.deepEqual(PairIds(sweep.FindPairs([first, touching])), [["a", "b"]]);

    assert.deepEqual(PairIds(tree.FindPairs([first, separated])), []);
    assert.deepEqual(PairIds(sweep.FindPairs([first, separated])), []);
    assert.deepEqual(PairIds(tree.FindPairs([first, touching])), [["a", "b"]]);
    assert.deepEqual(PairIds(sweep.FindPairs([first, touching])), [["a", "b"]]);
});

test("dynamic tree refreshes cached pairs when filters change", () => {
    const broadphase = CreateDynamicAabbTreeBroadphase();
    const first = CreateProxy("a");
    const second = CreateProxy("b", { bodyType: "static" });

    assert.deepEqual(PairIds(broadphase.FindPairs([first, second])), [
        ["a", "b"],
    ]);

    const filteredSecond = CreateProxy("b", {
        bodyType: "static",
        collider: { collisionMask: 0 },
    });
    assert.deepEqual(
        PairIds(broadphase.FindPairs([first, filteredSecond])),
        [],
    );
});

test("dynamic tree refreshes eligibility when a proxy changes body type", () => {
    const broadphase = CreateDynamicAabbTreeBroadphase();
    const first = CreateProxy("a", { bodyType: "static" });
    const second = CreateProxy("b", { bodyType: "static" });

    assert.deepEqual(PairIds(broadphase.FindPairs([first, second])), []);

    const dynamicSecond = CreateProxy("b");
    assert.deepEqual(
        PairIds(broadphase.FindPairs([first, dynamicSecond])),
        [["a", "b"]],
    );
});

test("dynamic tree detects body type and collider replacements on reused proxies", () => {
    const broadphase = CreateDynamicAabbTreeBroadphase();
    const first = CreateProxy("a", { bodyType: "static" });
    const second = CreateProxy("b", { bodyType: "static" });

    assert.deepEqual(PairIds(broadphase.FindPairs([first, second])), []);

    first.body.bodyType = "dynamic";
    assert.deepEqual(PairIds(broadphase.FindPairs([first, second])), [
        ["a", "b"],
    ]);

    second.collider = { ...second.collider, collisionMask: 0 };
    assert.deepEqual(PairIds(broadphase.FindPairs([first, second])), []);
});

test("dynamic tree preserves SAP pair order and removes inactive pairs", () => {
    const proxies = [
        CreateProxy("c", {
            minimum: [4, 0, 0],
            maximum: [5, 1, 1],
        }),
        CreateProxy("b", {
            bodyType: "static",
            minimum: [0.5, 0, 0],
            maximum: [1.5, 1, 1],
        }),
        CreateProxy("a"),
        CreateProxy("d", {
            bodyType: "kinematic",
            minimum: [8, 0, 0],
            maximum: [9, 1, 1],
        }),
    ];
    const expected = PairIds(
        CreateSweepAndPruneBroadphase().FindPairs(proxies),
    );
    const broadphase = CreateDynamicAabbTreeBroadphase();

    assert.deepEqual(PairIds(broadphase.FindPairs(proxies)), expected);
    assert.deepEqual(
        PairIds(broadphase.FindPairs([...proxies].reverse())),
        expected,
    );
    assert.deepEqual(PairIds(broadphase.FindPairs([proxies[0], proxies[3]])), []);
});

test("dynamic tree queries only exact proxy bounds", () => {
    const broadphase = CreateDynamicAabbTreeBroadphase();
    broadphase.SynchronizeProxies([CreateProxy("a")]);

    assert.deepEqual(
        broadphase.QueryAabb({
            minimum: new Vector3(1.05, 0, 0),
            maximum: new Vector3(1.2, 1, 1),
        }),
        [],
    );
});
test("broadphases reuse caller pair arrays and clear stale pairs", () => {
    for (const createBroadphase of [
        CreateSweepAndPruneBroadphase,
        CreateDynamicAabbTreeBroadphase,
    ]) {
        const broadphase = createBroadphase();
        const pairBuffer = { items: [], slots: [] };
        const first = CreateProxy("a");
        const second = CreateProxy("b", {
            bodyType: "static",
            minimum: [0.5, 0, 0],
            maximum: [1.5, 1, 1],
        });
        const firstPairs = broadphase.FindPairs(
            [first, second],
            null,
            pairBuffer,
        );
        const firstPair = firstPairs[0];

        assert.strictEqual(firstPairs, pairBuffer.items);
        assert.deepEqual(PairIds(firstPairs), [["a", "b"]]);

        const movedSecond = CreateProxy("b", {
            bodyType: "static",
            minimum: [0.6, 0, 0],
            maximum: [1.6, 1, 1],
        });
        const retainedPairs = broadphase.FindPairs(
            [first, movedSecond],
            null,
            pairBuffer,
        );

        assert.strictEqual(retainedPairs, firstPairs);
        assert.strictEqual(retainedPairs[0], firstPair);
        assert.deepEqual(PairIds(retainedPairs), [["a", "b"]]);

        const separatedSecond = CreateProxy("b", {
            bodyType: "static",
            minimum: [4, 0, 0],
            maximum: [5, 1, 1],
        });
        const clearedPairs = broadphase.FindPairs(
            [first, separatedSecond],
            null,
            pairBuffer,
        );

        assert.strictEqual(clearedPairs, firstPairs);
        assert.deepEqual(clearedPairs, []);
    }
});
