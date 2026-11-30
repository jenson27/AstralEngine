import assert from "node:assert/strict";
import test from "node:test";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { EditorDocumentSession } from "../../src/editor/documents/editor-document-session.js";

test("a save only clears changes that existed when saving started", async () => {
    const scene = {};
    const history = new EditorCommandHistory();
    history.SetScene(scene);
    const document = new EditorDocumentSession(history, scene);
    history.RecordApplied({ scene, label: "Edit", undo: async () => {}, redo: async () => {} });
    const savedRevision = document.Revision;

    await history.Undo();

    assert.equal(document.Revision, savedRevision + 1);
    assert.equal(document.MarkSaved(scene, savedRevision), false);
    assert.equal(document.IsDirty, true);
    assert.equal(document.MarkSaved(scene, document.Revision), true);
    assert.equal(document.IsDirty, false);
    document.Dispose();
});
