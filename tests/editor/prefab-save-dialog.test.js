import assert from "node:assert/strict";
import test from "node:test";
import { PrefabSaveDialog } from "../../src/editor/prefabs/prefab-save-dialog.js";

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
        return selector === "[data-prefab-save-action]" &&
            this.dataset.prefabSaveAction !== undefined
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
        return this.listeners.get("click")?.({ target });
    }
}

function CreateFixture(onSave = null) {
    const dialog = new FakeElement();
    const input = new FakeElement();
    const message = new FakeElement();
    const saveButton = new FakeElement();
    const cancelButton = new FakeElement();
    saveButton.dataset.prefabSaveAction = "save";
    cancelButton.dataset.prefabSaveAction = "cancel";
    dialog.append(saveButton);
    dialog.append(cancelButton);
    dialog.selectors.set('[data-role="prefab-save-path"]', input);
    dialog.selectors.set('[data-role="prefab-save-message"]', message);
    const ownerDocument = {
        getElementById(id) {
            return id === "editor-save-prefab-dialog" ? dialog : null;
        },
    };
    const root = { ownerDocument };
    const saves = [];
    const saveHandler = onSave ?? ((path) => saves.push(path));
    const saveDialog = new PrefabSaveDialog(root, { onSave: saveHandler });
    return { cancelButton, dialog, input, message, saveButton, saveDialog, saves };
}

test("PrefabSaveDialog adds the prefabs/ prefix before saving", async () => {
    const fixture = CreateFixture();
    fixture.saveDialog.Mount();
    fixture.input.value = "  crate.prefab.json  ";

    await fixture.dialog.DispatchClick(fixture.saveButton);

    assert.deepEqual(fixture.saves, ["prefabs/crate.prefab.json"]);
});

test("PrefabSaveDialog shows a message when the extension is invalid", async () => {
    const fixture = CreateFixture();
    fixture.saveDialog.Mount();
    fixture.input.value = "crate.json";

    await fixture.dialog.DispatchClick(fixture.saveButton);

    assert.equal(fixture.message.textContent, "Use a .prefab.json file name.");
    assert.deepEqual(fixture.saves, []);
});

test("PrefabSaveDialog closes when Cancel is clicked", () => {
    const fixture = CreateFixture();
    fixture.saveDialog.Mount();
    fixture.saveDialog.Open("prefabs/crate.prefab.json");

    fixture.dialog.DispatchClick(fixture.cancelButton);

    assert.equal(fixture.saveDialog.IsOpen, false);
});

test("PrefabSaveDialog opens with the suggested path and message", () => {
    const fixture = CreateFixture();
    fixture.saveDialog.Open("prefabs/crate.prefab.json");

    assert.equal(fixture.saveDialog.IsOpen, true);
    assert.equal(fixture.input.value, "prefabs/crate.prefab.json");
    assert.equal(
        fixture.message.textContent,
        "Save under assets/prefabs. Existing files are not replaced.",
    );
});

test("PrefabSaveDialog ignores another Save click while a save is running", async () => {
    let finishSave;
    const fixture = CreateFixture((path) => {
        fixture.saves.push(path);
        return new Promise((resolve) => {
            finishSave = resolve;
        });
    });
    fixture.saveDialog.Mount();
    fixture.input.value = "crate.prefab.json";

    const firstSave = fixture.dialog.DispatchClick(fixture.saveButton);
    await fixture.dialog.DispatchClick(fixture.saveButton);

    assert.deepEqual(fixture.saves, ["prefabs/crate.prefab.json"]);
    finishSave();
    await firstSave;
});
