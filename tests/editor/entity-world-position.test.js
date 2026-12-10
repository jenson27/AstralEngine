import assert from "node:assert/strict";
import test from "node:test";
import { Parent } from "../../src/components/parent.js";
import { ReadEntityWorldPositionInto } from "../../src/editor/scene/entity-world-position.js";
import { Vector3 } from "../../src/math/vector3.js";

const ENTITY_ID = "10203040-aaaa-4aaa-8aaa-102030405060";

function CreateTransform(position, worldPosition) {
    const elements = new Float32Array(16);
    elements.set(worldPosition, 12);
    return { position, WorldMatrix: { elements } };
}

test("copies the exact local position when the entity has no parent", () => {
    const transform = CreateTransform(
        new Vector3(0.1, 2, 3),
        [0.1, 20, 30],
    );
    const entityManager = { GetComponent: () => null };
    const out = new Vector3();

    assert.strictEqual(
        ReadEntityWorldPositionInto(entityManager, ENTITY_ID, transform, out),
        out,
    );
    assert.deepEqual(out.ToArray(), [0.1, 2, 3]);
    assert.equal(transform.WorldMatrix.elements[12], 0.10000000149011612);
});

test("reads the world matrix translation when the entity has a parent", () => {
    const parent = new Parent("20304050-bbbb-4bbb-9bbb-203040506070");
    const transform = CreateTransform(
        new Vector3(9, 8, 7),
        [0.1, 4.25, -7.5],
    );
    const entityManager = {
        GetComponent(_entityId, componentType) {
            return componentType === Parent ? parent : null;
        },
    };
    const out = new Vector3();

    ReadEntityWorldPositionInto(entityManager, ENTITY_ID, transform, out);

    assert.deepEqual(out.ToArray(), [0.10000000149011612, 4.25, -7.5]);
});
