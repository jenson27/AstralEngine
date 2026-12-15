// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { Bounds3 } from "../../../math/bounds3.js";

import { QueryStaticMeshTriangles } from "../shapes/physics-shape-cooker-3d.js";
import { FindPolyhedronContact, FindSphereTriangleContact } from "./physics-poly-collision-3d.js";

export function GetMeshQueryBounds(meshProxy, otherProxy) {
    const localCorners = Bounds3.GetCorners(otherProxy).map((corner) =>
        meshProxy.orientation.InverseRotate(
            corner.Subtract(meshProxy.center),
        ),
    );
    return Bounds3.FromPoints(localCorners);
}

export function GetMeshTriangleWorldVertices(meshProxy, triangleIndex) {
    const { indices, vertices } = meshProxy.cookedGeometry;
    return [0, 1, 2].map((corner) => {
        const vertex = vertices[indices[triangleIndex * 3 + corner]];
        return meshProxy.center.Add(meshProxy.orientation.Rotate(vertex));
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
                    normal: contact.normal.Scale(-1),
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
    return Bounds3.Overlaps(proxy, sweptBounds) ? [proxy] : [];
}
