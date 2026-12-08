import assert from "node:assert/strict";
import test from "node:test";
import {
    GetSceneDocumentRelativePath,
    GetSceneDocumentTitle,
    SceneDocument,
} from "../../src/editor/scene/scene-document.js";

class FakeHistory {
    constructor(events) {
        this._events = events;
        this._listeners = new Set();
        this.ForgottenScenes = [];
    }

    Subscribe(listener) {
        this._events.push("history-subscribe");
        this._listeners.add(listener);
        return () => {
            this._events.push("history-unsubscribe");
            this._listeners.delete(listener);
        };
    }

    Publish(change) {
        for (const listener of [...this._listeners]) {
            listener(this, change);
        }
    }

    ForgetScene(scene) {
        this._events.push("forget-scene");
        this.ForgottenScenes.push(scene);
        return true;
    }
}

function CreateFixture({
    scene = { Name: "Level" },
    events = [],
    fileStore = { Read: async () => ({ hash: "b".repeat(64) }) },
    logger = { Warn() {} },
} = {}) {
    const history = new FakeHistory(events);
    const sceneSession = {
        Scene: scene,
        Url: "/assets/scenes/level.scene.json",
    };
    const pathIndexChanges = [];
    const document = new SceneDocument({
        id: "scene-document-1",
        title: "Level",
        relativePath: "scenes/level.scene.json",
        fileHash: "a".repeat(64),
        sceneSession,
        history,
        fileStore,
        logger,
        onDocumentChange: () => events.push("document-change"),
        onPathIndexChange: (value, previousPath, nextPath) => {
            pathIndexChanges.push({ value, previousPath, nextPath });
            events.push(`path:${previousPath ?? ""}->${nextPath ?? ""}`);
        },
    });

    return {
        document,
        events,
        history,
        pathIndexChanges,
        sceneSession,
    };
}

test("scene document path helpers preserve title and asset URL parsing", () => {
    assert.equal(
        GetSceneDocumentTitle("scenes/level.scene.json"),
        "level.scene.json",
    );
    assert.equal(GetSceneDocumentTitle("scenes/"), "scenes");
    assert.equal(GetSceneDocumentTitle(""), "Scene");
    assert.equal(
        GetSceneDocumentRelativePath(
            "/assets/folder%20name/level.scene.json",
        ),
        "folder name/level.scene.json",
    );
    assert.equal(GetSceneDocumentRelativePath("/other/level.scene.json"), null);
    assert.equal(GetSceneDocumentRelativePath(null), null);
    assert.equal(GetSceneDocumentRelativePath("/assets/folder/%zz"), "folder/%zz");
});

test("SceneDocument exposes read-only document fields", () => {
    const { document, sceneSession } = CreateFixture();

    assert.equal(document.id, "scene-document-1");
    assert.equal(document.title, "Level");
    assert.equal(document.relativePath, "scenes/level.scene.json");
    assert.equal(document.fileHash, "a".repeat(64));
    assert.ok(document.fileHashPromise instanceof Promise);
    assert.strictEqual(document.sceneSession, sceneSession);
    assert.equal(document.documentSession.Scene, sceneSession.Scene);

    for (const name of [
        "id",
        "title",
        "relativePath",
        "fileHash",
        "fileHashPromise",
        "sceneSession",
        "documentSession",
    ]) {
        const descriptor = Object.getOwnPropertyDescriptor(
            Object.getPrototypeOf(document),
            name,
        );
        assert.equal(typeof descriptor.get, "function");
        assert.equal(descriptor.set, undefined);
    }
});

test("SubscribeToDocumentChanges forwards document-session changes", () => {
    const { document, events, history, sceneSession } = CreateFixture();
    document.SubscribeToDocumentChanges();
    events.length = 0;

    history.Publish({ type: "edit", scene: sceneSession.Scene });

    assert.equal(document.documentSession.IsDirty, true);
    assert.deepEqual(events, ["document-change"]);
});

test("StartFileHashLoad updates the hash and stores its promise", async () => {
    const reads = [];
    const fileStore = {
        async Read(path) {
            reads.push(path);
            return { hash: "c".repeat(64) };
        },
    };
    const { document } = CreateFixture({ fileStore });

    const loadPromise = document.StartFileHashLoad();

    assert.strictEqual(document.fileHashPromise, loadPromise);
    await loadPromise;
    assert.deepEqual(reads, ["scenes/level.scene.json"]);
    assert.equal(document.fileHash, "c".repeat(64));
});

test("StartFileHashLoad logs read failures and keeps the current hash", async () => {
    const error = new Error("File read failed.");
    const warnings = [];
    const fileStore = {
        async Read() {
            throw error;
        },
    };
    const logger = {
        Warn(...argumentsList) {
            warnings.push(argumentsList);
        },
    };
    const { document } = CreateFixture({ fileStore, logger });

    await document.StartFileHashLoad();

    assert.equal(document.fileHash, "a".repeat(64));
    assert.deepEqual(warnings, [["Could not read the scene save hash.", error]]);
});

test("SetSessionUrl replaces only the scene session reference", () => {
    const { document } = CreateFixture();
    const sceneSession = { Scene: { Name: "Level" }, Url: "/updated.scene.json" };

    document.SetSessionUrl(sceneSession);

    assert.strictEqual(document.sceneSession, sceneSession);
    assert.equal(document.relativePath, "scenes/level.scene.json");
});

test("ReplaceSession keeps the document session when the scene is unchanged", () => {
    const { document, sceneSession, events, pathIndexChanges } = CreateFixture();
    const documentSession = document.documentSession;
    const replacementSession = {
        Scene: sceneSession.Scene,
        Url: "/assets/scenes/renamed.scene.json",
    };
    events.length = 0;

    document.ReplaceSession(replacementSession);

    assert.strictEqual(document.sceneSession, replacementSession);
    assert.strictEqual(document.documentSession, documentSession);
    assert.equal(document.relativePath, "scenes/level.scene.json");
    assert.deepEqual(events, []);
    assert.deepEqual(pathIndexChanges, []);
});

test("ReplaceSession tears down and rebuilds document state in order", () => {
    const events = [];
    const fileStore = {
        Read(path) {
            events.push(`read:${path}`);
            return Promise.resolve({ hash: "d".repeat(64) });
        },
    };
    const fixture = CreateFixture({ events, fileStore });
    const { document, history, sceneSession } = fixture;
    document.SubscribeToDocumentChanges();
    events.length = 0;
    const nextSceneSession = {
        Scene: { Name: "Reloaded" },
        Url: "/assets/scenes/reloaded.scene.json",
    };

    document.ReplaceSession(nextSceneSession);

    assert.notStrictEqual(document.documentSession.Scene, sceneSession.Scene);
    assert.strictEqual(document.sceneSession, nextSceneSession);
    assert.equal(document.title, "reloaded.scene.json");
    assert.equal(document.relativePath, "scenes/reloaded.scene.json");
    assert.deepEqual(history.ForgottenScenes, [sceneSession.Scene]);
    assert.deepEqual(fixture.pathIndexChanges.map(({ previousPath, nextPath }) => [
        previousPath,
        nextPath,
    ]), [
        ["scenes/level.scene.json", null],
        [null, "scenes/reloaded.scene.json"],
    ]);
    assert.deepEqual(events, [
        "history-unsubscribe",
        "forget-scene",
        "path:scenes/level.scene.json->",
        "path:->scenes/reloaded.scene.json",
        "read:scenes/reloaded.scene.json",
        "history-subscribe",
        "document-change",
    ]);
});

test("MarkSavedAt updates path, title, hash and saved revision", () => {
    const { document, events, history, sceneSession, pathIndexChanges } =
        CreateFixture();
    document.SubscribeToDocumentChanges();
    history.Publish({ type: "edit", scene: sceneSession.Scene });
    events.length = 0;
    pathIndexChanges.length = 0;
    const savedRevision = document.documentSession.Revision;

    document.MarkSavedAt(
        "exports/final.scene.json",
        "e".repeat(64),
        savedRevision,
    );

    assert.equal(document.title, "final.scene.json");
    assert.equal(document.relativePath, "exports/final.scene.json");
    assert.equal(document.fileHash, "e".repeat(64));
    assert.equal(document.documentSession.IsDirty, false);
    assert.deepEqual(pathIndexChanges.map(({ previousPath, nextPath }) => [
        previousPath,
        nextPath,
    ]), [
        ["scenes/level.scene.json", null],
        [null, "exports/final.scene.json"],
    ]);
    assert.deepEqual(events, [
        "path:scenes/level.scene.json->",
        "path:->exports/final.scene.json",
        "document-change",
    ]);
});

test("Dispose unsubscribes, disposes the session and forgets its scene", () => {
    const { document, events, history, sceneSession } = CreateFixture();
    document.SubscribeToDocumentChanges();
    events.length = 0;

    document.Dispose();
    history.Publish({ type: "edit", scene: sceneSession.Scene });

    assert.deepEqual(history.ForgottenScenes, [sceneSession.Scene]);
    assert.deepEqual(events, ["history-unsubscribe", "forget-scene"]);
});
