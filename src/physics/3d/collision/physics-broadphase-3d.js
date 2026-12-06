import { CreateSweepAndPruneBroadphase } from "./physics-sweep-and-prune-3d.js";
import { CreateDynamicAabbTreeBroadphase } from "./physics-dynamic-aabb-tree-3d.js";

export { CreateSweepAndPruneBroadphase } from "./physics-sweep-and-prune-3d.js";
export { CreateDynamicAabbTreeBroadphase } from "./physics-dynamic-aabb-tree-3d.js";
export { PassesPhysicsCollisionFilter } from "./physics-broadphase-common-3d.js";

export const PhysicsBroadphaseStrategy = Object.freeze({
    SweepAndPrune: "sweep-and-prune",
    DynamicAabbTree: "dynamic-aabb-tree",
});

export function CreatePhysicsBroadphase(strategy) {
    if (strategy === PhysicsBroadphaseStrategy.SweepAndPrune) {
        return CreateSweepAndPruneBroadphase();
    }
    if (strategy === PhysicsBroadphaseStrategy.DynamicAabbTree) {
        return CreateDynamicAabbTreeBroadphase();
    }
    throw new TypeError("Unknown physics broadphase strategy: " + strategy);
}
