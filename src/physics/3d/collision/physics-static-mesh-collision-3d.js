import { Quaternion } from "../../../math/quaternion.js";
import { Vector3 } from "../../../math/vector3.js";

import {
    GetBoundsCorners,
    GetWorldBounds,
    OverlapsOnAllAxes,
} from "../shapes/physics-shape-proxy-3d.js";
import { QueryStaticMeshTriangles } from "../shapes/physics-shape-cooker-3d.js";
import { FindPolyhedronContact, FindSphereTriangleContact } from "./physics-poly-collision-3d.js";

export function GetMeshQueryBounds(meshProxy, otherProxy) {
    const localCorners = GetBoundsCorners(otherProxy).map((corner) =>
        Quaternion.InverseRotate(
            meshProxy.orientation,
            Vector3.Subtract(corner, meshProxy.center),
        ),
    );
    return GetWorldBounds(localCorners);
}

export function GetMeshTriangleWorldVertices(meshProxy, triangleIndex) {
    const { indices, vertices } = meshProxy.cookedGeometry;
    return [0, 1, 2].map((corner) => {
        const vertex = vertices[indices[triangleIndex * 3 + corner]];
        return Vector3.Add(meshProxy.center, Quaternion.Rotate(meshProxy.orientation, vertex));
    });
}

export function FindStaticMeshContact(meshProxy, otherProxy, meshIsLeft, metrics) {
    const queryBounds = GetMeshQueryBounds(meshProxy, otherProxy);
    const triangleIndices = QueryStaticMeshTriangles(
        meshProxy.cookedGeometry,
        queryBounds,
    );
    if (metrics) {
        metrics["physics.mesh.triangles-tested"] += triangleIndices.length;
    }
    let bestContact = null;
    for (const triangleIndex of triangleIndices) {
        const triangle = GetMeshTriangleWorldVertices(
            meshProxy,
            triangleIndex,
        );
        let contact;
        if (otherProxy.collider.shape === "sphere") {
            contact = FindSphereTriangleContact(
                otherProxy.center,
                otherProxy.collider.radius,
                triangle,
            );
            if (meshIsLeft && contact) {
                contact = {
                    ...contact,
                    normal: Vector3.Scale(contact.normal, -1),
                };
            }
        } else if (meshIsLeft) {
            contact = FindPolyhedronContact(
                triangle,
                [[0, 1, 2]],
                otherProxy.polyVertices,
                otherProxy.polyFaces,
            );
        } else {
            contact = FindPolyhedronContact(
                otherProxy.polyVertices,
                otherProxy.polyFaces,
                triangle,
                [[0, 1, 2]],
            );
        }
        if (
            contact &&
            (!bestContact ||
                contact.points[0].penetration >
                    bestContact.points[0].penetration)
        ) {
            bestContact = contact;
        }
    }
    return bestContact;
}

export function GetStaticSweepFeatures(proxy, sweptBounds, metrics) {
    if (proxy.collider.shape === "staticMesh") {
        const localBounds = GetMeshQueryBounds(proxy, sweptBounds);
        const triangleIndices = QueryStaticMeshTriangles(
            proxy.cookedGeometry,
            localBounds,
        );
        if (metrics) {
            metrics["physics.mesh.triangles-tested"] += triangleIndices.length;
        }
        return triangleIndices.map(
            (triangleIndex) => ({
                triangle: GetMeshTriangleWorldVertices(proxy, triangleIndex),
            }),
        );
    }
    return OverlapsOnAllAxes(proxy, sweptBounds) ? [proxy] : [];
}
