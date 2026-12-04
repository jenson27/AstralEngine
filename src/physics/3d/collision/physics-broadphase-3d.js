import { PhysicsBodyType } from "../../../components/physics-body-3d.js";

const FAT_AABB_MARGIN = 0.1;

export const PhysicsBroadphaseStrategy = Object.freeze({
    SweepAndPrune: "sweep-and-prune",
    DynamicAabbTree: "dynamic-aabb-tree",
});

function CompareEntityIds(left, right) {
    const leftKey = String(left);
    const rightKey = String(right);
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function CompareProxies(left, right) {
    const entityDifference = CompareEntityIds(
        left.body.entityId,
        right.body.entityId,
    );
    return entityDifference !== 0
        ? entityDifference
        : left.colliderIndex - right.colliderIndex;
}

function GetProxyKey(proxy) {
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

function IsPairEligible(left, right) {
    return (
        left.body.entityId !== right.body.entityId &&
        PassesPhysicsCollisionFilter(left.collider, right.collider) &&
        !(
            left.body.bodyType === PhysicsBodyType.Static &&
            right.body.bodyType === PhysicsBodyType.Static
        )
    );
}

function BoundsOverlap(left, right) {
    for (let axis = 0; axis < 3; axis += 1) {
        if (
            left.maximum[axis] < right.minimum[axis] ||
            right.maximum[axis] < left.minimum[axis]
        ) {
            return false;
        }
    }
    return true;
}

function CombineBounds(left, right) {
    return {
        minimum: left.minimum.map((value, axis) =>
            Math.min(value, right.minimum[axis]),
        ),
        maximum: left.maximum.map((value, axis) =>
            Math.max(value, right.maximum[axis]),
        ),
    };
}

function ExpandBounds(bounds) {
    return {
        minimum: bounds.minimum.map((value) => value - FAT_AABB_MARGIN),
        maximum: bounds.maximum.map((value) => value + FAT_AABB_MARGIN),
    };
}

function ContainsBounds(outer, inner) {
    for (let axis = 0; axis < 3; axis += 1) {
        if (
            outer.minimum[axis] > inner.minimum[axis] ||
            outer.maximum[axis] < inner.maximum[axis]
        ) {
            return false;
        }
    }
    return true;
}

function GetBoundsPerimeter(bounds) {
    const size = bounds.maximum.map(
        (value, axis) => value - bounds.minimum[axis],
    );
    return 2 * (
        size[0] * size[1] +
        size[1] * size[2] +
        size[2] * size[0]
    );
}

class TreeNode {
    constructor(proxy = null, bounds = null) {
        this.parent = null;
        this.left = null;
        this.right = null;
        this.height = 0;
        this.proxy = proxy;
        this.minimum = bounds?.minimum ?? null;
        this.maximum = bounds?.maximum ?? null;
    }

    get IsLeaf() {
        return this.left === null;
    }

    get Bounds() {
        return { minimum: this.minimum, maximum: this.maximum };
    }
}

function SetParentChild(parent, oldChild, newChild) {
    if (parent === null) {
        newChild.parent = null;
    } else if (parent.left === oldChild) {
        parent.left = newChild;
        newChild.parent = parent;
    } else {
        parent.right = newChild;
        newChild.parent = parent;
    }
}

function UpdateNodeBounds(node) {
    const combined = CombineBounds(node.left.Bounds, node.right.Bounds);
    node.minimum = combined.minimum;
    node.maximum = combined.maximum;
    node.height = 1 + Math.max(node.left.height, node.right.height);
}

function BalanceNode(root, tree) {
    if (root.IsLeaf || root.height < 2) {
        return root;
    }

    const balance = root.right.height - root.left.height;
    if (balance > 1) {
        const promoted = root.right;
        const inner = promoted.left;
        const outer = promoted.right;
        SetParentChild(root.parent, root, promoted);
        if (root.parent === null) {
            tree.root = promoted;
        }
        promoted.left = root;
        root.parent = promoted;
        if (inner.height > outer.height) {
            promoted.right = inner;
            inner.parent = promoted;
            root.right = outer;
            outer.parent = root;
        } else {
            promoted.right = outer;
            outer.parent = promoted;
            root.right = inner;
            inner.parent = root;
        }
        UpdateNodeBounds(root);
        UpdateNodeBounds(promoted);
        return promoted;
    }

    if (balance < -1) {
        const promoted = root.left;
        const inner = promoted.right;
        const outer = promoted.left;
        SetParentChild(root.parent, root, promoted);
        if (root.parent === null) {
            tree.root = promoted;
        }
        promoted.right = root;
        root.parent = promoted;
        if (inner.height > outer.height) {
            promoted.left = inner;
            inner.parent = promoted;
            root.left = outer;
            outer.parent = root;
        } else {
            promoted.left = outer;
            outer.parent = promoted;
            root.left = inner;
            inner.parent = root;
        }
        UpdateNodeBounds(root);
        UpdateNodeBounds(promoted);
        return promoted;
    }

    return root;
}

function RefitAncestors(node, tree) {
    while (node !== null) {
        node = BalanceNode(node, tree);
        UpdateNodeBounds(node);
        node = node.parent;
    }
}

function FindBestSibling(root, leaf) {
    const leafBounds = leaf.Bounds;
    let node = root;
    while (!node.IsLeaf) {
        const combined = CombineBounds(node.Bounds, leafBounds);
        const inheritanceCost =
            2 *
            (GetBoundsPerimeter(combined) -
                GetBoundsPerimeter(node.Bounds));
        const directCost = 2 * GetBoundsPerimeter(combined);
        const childCost = (child) => {
            const childCombined = CombineBounds(child.Bounds, leafBounds);
            return (
                (child.IsLeaf
                    ? GetBoundsPerimeter(childCombined)
                    : GetBoundsPerimeter(childCombined) -
                      GetBoundsPerimeter(child.Bounds)) +
                inheritanceCost
            );
        };
        const leftCost = childCost(node.left);
        const rightCost = childCost(node.right);
        if (directCost < leftCost && directCost < rightCost) {
            break;
        }
        node = leftCost < rightCost ? node.left : node.right;
    }
    return node;
}

function InsertLeaf(tree, leaf) {
    if (tree.root === null) {
        tree.root = leaf;
        leaf.parent = null;
        return;
    }

    const sibling = FindBestSibling(tree.root, leaf);
    const oldParent = sibling.parent;
    const parent = new TreeNode();
    parent.parent = oldParent;
    parent.left = sibling;
    parent.right = leaf;
    sibling.parent = parent;
    leaf.parent = parent;
    UpdateNodeBounds(parent);

    if (oldParent === null) {
        tree.root = parent;
    } else if (oldParent.left === sibling) {
        oldParent.left = parent;
    } else {
        oldParent.right = parent;
    }
    RefitAncestors(parent, tree);
}

function RemoveLeaf(tree, leaf) {
    if (leaf === tree.root) {
        tree.root = null;
        return;
    }

    const parent = leaf.parent;
    const grandparent = parent.parent;
    const sibling = parent.left === leaf ? parent.right : parent.left;
    if (grandparent === null) {
        tree.root = sibling;
        sibling.parent = null;
    } else {
        if (grandparent.left === parent) {
            grandparent.left = sibling;
        } else {
            grandparent.right = sibling;
        }
        sibling.parent = grandparent;
        RefitAncestors(grandparent, tree);
    }
    leaf.parent = null;
}

export function CreateSweepAndPruneBroadphase() {
    let proxies = [];

    return {
        SynchronizeProxies(nextProxies) {
            proxies = [...nextProxies];
        },
        QueryAabb(bounds) {
            return proxies
                .filter((proxy) => BoundsOverlap(proxy, bounds))
                .sort(CompareProxies);
        },
        FindPairs(proxies, metrics) {
            const sortedProxies = [...proxies].sort((left, right) => {
                const minimumDifference = left.minimum[0] - right.minimum[0];
                return minimumDifference !== 0
                    ? minimumDifference
                    : CompareProxies(left, right);
            });
            const pairs = [];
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
                    if (second.minimum[0] > first.maximum[0]) {
                        break;
                    }
                    if (!IsPairEligible(first, second)) {
                        continue;
                    }
                    if (metrics) {
                        metrics["physics.broadphase.aabb-tests"] += 1;
                    }
                    if (!BoundsOverlap(first, second)) {
                        continue;
                    }
                    pairs.push(
                        CompareProxies(first, second) <= 0
                            ? [first, second]
                            : [second, first],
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

export function CreateDynamicAabbTreeBroadphase() {
    const tree = { root: null, leavesByKey: new Map() };

    function SynchronizeProxies(proxies) {
        const activeKeys = new Set();
        proxies.forEach((proxy) => {
            const key = GetProxyKey(proxy);
            activeKeys.add(key);
            let leaf = tree.leavesByKey.get(key);
            if (!leaf) {
                leaf = new TreeNode(proxy, ExpandBounds(proxy));
                tree.leavesByKey.set(key, leaf);
                InsertLeaf(tree, leaf);
            } else {
                leaf.proxy = proxy;
                if (!ContainsBounds(leaf.Bounds, proxy)) {
                    RemoveLeaf(tree, leaf);
                    const fatBounds = ExpandBounds(proxy);
                    leaf.minimum = fatBounds.minimum;
                    leaf.maximum = fatBounds.maximum;
                    InsertLeaf(tree, leaf);
                }
            }
        });

        for (const [key, leaf] of tree.leavesByKey) {
            if (activeKeys.has(key)) {
                continue;
            }
            RemoveLeaf(tree, leaf);
            tree.leavesByKey.delete(key);
        }
    }

    return {
        SynchronizeProxies,
        QueryAabb(bounds) {
            const candidates = [];
            const stack = tree.root ? [tree.root] : [];
            while (stack.length > 0) {
                const node = stack.pop();
                if (!BoundsOverlap(node, bounds)) {
                    continue;
                }
                if (node.IsLeaf) {
                    if (BoundsOverlap(node.proxy, bounds)) {
                        candidates.push(node.proxy);
                    }
                    continue;
                }
                stack.push(node.left, node.right);
            }
            return candidates.sort(CompareProxies);
        },
        FindPairs(proxies, metrics) {
            SynchronizeProxies(proxies);
            const proxyOrder = new Map(
                proxies.map((proxy, index) => [GetProxyKey(proxy), index]),
            );

            const pairs = [];
            for (const [proxyIndex, proxy] of proxies.entries()) {
                const stack = tree.root ? [tree.root] : [];
                while (stack.length > 0) {
                    const node = stack.pop();
                    if (metrics) {
                        metrics["physics.broadphase.nodes-visited"] += 1;
                        metrics["physics.broadphase.x-tests"] += 1;
                    }
                    if (
                        node.maximum[0] < proxy.minimum[0] ||
                        proxy.maximum[0] < node.minimum[0]
                    ) {
                        continue;
                    }
                    if (metrics) {
                        metrics["physics.broadphase.aabb-tests"] += 1;
                    }
                    if (!BoundsOverlap(node, proxy)) {
                        continue;
                    }
                    if (!node.IsLeaf) {
                        stack.push(node.left, node.right);
                        continue;
                    }

                    const other = node.proxy;
                    if (
                        proxyOrder.get(GetProxyKey(other)) <= proxyIndex ||
                        !IsPairEligible(proxy, other) ||
                        !BoundsOverlap(proxy, other)
                    ) {
                        continue;
                    }
                    pairs.push(
                        CompareProxies(proxy, other) <= 0
                            ? [proxy, other]
                            : [other, proxy],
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

export function CreatePhysicsBroadphase(strategy) {
    if (strategy === PhysicsBroadphaseStrategy.SweepAndPrune) {
        return CreateSweepAndPruneBroadphase();
    }
    if (strategy === PhysicsBroadphaseStrategy.DynamicAabbTree) {
        return CreateDynamicAabbTreeBroadphase();
    }
    throw new TypeError("Unknown physics broadphase strategy: " + strategy);
}
