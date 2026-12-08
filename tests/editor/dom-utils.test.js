import assert from "node:assert/strict";
import test from "node:test";
import {
    MountProjectMenuAutoClose,
    ShowDialogForResult,
} from "../../src/editor/ui/dom-utils.js";

class FakeDialog {
    constructor(returnValue) {
        this.returnValue = returnValue;
        this.listeners = new Map();
        this.isOpen = false;
    }

    addEventListener(name, handler, options) {
        this.listeners.set(name, { handler, options });
    }

    showModal() {
        this.isOpen = true;
    }

    Close() {
        this.isOpen = false;
        const listener = this.listeners.get("close");
        listener.handler();
        if (listener.options.once) this.listeners.delete("close");
    }
}

class FakeMenu {
    constructor() {
        this.listeners = new Map();
        this.open = true;
    }

    addEventListener(name, handler) {
        this.listeners.set(name, handler);
    }

    removeEventListener(name, handler) {
        if (this.listeners.get(name) === handler) this.listeners.delete(name);
    }

    Dispatch(pointerType) {
        this.listeners.get("pointerleave")?.({
            pointerType,
            currentTarget: this,
        });
    }
}

test("ShowDialogForResult resolves the return value or cancel on close", async () => {
    const dialog = new FakeDialog("save");
    const result = ShowDialogForResult(dialog);

    assert.equal(dialog.isOpen, true);
    dialog.Close();
    assert.equal(await result, "save");

    const dialogWithoutValue = new FakeDialog("");
    const cancelResult = ShowDialogForResult(dialogWithoutValue);
    dialogWithoutValue.Close();
    assert.equal(await cancelResult, "cancel");
});

test("MountProjectMenuAutoClose preserves touch menus and removes its listener", () => {
    const menu = new FakeMenu();
    let selector = "";
    const root = {
        querySelectorAll(value) {
            selector = value;
            return [menu];
        },
    };
    const dispose = MountProjectMenuAutoClose(root);

    assert.equal(selector, ".editor-project-menus > .editor-menu");
    menu.Dispatch("touch");
    assert.equal(menu.open, true);
    menu.Dispatch("mouse");
    assert.equal(menu.open, false);

    menu.open = true;
    dispose();
    menu.Dispatch("mouse");
    assert.equal(menu.open, true);
});
