import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../src/components/physics-body-3d.js";
import { CreateEditorComponentAuthoringCatalog } from "../../src/editor/component-authoring/catalog.js";

test("registers physics body and collider settings in the editor catalog", async () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const bodyDefinition = catalog.GetById("physicsBody3D");
    const colliderDefinition = catalog.GetById("colliderSet3D");

    assert.equal(bodyDefinition.componentType, PhysicsBody3D);
    assert.equal(colliderDefinition.componentType, ColliderSet3D);
    assert.equal(
        catalog.GetInspectorByType(PhysicsBody3D).title,
        "Physics Body 3D",
    );
    assert.equal(
        catalog.GetInspectorByType(ColliderSet3D).title,
        "Collider Set 3D",
    );

    const body = await catalog.Create("physicsBody3D", {});
    const colliders = await catalog.Create("colliderSet3D", {});
    assert.equal(body.bodyType, "dynamic");
    assert.equal(colliders.shapes.length, 1);
});

test("Inspector edits body and multiple collider settings", () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    const bodyInspector = catalog.GetInspectorByType(PhysicsBody3D);
    const colliderInspector = catalog.GetInspectorByType(ColliderSet3D);
    const body = new PhysicsBody3D();
    const colliders = new ColliderSet3D();

    bodyInspector.apply({
        component: body,
        input: { value: "static" },
        fieldId: "physicsBody3D.bodyType",
        readNumber: (input) => Number(input.value),
    });
    bodyInspector.apply({
        component: body,
        input: { value: "3" },
        fieldId: "physicsBody3D.mass",
        readNumber: (input) => Number(input.value),
    });
    bodyInspector.apply({
        component: body,
        input: { value: "2" },
        fieldId: "physicsBody3D.angularVelocity.1",
        readNumber: (input) => Number(input.value),
    });
    bodyInspector.apply({
        component: body,
        input: { value: "enabled" },
        fieldId: "physicsBody3D.ccdEnabled",
        readNumber: (input) => Number(input.value),
    });
    bodyInspector.apply({
        component: body,
        input: { value: "disabled" },
        fieldId: "physicsBody3D.allowSleep",
        readNumber: (input) => Number(input.value),
    });
    assert.equal(body.bodyType, "static");
    assert.equal(body.mass, 3);
    assert.equal(body.angularVelocity[1], 2);
    assert.equal(body.ccdEnabled, true);
    assert.equal(body.allowSleep, false);

    colliderInspector.apply({
        component: colliders,
        input: { value: "2" },
        fieldId: "colliderSet3D.count",
        readNumber: (input) => Number(input.value),
    });
    colliderInspector.apply({
        component: colliders,
        input: { value: "box" },
        fieldId: "colliderSet3D.shapes.1.shape",
        readNumber: (input) => Number(input.value),
    });
    colliderInspector.apply({
        component: colliders,
        input: { value: "2" },
        fieldId: "colliderSet3D.shapes.1.halfExtents.1",
        readNumber: (input) => Number(input.value),
    });
    colliderInspector.apply({
        component: colliders,
        input: { value: "0.5" },
        fieldId: "colliderSet3D.shapes.1.rotation.2",
        readNumber: (input) => Number(input.value),
    });
    colliderInspector.apply({
        component: colliders,
        input: { value: "0.8" },
        fieldId: "colliderSet3D.shapes.1.friction",
        readNumber: (input) => Number(input.value),
    });
    colliderInspector.apply({
        component: colliders,
        input: { value: "0.25" },
        fieldId: "colliderSet3D.shapes.1.restitution",
        readNumber: (input) => Number(input.value),
    });
    colliderInspector.apply({
        component: colliders,
        input: { value: "trigger" },
        fieldId: "colliderSet3D.shapes.1.collisionMode",
        readNumber: (input) => Number(input.value),
    });
    assert.equal(colliders.shapes.length, 2);
    assert.equal(colliders.shapes[1].shape, "box");
    assert.equal(colliders.shapes[1].halfExtents[1], 2);
    assert.equal(colliders.shapes[1].rotation[2], 0.5);
    assert.equal(colliders.shapes[1].friction, 0.8);
    assert.equal(colliders.shapes[1].restitution, 0.25);
    assert.equal(colliders.shapes[1].isTrigger, true);

    colliderInspector.apply({
        component: colliders,
        input: { value: "convex" },
        fieldId: "colliderSet3D.shapes.1.shape",
        readNumber: (input) => Number(input.value),
    });
    colliderInspector.apply({
        component: colliders,
        input: {
            value: JSON.stringify([
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
            ]),
        },
        fieldId: "colliderSet3D.shapes.1.vertices",
        readNumber: (input) => Number(input.value),
    });
    assert.equal(colliders.shapes[1].shape, "convex");
    assert.equal(colliders.shapes[1].vertices.length, 4);
});
