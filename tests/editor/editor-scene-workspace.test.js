import assert from "node:assert/strict";
import test from "node:test";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { EditorSceneWorkspace } from "../../src/editor/scene/editor-scene-workspace.js";
import { EditorSceneDocumentController } from "../../src/editor/scene/editor-scene-document-controller.js";

class FakeSceneManager {
    constructor() {
        this._activeSceneSession = null;
        this._sessions = new Map();
        this._listeners = new Set();
        this.LoadedUrls = [];
        this.LoadedData = [];
    }

    get ActiveSceneSession() {
        return this._activeSceneSession;
    }

    async LoadSceneSession(url) {
        this.LoadedUrls.push(url);
        return this._CreateSession(url, url.split("/").at(-1));
    }

    async LoadSceneDataSession(data) {
        this.LoadedData.push(data);
        return this._CreateSession(null, data.name);
    }

    ActivateSceneSession(session) {
        if (session !== null && !this._sessions.has(session)) {
            throw new TypeError("Unknown scene session.");
        }
        if (session === this._activeSceneSession) {
            return null;
        }

        const previousSession = this._activeSceneSession;
        this._activeSceneSession = session;
        for (const listener of [...this._listeners]) {
            listener(this, {
                type: "active-session",
                previousSession,
                session,
            });
        }
        return previousSession;
    }

    DisposeSceneSession(session) {
        if (!this._sessions.has(session)) {
            return Promise.resolve(false);
        }
        if (session === this._activeSceneSession) {
            this.ActivateSceneSession(null);
        }
        this._sessions.delete(session);
        return Promise.resolve(true);
    }

    Subscribe(listener) {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    _CreateSession(url, name) {
        const session = Object.freeze({
            Scene: { Name: name },
            Url: url,
        });
        this._sessions.set(session, true);
        return session;
    }
}

function CreateWorkspace({ canChangeActiveScene = () => true } = {}) {
    const sceneManager = new FakeSceneManager();
    const commandHistory = new EditorCommandHistory();
    const selection = { Clear() {} };
    const workspace = new EditorSceneWorkspace({
        sceneManager,
        commandHistory,
        selection,
        canChangeActiveScene,
    });
    return { commandHistory, sceneManager, workspace };
}

test("scene creation reports asynchronous workspace failures", async () => {
    const messages = [];
    const errors = [];
    const controller = Object.create(EditorSceneDocumentController.prototype);
    Object.assign(controller, {
        _isDisposed: false,
        _sceneChangePolicy: {
            GetPlayModeBlockMessage: () => null,
        },
        _workspace: {
            async CreateScene() {
                throw new Error("Scene loading failed.");
            },
        },
        _SetDocumentMessage(message) {
            messages.push(message);
        },
        _LogError(message, error) {
            errors.push({ message, error });
        },
    });

    assert.equal(await controller.CreateScene(), null);
    assert.match(messages[0], /Could not create scene: Scene loading failed\./);
    assert.equal(errors[0].error.message, "Scene loading failed.");
});

test("opening an asset scene twice activates its existing document", async (context) => {
    const { sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    const reopenedDocument = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );

    assert.strictEqual(reopenedDocument, document);
    assert.strictEqual(workspace.ActiveDocument, document);
    assert.deepEqual(sceneManager.LoadedUrls, [
        "/assets/scenes/level.scene.json",
    ]);
    assert.equal(workspace.GetSnapshot().documents.length, 1);
});

test("scene history stays with its document and dirty documents need discard to close", async (context) => {
    const { commandHistory, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const firstDocument = await workspace.OpenAssetScene(
        "/assets/scenes/first.scene.json",
        "scenes/first.scene.json",
    );
    commandHistory.RecordApplied({
        scene: firstDocument.sceneSession.Scene,
        label: "Add entity",
        undo: async () => {},
        redo: async () => {},
    });
    const secondDocument = await workspace.OpenAssetScene(
        "/assets/scenes/second.scene.json",
        "scenes/second.scene.json",
    );

    assert.equal(firstDocument.documentSession.IsDirty, true);
    assert.equal(secondDocument.documentSession.IsDirty, false);
    assert.equal(commandHistory.CanUndo, false);

    workspace.ActivateDocument(firstDocument.id);
    assert.equal(commandHistory.CanUndo, true);
    assert.throws(
        () => workspace.CloseDocument(firstDocument.id),
        /unsaved changes/i,
    );

    assert.equal(
        workspace.CloseDocument(firstDocument.id, { discardChanges: true }),
        true,
    );
    assert.strictEqual(workspace.ActiveDocument, secondDocument);
});

test("attaching a play session keeps the active document's authored session", async (context) => {
    const { sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    const authoredSession = document.sceneSession;
    const authoredMetadata = {
        id: document.id,
        title: document.title,
        relativePath: document.relativePath,
    };
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "Level Play Copy",
    });

    await workspace.AttachPlaySession(document.id, playSession);

    assert.strictEqual(sceneManager.ActiveSceneSession, playSession);
    assert.equal(workspace.ActiveDocument.id, authoredMetadata.id);
    assert.equal(workspace.ActiveDocument.title, authoredMetadata.title);
    assert.equal(
        workspace.ActiveDocument.relativePath,
        authoredMetadata.relativePath,
    );
    assert.strictEqual(document.sceneSession, authoredSession);
    assert.deepEqual(workspace.PlaySession, {
        documentId: document.id,
        session: playSession,
    });
    assert.equal(Object.isFrozen(workspace.PlaySession), true);
});

test("attach and detach preserve authored dirty state and undo history", async (context) => {
    const { commandHistory, sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    commandHistory.RecordApplied({
        scene: document.sceneSession.Scene,
        label: "Authored edit",
        undo: async () => {},
        redo: async () => {},
    });
    const authoredState = {
        isDirty: document.documentSession.IsDirty,
        revision: document.documentSession.Revision,
        canUndo: commandHistory.CanUndo,
        undoLabel: commandHistory.UndoLabel,
    };
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "Level Play Copy",
    });

    await workspace.AttachPlaySession(document.id, playSession);
    assert.equal(document.documentSession.IsDirty, authoredState.isDirty);
    assert.equal(document.documentSession.Revision, authoredState.revision);
    await workspace.DetachPlaySession();

    assert.strictEqual(sceneManager.ActiveSceneSession, document.sceneSession);
    assert.equal(document.documentSession.IsDirty, authoredState.isDirty);
    assert.equal(document.documentSession.Revision, authoredState.revision);
    assert.equal(commandHistory.CanUndo, authoredState.canUndo);
    assert.equal(commandHistory.UndoLabel, authoredState.undoLabel);
});

test("detaching without its document disposes the play session and throws", async (context) => {
    const { commandHistory, sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "Level Play Copy",
    });
    await workspace.AttachPlaySession(document.id, playSession);
    commandHistory.RecordApplied({
        scene: playSession.Scene,
        label: "Play edit",
        undo: async () => {},
        redo: async () => {},
    });
    workspace._documents.delete(document.id);

    await assert.rejects(
        async () => workspace.DetachPlaySession(),
        {
            name: "Error",
            message: "Play mode document is no longer open.",
        },
    );

    commandHistory.SetScene(playSession.Scene);
    assert.equal(commandHistory.CanUndo, false);
    assert.equal(workspace.PlaySession, null);
    assert.throws(
        () => sceneManager.ActivateSceneSession(playSession),
        /Unknown scene session/,
    );
});

test("play edits stay in the play copy and detach discards its history", async (context) => {
    const { commandHistory, sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    const authoredScene = document.sceneSession.Scene;
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "Level Play Copy",
    });
    await workspace.AttachPlaySession(document.id, playSession);
    commandHistory.RecordApplied({
        scene: playSession.Scene,
        label: "Play edit",
        undo: async () => {},
        redo: async () => {},
    });

    assert.equal(document.documentSession.IsDirty, false);
    assert.equal(document.documentSession.Revision, 0);
    await workspace.DetachPlaySession();

    assert.strictEqual(sceneManager.ActiveSceneSession, document.sceneSession);
    assert.throws(
        () => sceneManager.ActivateSceneSession(playSession),
        /Unknown scene session/,
    );
    commandHistory.SetScene(playSession.Scene);
    assert.equal(commandHistory.CanUndo, false);
    commandHistory.SetScene(authoredScene);
});

test("attaching a replacement play session restarts and disposes the previous copy", async (context) => {
    const { commandHistory, sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    const firstPlaySession = await sceneManager.LoadSceneDataSession({
        name: "First Play Copy",
    });
    await workspace.AttachPlaySession(document.id, firstPlaySession);
    commandHistory.RecordApplied({
        scene: firstPlaySession.Scene,
        label: "Discarded play edit",
        undo: async () => {},
        redo: async () => {},
    });
    const secondPlaySession = await sceneManager.LoadSceneDataSession({
        name: "Second Play Copy",
    });

    await workspace.AttachPlaySession(document.id, secondPlaySession);

    assert.strictEqual(sceneManager.ActiveSceneSession, secondPlaySession);
    assert.strictEqual(workspace.PlaySession.session, secondPlaySession);
    assert.throws(
        () => sceneManager.ActivateSceneSession(firstPlaySession),
        /Unknown scene session/,
    );
    commandHistory.SetScene(firstPlaySession.Scene);
    assert.equal(commandHistory.CanUndo, false);
    commandHistory.SetScene(secondPlaySession.Scene);
});

test("play sessions lock document changes and reject scene opens before loading", async (context) => {
    const { commandHistory, sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const firstDocument = await workspace.OpenAssetScene(
        "/assets/scenes/first.scene.json",
        "scenes/first.scene.json",
    );
    const activeDocument = await workspace.OpenAssetScene(
        "/assets/scenes/active.scene.json",
        "scenes/active.scene.json",
    );
    commandHistory.RecordApplied({
        scene: activeDocument.sceneSession.Scene,
        label: "Authored edit",
        undo: async () => {},
        redo: async () => {},
    });
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "Active Play Copy",
    });
    await workspace.AttachPlaySession(activeDocument.id, playSession);
    const loadedUrls = [...sceneManager.LoadedUrls];
    const loadedDataCount = sceneManager.LoadedData.length;

    assert.equal(workspace.ActivateDocument(activeDocument.id), false);
    assert.throws(
        () => workspace.ActivateDocument(firstDocument.id),
        /Stop play mode before changing scenes/,
    );
    assert.throws(
        () => workspace.CloseDocument(activeDocument.id),
        /Stop play mode before changing scenes/,
    );
    await assert.rejects(
        workspace.OpenAssetScene(
            "/assets/scenes/blocked.scene.json",
            "scenes/blocked.scene.json",
        ),
        /Stop play mode before changing scenes/,
    );
    await assert.rejects(
        workspace.OpenImportedScene({ name: "Blocked Import" }, "blocked.scene.json"),
        /Stop play mode before changing scenes/,
    );

    assert.deepEqual(sceneManager.LoadedUrls, loadedUrls);
    assert.equal(sceneManager.LoadedData.length, loadedDataCount);
});

test("disposing the workspace disposes its attached play session", async (context) => {
    const { sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "Level Play Copy",
    });
    await workspace.AttachPlaySession(document.id, playSession);

    workspace.Dispose();

    assert.equal(workspace.PlaySession, null);
    assert.equal(sceneManager.ActiveSceneSession, null);
    assert.throws(
        () => sceneManager.ActivateSceneSession(playSession),
        /Unknown scene session/,
    );
});

test("play attachment validates ownership and restores the previous session on activation failure", async (context) => {
    const { sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/first.scene.json",
        "scenes/first.scene.json",
    );
    const otherDocument = await workspace.OpenAssetScene(
        "/assets/scenes/second.scene.json",
        "scenes/second.scene.json",
    );
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "First Play Copy",
    });

    assert.throws(
        () => workspace.AttachPlaySession("missing-document", playSession),
        /active scene document/,
    );
    assert.throws(
        () => workspace.AttachPlaySession(document.id, playSession),
        /active scene document/,
    );
    assert.throws(
        () => workspace.AttachPlaySession(otherDocument.id, otherDocument.sceneSession),
        /owned by a scene document/,
    );

    workspace.ActivateDocument(document.id);
    await workspace.AttachPlaySession(document.id, playSession);
    const previousPlaySession = workspace.PlaySession;
    const replacementPlaySession = await sceneManager.LoadSceneDataSession({
        name: "Replacement Play Copy",
    });
    sceneManager.ActivateSceneSession = () => {
        throw new Error("Activation failed.");
    };
    assert.throws(
        () => workspace.AttachPlaySession(document.id, replacementPlaySession),
        /Activation failed/,
    );
    delete sceneManager.ActivateSceneSession;

    assert.strictEqual(workspace.PlaySession, previousPlaySession);
    assert.strictEqual(sceneManager.ActiveSceneSession, playSession);

    sceneManager.ActivateSceneSession(otherDocument.sceneSession);
    const otherPlaySession = await sceneManager.LoadSceneDataSession({
        name: "Other Document Play Copy",
    });
    assert.throws(
        () => workspace.AttachPlaySession(otherDocument.id, otherPlaySession),
        /Stop play mode before changing scenes/,
    );

    workspace.Dispose();
    assert.throws(
        () => workspace.AttachPlaySession(document.id, replacementPlaySession),
        /workspace has been disposed/,
    );
});

test("attach rejects a missing play session without changing the active scene", async (context) => {
    const { sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );

    assert.throws(
        () => workspace.AttachPlaySession(document.id, null),
        /Play session is required/,
    );
    assert.equal(workspace.PlaySession, null);
    assert.strictEqual(sceneManager.ActiveSceneSession, document.sceneSession);
});

test("attaching the current play session again leaves it active and attached", async (context) => {
    const { sceneManager, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    const playSession = await sceneManager.LoadSceneDataSession({
        name: "Level Play Copy",
    });
    await workspace.AttachPlaySession(document.id, playSession);
    const attachedPlaySession = workspace.PlaySession;

    await workspace.AttachPlaySession(document.id, playSession);

    assert.strictEqual(workspace.PlaySession, attachedPlaySession);
    assert.strictEqual(sceneManager.ActiveSceneSession, playSession);
    assert.doesNotThrow(() => sceneManager.ActivateSceneSession(playSession));
});

test("closing a document keeps the history-busy guard in edit mode", async (context) => {
    const { commandHistory, workspace } = CreateWorkspace();
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    let finishUndo;
    const undoGate = new Promise((resolve) => {
        finishUndo = resolve;
    });
    commandHistory.RecordApplied({
        scene: document.sceneSession.Scene,
        label: "Authored edit",
        undo: () => undoGate,
        redo: async () => {},
    });
    const pendingUndo = commandHistory.Undo();

    assert.equal(commandHistory.IsBusy, true);
    assert.throws(
        () => workspace.CloseDocument(document.id, { discardChanges: true }),
        /Wait for the current editor action to finish/,
    );

    finishUndo();
    await pendingUndo;
});

test("closing a document keeps the active-scene guard in edit mode", async (context) => {
    let canChangeActiveScene = true;
    const { workspace } = CreateWorkspace({
        canChangeActiveScene: () => canChangeActiveScene,
    });
    context.after(() => workspace.Dispose());

    const document = await workspace.OpenAssetScene(
        "/assets/scenes/level.scene.json",
        "scenes/level.scene.json",
    );
    canChangeActiveScene = false;

    assert.throws(
        () => workspace.CloseDocument(document.id, { discardChanges: true }),
        /Wait for the current editor action to finish/,
    );
});
