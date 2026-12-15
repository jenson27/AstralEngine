// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { PhysicsBodyType } from "../physics-domain-3d.js";

function CompareEntityIds(left, right) {
    const leftKey = String(left);
    const rightKey = String(right);
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

export function CompareProxies(left, right) {
    const entityDifference = CompareEntityIds(
        left.body.entityId,
        right.body.entityId,
    );
    return entityDifference !== 0
        ? entityDifference
        : left.colliderIndex - right.colliderIndex;
}

export function PreparePairBuffer(pairBuffer) {
    if (pairBuffer === null || pairBuffer === undefined) {
        return null;
    }
    if (!Array.isArray(pairBuffer.items) || !Array.isArray(pairBuffer.slots)) {
        throw new TypeError("Physics pair buffer requires items and slots arrays.");
    }
    pairBuffer.items.length = 0;
    return pairBuffer;
}

export function AppendPair(pairs, pairSlots, left, right) {
    const pairIndex = pairs.length;
    let pair = pairSlots?.[pairIndex];
    if (!pair) {
        pair = [];
        pairSlots?.push(pair);
    }
    pair[0] = left;
    pair[1] = right;
    pairs.push(pair);
}

export function GetProxyKey(proxy) {
    return JSON.stringify([proxy.body.entityId, proxy.colliderIndex]);
}

export function PassesPhysicsCollisionFilter(leftCollider, rightCollider) {
    const leftLayerBit = 1 << (leftCollider.layer ?? 0);
    const rightLayerBit = 1 << (rightCollider.layer ?? 0);
    const leftMask = leftCollider.collisionMask ?? 0xffffffff;
    const rightMask = rightCollider.collisionMask ?? 0xffffffff;
    return (leftMask & rightLayerBit) !== 0 &&
        (rightMask & leftLayerBit) !== 0;
}

export function IsPairEligible(left, right) {
    return (
        left.body.entityId !== right.body.entityId &&
        PassesPhysicsCollisionFilter(left.collider, right.collider) &&
        !(
            left.body.bodyType === PhysicsBodyType.Static &&
            right.body.bodyType === PhysicsBodyType.Static
        )
    );
}
