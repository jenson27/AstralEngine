import assert from "node:assert/strict";
import test from "node:test";
import { DownloadSceneJson } from "../../src/editor/scene/scene-document-download.js";

test("DownloadSceneJson serializes and downloads a hidden scene link", () => {
    const names = ["Blob", "URL", "document", "window"];
    const previous = new Map(
        names.map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const calls = [];
    let scheduledCallback = null;
    const link = {
        click() {
            calls.push("click");
        },
        remove() {
            calls.push("remove");
        },
    };
    Object.defineProperty(globalThis, "Blob", {
        configurable: true,
        value: class {
            constructor(parts, options) {
                calls.push("blob");
                this.parts = parts;
                this.options = options;
            }
        },
    });
    Object.defineProperty(globalThis, "URL", {
        configurable: true,
        value: {
            createObjectURL(blob) {
                calls.push("url");
                assert.equal(blob.options.type, "application/json");
                return "blob:scene";
            },
            revokeObjectURL(url) {
                calls.push(`revoke:${url}`);
            },
        },
    });
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
            body: {
                append(element) {
                    calls.push("append");
                    assert.equal(element, link);
                },
            },
            createElement(tagName) {
                calls.push(`element:${tagName}`);
                return link;
            },
        },
    });
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: {
            setTimeout(callback, delay) {
                calls.push(`timeout:${delay}`);
                scheduledCallback = callback;
            },
        },
    });

    try {
        DownloadSceneJson({ name: "Level" }, () => {
            calls.push("file-name");
            return "Level.editor-scene.json";
        });

        assert.deepEqual(calls, [
            "blob",
            "url",
            "element:a",
            "file-name",
            "append",
            "click",
            "remove",
            "timeout:0",
        ]);
        assert.equal(link.href, "blob:scene");
        assert.equal(link.download, "Level.editor-scene.json");
        assert.equal(link.hidden, true);
        scheduledCallback();
        assert.equal(calls.at(-1), "revoke:blob:scene");
    } finally {
        for (const [name, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    }
});
