import assert from "node:assert/strict";
import test from "node:test";
import {
    PREFAB_FORMAT,
    PREFAB_VERSION,
    CreatePrefabInstance,
    ValidatePrefabDocument,
} from "../../src/serialization/prefab-document.js";

const rootEntityId = "10203040-aaaa-4aaa-8aaa-102030405060";
const otherEntityId = "20304050-bbbb-4bbb-9bbb-203040506070";
const leafEntityId = "30405060-cccc-4ccc-accc-304050607080";
const instanceRootEntityId = "40506070-dddd-4ddd-8ddd-405060708090";
const instanceChildEntityId = "50607080-eeee-4eee-aeee-5060708090a0";
const instanceLeafEntityId = "60708090-ffff-4fff-8fff-60708090a0b0";

function CreateDocument(overrides = {}) {
    return {
        format: PREFAB_FORMAT,
        version: PREFAB_VERSION,
        rootEntityId,
        assets: [],
        entities: [{ id: rootEntityId, components: [] }],
        ...overrides,
    };
}

function CreateTransformRecord() {
    return {
        typeId: "transform",
        version: 1,
        data: {
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
        },
    };
}

function CreateParentRecord(parentEntityId) {
    return {
        typeId: "parent",
        version: 1,
        data: { parentEntityId },
    };
}

function CreateEntityIdGenerator(entityIds) {
    let index = 0;
    return () => entityIds[index++];
}

function CreateInstanceDocument() {
    return CreateDocument({
        entities: [
            {
                id: rootEntityId,
                name: "Root",
                active: false,
                components: [
                    CreateTransformRecord(),
                    {
                        typeId: "metadata",
                        version: 2,
                        enabled: false,
                        data: {
                            details: {
                                label: "root",
                                tags: ["prefab"],
                            },
                        },
                    },
                ],
            },
            {
                id: otherEntityId,
                name: "Child",
                active: true,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(rootEntityId),
                    {
                        typeId: "settings",
                        version: 3,
                        enabled: true,
                        data: {
                            details: {
                                label: "child",
                                flags: ["active"],
                            },
                        },
                    },
                ],
            },
            {
                id: leafEntityId,
                name: "Leaf",
                active: false,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(otherEntityId),
                ],
            },
        ],
    });
}

test("validates a minimal prefab and returns its entity IDs", () => {
    const entityIds = ValidatePrefabDocument(CreateDocument());

    assert.deepEqual(entityIds, new Set([rootEntityId]));
});

test("rejects prefab document shape and root errors", () => {
    const missingAssets = CreateDocument();
    delete missingAssets.assets;

    const cases = [
        [null, TypeError, "Prefab data must be an object."],
        [[], TypeError, "Prefab data must be an object."],
        [CreateDocument({ format: "astral-scene" }), Error,
            "Unsupported prefab format or version."],
        [CreateDocument({ version: 2 }), Error,
            "Unsupported prefab format or version."],
        [missingAssets, TypeError, "Prefab assets must be an array."],
        [CreateDocument({ assets: {} }), TypeError,
            "Prefab assets must be an array."],
        [CreateDocument({ entities: [] }), TypeError,
            "Prefab entities must be a non-empty array."],
        [CreateDocument({ rootEntityId: "invalid" }), TypeError,
            "Prefab must define a valid root entity UUID."],
        [CreateDocument({
            entities: [{ id: otherEntityId, components: [] }],
        }), Error, "Prefab root entity does not exist in the prefab."],
    ];

    for (const [document, errorType, message] of cases) {
        assert.throws(
            () => ValidatePrefabDocument(document),
            { name: errorType.name, message },
        );
    }
});

test("rejects duplicate IDs and invalid prefab hierarchy", () => {
    const externalParentEntityId =
        "30405060-cccc-4ccc-accc-304050607080";
    const duplicateIds = CreateDocument({
        entities: [
            { id: rootEntityId, components: [] },
            { id: rootEntityId, components: [] },
        ],
    });
    const rootWithParent = CreateDocument({
        entities: [
            {
                id: rootEntityId,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(otherEntityId),
                ],
            },
            {
                id: otherEntityId,
                components: [CreateTransformRecord()],
            },
        ],
    });
    const rootWithParentAfterChild = CreateDocument({
        entities: [
            {
                id: otherEntityId,
                components: [CreateTransformRecord()],
            },
            {
                id: rootEntityId,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(otherEntityId),
                ],
            },
        ],
    });
    const missingChildParent = CreateDocument({
        entities: [
            { id: rootEntityId, components: [CreateTransformRecord()] },
            { id: otherEntityId, components: [CreateTransformRecord()] },
        ],
    });
    const externalParent = CreateDocument({
        entities: [
            { id: rootEntityId, components: [CreateTransformRecord()] },
            {
                id: otherEntityId,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(externalParentEntityId),
                ],
            },
        ],
    });
    const cyclicHierarchy = CreateDocument({
        entities: [
            {
                id: rootEntityId,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(otherEntityId),
                ],
            },
            {
                id: otherEntityId,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(rootEntityId),
                ],
            },
        ],
    });

    const cases = [
        [duplicateIds, `Duplicate scene entity ID: ${rootEntityId}`],
        [rootWithParent, "Prefab root entity must not have a parent."],
        [rootWithParentAfterChild,
            "Prefab root entity must not have a parent."],
        [missingChildParent,
            `Prefab entity "${otherEntityId}" must be a descendant of the root entity.`],
        [externalParent,
            `Parent component on entity "${otherEntityId}" must reference an existing entity ID.`],
        [cyclicHierarchy, "Parent hierarchy contains a cycle."],
    ];

    for (const [document, message] of cases) {
        assert.throws(
            () => ValidatePrefabDocument(document),
            { name: "Error", message },
        );
    }
});

test("rejects component asset references missing from prefab assets", () => {
    const document = CreateDocument({
        entities: [
            {
                id: rootEntityId,
                components: [
                    {
                        typeId: "modelRenderer",
                        version: 1,
                        data: { modelAssetId: "model:missing" },
                    },
                ],
            },
        ],
    });

    assert.throws(
        () => ValidatePrefabDocument(document),
        {
            name: "Error",
            message: 'ModelRenderer asset "model:missing" is not listed in scene assets.',
        },
    );
});

test("creates an unlinked prefab instance with new IDs", () => {
    const document = CreateInstanceDocument();
    const originalDocument = structuredClone(document);
    const instance = CreatePrefabInstance(
        document,
        CreateEntityIdGenerator([
            instanceRootEntityId,
            instanceChildEntityId,
            instanceLeafEntityId,
        ]),
    );

    assert.deepEqual(instance, {
        rootEntityId: instanceRootEntityId,
        entities: [
            {
                id: instanceRootEntityId,
                name: "Root",
                active: false,
                components: [
                    CreateTransformRecord(),
                    {
                        typeId: "metadata",
                        version: 2,
                        enabled: false,
                        data: {
                            details: {
                                label: "root",
                                tags: ["prefab"],
                            },
                        },
                    },
                ],
            },
            {
                id: instanceChildEntityId,
                name: "Child",
                active: true,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(instanceRootEntityId),
                    {
                        typeId: "settings",
                        version: 3,
                        enabled: true,
                        data: {
                            details: {
                                label: "child",
                                flags: ["active"],
                            },
                        },
                    },
                ],
            },
            {
                id: instanceLeafEntityId,
                name: "Leaf",
                active: false,
                components: [
                    CreateTransformRecord(),
                    CreateParentRecord(instanceChildEntityId),
                ],
            },
        ],
    });
    assert.equal(
        instance.entities.some(({ id }) =>
            originalDocument.entities.some((entity) => entity.id === id),
        ),
        false,
    );
    assert.notStrictEqual(instance.entities[0], document.entities[0]);
    assert.notStrictEqual(
        instance.entities[0].components[1].data.details,
        document.entities[0].components[1].data.details,
    );
    assert.deepEqual(document, originalDocument);

    instance.entities[0].components[1].data.details.tags.push("instance");
    assert.deepEqual(document, originalDocument);
});

test("uses new default IDs and preserves prefab validation errors", () => {
    const document = CreateDocument();
    const firstInstance = CreatePrefabInstance(document);
    const secondInstance = CreatePrefabInstance(document);

    assert.notEqual(firstInstance.rootEntityId, secondInstance.rootEntityId);
    assert.throws(
        () => CreatePrefabInstance(CreateDocument({ entities: [] })),
        {
            name: "TypeError",
            message: "Prefab entities must be a non-empty array.",
        },
    );
});

test("rejects invalid, duplicate, and source entity IDs from the generator", () => {
    const document = CreateInstanceDocument();
    const message = "Prefab instance IDs must be unique UUIDs.";
    const generators = [
        () => "invalid",
        CreateEntityIdGenerator([
            instanceRootEntityId,
            instanceRootEntityId,
        ]),
        CreateEntityIdGenerator([rootEntityId]),
    ];

    for (const createEntityId of generators) {
        assert.throws(
            () => CreatePrefabInstance(document, createEntityId),
            { name: "Error", message },
        );
    }
});
