import assert from "node:assert/strict";
import test from "node:test";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { InspectorPanel } from "../../src/editor/panels/inspector/panel.js";

const ENTITY_ID = "10203040-aaaa-4aaa-8aaa-102030405060";
const OTHER_ENTITY_ID = "20304050-bbbb-4bbb-9bbb-203040506070";

class FakeElement {
    constructor(tagName = "div") {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.attributes = new Map();
        this.dataset = {};
        this._selectors = new Map();
        this._textContent = "";
        this._innerHTML = "";
        this.className = "";
        this.classList = {
            add: (...names) => {
                this.className = [...new Set([
                    ...this.className.split(" ").filter(Boolean),
                    ...names,
                ])].join(" ");
            },
        };
        this.listeners = new Map();
        this.hidden = false;
        this.disabled = false;
        this.inert = false;
        this.value = "";
        this.checked = false;
        this.type = "";
        this.required = false;
        this.isConnected = true;
        this.title = "";
    }

    set textContent(value) {
        this._textContent = String(value ?? "");
        this.children = [];
    }

    get textContent() {
        return this._textContent + this.children.map((child) => child.textContent).join("");
    }

    set innerHTML(value) {
        this._innerHTML = String(value);
        this.children = [];
    }

    get innerHTML() {
        return this._innerHTML;
    }

    append(...elements) {
        for (const element of elements) {
            element.parentElement = this;
            this.children.push(element);
        }
    }

    replaceChildren(...elements) {
        for (const child of this.children) child.parentElement = null;
        this.children = [];
        this._textContent = "";
        this.append(...elements);
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    removeAttribute(name) {
        this.attributes.delete(name);
    }

    addEventListener(name, handler) {
        const handlers = this.listeners.get(name) ?? new Set();
        handlers.add(handler);
        this.listeners.set(name, handlers);
    }

    removeEventListener(name, handler) {
        this.listeners.get(name)?.delete(handler);
    }

    Dispatch(name, event = {}) {
        for (const handler of this.listeners.get(name) ?? []) {
            handler({
                currentTarget: this,
                target: this,
                preventDefault() {},
                ...event,
            });
        }
    }

    closest(selector) {
        if (MatchesSelector(this, selector)) return this;
        return this.parentElement?.closest(selector) ?? null;
    }

    contains(element) {
        if (element === this) return true;
        for (const child of this.children) {
            if (child.contains(element)) return true;
        }
        for (const child of this._selectors.values()) {
            if (child.contains(element)) return true;
        }
        return false;
    }

    querySelector(selector) {
        const registered = this._selectors.get(selector);
        if (registered) return registered;
        return this.querySelectorAll(selector)[0] ?? null;
    }

    querySelectorAll(selector) {
        const matches = [];
        const visited = new Set();
        const visit = (element) => {
            if (visited.has(element)) return;
            visited.add(element);
            if (element !== this && MatchesSelector(element, selector)) {
                matches.push(element);
            }
            for (const child of element.children) visit(child);
            for (const child of element._selectors.values()) visit(child);
        };
        visit(this);
        return matches;
    }
}

function MatchesSelector(element, selector) {
    if (selector === "button") return element.tagName === "BUTTON";
    const attributes = [...selector.matchAll(/\[([^\]]+)\]/g)];
    if (attributes.length === 0) return false;
    return attributes.every(([, expression]) => {
        const dataAttribute = expression.match(/^data-([\w-]+)(?:="([^"]*)")?$/);
        if (dataAttribute) {
            const key = dataAttribute[1].replace(/-([a-z])/g, (_match, letter) =>
                letter.toUpperCase(),
            );
            const value = element.dataset[key];
            return dataAttribute[2] === undefined
                ? value !== undefined
                : value === dataAttribute[2];
        }
        if (expression === "required") return element.required;
        return false;
    });
}

function CreateRoot(selectors) {
    const root = new FakeElement("section");
    for (const [selector, tagName, disabled = false] of selectors) {
        const element = new FakeElement(tagName);
        element.disabled = disabled;
        for (const [, expression] of selector.matchAll(/\[([^\]]+)\]/g)) {
            const match = expression.match(/^data-([\w-]+)="([^"]*)"$/);
            if (match) {
                const key = match[1].replace(/-([a-z])/g, (_value, letter) =>
                    letter.toUpperCase(),
                );
                element.dataset[key] = match[2];
            }
        }
        root._selectors.set(selector, element);
    }
    return root;
}

function InstallFakeDom() {
    const previous = new Map(
        ["HTMLElement", "document", "setInterval", "clearInterval"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    const intervals = { started: [], cleared: [] };
    let nextIntervalId = 1;
    Object.defineProperty(globalThis, "HTMLElement", {
        configurable: true,
        value: FakeElement,
    });
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
            createElement: (tagName) => new FakeElement(tagName),
        },
    });
    globalThis.setInterval = (callback, interval) => {
        const id = nextIntervalId++;
        intervals.started.push({ id, callback, interval });
        return id;
    };
    globalThis.clearInterval = (id) => intervals.cleared.push(id);
    return {
        intervals,
        restore() {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        },
    };
}

class TestComponent {}
TestComponent.CanBeDisabled = false;

function CreateScene(components = []) {
    const names = new Map([
        [ENTITY_ID, "Entity"],
        [OTHER_ENTITY_ID, "Other Entity"],
    ]);
    const componentsByEntity = new Map(
        components.map(({ componentType, component }) => [componentType, component]),
    );
    const entityManager = {
        StructuralRevision: 0,
        GetEntityName(entityId) {
            if (!names.has(entityId)) throw new Error("Entity does not exist.");
            return names.get(entityId);
        },
        IsEntityActive: () => true,
        IsComponentEnabled: () => true,
        GetComponentEntries: () => components,
        GetComponent: (_entityId, componentType) =>
            componentsByEntity.get(componentType),
    };
    return { EntityManager: entityManager };
}

function CreateFixture(context, { components = [], authoringOverrides = {} } = {}) {
    const dom = InstallFakeDom();
    const scene = CreateScene(components);
    const sceneManager = {
        ActiveScene: scene,
        LoadScene() {},
        FixedUpdate() {},
    };
    const selection = {
        Current: { scene, entityId: ENTITY_ID },
        clearCount: 0,
        Subscribe: () => () => {},
        Clear() {
            this.clearCount++;
            this.Current = null;
        },
    };
    const history = new EditorCommandHistory();
    const calls = { add: [], remove: [], delete: [] };
    const authoringController = {
        IsBusy: false,
        AddComponent(...args) {
            calls.add.push(args);
            return Promise.resolve();
        },
        RemoveComponent(...args) {
            calls.remove.push(args);
        },
        DeleteEntity(...args) {
            calls.delete.push(args);
        },
        ...authoringOverrides,
    };
    const addableDefinition = {
        typeId: "test-component",
        title: "Test Component",
        renderAddFields(container) {
            const input = document.createElement("input");
            input.dataset.componentCreateField = "speed";
            container.append(input);
        },
    };
    const componentCatalog = {
        GetAddable: () => [addableDefinition],
        GetById: (typeId) =>
            typeId === addableDefinition.typeId ? addableDefinition : null,
        GetByType: (componentType) =>
            componentType === TestComponent
                ? { typeId: "test-component", canRemove: true }
                : null,
        GetInspectorByType: () => null,
        GetAssetIds: () => [],
        CanRemove: () => true,
    };
    const root = CreateRoot([
        ['[data-role="empty"]', "div"],
        ['[data-role="content"]', "div"],
        ['[data-role="history-status"]', "span"],
        ['[data-role="entity-fields"]', "div"],
        ['[data-role="component-authoring"]', "div"],
        ['[data-role="component-create-fields"]', "div"],
        ['[data-role="components"]', "div"],
        ['[data-history-action="undo"]', "button", true],
        ['[data-history-action="redo"]', "button", true],
        ['[data-authoring-action="delete-entity"]', "button", true],
    ]);
    const panel = new InspectorPanel(
        sceneManager,
        selection,
        root,
        null,
        history,
        componentCatalog,
        authoringController,
    );
    let disposed = false;
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        panel.Dispose();
        dom.restore();
    };
    context.after(dispose);
    return {
        authoringController,
        calls,
        componentCatalog,
        dispose,
        history,
        intervals: dom.intervals,
        panel,
        root,
        scene,
        sceneManager,
        selection,
    };
}

function FlushAsyncHandler() {
    return new Promise((resolve) => setImmediate(resolve));
}

test("inspector rebuilds only for scene, entity, revision changes or force", (context) => {
    const fixture = CreateFixture(context);
    const builds = [];
    fixture.panel._componentView.Build = (scene, entityId) =>
        builds.push({ scene, entityId });
    fixture.panel._componentView.SyncValues = () => {};

    fixture.panel._Refresh();
    assert.equal(builds.length, 0);

    fixture.scene.EntityManager.StructuralRevision++;
    fixture.panel._Refresh();
    assert.equal(builds.length, 1);

    fixture.selection.Current = { scene: fixture.scene, entityId: OTHER_ENTITY_ID };
    fixture.panel._Refresh();
    assert.equal(builds.length, 2);

    const nextScene = CreateScene();
    fixture.sceneManager.ActiveScene = nextScene;
    fixture.selection.Current = { scene: nextScene, entityId: ENTITY_ID };
    fixture.panel._Refresh();
    assert.equal(builds.length, 3);

    fixture.panel._Refresh(true);
    assert.equal(builds.length, 4);
    fixture.panel._Refresh();
    assert.equal(builds.length, 4);
});

test("inspector refresh timer follows show, hide and dispose", (context) => {
    const fixture = CreateFixture(context);
    assert.equal(fixture.intervals.started.length, 1);
    assert.equal(fixture.intervals.started[0].interval, 250);

    const firstTimer = fixture.intervals.started[0].id;
    fixture.panel.OnHide();
    assert.deepEqual(fixture.intervals.cleared, [firstTimer]);

    fixture.panel.OnShow();
    assert.equal(fixture.intervals.started.length, 2);
    fixture.panel.OnShow();
    assert.equal(fixture.intervals.started.length, 2);

    const secondTimer = fixture.intervals.started[1].id;
    fixture.dispose();
    assert.deepEqual(fixture.intervals.cleared, [firstTimer, secondTimer]);
});

test("authoring actions pass the selected entity and component values", async (context) => {
    const fixture = CreateFixture(context, {
        components: [{ componentType: TestComponent, component: {} }],
    });
    const componentSelect = fixture.root.querySelector('[data-role="component-type"]');
    componentSelect.value = "test-component";
    fixture.root.Dispatch("change", { target: componentSelect });
    const createField = fixture.root.querySelector("[data-component-create-field]");
    createField.value = "12.5";
    const addButton = fixture.root.querySelector(
        '[data-authoring-action="add-component"]',
    );
    fixture.root.Dispatch("click", { target: addButton });
    await FlushAsyncHandler();

    assert.deepEqual(fixture.calls.add, [[
        fixture.scene,
        ENTITY_ID,
        "test-component",
        { speed: "12.5" },
    ]]);

    const removeButton = fixture.root.querySelector(
        '[data-authoring-action="remove-component"]',
    );
    fixture.root.Dispatch("click", { target: removeButton });
    assert.deepEqual(fixture.calls.remove, [[
        fixture.scene,
        ENTITY_ID,
        "test-component",
    ]]);

    const deleteButton = fixture.root.querySelector(
        '[data-authoring-action="delete-entity"]',
    );
    fixture.root.Dispatch("click", { target: deleteButton });
    assert.deepEqual(fixture.calls.delete, [[fixture.scene, ENTITY_ID]]);
});

test("history and delete buttons reflect history, busy state and selection", (context) => {
    const fixture = CreateFixture(context);
    const undoButton = fixture.root.querySelector('[data-history-action="undo"]');
    const redoButton = fixture.root.querySelector('[data-history-action="redo"]');
    const deleteButton = fixture.root.querySelector(
        '[data-authoring-action="delete-entity"]',
    );

    assert.equal(undoButton.disabled, true);
    assert.equal(redoButton.disabled, true);
    assert.equal(deleteButton.disabled, false);

    fixture.history.RecordApplied({
        scene: fixture.scene,
        label: "Test edit",
        undo() {},
        redo() {},
    });
    assert.equal(undoButton.disabled, false);
    assert.equal(redoButton.disabled, true);

    fixture.authoringController.IsBusy = true;
    fixture.panel._UpdateHistoryControls();
    assert.equal(undoButton.disabled, true);
    assert.equal(redoButton.disabled, true);
    assert.equal(deleteButton.disabled, true);

    fixture.authoringController.IsBusy = false;
    fixture.selection.Current = {
        scene: fixture.scene,
        entityId: "missing-entity",
    };
    fixture.panel._UpdateHistoryControls();
    assert.equal(deleteButton.disabled, true);
    assert.equal(fixture.selection.clearCount, 0);

    assert.equal(fixture.panel._GetCurrentSelection(), null);
    assert.equal(fixture.selection.clearCount, 1);
    assert.equal(fixture.selection.Current, null);
});

test("authoring errors are shown in the authoring status", (context) => {
    const fixture = CreateFixture(context, {
        authoringOverrides: {
            DeleteEntity() {
                throw new Error("The entity cannot be deleted.");
            },
        },
    });
    const deleteButton = fixture.root.querySelector(
        '[data-authoring-action="delete-entity"]',
    );

    fixture.root.Dispatch("click", { target: deleteButton });

    assert.equal(
        fixture.root.querySelector('[data-role="authoring-status"]').textContent,
        "The entity cannot be deleted.",
    );
});

test("unknown authoring actions do nothing, including inherited names", async (context) => {
    const fixture = CreateFixture(context);
    const unknownButton = new FakeElement("button");
    unknownButton.dataset.authoringAction = "toString";
    fixture.root.append(unknownButton);

    fixture.root.Dispatch("click", { target: unknownButton });
    await FlushAsyncHandler();

    assert.deepEqual(fixture.calls.add, []);
    assert.deepEqual(fixture.calls.remove, []);
    assert.deepEqual(fixture.calls.delete, []);
    assert.equal(
        fixture.root.querySelector('[data-role="authoring-status"]').textContent,
        "",
    );
});
