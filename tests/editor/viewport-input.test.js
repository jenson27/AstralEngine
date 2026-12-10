import assert from "node:assert/strict";
import test from "node:test";
import {
    GetCanvasWindow,
    SetEventListeners,
} from "../../src/editor/viewport/viewport-input.js";

test("GetCanvasWindow returns the canvas window", () => {
    const window = {
        addEventListener() {},
        removeEventListener() {},
    };

    assert.equal(
        GetCanvasWindow({ ownerDocument: { defaultView: window } }, "Test"),
        window,
    );
});

test("GetCanvasWindow rejects a canvas without a window", () => {
    assert.throws(() => GetCanvasWindow({}, "Test"), {
        name: "TypeError",
        message: "Test requires a canvas window.",
    });
});

test("GetCanvasWindow rejects a window without addEventListener", () => {
    const window = { removeEventListener() {} };

    assert.throws(
        () =>
            GetCanvasWindow(
                { ownerDocument: { defaultView: window } },
                "Test",
            ),
        {
            name: "TypeError",
            message: "Test requires a canvas window.",
        },
    );
});

test("SetEventListeners adds and removes entries with their options", () => {
    const calls = [];
    const firstTarget = {
        addEventListener: (...args) => calls.push(["add", ...args]),
        removeEventListener: (...args) => calls.push(["remove", ...args]),
    };
    const secondTarget = {
        addEventListener: (...args) => calls.push(["add", ...args]),
        removeEventListener: (...args) => calls.push(["remove", ...args]),
    };
    const firstHandler = () => {};
    const secondHandler = () => {};
    const options = { passive: false };
    const eventListeners = [
        [firstTarget, "wheel", firstHandler, options],
        [secondTarget, "blur", secondHandler],
    ];

    SetEventListeners(eventListeners, true);
    SetEventListeners(eventListeners, false);

    assert.deepEqual(calls, [
        ["add", "wheel", firstHandler, options],
        ["add", "blur", secondHandler, undefined],
        ["remove", "wheel", firstHandler, options],
        ["remove", "blur", secondHandler, undefined],
    ]);
});
