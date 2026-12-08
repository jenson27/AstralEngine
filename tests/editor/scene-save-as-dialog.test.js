import assert from "node:assert/strict";
import test from "node:test";
import { SceneSaveAsDialog } from "../../src/editor/scene/scene-save-as-dialog.js";

class FakeElement {
    constructor() {
        this.children = [];
        this.dataset = {};
        this.listeners = new Map();
        this.selectors = new Map();
        this.open = false;
        this.textContent = "";
        this.value = "";
    }

    append(element) {
        element.parentElement = this;
        this.children.push(element);
    }

    querySelector(selector) {
        return this.selectors.get(selector) ?? null;
    }

    addEventListener(name, handler) {
        this.listeners.set(name, handler);
    }

    removeEventListener(name, handler) {
        if (this.listeners.get(name) === handler) this.listeners.delete(name);
    }

    contains(element) {
        return element === this || this.children.some((child) => child.contains(element));
    }

    closest(selector) {
        return selector === "[data-scene-save-action]" &&
            this.dataset.sceneSaveAction !== undefined
            ? this
            : null;
    }

    showModal() {
        this.open = true;
    }

    close() {
        this.open = false;
    }

    DispatchClick(target) {
        this.listeners.get("click")?.({ target });
    }
}

function CreateFixture() {
    const dialog = new FakeElement();
    const input = new FakeElement();
    const message = new FakeElement();
    const action = new FakeElement();
    action.dataset.sceneSaveAction = "save";
    dialog.append(action);
    dialog.selectors.set('[data-role="scene-save-path"]', input);
    dialog.selectors.set('[data-role="scene-save-message"]', message);
    const ownerDocument = {
        getElementById(id) {
            return id === "editor-save-scene-as-dialog" ? dialog : null;
        },
    };
    const root = { ownerDocument };
    const saves = [];
    let canSave = true;
    const saveAsDialog = new SceneSaveAsDialog(root, {
        canSave: () => canSave,
        onSave: (path) => saves.push(path),
    });
    return {
        action,
        dialog,
        input,
        message,
        saves,
        saveAsDialog,
        setCanSave(value) {
            canSave = value;
        },
    };
}

test("SceneSaveAsDialog opens, validates, saves and disposes its click handler", () => {
    const fixture = CreateFixture();
    fixture.saveAsDialog.Mount();
    fixture.saveAsDialog.Open("Level", { suggestCopy: true });

    assert.equal(fixture.saveAsDialog.IsOpen, true);
    assert.equal(
        fixture.input.value,
        "scenes/Level-copy.scene.json",
    );
    assert.equal(
        fixture.message.textContent,
        "Save under assets/scenes. Use a new file name to create a copy.",
    );

    fixture.setCanSave(false);
    fixture.input.value = "bad.json";
    fixture.dialog.DispatchClick(fixture.action);
    assert.deepEqual(fixture.saves, []);

    fixture.setCanSave(true);
    fixture.dialog.DispatchClick(fixture.action);
    assert.equal(fixture.message.textContent, "Use a .scene.json file name.");
    assert.deepEqual(fixture.saves, []);

    fixture.input.value = "new.scene.json";
    fixture.dialog.DispatchClick(fixture.action);
    assert.deepEqual(fixture.saves, ["scenes/new.scene.json"]);

    fixture.saveAsDialog.Close();
    assert.equal(fixture.dialog.open, false);
    fixture.saveAsDialog.Dispose();
    fixture.input.value = "another.scene.json";
    fixture.dialog.DispatchClick(fixture.action);
    assert.deepEqual(fixture.saves, ["scenes/new.scene.json"]);
});
