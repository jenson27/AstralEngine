import { GetPhysicsColliderGeometry3D } from "./physics-collider-asset-3d.js";
import { CookConvexCollider3D } from "./physics-convex-hull-cooker-3d.js";
import {
    CookStaticMeshCollider3D,
    QueryStaticMeshTriangles,
} from "./physics-static-mesh-cooker-3d.js";

export {
    CookConvexCollider3D,
    CookStaticMeshCollider3D,
    QueryStaticMeshTriangles,
};

const cookedGeometryByCollider = new WeakMap();

export function GetCookedColliderGeometry(collider) {
    if (!collider || typeof collider !== "object") {
        throw new TypeError("Collider geometry source must be an object.");
    }
    if (collider.physicsAssetHandle) {
        return GetPhysicsColliderGeometry3D(
            collider.physicsAssetHandle.Current,
            collider.shape,
            collider.geometryIndex,
        );
    }
    if (collider.cookedGeometry) {
        return collider.cookedGeometry;
    }
    const cachedGeometry = cookedGeometryByCollider.get(collider);
    if (cachedGeometry) {
        return cachedGeometry;
    }

    let cookedGeometry;
    if (collider.shape === "convex") {
        cookedGeometry = CookConvexCollider3D(collider.vertices);
    } else if (collider.shape === "staticMesh") {
        cookedGeometry = CookStaticMeshCollider3D(
            collider.vertices,
            collider.indices,
        );
    } else {
        return null;
    }
    cookedGeometryByCollider.set(collider, cookedGeometry);
    return cookedGeometry;
}
