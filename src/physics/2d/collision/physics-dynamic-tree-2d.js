// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import {
    AabbContains2D,
    AabbOverlaps2D,
    AabbPerimeter2D,
    AabbUnion2D,
} from "../physics-math-2d.js";

const NullIndex = -1;
const InitialPoolCapacity = 16;

function CreateNode(index) {
    return {
        index,
        aabb: {
            lowerBound: { x: 0, y: 0 },
            upperBound: { x: 0, y: 0 },
        },
        parent: NullIndex,
        left: NullIndex,
        right: NullIndex,
        proxyId: NullIndex,
        height: -1,
        nextFree: NullIndex,
    };
}

function ResetNode(node) {
    node.aabb.lowerBound.x = 0;
    node.aabb.lowerBound.y = 0;
    node.aabb.upperBound.x = 0;
    node.aabb.upperBound.y = 0;
    node.parent = NullIndex;
    node.left = NullIndex;
    node.right = NullIndex;
    node.proxyId = NullIndex;
    node.height = -1;
    node.nextFree = NullIndex;
}

function IsLeaf(node) {
    return node.proxyId !== NullIndex;
}

function CopyAabb(source, target) {
    target.lowerBound.x = source.lowerBound.x;
    target.lowerBound.y = source.lowerBound.y;
    target.upperBound.x = source.upperBound.x;
    target.upperBound.y = source.upperBound.y;
}

function ValidateAabb(aabb) {
    if (
        aabb === null ||
        typeof aabb !== "object" ||
        aabb.lowerBound === null ||
        typeof aabb.lowerBound !== "object" ||
        aabb.upperBound === null ||
        typeof aabb.upperBound !== "object"
    ) {
        throw new TypeError("AABB must have lower and upper bounds.");
    }

    const { lowerBound, upperBound } = aabb;
    if (
        !Number.isFinite(lowerBound.x) ||
        !Number.isFinite(lowerBound.y) ||
        !Number.isFinite(upperBound.x) ||
        !Number.isFinite(upperBound.y) ||
        lowerBound.x > upperBound.x ||
        lowerBound.y > upperBound.y
    ) {
        throw new RangeError("AABB bounds must be finite and ordered.");
    }
}

function ValidateVector(vector, name) {
    if (vector === null || typeof vector !== "object") {
        throw new TypeError(name + " must be a vector.");
    }
    if (!Number.isFinite(vector.x) || !Number.isFinite(vector.y)) {
        throw new RangeError(name + " components must be finite.");
    }
}

function ValidateProxyId(proxies, proxyId) {
    if (
        !Number.isInteger(proxyId) ||
        proxyId < 0 ||
        proxyId >= proxies.length ||
        !proxies[proxyId].active
    ) {
        throw new RangeError("Proxy ID is invalid.");
    }
}

function PerimeterUnion(a, b) {
    const lowerX = Math.min(a.lowerBound.x, b.lowerBound.x);
    const lowerY = Math.min(a.lowerBound.y, b.lowerBound.y);
    const upperX = Math.max(a.upperBound.x, b.upperBound.x);
    const upperY = Math.max(a.upperBound.y, b.upperBound.y);
    return 2 * (upperX - lowerX + upperY - lowerY);
}

function CenterDistanceSquared(a, b) {
    const dx =
        (a.lowerBound.x + a.upperBound.x -
            b.lowerBound.x - b.upperBound.x) *
        0.5;
    const dy =
        (a.lowerBound.y + a.upperBound.y -
            b.lowerBound.y - b.upperBound.y) *
        0.5;
    return dx * dx + dy * dy;
}

function ReplaceChild(tree, parentIndex, oldChildIndex, newChildIndex) {
    const parent = tree.nodes[parentIndex];
    if (parent.left === oldChildIndex) {
        parent.left = newChildIndex;
    } else if (parent.right === oldChildIndex) {
        parent.right = newChildIndex;
    } else {
        throw new TypeError("Tree parent does not reference its child.");
    }
    tree.nodes[newChildIndex].parent = parentIndex;
}

function UpdateNodeBounds(tree, nodeIndex) {
    const node = tree.nodes[nodeIndex];
    const left = tree.nodes[node.left];
    const right = tree.nodes[node.right];
    AabbUnion2D(left.aabb, right.aabb, node.aabb);
    node.height = 1 + Math.max(left.height, right.height);
}

// Greedy surface-area search from Box2D's b2FindBestSibling.
function FindBestSibling(tree, boxD) {
    let nodeIndex = tree.root;
    if (IsLeaf(tree.nodes[nodeIndex])) {
        return nodeIndex;
    }

    const nodes = tree.nodes;
    const areaD = AabbPerimeter2D(boxD);
    let areaBase = AabbPerimeter2D(nodes[nodeIndex].aabb);
    let directCost = PerimeterUnion(nodes[nodeIndex].aabb, boxD);
    let inheritedCost = 0;
    let bestSibling = nodeIndex;
    let bestCost = directCost;

    for (;;) {
        const node = nodes[nodeIndex];
        const child1Index = node.left;
        const child2Index = node.right;
        const child1 = nodes[child1Index];
        const child2 = nodes[child2Index];
        const cost = directCost + inheritedCost;
        if (cost < bestCost) {
            bestSibling = nodeIndex;
            bestCost = cost;
        }
        inheritedCost += directCost - areaBase;

        const leaf1 = IsLeaf(child1);
        const leaf2 = IsLeaf(child2);
        let lowerCost1 = Infinity;
        let lowerCost2 = Infinity;
        let area1 = 0;
        let area2 = 0;
        const directCost1 = PerimeterUnion(child1.aabb, boxD);
        const directCost2 = PerimeterUnion(child2.aabb, boxD);

        if (leaf1) {
            const cost1 = directCost1 + inheritedCost;
            if (cost1 < bestCost) {
                bestSibling = child1Index;
                bestCost = cost1;
            }
        } else {
            area1 = AabbPerimeter2D(child1.aabb);
            lowerCost1 =
                inheritedCost +
                directCost1 +
                Math.min(areaD - area1, 0);
        }

        if (leaf2) {
            const cost2 = directCost2 + inheritedCost;
            if (cost2 < bestCost) {
                bestSibling = child2Index;
                bestCost = cost2;
            }
        } else {
            area2 = AabbPerimeter2D(child2.aabb);
            lowerCost2 =
                inheritedCost +
                directCost2 +
                Math.min(areaD - area2, 0);
        }

        if (leaf1 && leaf2) {
            break;
        }
        if (bestCost <= lowerCost1 && bestCost <= lowerCost2) {
            break;
        }

        if (lowerCost1 === lowerCost2 && !leaf1) {
            const distance1 = CenterDistanceSquared(child1.aabb, boxD);
            const distance2 = CenterDistanceSquared(child2.aabb, boxD);
            lowerCost1 = distance1;
            lowerCost2 = distance2;
        }

        if (lowerCost1 < lowerCost2 && !leaf1) {
            nodeIndex = child1Index;
            areaBase = area1;
            directCost = directCost1;
        } else {
            nodeIndex = child2Index;
            areaBase = area2;
            directCost = directCost2;
        }
    }

    return bestSibling;
}

function SwapNodes(tree, downIndex, upIndex) {
    const nodes = tree.nodes;
    const down = nodes[downIndex];
    const up = nodes[upIndex];
    const downParentIndex = down.parent;
    const upParentIndex = up.parent;

    ReplaceChild(tree, downParentIndex, downIndex, upIndex);
    ReplaceChild(tree, upParentIndex, upIndex, downIndex);
    down.parent = upParentIndex;
    up.parent = downParentIndex;
    UpdateNodeBounds(tree, upParentIndex);
    UpdateNodeBounds(tree, downParentIndex);
}

// Swap a child of A with a grandchild under A's other child when perimeter drops.
function RotateNodes(tree, nodeIndex) {
    const nodes = tree.nodes;
    const node = nodes[nodeIndex];
    const leftIndex = node.left;
    const rightIndex = node.right;
    const left = nodes[leftIndex];
    const right = nodes[rightIndex];
    if (IsLeaf(left) && IsLeaf(right)) {
        return;
    }

    let bestDown = NullIndex;
    let bestUp = NullIndex;
    let bestDelta = 0;

    if (!IsLeaf(right)) {
        const firstIndex = right.left;
        const secondIndex = right.right;
        const areaRight = AabbPerimeter2D(right.aabb);
        const deltaFirst =
            PerimeterUnion(left.aabb, nodes[secondIndex].aabb) -
            areaRight;
        if (deltaFirst < bestDelta) {
            bestDown = leftIndex;
            bestUp = firstIndex;
            bestDelta = deltaFirst;
        }

        const deltaSecond =
            PerimeterUnion(left.aabb, nodes[firstIndex].aabb) -
            areaRight;
        if (deltaSecond < bestDelta) {
            bestDown = leftIndex;
            bestUp = secondIndex;
            bestDelta = deltaSecond;
        }
    }

    if (!IsLeaf(left)) {
        const firstIndex = left.left;
        const secondIndex = left.right;
        const areaLeft = AabbPerimeter2D(left.aabb);
        const deltaFirst =
            PerimeterUnion(right.aabb, nodes[secondIndex].aabb) -
            areaLeft;
        if (deltaFirst < bestDelta) {
            bestDown = rightIndex;
            bestUp = firstIndex;
            bestDelta = deltaFirst;
        }

        const deltaSecond =
            PerimeterUnion(right.aabb, nodes[firstIndex].aabb) -
            areaLeft;
        if (deltaSecond < bestDelta) {
            bestDown = rightIndex;
            bestUp = secondIndex;
            bestDelta = deltaSecond;
        }
    }

    if (bestDown !== NullIndex) {
        SwapNodes(tree, bestDown, bestUp);
    }
}

function RefitAncestors(tree, nodeIndex, shouldRotate) {
    while (nodeIndex !== NullIndex) {
        if (shouldRotate) {
            RotateNodes(tree, nodeIndex);
        }
        UpdateNodeBounds(tree, nodeIndex);
        nodeIndex = tree.nodes[nodeIndex].parent;
    }
}

function GrowNodePool(tree) {
    const oldCapacity = tree.nodes.length;
    const newCapacity = Math.max(oldCapacity * 2, InitialPoolCapacity);
    for (let index = oldCapacity; index < newCapacity; index += 1) {
        tree.nodes[index] = CreateNode(index);
        tree.nodes[index].nextFree =
            index + 1 < newCapacity ? index + 1 : tree.freeNode;
    }
    tree.freeNode = oldCapacity;

    for (const pool of Object.values(tree.traversalStacks)) {
        for (const stack of pool.stacks) {
            stack.length = newCapacity;
        }
    }
}

function AllocateNode(tree) {
    if (tree.freeNode === NullIndex) {
        GrowNodePool(tree);
    }
    const index = tree.freeNode;
    const node = tree.nodes[index];
    tree.freeNode = node.nextFree;
    ResetNode(node);
    return index;
}

function FreeNode(tree, index) {
    const node = tree.nodes[index];
    ResetNode(node);
    node.nextFree = tree.freeNode;
    tree.freeNode = index;
}

function GrowProxyPool(tree) {
    const oldCapacity = tree.proxies.length;
    const newCapacity = Math.max(oldCapacity * 2, InitialPoolCapacity);
    for (let index = oldCapacity; index < newCapacity; index += 1) {
        tree.proxies[index] = {
            nodeIndex: NullIndex,
            categoryBits: 0,
            userData: undefined,
            active: false,
            nextFree: index + 1 < newCapacity ? index + 1 : tree.freeProxy,
        };
    }
    tree.freeProxy = oldCapacity;
}

function AllocateProxy(tree) {
    if (tree.freeProxy === NullIndex) {
        GrowProxyPool(tree);
    }
    const proxyId = tree.freeProxy;
    const proxy = tree.proxies[proxyId];
    tree.freeProxy = proxy.nextFree;
    proxy.nodeIndex = NullIndex;
    proxy.categoryBits = 0;
    proxy.userData = undefined;
    proxy.active = true;
    proxy.nextFree = NullIndex;
    tree.proxyCount += 1;
    return proxyId;
}

function FreeProxy(tree, proxyId) {
    const proxy = tree.proxies[proxyId];
    proxy.nodeIndex = NullIndex;
    proxy.categoryBits = 0;
    proxy.userData = undefined;
    proxy.active = false;
    proxy.nextFree = tree.freeProxy;
    tree.freeProxy = proxyId;
    tree.proxyCount -= 1;
}

function InsertLeaf(tree, leafIndex, shouldRotate) {
    const leaf = tree.nodes[leafIndex];
    if (tree.root === NullIndex) {
        tree.root = leafIndex;
        leaf.parent = NullIndex;
        return;
    }

    const siblingIndex = FindBestSibling(tree, leaf.aabb);
    const sibling = tree.nodes[siblingIndex];
    const oldParentIndex = sibling.parent;
    const parentIndex = AllocateNode(tree);
    const parent = tree.nodes[parentIndex];
    parent.parent = oldParentIndex;
    parent.left = siblingIndex;
    parent.right = leafIndex;
    parent.height = 1;
    sibling.parent = parentIndex;
    leaf.parent = parentIndex;

    if (oldParentIndex === NullIndex) {
        tree.root = parentIndex;
    } else {
        ReplaceChild(tree, oldParentIndex, siblingIndex, parentIndex);
    }

    UpdateNodeBounds(tree, parentIndex);
    RefitAncestors(tree, parentIndex, shouldRotate);
}

function RemoveLeaf(tree, leafIndex) {
    const leaf = tree.nodes[leafIndex];
    if (leafIndex === tree.root) {
        tree.root = NullIndex;
        leaf.parent = NullIndex;
        return;
    }

    const parentIndex = leaf.parent;
    const parent = tree.nodes[parentIndex];
    const grandParentIndex = parent.parent;
    const siblingIndex =
        parent.left === leafIndex ? parent.right : parent.left;
    const sibling = tree.nodes[siblingIndex];

    if (grandParentIndex === NullIndex) {
        tree.root = siblingIndex;
        sibling.parent = NullIndex;
    } else {
        ReplaceChild(tree, grandParentIndex, parentIndex, siblingIndex);
        RefitAncestors(tree, grandParentIndex, false);
    }

    leaf.parent = NullIndex;
    FreeNode(tree, parentIndex);
}

function CreateTraversalPool() {
    return { depth: 0, stacks: [] };
}

function GetTraversalStack(tree, pool, depth) {
    let stack = pool.stacks[depth];
    if (stack === undefined) {
        stack = new Array(tree.nodes.length);
        pool.stacks[depth] = stack;
    }
    return stack;
}

function CreateRayInputScratch() {
    return {
        origin: { x: 0, y: 0 },
        translation: { x: 0, y: 0 },
        maxFraction: 0,
    };
}

function CreateShapeCastInputScratch() {
    return {
        proxy: null,
        translation: { x: 0, y: 0 },
        maxFraction: 0,
        canEncroach: false,
    };
}

function CreateAabbScratch() {
    return {
        lowerBound: { x: 0, y: 0 },
        upperBound: { x: 0, y: 0 },
    };
}

function RayCastNodeHit(
    aabb,
    originX,
    originY,
    translationX,
    translationY,
    maxFraction,
    perpendicularX,
    perpendicularY,
) {
    const endX = originX + translationX * maxFraction;
    const endY = originY + translationY * maxFraction;
    if (
        Math.min(originX, endX) > aabb.upperBound.x ||
        Math.min(originY, endY) > aabb.upperBound.y ||
        aabb.lowerBound.x > Math.max(originX, endX) ||
        aabb.lowerBound.y > Math.max(originY, endY)
    ) {
        return false;
    }

    const centerX = (aabb.lowerBound.x + aabb.upperBound.x) * 0.5;
    const centerY = (aabb.lowerBound.y + aabb.upperBound.y) * 0.5;
    const extentX = (aabb.upperBound.x - aabb.lowerBound.x) * 0.5;
    const extentY = (aabb.upperBound.y - aabb.lowerBound.y) * 0.5;
    const term1 = Math.abs(
        perpendicularX * (originX - centerX) +
            perpendicularY * (originY - centerY),
    );
    const term2 =
        Math.abs(perpendicularX) * extentX +
        Math.abs(perpendicularY) * extentY;
    return term1 <= term2;
}

function ValidateRayCastInput(input) {
    if (input === null || typeof input !== "object") {
        throw new TypeError("Ray cast input must be an object.");
    }
    ValidateVector(input.origin, "Ray origin");
    ValidateVector(input.translation, "Ray translation");
    if (!Number.isFinite(input.maxFraction) || input.maxFraction < 0) {
        throw new RangeError(
            "Ray maximum fraction must be finite and non-negative.",
        );
    }
}

function ValidateShapeCastInput(input) {
    if (input === null || typeof input !== "object") {
        throw new TypeError("Shape cast input must be an object.");
    }
    const proxy = input.proxy;
    if (
        proxy === null ||
        typeof proxy !== "object" ||
        !Array.isArray(proxy.points)
    ) {
        throw new TypeError("Shape cast proxy must contain points.");
    }
    if (
        !Number.isInteger(proxy.count) ||
        proxy.count < 1 ||
        proxy.count > 8 ||
        proxy.count > proxy.points.length
    ) {
        throw new RangeError("Shape cast proxy point count is invalid.");
    }
    if (!Number.isFinite(proxy.radius) || proxy.radius < 0) {
        throw new RangeError(
            "Shape cast proxy radius must be finite and non-negative.",
        );
    }
    for (let index = 0; index < proxy.count; index += 1) {
        ValidateVector(proxy.points[index], "Shape cast proxy point");
    }
    ValidateVector(input.translation, "Shape cast translation");
    if (!Number.isFinite(input.maxFraction) || input.maxFraction < 0) {
        throw new RangeError(
            "Shape cast maximum fraction must be finite and non-negative.",
        );
    }
}

function ComputeShapeAabb(proxy, out) {
    let lowerX = Infinity;
    let lowerY = Infinity;
    let upperX = -Infinity;
    let upperY = -Infinity;
    for (let index = 0; index < proxy.count; index += 1) {
        const point = proxy.points[index];
        lowerX = Math.min(lowerX, point.x);
        lowerY = Math.min(lowerY, point.y);
        upperX = Math.max(upperX, point.x);
        upperY = Math.max(upperY, point.y);
    }
    out.lowerBound.x = lowerX - proxy.radius;
    out.lowerBound.y = lowerY - proxy.radius;
    out.upperBound.x = upperX + proxy.radius;
    out.upperBound.y = upperY + proxy.radius;
}

function SetSweptAabb(
    originAabb,
    translationX,
    translationY,
    maxFraction,
    out,
) {
    const endLowerX = originAabb.lowerBound.x + translationX * maxFraction;
    const endLowerY = originAabb.lowerBound.y + translationY * maxFraction;
    const endUpperX = originAabb.upperBound.x + translationX * maxFraction;
    const endUpperY = originAabb.upperBound.y + translationY * maxFraction;
    out.lowerBound.x = Math.min(originAabb.lowerBound.x, endLowerX);
    out.lowerBound.y = Math.min(originAabb.lowerBound.y, endLowerY);
    out.upperBound.x = Math.max(originAabb.upperBound.x, endUpperX);
    out.upperBound.y = Math.max(originAabb.upperBound.y, endUpperY);
}

function ValidateSubtree(
    tree,
    nodeIndex,
    parentIndex,
    visitedNodes,
    visitedProxies,
) {
    if (
        !Number.isInteger(nodeIndex) ||
        nodeIndex < 0 ||
        nodeIndex >= tree.nodes.length ||
        visitedNodes.has(nodeIndex)
    ) {
        throw new TypeError("Dynamic tree structure is invalid.");
    }

    const node = tree.nodes[nodeIndex];
    if (node.parent !== parentIndex || node.height < 0) {
        throw new TypeError("Dynamic tree parent or height is invalid.");
    }
    visitedNodes.add(nodeIndex);

    if (IsLeaf(node)) {
        if (
            node.left !== NullIndex ||
            node.right !== NullIndex ||
            node.height !== 0 ||
            node.proxyId >= tree.proxies.length
        ) {
            throw new TypeError("Dynamic tree leaf is invalid.");
        }
        const proxy = tree.proxies[node.proxyId];
        if (
            !proxy.active ||
            proxy.nodeIndex !== nodeIndex ||
            visitedProxies.has(node.proxyId)
        ) {
            throw new TypeError("Dynamic tree proxy mapping is invalid.");
        }
        ValidateAabb(node.aabb);
        visitedProxies.add(node.proxyId);
        return 0;
    }

    if (
        node.left === NullIndex ||
        node.right === NullIndex ||
        node.proxyId !== NullIndex
    ) {
        throw new TypeError("Dynamic tree internal node is invalid.");
    }

    const leftHeight = ValidateSubtree(
        tree,
        node.left,
        nodeIndex,
        visitedNodes,
        visitedProxies,
    );
    const rightHeight = ValidateSubtree(
        tree,
        node.right,
        nodeIndex,
        visitedNodes,
        visitedProxies,
    );
    const left = tree.nodes[node.left];
    const right = tree.nodes[node.right];
    if (
        !AabbContains2D(node.aabb, left.aabb) ||
        !AabbContains2D(node.aabb, right.aabb) ||
        node.height !== 1 + Math.max(leftHeight, rightHeight)
    ) {
        throw new TypeError("Dynamic tree bounds or height are invalid.");
    }
    return node.height;
}

function ValidateFreeNodeList(tree, visitedNodes) {
    const freeNodes = new Set();
    let index = tree.freeNode;
    while (index !== NullIndex) {
        if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= tree.nodes.length ||
            visitedNodes.has(index) ||
            freeNodes.has(index)
        ) {
            throw new TypeError("Dynamic tree node free list is invalid.");
        }
        freeNodes.add(index);
        const node = tree.nodes[index];
        if (
            node.height !== -1 ||
            node.proxyId !== NullIndex ||
            node.left !== NullIndex ||
            node.right !== NullIndex
        ) {
            throw new TypeError("Dynamic tree free node is not empty.");
        }
        index = node.nextFree;
    }
    if (freeNodes.size + visitedNodes.size !== tree.nodes.length) {
        throw new TypeError("Dynamic tree node pool count is invalid.");
    }
}

function ValidateFreeProxyList(tree, visitedProxies) {
    const freeProxies = new Set();
    let proxyId = tree.freeProxy;
    while (proxyId !== NullIndex) {
        if (
            !Number.isInteger(proxyId) ||
            proxyId < 0 ||
            proxyId >= tree.proxies.length ||
            visitedProxies.has(proxyId) ||
            freeProxies.has(proxyId)
        ) {
            throw new TypeError("Dynamic tree proxy free list is invalid.");
        }
        freeProxies.add(proxyId);
        const proxy = tree.proxies[proxyId];
        if (proxy.active || proxy.nodeIndex !== NullIndex) {
            throw new TypeError("Dynamic tree free proxy is not empty.");
        }
        proxyId = proxy.nextFree;
    }
    if (
        freeProxies.size + visitedProxies.size !== tree.proxies.length ||
        visitedProxies.size !== tree.proxyCount
    ) {
        throw new TypeError("Dynamic tree proxy count is invalid.");
    }
}

export function CreateDynamicTree2D() {
    const tree = {
        root: NullIndex,
        nodes: [],
        freeNode: NullIndex,
        proxies: [],
        freeProxy: NullIndex,
        proxyCount: 0,
        traversalStacks: {
            query: CreateTraversalPool(),
            rayCast: CreateTraversalPool(),
            shapeCast: CreateTraversalPool(),
        },
        rayInputs: [],
        shapeCastInputs: [],
        shapeAabbs: [],
        sweptAabbs: [],
    };
    GrowNodePool(tree);
    GrowProxyPool(tree);
    for (const pool of Object.values(tree.traversalStacks)) {
        pool.stacks[0] = new Array(tree.nodes.length);
        pool.stacks[1] = new Array(tree.nodes.length);
    }
    tree.rayInputs[0] = CreateRayInputScratch();
    tree.rayInputs[1] = CreateRayInputScratch();
    tree.shapeCastInputs[0] = CreateShapeCastInputScratch();
    tree.shapeCastInputs[1] = CreateShapeCastInputScratch();
    tree.shapeAabbs[0] = CreateAabbScratch();
    tree.shapeAabbs[1] = CreateAabbScratch();
    tree.sweptAabbs[0] = CreateAabbScratch();
    tree.sweptAabbs[1] = CreateAabbScratch();

    function CreateProxy(aabb, categoryBits, userData) {
        ValidateAabb(aabb);
        const proxyId = AllocateProxy(tree);
        const nodeIndex = AllocateNode(tree);
        const node = tree.nodes[nodeIndex];
        CopyAabb(aabb, node.aabb);
        node.proxyId = proxyId;
        node.height = 0;

        const proxy = tree.proxies[proxyId];
        proxy.nodeIndex = nodeIndex;
        proxy.categoryBits = categoryBits >>> 0;
        proxy.userData = userData;
        InsertLeaf(tree, nodeIndex, true);
        return proxyId;
    }

    function DestroyProxy(proxyId) {
        ValidateProxyId(tree.proxies, proxyId);
        const nodeIndex = tree.proxies[proxyId].nodeIndex;
        RemoveLeaf(tree, nodeIndex);
        FreeNode(tree, nodeIndex);
        FreeProxy(tree, proxyId);
    }

    function MoveProxy(proxyId, aabb) {
        ValidateProxyId(tree.proxies, proxyId);
        ValidateAabb(aabb);
        const nodeIndex = tree.proxies[proxyId].nodeIndex;
        RemoveLeaf(tree, nodeIndex);
        CopyAabb(aabb, tree.nodes[nodeIndex].aabb);
        InsertLeaf(tree, nodeIndex, false);
    }

    function EnlargeProxy(proxyId, aabb) {
        ValidateProxyId(tree.proxies, proxyId);
        ValidateAabb(aabb);
        const leaf = tree.nodes[tree.proxies[proxyId].nodeIndex];
        AabbUnion2D(leaf.aabb, aabb, leaf.aabb);
        let parentIndex = leaf.parent;
        while (parentIndex !== NullIndex) {
            UpdateNodeBounds(tree, parentIndex);
            parentIndex = tree.nodes[parentIndex].parent;
        }
    }

    function GetFatAabb(proxyId) {
        ValidateProxyId(tree.proxies, proxyId);
        return tree.nodes[tree.proxies[proxyId].nodeIndex].aabb;
    }

    function GetUserData(proxyId) {
        ValidateProxyId(tree.proxies, proxyId);
        return tree.proxies[proxyId].userData;
    }

    function Query(aabb, maskBits, callback, context) {
        ValidateAabb(aabb);
        if (typeof callback !== "function") {
            throw new TypeError("Query callback must be a function.");
        }
        if (tree.root === NullIndex) {
            return;
        }

        const pool = tree.traversalStacks.query;
        const depth = pool.depth;
        pool.depth += 1;
        const stack = GetTraversalStack(tree, pool, depth);
        let stackCount = 0;
        const filterBits = maskBits >>> 0;
        stack[stackCount++] = tree.root;
        try {
            while (stackCount > 0) {
                const node = tree.nodes[stack[--stackCount]];
                if (!AabbOverlaps2D(aabb, node.aabb)) {
                    continue;
                }
                if (IsLeaf(node)) {
                    const proxy = tree.proxies[node.proxyId];
                    if (
                        (proxy.categoryBits & filterBits) !== 0 &&
                        callback(node.proxyId, proxy.userData, context) ===
                            false
                    ) {
                        return;
                    }
                } else {
                    stack[stackCount++] = node.right;
                    stack[stackCount++] = node.left;
                }
            }
        } finally {
            pool.depth -= 1;
        }
    }

    function RayCast(input, maskBits, callback, context) {
        if (input === null || typeof input !== "object") {
            throw new TypeError("Ray cast input must be an object.");
        }
        ValidateVector(input.origin, "Ray origin");
        ValidateVector(input.translation, "Ray translation");
        if (!Number.isFinite(input.maxFraction) || input.maxFraction < 0) {
            throw new RangeError(
                "Ray maximum fraction must be finite and non-negative.",
            );
        }
        if (typeof callback !== "function") {
            throw new TypeError("Ray cast callback must be a function.");
        }
        if (tree.root === NullIndex) {
            return;
        }

        const pool = tree.traversalStacks.rayCast;
        const depth = pool.depth;
        pool.depth += 1;
        const stack = GetTraversalStack(tree, pool, depth);
        const subInput =
            tree.rayInputs[depth] ??
            (tree.rayInputs[depth] = CreateRayInputScratch());
        let stackCount = 0;
        let maxFraction = input.maxFraction;
        const originX = input.origin.x;
        const originY = input.origin.y;
        const translationX = input.translation.x;
        const translationY = input.translation.y;
        const length = Math.sqrt(
            translationX * translationX + translationY * translationY,
        );
        const directionX = length > 0 ? translationX / length : 0;
        const directionY = length > 0 ? translationY / length : 0;
        const perpendicularX = -directionY;
        const perpendicularY = directionX;
        const filterBits = maskBits >>> 0;
        stack[stackCount++] = tree.root;

        try {
            while (stackCount > 0) {
                const node = tree.nodes[stack[--stackCount]];
                if (
                    !RayCastNodeHit(
                        node.aabb,
                        originX,
                        originY,
                        translationX,
                        translationY,
                        maxFraction,
                        perpendicularX,
                        perpendicularY,
                    )
                ) {
                    continue;
                }

                if (IsLeaf(node)) {
                    const proxy = tree.proxies[node.proxyId];
                    if ((proxy.categoryBits & filterBits) === 0) {
                        continue;
                    }
                    subInput.origin.x = originX;
                    subInput.origin.y = originY;
                    subInput.translation.x = translationX;
                    subInput.translation.y = translationY;
                    subInput.maxFraction = maxFraction;
                    const value = callback(
                        subInput,
                        node.proxyId,
                        proxy.userData,
                        context,
                    );
                    if (value === 0) {
                        return;
                    }
                    if (value > 0 && value <= maxFraction) {
                        maxFraction = value;
                    }
                } else {
                    stack[stackCount++] = node.right;
                    stack[stackCount++] = node.left;
                }
            }
        } finally {
            pool.depth -= 1;
        }
    }

    function ShapeCast(input, maskBits, callback, context) {
        if (input === null || typeof input !== "object") {
            throw new TypeError("Shape cast input must be an object.");
        }
        const proxyInput = input.proxy;
        if (
            proxyInput === null ||
            typeof proxyInput !== "object" ||
            !Array.isArray(proxyInput.points)
        ) {
            throw new TypeError("Shape cast proxy must contain points.");
        }
        if (
            !Number.isInteger(proxyInput.count) ||
            proxyInput.count < 1 ||
            proxyInput.count > 8 ||
            proxyInput.count > proxyInput.points.length
        ) {
            throw new RangeError("Shape cast proxy point count is invalid.");
        }
        if (!Number.isFinite(proxyInput.radius) || proxyInput.radius < 0) {
            throw new RangeError(
                "Shape cast proxy radius must be finite and non-negative.",
            );
        }
        for (let index = 0; index < proxyInput.count; index += 1) {
            ValidateVector(proxyInput.points[index], "Shape cast proxy point");
        }
        ValidateVector(input.translation, "Shape cast translation");
        if (!Number.isFinite(input.maxFraction) || input.maxFraction < 0) {
            throw new RangeError(
                "Shape cast maximum fraction must be finite and non-negative.",
            );
        }
        if (typeof callback !== "function") {
            throw new TypeError("Shape cast callback must be a function.");
        }
        if (tree.root === NullIndex) {
            return;
        }

        const pool = tree.traversalStacks.shapeCast;
        const depth = pool.depth;
        pool.depth += 1;
        const stack = GetTraversalStack(tree, pool, depth);
        const originAabb =
            tree.shapeAabbs[depth] ??
            (tree.shapeAabbs[depth] = CreateAabbScratch());
        const sweptAabb =
            tree.sweptAabbs[depth] ??
            (tree.sweptAabbs[depth] = CreateAabbScratch());
        const subInput =
            tree.shapeCastInputs[depth] ??
            (tree.shapeCastInputs[depth] = CreateShapeCastInputScratch());

        let lowerX = Infinity;
        let lowerY = Infinity;
        let upperX = -Infinity;
        let upperY = -Infinity;
        for (let index = 0; index < proxyInput.count; index += 1) {
            const point = proxyInput.points[index];
            lowerX = Math.min(lowerX, point.x);
            lowerY = Math.min(lowerY, point.y);
            upperX = Math.max(upperX, point.x);
            upperY = Math.max(upperY, point.y);
        }
        originAabb.lowerBound.x = lowerX - proxyInput.radius;
        originAabb.lowerBound.y = lowerY - proxyInput.radius;
        originAabb.upperBound.x = upperX + proxyInput.radius;
        originAabb.upperBound.y = upperY + proxyInput.radius;

        let stackCount = 0;
        let maxFraction = input.maxFraction;
        const translationX = input.translation.x;
        const translationY = input.translation.y;
        const filterBits = maskBits >>> 0;
        stack[stackCount++] = tree.root;

        try {
            while (stackCount > 0) {
                SetSweptAabb(
                    originAabb,
                    translationX,
                    translationY,
                    maxFraction,
                    sweptAabb,
                );
                const node = tree.nodes[stack[--stackCount]];
                if (!AabbOverlaps2D(sweptAabb, node.aabb)) {
                    continue;
                }

                if (IsLeaf(node)) {
                    const proxy = tree.proxies[node.proxyId];
                    if ((proxy.categoryBits & filterBits) === 0) {
                        continue;
                    }
                    subInput.proxy = proxyInput;
                    subInput.translation.x = translationX;
                    subInput.translation.y = translationY;
                    subInput.maxFraction = maxFraction;
                    subInput.canEncroach = input.canEncroach;
                    const value = callback(
                        subInput,
                        node.proxyId,
                        proxy.userData,
                        context,
                    );
                    if (value === 0) {
                        return;
                    }
                    if (value > 0 && value < maxFraction) {
                        maxFraction = value;
                    }
                } else {
                    stack[stackCount++] = node.right;
                    stack[stackCount++] = node.left;
                }
            }
        } finally {
            pool.depth -= 1;
        }
    }

    function Validate() {
        const visitedNodes = new Set();
        const visitedProxies = new Set();
        if (tree.root === NullIndex) {
            if (tree.proxyCount !== 0) {
                throw new TypeError("Empty dynamic tree has active proxies.");
            }
        } else {
            if (tree.nodes[tree.root].parent !== NullIndex) {
                throw new TypeError("Dynamic tree root has a parent.");
            }
            ValidateSubtree(
                tree,
                tree.root,
                NullIndex,
                visitedNodes,
                visitedProxies,
            );
        }

        if (
            visitedNodes.size !==
            (tree.proxyCount === 0 ? 0 : 2 * tree.proxyCount - 1)
        ) {
            throw new TypeError("Dynamic tree node count is invalid.");
        }
        ValidateFreeNodeList(tree, visitedNodes);
        ValidateFreeProxyList(tree, visitedProxies);
    }

    function GetHeight() {
        return tree.root === NullIndex ? 0 : tree.nodes[tree.root].height;
    }

    function GetProxyCount() {
        return tree.proxyCount;
    }

    return {
        CreateProxy,
        DestroyProxy,
        MoveProxy,
        EnlargeProxy,
        GetFatAabb,
        GetUserData,
        Query,
        RayCast,
        ShapeCast,
        Validate,
        GetHeight,
        GetProxyCount,
    };
}
