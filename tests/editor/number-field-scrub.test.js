import assert from "node:assert/strict";
import test from "node:test";
import {
    ComputeScrubbedValue,
    InspectorNumberScrub,
} from "../../src/editor/panels/inspector/number-field-scrub.js";

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.className = "";
        this.dataset = {};
        this.disabled = false;
        this.type = "";
        this.value = "";
        this.style = {};
        this.listeners = new Map();
        this.capturedPointers = new Set();
    }

    append(...children) {
        for (const child of children) {
            child.parentElement = this;
            this.children.push(child);
        }
    }

    get nextElementSibling() {
        const siblings = this.parentElement?.children ?? [];
        return siblings[siblings.indexOf(this) + 1] ?? null;
    }

    get valueAsNumber() {
        return this.value.trim() === "" ? Number.NaN : Number(this.value);
    }

    focus() {}

    addEventListener(name, listener) {
        const listeners = this.listeners.get(name) ?? new Set();
        listeners.add(listener);
        this.listeners.set(name, listeners);
    }

    removeEventListener(name, listener) {
        this.listeners.get(name)?.delete(listener);
    }

    setPointerCapture(pointerId) {
        this.capturedPointers.add(pointerId);
    }

    hasPointerCapture(pointerId) {
        return this.capturedPointers.has(pointerId);
    }

    releasePointerCapture(pointerId) {
        this.capturedPointers.delete(pointerId);
    }

    closest(selector) {
        const className = selector.startsWith(".") ? selector.slice(1) : null;
        for (let element = this; element; element = element.parentElement) {
            if (className && element.className.split(" ").includes(className)) {
                return element;
            }
        }
        return null;
    }

    contains(element) {
        for (let current = element; current; current = current.parentElement) {
            if (current === this) return true;
        }
        return false;
    }

    dispatchEvent(event) {
        if (!event.target) {
            Object.defineProperty(event, "target", {
                configurable: true,
                value: this,
            });
        }
        for (let element = this; element; element = element.parentElement) {
            Object.defineProperty(event, "currentTarget", {
                configurable: true,
                value: element,
            });
            for (const listener of element.listeners.get(event.type) ?? []) {
                listener(event);
                if (event.immediatePropagationStopped) break;
            }
            if (!event.bubbles || event.propagationStopped) break;
        }
        return !event.defaultPrevented;
    }
}

function Dispatch(target, type, properties = {}) {
    const event = {
        type,
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX: 0,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
        propagationStopped: false,
        immediatePropagationStopped: false,
        preventDefault() {
            this.defaultPrevented = true;
        },
        stopPropagation() {
            this.propagationStopped = true;
        },
        stopImmediatePropagation() {
            this.immediatePropagationStopped = true;
            this.propagationStopped = true;
        },
        ...properties,
    };
    target.dispatchEvent(event);
    return event;
}

function CreateScrubFixture({ value = "1", disabled = false } = {}) {
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const body = new FakeElement("body");
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { body },
    });

    const root = new FakeElement("section");
    const field = new FakeElement("label");
    field.className = "inspector-field";
    const label = new FakeElement("span");
    label.className = "inspector-field-label";
    const input = new FakeElement("input");
    input.type = "number";
    input.dataset.inspectorField = "transform.position.0";
    input.dataset.inspectorScrubStep = "0.01";
    input.value = value;
    input.disabled = disabled;
    const error = new FakeElement("span");
    field.append(label, input, error);
    root.append(field);

    const scrub = new InspectorNumberScrub();
    scrub.Attach(root);
    return {
        body,
        dispose() {
            scrub.Dispose();
            if (previousDocument) {
                Object.defineProperty(globalThis, "document", previousDocument);
            } else {
                Reflect.deleteProperty(globalThis, "document");
            }
        },
        field,
        input,
        label,
        root,
        scrub,
    };
}

test("scrub values use modifiers and round to four decimals", () => {
    assert.equal(ComputeScrubbedValue(1, 2, 0.01), 1.02);
    assert.equal(ComputeScrubbedValue(1, 2, 0.01, { shiftKey: true }), 1.2);
    assert.equal(ComputeScrubbedValue(1, 2, 0.01, { altKey: true }), 1.002);
    assert.equal(ComputeScrubbedValue(0, 1.23456, 1), 1.2346);
});

test("a label click below the drag threshold keeps its default action", (context) => {
    const fixture = CreateScrubFixture();
    context.after(fixture.dispose);
    const changes = [];
    fixture.input.addEventListener("change", (event) => changes.push(event));

    Dispatch(fixture.label, "pointerdown", { clientX: 10 });
    Dispatch(fixture.label, "pointermove", { clientX: 12 });
    const click = Dispatch(fixture.label, "click");
    Dispatch(fixture.label, "pointerup", { clientX: 12 });

    assert.equal(fixture.input.value, "1");
    assert.equal(click.defaultPrevented, false);
    assert.equal(changes.length, 0);
});

test("a drag uses current modifiers and commits one change on release", (context) => {
    const fixture = CreateScrubFixture();
    context.after(fixture.dispose);
    const changes = [];
    const clicks = [];
    fixture.input.addEventListener("change", (event) => changes.push(event));
    fixture.root.addEventListener("click", (event) => clicks.push(event));

    Dispatch(fixture.label, "pointerdown", { clientX: 10 });
    Dispatch(fixture.label, "pointermove", { clientX: 12 });
    Dispatch(fixture.label, "pointermove", { clientX: 13 });
    assert.equal(fixture.input.value, "1.01");
    assert.equal(changes.length, 0);

    Dispatch(fixture.label, "pointermove", { clientX: 14, shiftKey: true });
    assert.equal(fixture.input.value, "1.11");
    Dispatch(fixture.label, "pointerup", { clientX: 14 });
    const click = Dispatch(fixture.label, "click");

    assert.equal(changes.length, 1);
    assert.equal(click.defaultPrevented, true);
    assert.equal(click.immediatePropagationStopped, true);
    assert.equal(clicks.length, 0);
});

test("Escape restores the start value and sends no change", (context) => {
    const fixture = CreateScrubFixture();
    context.after(fixture.dispose);
    const changes = [];
    fixture.input.addEventListener("change", (event) => changes.push(event));

    Dispatch(fixture.label, "pointerdown", { clientX: 10 });
    Dispatch(fixture.label, "pointermove", { clientX: 13 });
    assert.equal(fixture.input.value, "1.03");
    Dispatch(fixture.root, "keydown", { key: "Escape" });

    assert.equal(fixture.input.value, "1");
    assert.equal(fixture.body.style.cursor, undefined);
    assert.equal(changes.length, 0);
});

for (const cancelEvent of ["pointercancel", "lostpointercapture"]) {
    test(`${cancelEvent} restores the start value without a change`, (context) => {
        const fixture = CreateScrubFixture();
        context.after(fixture.dispose);
        const changes = [];
        fixture.input.addEventListener("change", (event) => changes.push(event));

        Dispatch(fixture.label, "pointerdown", { clientX: 10 });
        Dispatch(fixture.label, "pointermove", { clientX: 13 });
        Dispatch(fixture.label, cancelEvent);

        assert.equal(fixture.input.value, "1");
        assert.equal(fixture.body.style.cursor, undefined);
        assert.equal(changes.length, 0);
    });
}

test("disabled and nonnumeric inputs do not start a drag", (context) => {
    const disabledFixture = CreateScrubFixture({ disabled: true });
    context.after(disabledFixture.dispose);
    const invalidFixture = CreateScrubFixture({ value: "" });
    context.after(invalidFixture.dispose);

    Dispatch(disabledFixture.label, "pointerdown", { clientX: 0 });
    Dispatch(disabledFixture.label, "pointermove", { clientX: 10 });
    Dispatch(invalidFixture.label, "pointerdown", { clientX: 0 });
    Dispatch(invalidFixture.label, "pointermove", { clientX: 10 });

    assert.equal(disabledFixture.input.value, "1");
    assert.equal(invalidFixture.input.value, "");
    assert.equal(disabledFixture.label.capturedPointers.size, 0);
    assert.equal(invalidFixture.label.capturedPointers.size, 0);
});
