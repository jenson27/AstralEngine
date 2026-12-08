import assert from "node:assert/strict";
import test from "node:test";
import { UnsavedSceneCloseDialog } from "../../src/editor/scene/unsaved-scene-close-dialog.js";

class FakeElement {
    constructor() {
        this.children = [];
        this.dataset = {};
        this.listeners = new Map();
        this.open = false;
        this.textContent = "";
        this.returnValue = "";
    }

    append(element) {
        element.parentElement = this;
        this.children.push(element);
    }

    addEventListener(name, handler, options) {
        this.listeners.set(name, { handler, options });
    }

    removeEventListener(name, handler) {
        if (this.listeners.get(name)?.handler === handler) {
            this.listeners.delete(name);
        }
    }

    contains(element) {
        return element === this || this.children.some((child) => child.contains(element));
    }

    closest(selector) {
        return selector === "[data-unsaved-action]" &&
            this.dataset.unsavedAction !== undefined
            ? this
            : null;
    }

    showModal() {
        this.open = true;
    }

    close(returnValue) {
        this.returnValue = returnValue;
        this.open = false;
        const listener = this.listeners.get("close");
        listener?.handler();
        if (listener?.options.once) this.listeners.delete("close");
    }

    DispatchClick(target) {
        this.listeners.get("click")?.handler({ target });
    }
}

function CreateFixture() {
    const dialog = new FakeElement();
    const message = new FakeElement();
    const cancelButton = new FakeElement();
    cancelButton.dataset.unsavedAction = "cancel";
    dialog.append(cancelButton);
    const ownerDocument = {
        getElementById(id) {
            return new Map([
                ["editor-unsaved-close-dialog", dialog],
                ["editor-unsaved-close-message", message],
            ]).get(id) ?? null;
        },
    };
    const closeDialog = new UnsavedSceneCloseDialog({ ownerDocument });
    return { cancelButton, closeDialog, dialog, message };
}

test("UnsavedSceneCloseDialog chooses, reports conflicts and owns its click listener", async () => {
    const fixture = CreateFixture();
    fixture.closeDialog.Mount();

    const result = fixture.closeDialog.Choose("Level");
    assert.equal(fixture.dialog.open, true);
    assert.equal(
        fixture.message.textContent,
        "Level has unsaved changes. Save writes them to the project. Export Copy downloads a JSON copy and closes this tab without saving to the project.",
    );
    fixture.dialog.close("export");
    assert.equal(await result, "export");

    fixture.closeDialog.ShowConflictMessage("The scene changed.");
    assert.equal(fixture.message.textContent, "The scene changed.");
    fixture.dialog.DispatchClick(fixture.cancelButton);
    assert.equal(fixture.dialog.returnValue, "cancel");

    fixture.closeDialog.Dispose();
    fixture.dialog.returnValue = "save";
    fixture.dialog.DispatchClick(fixture.cancelButton);
    assert.equal(fixture.dialog.returnValue, "save");
});

test("UnsavedSceneCloseDialog resolves cancel when it cannot show", async () => {
    const closeDialog = new UnsavedSceneCloseDialog({
        ownerDocument: { getElementById: () => null },
    });
    assert.equal(await closeDialog.Choose("Level"), "cancel");
});
