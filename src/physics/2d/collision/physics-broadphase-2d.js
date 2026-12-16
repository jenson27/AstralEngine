// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import {
    AabbContains2D,
    AabbOverlaps2D,
} from "../physics-math-2d.js";
import {
    ComputeAabbMargin2D,
    ComputeShapeAabb2D,
} from "../shapes/physics-geometry-2d.js";
import { SpeculativeDistance2D } from "../physics-constants-2d.js";
import { CreateAabb2D } from "../physics-types-2d.js";
import { CreateDynamicTree2D } from "./physics-dynamic-tree-2d.js";
import { GetContactOrder2D } from "./physics-manifold-2d.js";

const TreeIndex = Object.freeze({
    static: 0,
    kinematic: 1,
    dynamic: 2,
});
const SupportedGeometryTypes = Object.freeze({
    circle: true,
    capsule: true,
    segment: true,
    polygon: true,
});
const AllTreeIndices = [0, 1, 2];
const StaticQueryIndices = [1, 2];

function ExpandAabb2D(aabb, margin, out) {
    out.lowerBound.x = aabb.lowerBound.x - margin;
    out.lowerBound.y = aabb.lowerBound.y - margin;
    out.upperBound.x = aabb.upperBound.x + margin;
    out.upperBound.y = aabb.upperBound.y + margin;
}

function ValidateColliderObject(collider) {
    if (collider === null || typeof collider !== "object") {
        throw new TypeError("Collider must be an object.");
    }
}

function ValidateColliderId(collider) {
    if (!Number.isSafeInteger(collider.id) || collider.id < 0) {
        throw new RangeError("Collider ID must be a non-negative safe integer.");
    }
}

function ValidateColliderBodyType(collider) {
    if (
        collider.body === null ||
        typeof collider.body !== "object" ||
        !Object.hasOwn(TreeIndex, collider.body.bodyType)
    ) {
        throw new TypeError("Collider body type is not supported.");
    }
}

function ValidateColliderTransform(collider) {
    const transform = collider.body.transform;
    if (
        transform === null ||
        typeof transform !== "object" ||
        transform.p === null ||
        typeof transform.p !== "object" ||
        transform.q === null ||
        typeof transform.q !== "object"
    ) {
        throw new TypeError("Collider body must have a world transform.");
    }
    if (
        !Number.isFinite(transform.p.x) ||
        !Number.isFinite(transform.p.y) ||
        !Number.isFinite(transform.q.c) ||
        !Number.isFinite(transform.q.s)
    ) {
        throw new RangeError("Collider transform values must be finite.");
    }
}

function ValidateColliderGeometry(collider) {
    if (
        collider.geometry === null ||
        typeof collider.geometry !== "object" ||
        !Object.hasOwn(SupportedGeometryTypes, collider.geometry.type)
    ) {
        throw new TypeError("Collider geometry is not supported.");
    }
}

function ValidateColliderLayer(collider) {
    if (!Number.isInteger(collider.layer) || collider.layer < 0 || collider.layer > 31) {
        throw new RangeError("Collider layer must be an integer from 0 to 31.");
    }
}

function ValidateColliderCollisionMask(collider) {
    if (
        !Number.isInteger(collider.collisionMask) ||
        collider.collisionMask < 0 ||
        collider.collisionMask > 0xffffffff
    ) {
        throw new RangeError("Collider collision mask must be an unsigned 32-bit integer.");
    }
}

function ValidateColliderEntityId(collider) {
    if (
        typeof collider.body.entityId !== "string" &&
        typeof collider.body.entityId !== "number"
    ) {
        throw new TypeError("Collider body must have a string or number entity ID.");
    }
}

function ValidateCollider(collider) {
    ValidateColliderObject(collider);
    ValidateColliderId(collider);
    ValidateColliderBodyType(collider);
    ValidateColliderTransform(collider);
    ValidateColliderGeometry(collider);
    ValidateColliderLayer(collider);
    ValidateColliderCollisionMask(collider);
    ValidateColliderEntityId(collider);
}

export function CreateBroadphase2D() {
    const trees = [
        CreateDynamicTree2D(),
        CreateDynamicTree2D(),
        CreateDynamicTree2D(),
    ];
    const moveBuffer = [];
    const bufferedColliderIds = new Set();
    const colliderById = new Map();
    const treeByCollider = new Map();
    const pairBuckets = new Map();
    const pairBucketList = [];
    const candidatePairs = [];
    const pairRecordPool = [];
    const queryContext = { movedCollider: null };
    const previousFatAabb = CreateAabb2D();
    let findingPairs = false;

    function ComputeAabb(collider) {
        collider.aabb ??= CreateAabb2D();
        collider.fatAabb ??= CreateAabb2D();
        collider.aabbMargin = ComputeAabbMargin2D(collider.geometry);
        ComputeShapeAabb2D(collider.geometry, collider.body.transform, collider.aabb);
        ExpandAabb2D(
            collider.aabb,
            SpeculativeDistance2D,
            collider.aabb,
        );
    }

    function ComputeFatAabb(collider) {
        const margin = collider.body.bodyType === "static"
            ? SpeculativeDistance2D
            : collider.aabbMargin;
        ExpandAabb2D(collider.aabb, margin, collider.fatAabb);
    }

    function ComputeBounds(collider) {
        ComputeAabb(collider);
        ComputeFatAabb(collider);
    }

    function BufferMove(collider) {
        if (bufferedColliderIds.has(collider.id)) {
            return;
        }
        bufferedColliderIds.add(collider.id);
        moveBuffer.push(collider);
    }

    function GetPairRecord(colliderA, colliderB) {
        const lower = colliderA.id < colliderB.id ? colliderA : colliderB;
        const higher = lower === colliderA ? colliderB : colliderA;
        let bucket = pairBuckets.get(lower.id);
        if (!bucket) {
            bucket = new Map();
            pairBuckets.set(lower.id, bucket);
            pairBucketList.push(bucket);
        }
        let record = bucket.get(higher.id);
        if (record) {
            return record;
        }

        record = pairRecordPool.pop() ?? { colliderA: null, colliderB: null };
        record.colliderA = lower;
        record.colliderB = higher;
        bucket.set(higher.id, record);
        candidatePairs.push(record);
        return record;
    }

    function RemovePairBucket(lowerId, bucket) {
        pairBuckets.delete(lowerId);
        for (let index = 0; index < pairBucketList.length; index += 1) {
            if (pairBucketList[index] === bucket) {
                pairBucketList.splice(index, 1);
                return;
            }
        }
    }

    function ClearPairCandidates() {
        for (let index = 0; index < pairBucketList.length; index += 1) {
            pairBucketList[index].clear();
        }
        for (let index = 0; index < candidatePairs.length; index += 1) {
            const record = candidatePairs[index];
            record.colliderA = null;
            record.colliderB = null;
            pairRecordPool.push(record);
        }
        candidatePairs.length = 0;
    }

    function CanPair(colliderA, colliderB) {
        if (
            colliderA === colliderB ||
            colliderA.body.entityId === colliderB.body.entityId ||
            (
                colliderA.body.bodyType === "static" &&
                colliderB.body.bodyType === "static"
            ) ||
            !AabbOverlaps2D(colliderA.fatAabb, colliderB.fatAabb)
        ) {
            return false;
        }

        const layerBitA = (1 << colliderA.layer) >>> 0;
        const layerBitB = (1 << colliderB.layer) >>> 0;
        if (
            ((colliderA.collisionMask >>> 0) & layerBitB) === 0 ||
            ((colliderB.collisionMask >>> 0) & layerBitA) === 0
        ) {
            return false;
        }
        return GetContactOrder2D(
            colliderA.geometry.type,
            colliderB.geometry.type,
        ) !== 0;
    }

    function PairQueryCallback(proxyId, otherCollider, context) {
        const movedCollider = context.movedCollider;
        if (!CanPair(movedCollider, otherCollider)) {
            return true;
        }

        GetPairRecord(movedCollider, otherCollider);
        return true;
    }

    function SortCandidatePairs() {
        for (let index = 1; index < candidatePairs.length; index += 1) {
            const candidate = candidatePairs[index];
            let insertIndex = index - 1;
            while (
                insertIndex >= 0 &&
                (
                    candidatePairs[insertIndex].colliderA.id > candidate.colliderA.id ||
                    (
                        candidatePairs[insertIndex].colliderA.id === candidate.colliderA.id &&
                        candidatePairs[insertIndex].colliderB.id > candidate.colliderB.id
                    )
                )
            ) {
                candidatePairs[insertIndex + 1] = candidatePairs[insertIndex];
                insertIndex -= 1;
            }
            candidatePairs[insertIndex + 1] = candidate;
        }
    }

    function ValidateRegisteredCollider(collider) {
        ValidateCollider(collider);
        if (colliderById.get(collider.id) !== collider) {
            throw new RangeError("Collider is not registered in this broadphase.");
        }
    }

    function AddCollider(collider) {
        ValidateCollider(collider);
        if (collider.proxyKey !== -1 || colliderById.has(collider.id)) {
            throw new RangeError("Collider already has a broadphase proxy.");
        }

        ComputeBounds(collider);
        const tree = trees[TreeIndex[collider.body.bodyType]];
        const categoryBits = (1 << collider.layer) >>> 0;
        collider.proxyKey = tree.CreateProxy(collider.fatAabb, categoryBits, collider);
        colliderById.set(collider.id, collider);
        treeByCollider.set(collider, tree);
        BufferMove(collider);
    }

    function RemoveCollider(collider) {
        ValidateRegisteredCollider(collider);
        treeByCollider.get(collider).DestroyProxy(collider.proxyKey);
        collider.proxyKey = -1;
        colliderById.delete(collider.id);
        treeByCollider.delete(collider);
        bufferedColliderIds.delete(collider.id);

        let writeIndex = 0;
        for (let index = 0; index < moveBuffer.length; index += 1) {
            const bufferedCollider = moveBuffer[index];
            if (bufferedCollider !== collider) {
                moveBuffer[writeIndex] = bufferedCollider;
                writeIndex += 1;
            }
        }
        moveBuffer.length = writeIndex;

        for (const [lowerId, bucket] of pairBuckets) {
            if (lowerId === collider.id) {
                RemovePairBucket(lowerId, bucket);
                continue;
            }
            bucket.delete(collider.id);
            if (bucket.size === 0) {
                RemovePairBucket(lowerId, bucket);
            }
        }
    }

    function MoveCollider(collider) {
        ValidateRegisteredCollider(collider);
        ComputeBounds(collider);
        treeByCollider.get(collider).MoveProxy(collider.proxyKey, collider.fatAabb);
        BufferMove(collider);
    }

    function RefreshCollider(collider) {
        ValidateRegisteredCollider(collider);
        ComputeAabb(collider);
        if (AabbContains2D(collider.fatAabb, collider.aabb)) {
            return;
        }

        previousFatAabb.lowerBound.x = collider.fatAabb.lowerBound.x;
        previousFatAabb.lowerBound.y = collider.fatAabb.lowerBound.y;
        previousFatAabb.upperBound.x = collider.fatAabb.upperBound.x;
        previousFatAabb.upperBound.y = collider.fatAabb.upperBound.y;
        ComputeFatAabb(collider);
        collider.fatAabb.lowerBound.x = Math.min(
            previousFatAabb.lowerBound.x,
            collider.fatAabb.lowerBound.x,
        );
        collider.fatAabb.lowerBound.y = Math.min(
            previousFatAabb.lowerBound.y,
            collider.fatAabb.lowerBound.y,
        );
        collider.fatAabb.upperBound.x = Math.max(
            previousFatAabb.upperBound.x,
            collider.fatAabb.upperBound.x,
        );
        collider.fatAabb.upperBound.y = Math.max(
            previousFatAabb.upperBound.y,
            collider.fatAabb.upperBound.y,
        );
        treeByCollider.get(collider).EnlargeProxy(collider.proxyKey, collider.fatAabb);
        BufferMove(collider);
    }

    function FindNewPairs(callback, context) {
        if (typeof callback !== "function") {
            throw new TypeError("Pair callback must be a function.");
        }
        if (findingPairs) {
            throw new TypeError("Pair discovery cannot run recursively.");
        }

        findingPairs = true;
        candidatePairs.length = 0;
        try {
            try {
                for (let moveIndex = 0; moveIndex < moveBuffer.length; moveIndex += 1) {
                    const movedCollider = moveBuffer[moveIndex];
                    queryContext.movedCollider = movedCollider;
                    const queryIndices = movedCollider.body.bodyType === "static"
                        ? StaticQueryIndices
                        : AllTreeIndices;
                    for (let treeIndex = 0; treeIndex < queryIndices.length; treeIndex += 1) {
                        trees[queryIndices[treeIndex]].Query(
                            movedCollider.fatAabb,
                            0xffffffff,
                            PairQueryCallback,
                            queryContext,
                        );
                    }
                }
            } finally {
                moveBuffer.length = 0;
                bufferedColliderIds.clear();
                queryContext.movedCollider = null;
            }

            SortCandidatePairs();
            for (let index = 0; index < candidatePairs.length; index += 1) {
                const pair = candidatePairs[index];
                if (
                    colliderById.get(pair.colliderA.id) === pair.colliderA &&
                    colliderById.get(pair.colliderB.id) === pair.colliderB
                ) {
                    callback(pair.colliderA, pair.colliderB, context);
                }
            }
        } finally {
            ClearPairCandidates();
            findingPairs = false;
        }
    }

    return {
        AddCollider,
        RemoveCollider,
        MoveCollider,
        RefreshCollider,
        FindNewPairs,
        GetTrees() {
            return trees;
        },
    };
}
