import assert from "node:assert/strict";
import test from "node:test";
import { Transform } from "../../src/components/transform.js";
import { TransformInspector } from "../../src/editor/panels/inspector/components/transform-inspector.js";

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName;
        this.children = [];
        this.dataset = {};
        this.attributes = new Map();
        this.value = "";
    }

    append(...elements) {
        this.children.push(...elements);
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }
}

function FindInput(element, fieldId) {
    if (element.dataset.inspectorField === fieldId) {
        return element;
    }

    for (const child of element.children) {
        const input = FindInput(child, fieldId);
        if (input) {
            return input;
        }
    }

    return null;
}

test("transform inspector displays clean rotation degrees", () => {
    const previousDocument = Object.getOwnPropertyDescriptor(
        globalThis,
        "document",
    );
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { createElement: (tagName) => new FakeElement(tagName) },
    });

    try {
        const component = new Transform();
        component.rotation.y = (15 * Math.PI) / 180;
        const container = new FakeElement("div");

        TransformInspector.render(container, { component });

        const rotationY = FindInput(container, "transform.rotation.1");
        assert.ok(rotationY);
        assert.equal(rotationY.value, "15");
        assert.equal(rotationY.dataset.inspectorScrubStep, "0.5");
        assert.equal(
            TransformInspector.sync({ component })["transform.rotation.1"],
            15,
        );
    } finally {
        if (previousDocument) {
            Object.defineProperty(globalThis, "document", previousDocument);
        } else {
            Reflect.deleteProperty(globalThis, "document");
        }
    }
});
