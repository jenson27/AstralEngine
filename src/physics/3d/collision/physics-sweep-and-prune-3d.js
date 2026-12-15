// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { Bounds3 } from "../../../math/bounds3.js";
import {
    AppendPair,
    CompareProxies,
    IsPairEligible,
    PreparePairBuffer,
} from "./physics-broadphase-common-3d.js";

export function CreateSweepAndPruneBroadphase() {
    let proxies = [];

    return {
        SynchronizeProxies(nextProxies) {
            proxies.length = 0;
            for (const proxy of nextProxies) {
                proxies.push(proxy);
            }
        },
        QueryAabb(bounds) {
            return proxies
                .filter((proxy) => Bounds3.Overlaps(proxy, bounds))
                .sort(CompareProxies);
        },
        FindPairs(proxies, metrics, pairBuffer = null) {
            pairBuffer = PreparePairBuffer(pairBuffer);
            const sortedProxies = [...proxies].sort((left, right) => {
                const minimumDifference = left.minimum.x - right.minimum.x;
                return minimumDifference !== 0
                    ? minimumDifference
                    : CompareProxies(left, right);
            });
            const pairs = pairBuffer?.items ?? [];
            for (
                let leftIndex = 0;
                leftIndex < sortedProxies.length;
                leftIndex += 1
            ) {
                const first = sortedProxies[leftIndex];
                for (
                    let rightIndex = leftIndex + 1;
                    rightIndex < sortedProxies.length;
                    rightIndex += 1
                ) {
                    const second = sortedProxies[rightIndex];
                    if (metrics) {
                        metrics["physics.broadphase.x-tests"] += 1;
                    }
                    if (second.minimum.x > first.maximum.x) {
                        break;
                    }
                    if (!IsPairEligible(first, second)) {
                        continue;
                    }
                    if (metrics) {
                        metrics["physics.broadphase.aabb-tests"] += 1;
                    }
                    if (!Bounds3.Overlaps(first, second)) {
                        continue;
                    }
                    AppendPair(
                        pairs,
                        pairBuffer?.slots,
                        CompareProxies(first, second) <= 0
                            ? first
                            : second,
                        CompareProxies(first, second) <= 0
                            ? second
                            : first,
                    );
                }
            }
            pairs.sort(([leftA, rightA], [leftB, rightB]) =>
                CompareProxies(leftA, leftB) ||
                CompareProxies(rightA, rightB),
            );
            if (metrics) {
                metrics["physics.broadphase.pairs"] += pairs.length;
            }
            return pairs;
        },
    };
}
