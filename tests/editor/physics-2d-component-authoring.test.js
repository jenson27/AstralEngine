import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet2D } from "../../src/components/collider-set-2d.js";
import { PhysicsBody2D } from "../../src/components/physics-body-2d.js";
import { ColliderSet2DInspector } from "../../src/editor/panels/inspector/components/collider-set-2d-inspector.js";
import { PhysicsBody2DInspector } from "../../src/editor/panels/inspector/components/physics-body-2d-inspector.js";
import { CreateEditorComponentAuthoringCatalog } from "../../src/editor/component-authoring/catalog.js";
import { CharacterController3D } from "../../src/components/character-controller-3d.js";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../src/components/physics-body-3d.js";
import { Transform } from "../../src/components/transform.js";

async function ApplyCollider(component, fieldId, value) {
    const edit = await ColliderSet2DInspector.prepareApply({
        component,
        input: { value, checked: value === "true" },
        fieldId,
        readNumber: (input) => Number(input.value),
    });
    edit.Commit();
}

test("Physics Body 2D edits and syncs every settings field", () => {
    const component = new PhysicsBody2D();
    const apply = (fieldId, value) =>
        PhysicsBody2DInspector.apply({
            component,
            input: { value },
            fieldId,
            readNumber: (input) => Number(input.value),
        });

    apply("physicsBody2D.bodyType", "static");
    apply("physicsBody2D.mass", "4");
    apply("physicsBody2D.linearVelocity.0", "2.5");
    apply("physicsBody2D.linearVelocity.1", "-1");
    apply("physicsBody2D.angularVelocity", "0.75");
    apply("physicsBody2D.gravityScale", "-0.25");
    apply("physicsBody2D.linearDamping", "0.3");
    apply("physicsBody2D.angularDamping", "0.4");
    apply("physicsBody2D.fixedRotation", "enabled");
    apply("physicsBody2D.allowSleep", "disabled");

    assert.deepEqual(PhysicsBody2DInspector.sync({ component }), {
        "physicsBody2D.bodyType": "static",
        "physicsBody2D.mass": 4,
        "physicsBody2D.linearVelocity.0": 2.5,
        "physicsBody2D.linearVelocity.1": -1,
        "physicsBody2D.angularVelocity": 0.75,
        "physicsBody2D.gravityScale": -0.25,
        "physicsBody2D.linearDamping": 0.3,
        "physicsBody2D.angularDamping": 0.4,
        "physicsBody2D.fixedRotation": "enabled",
        "physicsBody2D.allowSleep": "disabled",
    });
});

test("Physics Body 2D rejects invalid edits without changing settings", () => {
    const component = new PhysicsBody2D();
    const before = PhysicsBody2DInspector.capture({ component });
    const apply = (fieldId, value) =>
        PhysicsBody2DInspector.apply({
            component,
            input: { value },
            fieldId,
            readNumber: (input) => Number(input.value),
        });

    assert.throws(
        () => apply("physicsBody2D.mass", "0"),
        /mass must be greater than zero/,
    );
    assert.throws(
        () => apply("physicsBody2D.linearVelocity.2", "5"),
        /Unknown Physics Body 2D field/,
    );
    assert.deepEqual(PhysicsBody2DInspector.capture({ component }), before);
});

test("physics 2D inspectors capture and restore component settings", async () => {
    const body = new PhysicsBody2D();
    const savedBody = PhysicsBody2DInspector.capture({ component: body });
    PhysicsBody2DInspector.apply({
        component: body,
        input: { value: "3" },
        fieldId: "physicsBody2D.gravityScale",
        readNumber: (input) => Number(input.value),
    });
    PhysicsBody2DInspector.restore({ component: body, value: savedBody });
    assert.deepEqual(PhysicsBody2DInspector.capture({ component: body }), savedBody);

    const colliders = new ColliderSet2D();
    const savedColliders = ColliderSet2DInspector.capture({ component: colliders });
    await ApplyCollider(colliders, "colliderSet2D.shapes.0.shape", "box");
    ColliderSet2DInspector.restore({ component: colliders, value: savedColliders });
    assert.deepEqual(
        ColliderSet2DInspector.capture({ component: colliders }),
        savedColliders,
    );
});

test("Collider Set 2D edits and syncs common fields and every shape type", async () => {
    const component = new ColliderSet2D();
    const sync = () => ColliderSet2DInspector.sync({ component });

    await ApplyCollider(component, "colliderSet2D.shapes.0.radius", "0.75");
    assert.equal(sync()["colliderSet2D.shapes.0.radius"], 0.75);
    await ApplyCollider(component, "colliderSet2D.shapes.0.shape", "capsule");
    assert.deepEqual(component.shapes[0].center1, [-0.5, 0]);
    assert.deepEqual(component.shapes[0].center2, [0.5, 0]);
    assert.equal(component.shapes[0].radius, 0.25);
    await ApplyCollider(component, "colliderSet2D.shapes.0.center1.0", "-0.75");
    await ApplyCollider(component, "colliderSet2D.shapes.0.center1.1", "-0.25");
    await ApplyCollider(component, "colliderSet2D.shapes.0.center2.0", "1.25");
    await ApplyCollider(component, "colliderSet2D.shapes.0.center2.1", "0.5");
    await ApplyCollider(component, "colliderSet2D.shapes.0.radius", "0.4");
    assert.deepEqual(
        [
            sync()["colliderSet2D.shapes.0.center1.0"],
            sync()["colliderSet2D.shapes.0.center1.1"],
            sync()["colliderSet2D.shapes.0.center2.0"],
            sync()["colliderSet2D.shapes.0.center2.1"],
            sync()["colliderSet2D.shapes.0.radius"],
        ],
        [-0.75, -0.25, 1.25, 0.5, 0.4],
    );
    await ApplyCollider(component, "colliderSet2D.shapes.0.shape", "box");
    assert.deepEqual(component.shapes[0].halfExtents, [0.5, 0.5]);
    assert.equal(component.shapes[0].radius, 0.01);
    await ApplyCollider(component, "colliderSet2D.shapes.0.halfExtents.0", "0.75");
    await ApplyCollider(component, "colliderSet2D.shapes.0.halfExtents.1", "1.5");
    await ApplyCollider(component, "colliderSet2D.shapes.0.radius", "0.02");
    assert.deepEqual(
        [
            sync()["colliderSet2D.shapes.0.halfExtents.0"],
            sync()["colliderSet2D.shapes.0.halfExtents.1"],
            sync()["colliderSet2D.shapes.0.radius"],
        ],
        [0.75, 1.5, 0.02],
    );
    await ApplyCollider(component, "colliderSet2D.shapes.0.shape", "polygon");
    assert.deepEqual(component.shapes[0].vertices, [[0, 0], [1, 0], [0, 1]]);
    assert.equal(component.shapes[0].radius, 0.01);
    await ApplyCollider(component, "colliderSet2D.shapes.0.vertices.0.0", "-0.25");
    await ApplyCollider(component, "colliderSet2D.shapes.0.vertices.0.1", "0.25");
    await ApplyCollider(component, "colliderSet2D.shapes.0.vertices.1.0", "1.5");
    await ApplyCollider(component, "colliderSet2D.shapes.0.vertices.1.1", "0.25");
    await ApplyCollider(component, "colliderSet2D.shapes.0.radius", "0.03");
    assert.deepEqual(
        [
            sync()["colliderSet2D.shapes.0.vertices.0.0"],
            sync()["colliderSet2D.shapes.0.vertices.0.1"],
            sync()["colliderSet2D.shapes.0.vertices.1.0"],
            sync()["colliderSet2D.shapes.0.vertices.1.1"],
            sync()["colliderSet2D.shapes.0.radius"],
        ],
        [-0.25, 0.25, 1.5, 0.25, 0.03],
    );
    await ApplyCollider(component, "colliderSet2D.shapes.0.shape", "segment");
    assert.deepEqual(component.shapes[0].point1, [-0.5, 0]);
    assert.deepEqual(component.shapes[0].point2, [0.5, 0]);
    await ApplyCollider(component, "colliderSet2D.shapes.0.point1.0", "-0.75");
    await ApplyCollider(component, "colliderSet2D.shapes.0.point1.1", "-0.25");
    await ApplyCollider(component, "colliderSet2D.shapes.0.point2.0", "1.5");
    await ApplyCollider(component, "colliderSet2D.shapes.0.point2.1", "0.5");
    await ApplyCollider(component, "colliderSet2D.shapes.0.offset.0", "2");
    await ApplyCollider(component, "colliderSet2D.shapes.0.offset.1", "-3");
    await ApplyCollider(component, "colliderSet2D.shapes.0.rotation", "0.5");
    await ApplyCollider(component, "colliderSet2D.shapes.0.friction", "0.8");
    await ApplyCollider(component, "colliderSet2D.shapes.0.restitution", "0.25");
    await ApplyCollider(component, "colliderSet2D.shapes.0.isTrigger", "enabled");
    await ApplyCollider(component, "colliderSet2D.shapes.0.layer", "2");
    await ApplyCollider(component, "colliderSet2D.shapes.0.collisionMask.2", "false");

    const shape = component.shapes[0];
    assert.equal(shape.shape, "segment");
    assert.deepEqual(shape.offset, [2, -3]);
    assert.equal(shape.rotation, 0.5);
    assert.equal(shape.friction, 0.8);
    assert.equal(shape.restitution, 0.25);
    assert.equal(shape.isTrigger, true);
    assert.equal(shape.layer, 2);
    assert.equal(shape.collisionMask, 0xfffffffb);
    assert.deepEqual(shape.point1, [-0.75, -0.25]);
    assert.deepEqual(shape.point2, [1.5, 0.5]);

    assert.deepEqual(ColliderSet2DInspector.sync({ component }), {
        "colliderSet2D.count": 1,
        "colliderSet2D.shapes.0.shape": "segment",
        "colliderSet2D.shapes.0.offset.0": 2,
        "colliderSet2D.shapes.0.offset.1": -3,
        "colliderSet2D.shapes.0.rotation": 0.5,
        "colliderSet2D.shapes.0.friction": 0.8,
        "colliderSet2D.shapes.0.restitution": 0.25,
        "colliderSet2D.shapes.0.isTrigger": "enabled",
        "colliderSet2D.shapes.0.layer": "2",
        ...Object.fromEntries(
            Array.from({ length: 32 }, (_, layer) => [
                `colliderSet2D.shapes.0.collisionMask.${layer}`,
                layer !== 2,
            ]),
        ),
        "colliderSet2D.shapes.0.point1.0": -0.75,
        "colliderSet2D.shapes.0.point1.1": -0.25,
        "colliderSet2D.shapes.0.point2.0": 1.5,
        "colliderSet2D.shapes.0.point2.1": 0.5,
    });
});

test("Collider Set 2D shape count stays between one and thirty-two", async () => {
    const component = new ColliderSet2D();
    await ApplyCollider(component, "colliderSet2D.count", "2");
    assert.equal(component.shapes.length, 2);
    assert.equal(component.shapes[1].shape, "circle");
    assert.equal(component.shapes[1].radius, 0.5);
    assert.equal(component.shapes[1].friction, 0.6);
    assert.equal(ColliderSet2DInspector.sync({ component })["colliderSet2D.count"], 2);

    await ApplyCollider(component, "colliderSet2D.count", "32");
    assert.equal(component.shapes.length, 32);
    await ApplyCollider(component, "colliderSet2D.count", "2");

    const before = ColliderSet2DInspector.capture({ component });
    await assert.rejects(ApplyCollider(component, "colliderSet2D.count", "0"));
    await assert.rejects(ApplyCollider(component, "colliderSet2D.count", "33"));
    assert.deepEqual(ColliderSet2DInspector.capture({ component }), before);
});

test("Collider Set 2D rejects invalid edits without changing shapes", async () => {
    const component = new ColliderSet2D();
    const before = ColliderSet2DInspector.capture({ component });

    await assert.rejects(
        ApplyCollider(component, "colliderSet2D.shapes.0.offset.2", "1"),
        /Unknown Collider Set 2D offset field/,
    );
    const invalidRadius = await ColliderSet2DInspector.prepareApply({
        component,
        input: { value: "0" },
        fieldId: "colliderSet2D.shapes.0.radius",
        readNumber: (input) => Number(input.value),
    });
    assert.throws(
        () => invalidRadius.Commit(),
        /radius must be greater than zero/,
    );
    assert.deepEqual(ColliderSet2DInspector.capture({ component }), before);
});

test("Collider Set 2D vertex buttons preserve the three to eight vertex range", async () => {
    const component = new ColliderSet2D();
    await ApplyCollider(component, "colliderSet2D.shapes.0.shape", "polygon");

    await ApplyCollider(component, "colliderSet2D.shapes.0.vertices.add", "add");
    assert.equal(component.shapes[0].vertices.length, 4);
    assert.deepEqual(component.shapes[0].vertices[3], [0, 0.5]);
    await ApplyCollider(component, "colliderSet2D.shapes.0.vertices.remove", "remove");
    assert.equal(component.shapes[0].vertices.length, 3);
    await assert.rejects(
        ApplyCollider(component, "colliderSet2D.shapes.0.vertices.remove", "remove"),
        /cannot be fewer than 3/,
    );

    for (let index = 0; index < 5; index += 1) {
        await ApplyCollider(component, "colliderSet2D.shapes.0.vertices.add", "add");
    }
    assert.equal(component.shapes[0].vertices.length, 8);
    await assert.rejects(
        ApplyCollider(component, "colliderSet2D.shapes.0.vertices.add", "add"),
        /cannot exceed 8/,
    );
    assert.equal(component.shapes[0].vertices.length, 8);
});

test("Collider Set 2D renders layer names from getPhysicsLayers", () => {
    const previousDocument = globalThis.document;
    globalThis.document = {
        createElement: (tagName) => ({
            tagName,
            dataset: {},
            children: [],
            append(...children) {
                this.children.push(...children);
            },
            addEventListener() {},
            setAttribute() {},
        }),
    };

    try {
        const container = globalThis.document.createElement("div");
        const layers = [
            { slot: 0, name: "Ground" },
            { slot: 3, name: "Player" },
        ];
        ColliderSet2DInspector.render(container, {
            component: new ColliderSet2D([{
                shape: "polygon",
                vertices: [[0, 0], [1, 0], [0, 1]],
                radius: 0.01,
            }]),
            getPhysicsLayers: () => layers,
        });
        const elements = [];
        const visit = (element) => {
            elements.push(element);
            element.children.forEach(visit);
        };
        visit(container);

        const layerSelect = elements.find(
            (element) =>
                element.tagName === "select" &&
                element.dataset.inspectorField === "colliderSet2D.shapes.0.layer",
        );
        assert.deepEqual(
            layerSelect.children.map(({ value, textContent }) => [value, textContent]),
            [["0", "Ground"], ["3", "Player"]],
        );
        assert.ok(
            elements.some(
                (element) => element.tagName === "span" && element.textContent === "Player",
            ),
        );
        assert.equal(
            elements.find(
                (element) => element.tagName === "button" && element.textContent === "Add Vertex",
            ).disabled,
            false,
        );
        assert.equal(
            elements.find(
                (element) => element.tagName === "button" && element.textContent === "Remove Vertex",
            ).disabled,
            true,
        );

        const maxContainer = globalThis.document.createElement("div");
        ColliderSet2DInspector.render(maxContainer, {
            component: new ColliderSet2D([{
                shape: "polygon",
                vertices: [
                    [0, 0], [1, 0], [1, 1], [0, 1],
                    [-1, 1], [-1, 0], [-1, -1], [0, -1],
                ],
                radius: 0.01,
            }]),
            getPhysicsLayers: () => layers,
        });
        const addButton = maxContainer.children.find(
            (element) => element.tagName === "div" &&
                element.children.some(
                    (child) => child.tagName === "button" && child.textContent === "Add Vertex",
                ),
        );
        assert.equal(
            addButton.children.find(
                (child) => child.tagName === "button" && child.textContent === "Add Vertex",
            ).disabled,
            true,
        );
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
});

test("editor catalog registers 2D physics and blocks 2D and 3D conflicts", async () => {
    const catalog = CreateEditorComponentAuthoringCatalog();
    assert.equal(catalog.GetById("physicsBody2D").componentType, PhysicsBody2D);
    assert.equal(catalog.GetById("colliderSet2D").componentType, ColliderSet2D);
    assert.equal(
        catalog.GetInspectorByType(PhysicsBody2D).title,
        "Physics Body 2D",
    );
    assert.equal(
        catalog.GetInspectorByType(ColliderSet2D).title,
        "Collider Set 2D",
    );
    assert.ok(await catalog.Create("physicsBody2D", {}) instanceof PhysicsBody2D);
    assert.ok(await catalog.Create("colliderSet2D", {}) instanceof ColliderSet2D);

    const componentTypes = new Set([Transform]);
    const entityManager = {
        HasComponent: (_entityId, componentType) => componentTypes.has(componentType),
    };
    const addableIds = () =>
        catalog.GetAddable(entityManager, "entity").map(({ typeId }) => typeId);
    assert.ok(addableIds().includes("physicsBody2D"));
    assert.ok(addableIds().includes("colliderSet2D"));
    assert.ok(addableIds().includes("physicsBody3D"));
    assert.ok(addableIds().includes("colliderSet3D"));
    assert.ok(addableIds().includes("characterController3D"));
    const threeDTypes = [PhysicsBody3D, ColliderSet3D, CharacterController3D];

    for (const componentType of threeDTypes) {
        componentTypes.clear();
        componentTypes.add(Transform);
        componentTypes.add(componentType);
        assert.equal(addableIds().includes("physicsBody2D"), false);
        assert.equal(addableIds().includes("colliderSet2D"), false);
        if (componentType === PhysicsBody3D) {
            assert.equal(addableIds().includes("characterController3D"), false);
        }
        if (componentType === CharacterController3D) {
            assert.equal(addableIds().includes("physicsBody3D"), false);
        }
    }

    for (const componentType of [PhysicsBody2D, ColliderSet2D]) {
        componentTypes.clear();
        componentTypes.add(Transform);
        componentTypes.add(componentType);
        assert.ok(
            addableIds().includes(
                componentType === PhysicsBody2D ? "colliderSet2D" : "physicsBody2D",
            ),
        );
        assert.equal(addableIds().includes("physicsBody3D"), false);
        assert.equal(addableIds().includes("colliderSet3D"), false);
        assert.equal(addableIds().includes("characterController3D"), false);
    }
});

test("Collider Set 2D rejects collinear polygon edits without changing shapes", async () => {
    const component = new ColliderSet2D([{
        shape: "polygon", vertices: [[0, 0], [1, 0], [0, 1]], radius: 0,
    }]);
    const before = component.shapes;

    await assert.rejects(
        ApplyCollider(component, "colliderSet2D.shapes.0.vertices.2.1", "0"),
        {
            name: "RangeError",
            message: "Collider shape 0 polygon vertices must form a valid convex hull.",
        },
    );
    assert.strictEqual(component.shapes, before);
});
