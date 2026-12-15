// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { PhysicsBodyType } from "../physics-domain-3d.js";
import { Bounds3 } from "../../../math/bounds3.js";
import { Vector3 } from "../../../math/vector3.js";
import {
    AppendPair,
    CompareProxies,
    GetProxyKey,
    IsPairEligible,
    PreparePairBuffer,
} from "./physics-broadphase-common-3d.js";

const FAT_AABB_MARGIN = 0.1;

function ExpandBounds(bounds) {
    return {
        minimum: new Vector3(
            bounds.minimum.x - FAT_AABB_MARGIN,
            bounds.minimum.y - FAT_AABB_MARGIN,
            bounds.minimum.z - FAT_AABB_MARGIN,
        ),
        maximum: new Vector3(
            bounds.maximum.x + FAT_AABB_MARGIN,
            bounds.maximum.y + FAT_AABB_MARGIN,
            bounds.maximum.z + FAT_AABB_MARGIN,
        ),
    };
}

function ContainsBounds(outer, inner) {
    for (let axis = 0; axis < 3; axis += 1) {
        if (
            outer.minimum.GetAxis(axis) > inner.minimum.GetAxis(axis) ||
            outer.maximum.GetAxis(axis) < inner.maximum.GetAxis(axis)
        ) {
            return false;
        }
    }
    return true;
}

function GetBoundsPerimeter(bounds) {
    const size = bounds.maximum.Subtract(bounds.minimum);
    return 2 * (
        size.x * size.y +
        size.y * size.z +
        size.z * size.x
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
    const combined = Bounds3.Union(node.left.Bounds, node.right.Bounds);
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
        const combined = Bounds3.Union(node.Bounds, leafBounds);
        const inheritanceCost =
            2 *
            (GetBoundsPerimeter(combined) -
                GetBoundsPerimeter(node.Bounds));
        const directCost = 2 * GetBoundsPerimeter(combined);
        const childCost = (child) => {
            const childCombined = Bounds3.Union(child.Bounds, leafBounds);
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

export function CreateDynamicAabbTreeBroadphase() {
    const CreateTree = () => ({ root: null });
    const treesByBodyType = new Map([
        [PhysicsBodyType.Static, CreateTree()],
        [PhysicsBodyType.Kinematic, CreateTree()],
        [PhysicsBodyType.Dynamic, CreateTree()],
    ]);
    const leavesByKey = new Map();
    const pairsByKey = new Map();
    const pairKeysByProxyKey = new Map();
    const dirtyProxyKeys = new Set();

    function GetTree(bodyType) {
        const tree = treesByBodyType.get(bodyType);
        if (!tree) {
            throw new TypeError("Unknown physics body type: " + bodyType);
        }
        return tree;
    }

    function RemovePair(pairKey) {
        const pair = pairsByKey.get(pairKey);
        if (!pair) {
            return;
        }
        pairsByKey.delete(pairKey);
        for (const proxyKey of [pair.firstKey, pair.secondKey]) {
            const adjacentPairs = pairKeysByProxyKey.get(proxyKey);
            adjacentPairs?.delete(pairKey);
            if (adjacentPairs?.size === 0) {
                pairKeysByProxyKey.delete(proxyKey);
            }
        }
    }

    function RemovePairsForProxy(proxyKey) {
        const adjacentPairs = pairKeysByProxyKey.get(proxyKey);
        if (!adjacentPairs) {
            return;
        }
        for (const pairKey of [...adjacentPairs]) {
            RemovePair(pairKey);
        }
    }

    function AddPair(left, right) {
        if (CompareProxies(left, right) > 0) {
            [left, right] = [right, left];
        }
        const leftKey = GetProxyKey(left);
        const rightKey = GetProxyKey(right);
        const pairKey = JSON.stringify(
            leftKey < rightKey ? [leftKey, rightKey] : [rightKey, leftKey],
        );
        if (pairsByKey.has(pairKey)) {
            return;
        }
        pairsByKey.set(pairKey, { firstKey: leftKey, secondKey: rightKey });
        for (const proxyKey of [leftKey, rightKey]) {
            let adjacentPairs = pairKeysByProxyKey.get(proxyKey);
            if (!adjacentPairs) {
                adjacentPairs = new Set();
                pairKeysByProxyKey.set(proxyKey, adjacentPairs);
            }
            adjacentPairs.add(pairKey);
        }
    }

    function QueryTree(tree, bounds, metrics, includeFatBounds = false) {
        const candidates = [];
        const stack = tree.root ? [tree.root] : [];
        while (stack.length > 0) {
            const node = stack.pop();
            if (metrics) {
                metrics["physics.broadphase.nodes-visited"] += 1;
                metrics["physics.broadphase.x-tests"] += 1;
            }
            if (
                node.maximum.x < bounds.minimum.x ||
                bounds.maximum.x < node.minimum.x
            ) {
                continue;
            }
            if (metrics) {
                metrics["physics.broadphase.aabb-tests"] += 1;
            }
            if (!Bounds3.Overlaps(node, bounds)) {
                continue;
            }
            if (!node.IsLeaf) {
                stack.push(node.left, node.right);
                continue;
            }
            if (includeFatBounds || Bounds3.Overlaps(node.proxy, bounds)) {
                candidates.push(node);
            }
        }
        return candidates;
    }

    function SynchronizeProxies(proxies) {
        const activeKeys = new Set();
        proxies.forEach((proxy) => {
            const key = GetProxyKey(proxy);
            activeKeys.add(key);
            let entry = leavesByKey.get(key);
            if (!entry) {
                const tree = GetTree(proxy.body.bodyType);
                const leaf = new TreeNode(proxy, ExpandBounds(proxy));
                entry = {
                    tree,
                    leaf,
                    bodyType: proxy.body.bodyType,
                    collider: proxy.collider,
                };
                leavesByKey.set(key, entry);
                InsertLeaf(tree, leaf);
                dirtyProxyKeys.add(key);
            } else {
                const { leaf } = entry;
                const bodyTypeChanged = entry.bodyType !== proxy.body.bodyType;
                const boundsChanged = !ContainsBounds(leaf.Bounds, proxy);
                const colliderChanged = entry.collider !== proxy.collider;
                const nextTree = GetTree(proxy.body.bodyType);
                if (bodyTypeChanged || boundsChanged) {
                    RemoveLeaf(entry.tree, leaf);
                    entry.tree = nextTree;
                    if (boundsChanged) {
                        const fatBounds = ExpandBounds(proxy);
                        leaf.minimum = fatBounds.minimum;
                        leaf.maximum = fatBounds.maximum;
                    }
                    InsertLeaf(entry.tree, leaf);
                }
                leaf.proxy = proxy;
                entry.bodyType = proxy.body.bodyType;
                entry.collider = proxy.collider;
                if (bodyTypeChanged || boundsChanged || colliderChanged) {
                    RemovePairsForProxy(key);
                    dirtyProxyKeys.add(key);
                }
            }
        });

        for (const [key, entry] of leavesByKey) {
            if (activeKeys.has(key)) {
                continue;
            }
            RemovePairsForProxy(key);
            dirtyProxyKeys.delete(key);
            RemoveLeaf(entry.tree, entry.leaf);
            leavesByKey.delete(key);
        }
    }

    function GetCandidateTrees(bodyType) {
        return [...treesByBodyType]
            .filter(([candidateType]) =>
                bodyType !== PhysicsBodyType.Static ||
                candidateType !== PhysicsBodyType.Static,
            )
            .map(([, tree]) => tree);
    }

    return {
        SynchronizeProxies,
        QueryAabb(bounds) {
            return [...treesByBodyType.values()]
                .flatMap((tree) =>
                    QueryTree(tree, bounds, null).map((leaf) => leaf.proxy),
                )
                .sort(CompareProxies);
        },
        FindPairs(proxies, metrics, pairBuffer = null) {
            pairBuffer = PreparePairBuffer(pairBuffer);
            SynchronizeProxies(proxies);
            for (const proxyKey of dirtyProxyKeys) {
                const entry = leavesByKey.get(proxyKey);
                if (!entry) {
                    continue;
                }
                const { leaf } = entry;
                for (const tree of GetCandidateTrees(leaf.proxy.body.bodyType)) {
                    for (const candidate of QueryTree(
                        tree,
                        leaf.Bounds,
                        metrics,
                        true,
                    )) {
                        if (IsPairEligible(leaf.proxy, candidate.proxy)) {
                            AddPair(leaf.proxy, candidate.proxy);
                        }
                    }
                }
            }

            dirtyProxyKeys.clear();
            const pairs = pairBuffer?.items ?? [];
            for (const { firstKey, secondKey } of pairsByKey.values()) {
                const first = leavesByKey.get(firstKey).leaf.proxy;
                const second = leavesByKey.get(secondKey).leaf.proxy;
                // Stored pairs use fat bounds; report only pairs whose current bounds touch, like sweep-and-prune.
                if (!Bounds3.Overlaps(first, second)) {
                    continue;
                }
                AppendPair(
                    pairs,
                    pairBuffer?.slots,
                    first,
                    second,
                );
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
