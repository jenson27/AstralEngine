import assert from "node:assert/strict";
import test from "node:test";
import { Parent } from "../../src/components/parent.js";
import { Transform } from "../../src/components/transform.js";
import {
    ComputeParentWorldInto,
    CreateParentWorld,
    ReadEntityWorldPoseInto,
} from "../../src/editor/scene/entity-world-position.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";

const ENTITY_ID = "10203040-aaaa-4aaa-8aaa-102030405060";
const PARENT_ID = "20304050-bbbb-4bbb-9bbb-203040506070";
const GRANDPARENT_ID = "30405060-cccc-4ccc-accc-304050607080";

function CreateTransform(position, rotation = [0, 0, 0], scale = [1, 1, 1]) {
    const transform = new Transform();
    transform.position.Set(...position);
    transform.rotation.Set(...rotation);
    transform.scale.Set(...scale);
    return transform;
}

function CreateEntityManager(entries) {
    const componentsByEntityId = new Map(
        entries.map(([entityId, components]) => [
            entityId,
            new Map(components),
        ]),
    );
    return {
        GetComponent(entityId, componentType) {
            return componentsByEntityId.get(entityId)?.get(componentType) ?? null;
        },
    };
}

test("copies the exact local pose when the entity has no parent", () => {
    const transform = CreateTransform([0.1, 2, 3], [0, 0.5, 0]);
    transform.WorldMatrix.elements[12] = 0.1;
    const entityManager = CreateEntityManager([]);
    const outPosition = new Vector3();
    const outRotation = new Quaternion();

    assert.strictEqual(
        ReadEntityWorldPoseInto(
            entityManager,
            ENTITY_ID,
            transform,
            outPosition,
            outRotation,
        ),
        outPosition,
    );
    assert.deepEqual(outPosition.ToArray(), [0.1, 2, 3]);
    assert.deepEqual(
        outRotation.ToArray(),
        Quaternion.FromEuler(transform.rotation).ToArray(),
    );
    assert.equal(transform.WorldMatrix.elements[12], 0.10000000149011612);
});

test("composes a child's local rotation after its parent's world rotation", () => {
    const parent = CreateTransform([0, 0, 0], [0, Math.PI / 2, 0]);
    const child = CreateTransform([0, 0, 0], [0.3, 0, 0]);
    const entityManager = CreateEntityManager([
        [PARENT_ID, [[Transform, parent]]],
        [ENTITY_ID, [[Transform, child], [Parent, new Parent(PARENT_ID)]]],
    ]);
    const outPosition = new Vector3();
    const outRotation = new Quaternion();

    ReadEntityWorldPoseInto(
        entityManager,
        ENTITY_ID,
        child,
        outPosition,
        outRotation,
    );

    const expectedRotation = Quaternion.FromEuler(parent.rotation).Multiply(
        Quaternion.FromEuler(child.rotation),
    );
    for (const component of ["x", "y", "z", "w"]) {
        assert.ok(
            Math.abs(outRotation[component] - expectedRotation[component]) <
                1e-12,
        );
    }
});

test("returns false when the entity has no parent", () => {
    const entityManager = CreateEntityManager([]);
    const parentWorld = CreateParentWorld();

    assert.equal(
        ComputeParentWorldInto(entityManager, ENTITY_ID, parentWorld),
        false,
    );
});

test("reads a child's world position from a 64-bit parent chain", () => {
    const grandparent = CreateTransform([1, 0, 0]);
    const parent = CreateTransform([0, 2, 0], [0, 0, 0], [2, 2, 2]);
    const child = CreateTransform([1, 0, 0]);
    const entityManager = CreateEntityManager([
        [GRANDPARENT_ID, [[Transform, grandparent]]],
        [
            PARENT_ID,
            [
                [Transform, parent],
                [Parent, new Parent(GRANDPARENT_ID)],
            ],
        ],
        [
            ENTITY_ID,
            [
                [Transform, child],
                [Parent, new Parent(PARENT_ID)],
            ],
        ],
    ]);
    const parentWorld = CreateParentWorld();
    const worldPosition = new Vector3();
    const worldRotation = new Quaternion();

    assert.equal(
        ComputeParentWorldInto(entityManager, ENTITY_ID, parentWorld),
        true,
    );
    ReadEntityWorldPoseInto(
        entityManager,
        ENTITY_ID,
        child,
        worldPosition,
        worldRotation,
    );

    assert.deepEqual(worldPosition.ToArray(), [3, 2, 0]);
});

test("matches the 32-bit world matrix for a rotated and scaled chain", () => {
    const grandparent = CreateTransform(
        [1.25, -2, 3],
        [0.31, -0.47, 0.22],
        [1.5, 0.75, 2.1],
    );
    const parent = CreateTransform(
        [-0.4, 1.2, 0.7],
        [-0.18, 0.63, -0.35],
        [0.8, 1.3, 0.6],
    );
    const child = CreateTransform([0.27, -1.1, 2.4]);
    const entityManager = CreateEntityManager([
        [GRANDPARENT_ID, [[Transform, grandparent]]],
        [
            PARENT_ID,
            [
                [Transform, parent],
                [Parent, new Parent(GRANDPARENT_ID)],
            ],
        ],
        [
            ENTITY_ID,
            [
                [Transform, child],
                [Parent, new Parent(PARENT_ID)],
            ],
        ],
    ]);
    const worldPosition = new Vector3();
    const worldRotation = new Quaternion();

    grandparent.UpdateWorldMatrix(null, 1);
    parent.UpdateWorldMatrix(grandparent.WorldMatrix, 1);
    child.UpdateWorldMatrix(parent.WorldMatrix, 1);
    ReadEntityWorldPoseInto(
        entityManager,
        ENTITY_ID,
        child,
        worldPosition,
        worldRotation,
    );

    for (let axis = 0; axis < 3; axis += 1) {
        assert.ok(
            Math.abs(
                worldPosition.GetAxis(axis) -
                    child.WorldMatrix.elements[12 + axis],
            ) < 1e-6,
        );
    }
});
