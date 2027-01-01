import assert from "node:assert/strict";
import test from "node:test";

import { CreateDynamicTree2D } from "../../../src/physics/2d/collision/physics-dynamic-tree-2d.js";

function MakeAabb(lowerX, lowerY, upperX, upperY) {
    return {
        lowerBound: { x: lowerX, y: lowerY },
        upperBound: { x: upperX, y: upperY },
    };
}

function CloneAabb(aabb) {
    return MakeAabb(
        aabb.lowerBound.x,
        aabb.lowerBound.y,
        aabb.upperBound.x,
        aabb.upperBound.y,
    );
}

function Overlaps(a, b) {
    return !(
        a.lowerBound.x > b.upperBound.x ||
        a.lowerBound.y > b.upperBound.y ||
        b.lowerBound.x > a.upperBound.x ||
        b.lowerBound.y > a.upperBound.y
    );
}

function RayHitsAabb(input, aabb) {
    let lower = 0;
    let upper = input.maxFraction;
    for (const axis of ["x", "y"]) {
        const origin = input.origin[axis];
        const translation = input.translation[axis];
        const minimum = aabb.lowerBound[axis];
        const maximum = aabb.upperBound[axis];
        if (translation === 0) {
            if (origin < minimum || origin > maximum) {
                return false;
            }
            continue;
        }

        let first = (minimum - origin) / translation;
        let second = (maximum - origin) / translation;
        if (first > second) {
            [first, second] = [second, first];
        }
        lower = Math.max(lower, first);
        upper = Math.min(upper, second);
        if (lower > upper) {
            return false;
        }
    }
    return upper >= 0 && lower <= input.maxFraction;
}

function CreateRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

function RandomAabb(random) {
    const lowerX = Math.floor(random() * 40) - 20;
    const lowerY = Math.floor(random() * 40) - 20;
    return MakeAabb(
        lowerX,
        lowerY,
        lowerX + random() * 3,
        lowerY + random() * 3,
    );
}

function AddProxy(tree, records, aabb, categoryBits, userData) {
    const proxyId = tree.CreateProxy(aabb, categoryBits, userData);
    records.set(proxyId, {
        aabb: CloneAabb(aabb),
        categoryBits,
        userData,
    });
    return proxyId;
}

function QuerySet(tree, aabb, maskBits) {
    const found = new Set();
    tree.Query(
        aabb,
        maskBits,
        (proxyId) => {
            found.add(proxyId);
            return true;
        },
        null,
    );
    return found;
}

function BruteQuerySet(records, aabb, maskBits) {
    const found = new Set();
    for (const [proxyId, record] of records) {
        if (
            (record.categoryBits & maskBits) !== 0 &&
            Overlaps(record.aabb, aabb)
        ) {
            found.add(proxyId);
        }
    }
    return found;
}

function RaySet(tree, input, maskBits) {
    const found = new Set();
    tree.RayCast(
        input,
        maskBits,
        (subInput, proxyId) => {
            found.add(proxyId);
            return subInput.maxFraction;
        },
        null,
    );
    return found;
}

function BruteRaySet(records, input, maskBits) {
    const found = new Set();
    for (const [proxyId, record] of records) {
        if (
            (record.categoryBits & maskBits) !== 0 &&
            RayHitsAabb(input, record.aabb)
        ) {
            found.add(proxyId);
        }
    }
    return found;
}

function AssertSameSet(actual, expected) {
    assert.deepEqual(
        [...actual].sort((a, b) => a - b),
        [...expected].sort((a, b) => a - b),
    );
}

test("creates, filters, queries, and returns proxy data", () => {
    const tree = CreateDynamicTree2D();
    const records = new Map();
    const first = AddProxy(
        tree,
        records,
        MakeAabb(0, 0, 2, 2),
        1,
        "first",
    );
    AddProxy(tree, records, MakeAabb(2, 1, 4, 3), 2, "second");
    AddProxy(tree, records, MakeAabb(8, 8, 9, 9), 1, "distant");

    assert.equal(tree.GetProxyCount(), 3);
    assert.equal(tree.GetUserData(first), "first");
    AssertSameSet(
        QuerySet(tree, MakeAabb(1, 1, 3, 2), 1),
        new Set([first]),
    );
    tree.Validate();
});

test("stops a query when its callback returns false", () => {
    const tree = CreateDynamicTree2D();
    for (let index = 0; index < 8; index += 1) {
        tree.CreateProxy(MakeAabb(index, 0, index + 1, 1), 1, index);
    }

    let callbackCount = 0;
    tree.Query(
        MakeAabb(-1, -1, 20, 2),
        1,
        () => {
            callbackCount += 1;
            return false;
        },
        null,
    );
    assert.equal(callbackCount, 1);
});

test("clips ray traversal to the callback fraction", () => {
    const tree = CreateDynamicTree2D();
    const nearProxy = tree.CreateProxy(MakeAabb(2, -1, 3, 1), 1, "near");
    const farProxy = tree.CreateProxy(MakeAabb(8, -1, 9, 1), 1, "far");
    const input = {
        origin: { x: 0, y: 0 },
        translation: { x: 10, y: 0 },
        maxFraction: 1,
    };
    const found = [];
    tree.RayCast(
        input,
        1,
        (subInput, proxyId) => {
            found.push([proxyId, subInput.maxFraction]);
            return 0.25;
        },
        null,
    );

    assert.deepEqual(found, [[nearProxy, 1]]);
    assert.equal(found.some(([proxyId]) => proxyId === farProxy), false);
});

test("supports nested queries on the same tree", () => {
    const tree = CreateDynamicTree2D();
    const records = new Map();
    AddProxy(tree, records, MakeAabb(0, 0, 1, 1), 1, "a");
    AddProxy(tree, records, MakeAabb(3, 0, 4, 1), 1, "b");
    AddProxy(tree, records, MakeAabb(6, 0, 7, 1), 1, "c");

    const outer = new Set();
    let nested = null;
    tree.Query(
        MakeAabb(-1, -1, 8, 2),
        1,
        (proxyId) => {
            outer.add(proxyId);
            if (nested === null) {
                nested = QuerySet(tree, MakeAabb(2, -1, 5, 2), 1);
            }
            return true;
        },
        null,
    );

    AssertSameSet(outer, new Set(records.keys()));
    AssertSameSet(
        nested,
        BruteQuerySet(records, MakeAabb(2, -1, 5, 2), 1),
    );
});

test("ShapeCast searches a conservative swept shape AABB", () => {
    const tree = CreateDynamicTree2D();
    const proxyId = tree.CreateProxy(MakeAabb(6, -1, 7, 1), 2, "hit");
    tree.CreateProxy(MakeAabb(6, 3, 7, 4), 2, "miss");
    const found = new Set();
    tree.ShapeCast(
        {
            proxy: {
                points: [{ x: 0, y: 0 }],
                count: 1,
                radius: 0.5,
            },
            translation: { x: 10, y: 0 },
            maxFraction: 1,
            canEncroach: false,
        },
        2,
        (_input, candidate) => {
            found.add(candidate);
            return 1;
        },
        null,
    );
    assert.deepEqual(found, new Set([proxyId]));
});

test("sets the proxy to the supplied AABB on enlargement", () => {
    const tree = CreateDynamicTree2D();
    const proxyId = tree.CreateProxy(MakeAabb(0, 0, 4, 4), 1, null);
    tree.CreateProxy(MakeAabb(10, 10, 11, 11), 1, null);

    tree.EnlargeProxy(proxyId, MakeAabb(2, 1, 6, 3));

    assert.deepEqual(tree.GetFatAabb(proxyId), MakeAabb(2, 1, 6, 3));
    assert.deepEqual(QuerySet(tree, MakeAabb(0, 0, 1, 1), 1), new Set());
    tree.Validate();
});

test("shrinks a leaf and validates its ancestors", () => {
    const tree = CreateDynamicTree2D();
    const proxyId = tree.CreateProxy(MakeAabb(0, 0, 2, 2), 1, null);
    for (let index = 1; index < 8; index += 1) {
        tree.CreateProxy(MakeAabb(index * 4, 0, index * 4 + 2, 2), 1, null);
    }

    const smaller = MakeAabb(0.5, 0.5, 1.5, 1.5);
    tree.EnlargeProxy(proxyId, smaller);

    assert.deepEqual(tree.GetFatAabb(proxyId), smaller);
    tree.Validate();
});

test("matches brute-force query and ray results through random tree changes", () => {
    const random = CreateRandom(0x4a17c9e3);
    const tree = CreateDynamicTree2D();
    const records = new Map();

    for (let index = 0; index < 64; index += 1) {
        AddProxy(
            tree,
            records,
            RandomAabb(random),
            1 << (index % 4),
            "proxy-" + index,
        );
    }
    tree.Validate();

    const AssertRandomResults = () => {
        for (let index = 0; index < 24; index += 1) {
            const queryAabb = RandomAabb(random);
            const maskBits = 1 << Math.floor(random() * 4);
            AssertSameSet(
                QuerySet(tree, queryAabb, maskBits),
                BruteQuerySet(records, queryAabb, maskBits),
            );

            const ray = {
                origin: { x: random() * 50 - 25, y: random() * 50 - 25 },
                translation: { x: random() * 40 - 20, y: random() * 40 - 20 },
                maxFraction: 1,
            };
            AssertSameSet(
                RaySet(tree, ray, maskBits),
                BruteRaySet(records, ray, maskBits),
            );
        }
    };
    AssertRandomResults();

    const proxyIds = [...records.keys()];
    for (let index = 0; index < 24; index += 1) {
        const proxyId = proxyIds[Math.floor(random() * proxyIds.length)];
        const aabb = RandomAabb(random);
        tree.MoveProxy(proxyId, aabb);
        records.get(proxyId).aabb = CloneAabb(aabb);
    }
    tree.Validate();
    AssertRandomResults();

    for (let index = 0; index < 32; index += 1) {
        const proxyId = proxyIds[Math.floor(random() * proxyIds.length)];
        const aabb = RandomAabb(random);
        if (index % 2 === 0) {
            tree.EnlargeProxy(proxyId, aabb);
        } else {
            tree.MoveProxy(proxyId, aabb);
        }
        records.get(proxyId).aabb = CloneAabb(aabb);
        tree.Validate();
        AssertRandomResults();
    }

    for (let index = 0; index < 24; index += 1) {
        const proxyId = proxyIds[Math.floor(random() * proxyIds.length)];
        const aabb = records.get(proxyId).aabb;
        const smaller = MakeAabb(
            aabb.lowerBound.x * 0.75 + aabb.upperBound.x * 0.25,
            aabb.lowerBound.y * 0.75 + aabb.upperBound.y * 0.25,
            aabb.lowerBound.x * 0.25 + aabb.upperBound.x * 0.75,
            aabb.lowerBound.y * 0.25 + aabb.upperBound.y * 0.75,
        );
        tree.EnlargeProxy(proxyId, smaller);
        records.get(proxyId).aabb = CloneAabb(smaller);
        tree.Validate();
        AssertRandomResults();
    }

    for (const proxyId of proxyIds.filter((_id, index) => index % 3 === 0)) {
        tree.DestroyProxy(proxyId);
        records.delete(proxyId);
    }
    tree.Validate();
    AssertRandomResults();
});
