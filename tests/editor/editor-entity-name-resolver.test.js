import assert from "node:assert/strict";
import test from "node:test";
import { EntityManager } from "../../src/core/ecs/entity-manager.js";
import { EditorEntityNameResolver } from "../../src/editor/scene/editor-entity-name-resolver.js";

class TestSceneWorkspace {
    constructor(entityManagers) {
        this._listeners = new Set();
        this._documents = entityManagers.map((entityManager, index) => ({
            id: "scene-" + index,
            sceneSession: {
                Scene: { EntityManager: entityManager },
            },
        }));
    }

    GetSnapshot() {
        return { documents: this._documents.map(({ id }) => ({ id })) };
    }

    GetDocument(documentId) {
        return this._documents.find(({ id }) => id === documentId) ?? null;
    }

    Subscribe(listener) {
        this._listeners.add(listener);
        listener(this, null);
        return () => this._listeners.delete(listener);
    }

    Notify() {
        for (const listener of this._listeners) {
            listener(this, { type: "document" });
        }
    }
}

function CreateEntityManager(entries) {
    const entityManager = new EntityManager();
    for (const [entityId, name] of entries) {
        entityManager.CreateEntity(entityId, name);
    }
    return entityManager;
}

test("entity name resolver caches lookups and invalidates on workspace changes", () => {
    const uniqueId = "00000000-0000-4000-8000-000000000001";
    const sharedId = "00000000-0000-4000-8000-000000000002";
    const firstScene = CreateEntityManager([
        [uniqueId, "Main Camera"],
        [sharedId, "First Copy"],
    ]);
    const secondScene = CreateEntityManager([[sharedId, "Second Copy"]]);
    let firstSceneScans = 0;
    const getFirstSceneEntityIds = firstScene.GetEntityIds.bind(firstScene);
    firstScene.GetEntityIds = () => {
        firstSceneScans += 1;
        return getFirstSceneEntityIds();
    };
    const workspace = new TestSceneWorkspace([firstScene, secondScene]);
    const resolver = new EditorEntityNameResolver(workspace);

    assert.equal(resolver.Resolve(uniqueId), "Main Camera");
    assert.equal(resolver.Resolve(sharedId), null);
    assert.equal(resolver.Resolve(uniqueId), "Main Camera");
    assert.equal(firstSceneScans, 1);

    firstScene.SetEntityName(uniqueId, "Player Camera");
    workspace.Notify();
    assert.equal(resolver.Resolve(uniqueId), "Player Camera");
    assert.equal(firstSceneScans, 2);

    resolver.Dispose();
});
