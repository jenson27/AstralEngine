import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";
import {
    CreatePhysicsShapeProxy,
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

function ToProxyArrays(proxy) {
    return {
        center: proxy.center.ToArray(),
        minimum: proxy.minimum.ToArray(),
        maximum: proxy.maximum.ToArray(),
        polyVertices: proxy.polyVertices.map((vertex) => vertex.ToArray()),
    };
}

test("preserves box proxy geometry for normalized and zero rotations", () => {
    const box = {
        shape: "box",
        halfExtents: new Vector3(1, 1, 1),
    };
    const rotations = [
        new Quaternion(0, 0, 0, 2),
        new Quaternion(0.2, 0.4, 0.1, 3),
        new Quaternion(0, 0, 0, 0),
    ];
    const proxies = rotations.map((rotation) =>
        CreatePhysicsShapeProxyRecord(
            {
                position: new Vector3(),
                rotation,
                localCenterOfMass: new Vector3(),
            },
            box,
            0,
        ),
    );
    const createdValues = proxies.map(ToProxyArrays);
    const axisAlignedValues = {
        center: [0, 0, 0],
        minimum: [-1, -1, -1],
        maximum: [1, 1, 1],
        polyVertices: [
            [-1, -1, -1],
            [1, -1, -1],
            [-1, 1, -1],
            [1, 1, -1],
            [-1, -1, 1],
            [1, -1, 1],
            [-1, 1, 1],
            [1, 1, 1],
        ],
    };

    assert.deepEqual(createdValues[0], axisAlignedValues);
    assert.deepEqual(createdValues[1], {
        center: [0, 0, 0],
        minimum: [-1.2757871878393052, -1.1932681867535289, -1.3517915309446253],
        maximum: [1.2757871878393052, 1.1932681867535289, 1.3517915309446253],
        polyVertices: [
            [-1.1802388707926168, -0.9500542888165038, -0.8393051031487513],
            [0.745928338762215, -0.7850162866449512, -1.3517915309446253],
            [-1.275787187839305, 1.0282301845819761, -0.5613463626492943],
            [0.6503800217155267, 1.1932681867535289, -1.0738327904451683],
            [-0.6503800217155267, -1.1932681867535289, 1.0738327904451683],
            [1.275787187839305, -1.0282301845819761, 0.5613463626492943],
            [-0.745928338762215, 0.7850162866449512, 1.3517915309446253],
            [1.1802388707926168, 0.9500542888165038, 0.8393051031487513],
        ],
    });
    assert.deepEqual(createdValues[2], axisAlignedValues);

    UpdatePhysicsShapeProxyRecord(
        proxies[1],
        {
            position: new Vector3(2, 0, 0),
            rotation: new Quaternion(0, 0, 0, 0),
            localCenterOfMass: new Vector3(),
        },
        box,
        0,
    );

    assert.deepEqual(ToProxyArrays(proxies[1]), {
        center: [2, 0, 0],
        minimum: [1, -1, -1],
        maximum: [3, 1, 1],
        polyVertices: [
            [1, -1, -1],
            [3, -1, -1],
            [1, 1, -1],
            [3, 1, -1],
            [1, -1, 1],
            [3, -1, 1],
            [1, 1, 1],
            [3, 1, 1],
        ],
    });
});

test("computes exact rotated box bounds for both proxy paths", () => {
    const body = {
        position: new Vector3(),
        rotation: Quaternion.FromEuler(new Vector3(0.3, 0.7, 0.1)),
        localCenterOfMass: new Vector3(),
    };
    const box = {
        shape: "box",
        halfExtents: new Vector3(0.5, 1, 2),
    };
    const minimum = [
        -1.7583099069529375,
        -1.4729521967389645,
        -2.0094984647394933,
    ];
    const maximum = [
        1.7583099069529375,
        1.4729521967389645,
        2.0094984647394933,
    ];
    const proxy = CreatePhysicsShapeProxy(body, box, 0);
    const record = CreatePhysicsShapeProxyRecord(body, box, 0);

    assert.deepEqual(proxy.minimum.ToArray(), minimum);
    assert.deepEqual(proxy.maximum.ToArray(), maximum);
    assert.deepEqual(record.minimum.ToArray(), minimum);
    assert.deepEqual(record.maximum.ToArray(), maximum);
});
