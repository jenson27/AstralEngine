import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";
import {
    CreatePhysicsShapeProxyRecord,
    UpdatePhysicsShapeProxyRecord,
} from "../../src/physics/3d/shapes/physics-shape-proxy-3d.js";

test("reuses query proxy buffers across shape changes", () => {
    const body = {
        position: new Vector3(0, 0, 0),
        rotation: new Quaternion(0, 0, 0, 1),
        localCenterOfMass: new Vector3(0, 0, 0),
    };
    const box = { shape: "box", halfExtents: new Vector3(0.5, 0.5, 0.5) };
    const proxy = CreatePhysicsShapeProxyRecord(body, box, 0);
    const centerBuffer = proxy.center;
    const minimumBuffer = proxy.minimum;
    const maximumBuffer = proxy.maximum;
    const axesBuffer = proxy.axes;
    const axisBuffers = [...proxy.axes];
    const vertexArrayBuffer = proxy.polyVertices;
    const vertexBuffers = [...proxy.polyVertices];

    body.position = new Vector3(2, 0, 0);
    const convex = {
        shape: "convex",
        cookedGeometry: {
            faces: [[0, 1, 2, 3]],
            vertices: [
                new Vector3(-1, -1, -1),
                new Vector3(1, -1, -1),
                new Vector3(-1, 1, -1),
                new Vector3(-1, -1, 1),
            ],
        },
    };
    UpdatePhysicsShapeProxyRecord(proxy, body, convex, 0);

    assert.strictEqual(proxy.center, centerBuffer);
    assert.strictEqual(proxy.minimum, minimumBuffer);
    assert.strictEqual(proxy.maximum, maximumBuffer);
    assert.strictEqual(proxy.polyVertices, vertexArrayBuffer);
    assert.strictEqual(proxy.polyVertices[0], vertexBuffers[0]);
    assert.deepEqual(proxy.center.ToArray(), [1.5, -0.5, -0.5]);
    assert.deepEqual(proxy.minimum.ToArray(), [1, -1, -1]);
    assert.deepEqual(proxy.maximum.ToArray(), [3, 1, 1]);
    assert.equal(proxy.axes, null);

    const staticMesh = {
        shape: "staticMesh",
        cookedGeometry: {
            bounds: {
                minimum: new Vector3(-2, -1, -0.5),
                maximum: new Vector3(2, 1, 0.5),
            },
        },
    };
    UpdatePhysicsShapeProxyRecord(proxy, body, staticMesh, 0);
    assert.strictEqual(proxy.center, centerBuffer);
    assert.strictEqual(proxy.minimum, minimumBuffer);
    assert.strictEqual(proxy.maximum, maximumBuffer);
    assert.equal(proxy.polyVertices, null);
    assert.equal(proxy.polyFaces, null);
    assert.deepEqual(proxy.minimum.ToArray(), [0, -1, -0.5]);
    assert.deepEqual(proxy.maximum.ToArray(), [4, 1, 0.5]);

    UpdatePhysicsShapeProxyRecord(proxy, body, box, 0);
    assert.strictEqual(proxy.axes, axesBuffer);
    assert.strictEqual(proxy.polyVertices, vertexArrayBuffer);
    for (let index = 0; index < 3; index += 1) {
        assert.strictEqual(proxy.axes[index], axisBuffers[index]);
    }
    for (let index = 0; index < 8; index += 1) {
        assert.strictEqual(proxy.polyVertices[index], vertexBuffers[index]);
    }
    assert.deepEqual(proxy.center.ToArray(), [2, 0, 0]);
    assert.deepEqual(proxy.minimum.ToArray(), [1.5, -0.5, -0.5]);
    assert.deepEqual(proxy.maximum.ToArray(), [2.5, 0.5, 0.5]);
});
