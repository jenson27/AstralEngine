import assert from "node:assert/strict";
import test from "node:test";
import { AssetBrowserPanel } from "../../src/editor/panels/asset-browser/asset-browser-panel.js";

class FakeElement {
    constructor(tagName = "div") {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.attributes = new Map();
        this.listeners = new Map();
        this.className = "";
        this.textContent = "";
        this.value = "";
        this.disabled = false;
    }

    append(...elements) {
        for (const element of elements) {
            if (element.tagName === "#DOCUMENT-FRAGMENT") {
                this.append(...element.children);
                continue;
            }
            element.remove();
            element.parentElement = this;
            this.children.push(element);
        }
    }

    replaceChildren(...elements) {
        for (const child of this.children) {
            child.parentElement = null;
        }
        this.children = [];
        this.append(...elements);
    }

    remove() {
        if (!this.parentElement) {
            return;
        }
        this.parentElement.children = this.parentElement.children.filter(
            (element) => element !== this,
        );
        this.parentElement = null;
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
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
            handler({ target: this, currentTarget: this, ...event });
        }
    }

    closest(selector) {
        for (let element = this; element; element = element.parentElement) {
            if (
                selector === "[data-asset-path]" &&
                element.dataset.assetPath !== undefined
            ) {
                return element;
            }
            if (
                selector === "[data-asset-directory]" &&
                element.dataset.assetDirectory !== undefined
            ) {
                return element;
            }
        }
        return null;
    }

    contains(element) {
        return (
            element === this ||
            this.children.some((child) => child.contains(element))
        );
    }
}

function InstallFakeDom(context) {
    const previous = new Map(
        ["HTMLElement", "document"].map((name) => [
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        ]),
    );
    Object.defineProperty(globalThis, "HTMLElement", {
        configurable: true,
        value: FakeElement,
    });
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
            createElement: (tagName) => new FakeElement(tagName),
            createDocumentFragment: () => new FakeElement("#document-fragment"),
        },
    });

    context.after(() => {
        for (const [name, descriptor] of previous) {
            if (descriptor) {
                Object.defineProperty(globalThis, name, descriptor);
            } else {
                Reflect.deleteProperty(globalThis, name);
            }
        }
    });
}

function CreateAssetResponse(entries, path = "") {
    return {
        ok: true,
        json: async () => ({
            format: "astral-asset-directory",
            version: 1,
            path,
            entries,
        }),
    };
}

function FindByClass(element, className) {
    if (element.className === className) {
        return element;
    }
    for (const child of element.children) {
        const result = FindByClass(child, className);
        if (result) {
            return result;
        }
    }
    return null;
}

function GetPanelElements(root) {
    const searchControl = FindByClass(root, "asset-browser-search");
    const typeControl = FindByClass(root, "asset-browser-type-filter");

    return {
        status: FindByClass(root, "asset-browser-status"),
        entryList: FindByClass(root, "asset-browser-entry-list"),
        details: FindByClass(root, "asset-browser-details"),
        searchInput: searchControl.children.find(
            (child) => child.tagName === "INPUT",
        ),
        typeSelect: typeControl.children.find(
            (child) => child.tagName === "SELECT",
        ),
    };
}

test("panel supports a missing window and disposes its project asset listener", (context) => {
    InstallFakeDom(context);
    assert.equal(typeof globalThis.window, "undefined");

    const addedListeners = [];
    const removedListeners = [];
    const eventTarget = {
        addEventListener(type, listener) {
            addedListeners.push({ type, listener });
        },
        removeEventListener(type, listener) {
            removedListeners.push({ type, listener });
        },
    };
    const panel = new AssetBrowserPanel(new FakeElement(), {
        eventTarget,
        fetcher: async () => CreateAssetResponse([]),
    });
    context.after(() => panel.Dispose());

    assert.equal(addedListeners.length, 1);
    assert.equal(addedListeners[0].type, "astral:project-assets-changed");

    panel.Dispose();

    assert.deepEqual(removedListeners, addedListeners);
});

test("panel status counts filtered files and visible folders", async (context) => {
    InstallFakeDom(context);
    const entries = [
        {
            name: "textures",
            relativePath: "textures",
            kind: "directory",
            type: "folder",
            sizeBytes: null,
        },
        {
            name: "grass.png",
            relativePath: "grass.png",
            kind: "file",
            type: "image",
            sizeBytes: 10,
        },
        {
            name: "tree.glb",
            relativePath: "tree.glb",
            kind: "file",
            type: "glb",
            sizeBytes: 20,
        },
    ];
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse(entries),
    });
    context.after(() => panel.Dispose());
    const { status, searchInput, typeSelect } = GetPanelElements(root);
    typeSelect.value = "all";

    await panel.Refresh();
    assert.equal(status.textContent, "2 files · 1 folder");

    typeSelect.value = "image";
    typeSelect.Dispatch("change");
    assert.equal(status.textContent, "1 file · 1 folder");

    searchInput.value = "missing";
    searchInput.Dispatch("input");
    await new Promise((resolve) => setTimeout(resolve, 130));
    assert.equal(status.textContent, "0 files · 0 folders");
});

test(
    "selecting a grid folder keeps its button attached for double-click navigation",
    async (context) => {
        InstallFakeDom(context);
        const folder = {
            name: "models",
            relativePath: "models",
            kind: "directory",
            type: "folder",
            sizeBytes: null,
        };
        const requestedPaths = [];
        const root = new FakeElement();
        const panel = new AssetBrowserPanel(root, {
            fetcher: async (url) => {
                const path = new URL(url, "http://localhost")
                    .searchParams.get("path") ?? "";
                requestedPaths.push(path);
                return CreateAssetResponse(path ? [] : [folder], path);
            },
        });
        try {
            const { entryList } = GetPanelElements(root);
            await panel.Refresh();
            const folderButton = entryList.children[0].children[0];

            entryList.Dispatch("click", { target: folderButton });
            assert.equal(entryList.children[0].children[0], folderButton);

            entryList.Dispatch("dblclick", { target: folderButton });
            assert.deepEqual(requestedPaths, ["", "models"]);
        } finally {
            panel.Dispose();
        }
    },
);

test("scene entries open from double-click and Enter", async (context) => {
    InstallFakeDom(context);
    const sceneEntry = {
        name: "level one.scene.json",
        relativePath: "scenes/level one.scene.json",
        kind: "file",
        type: "scene",
        sizeBytes: 128,
    };
    const openedScenes = [];
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse([sceneEntry]),
        onOpenScene: (url, relativePath) =>
            openedScenes.push({ url, relativePath }),
    });
    try {
        const { entryList, typeSelect } = GetPanelElements(root);
        typeSelect.value = "all";
        await panel.Refresh();
        const sceneButton = entryList.children[0].children[0];

        entryList.Dispatch("dblclick", { target: sceneButton });
        let defaultPrevented = false;
        entryList.Dispatch("keydown", {
            target: sceneButton,
            key: "Enter",
            preventDefault() {
                defaultPrevented = true;
            },
        });

        const expectedOpen = {
            url: "/assets/scenes/level%20one.scene.json",
            relativePath: sceneEntry.relativePath,
        };
        assert.deepEqual(openedScenes, [expectedOpen, expectedOpen]);
        assert.equal(defaultPrevented, true);
    } finally {
        panel.Dispose();
    }
});

test("panel shows a fallback when an image preview fails", async (context) => {
    InstallFakeDom(context);
    const entries = [
        {
            name: "broken.png",
            relativePath: "broken.png",
            kind: "file",
            type: "image",
            sizeBytes: 10,
        },
    ];
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse(entries),
    });
    context.after(() => panel.Dispose());
    const { details, entryList, typeSelect } = GetPanelElements(root);
    typeSelect.value = "all";

    await panel.Refresh();
    const entryButton = entryList.children[0].children[0];
    const entryIcon = entryButton.children[0];
    entryIcon.children[0].Dispatch("error");
    assert.equal(entryIcon.dataset.icon, "image");
    assert.equal(entryIcon.textContent, "");
    entryList.Dispatch("click", { target: entryButton });

    const preview = FindByClass(details, "asset-browser-preview");
    const image = preview.children.find((child) => child.tagName === "IMG");
    assert.ok(image);

    image.Dispatch("error");

    assert.equal(preview.children.some((child) => child.tagName === "IMG"), false);
    assert.equal(
        FindByClass(preview, "asset-browser-preview-icon").textContent,
        "Image preview unavailable.",
    );
    assert.equal(
        FindByClass(preview, "asset-browser-preview-icon").dataset.icon,
        "image",
    );
});

test("panel shows catalog status and file IDs", async (context) => {
    InstallFakeDom(context);
    const entries = [
        {
            name: "grass.png",
            relativePath: "grass.png",
            kind: "file",
            type: "image",
            sizeBytes: 10,
        },
        {
            name: "unused.png",
            relativePath: "unused.png",
            kind: "file",
            type: "image",
            sizeBytes: 20,
        },
    ];
    const assetCatalog = {
        GetAssetIdsBySourcePath(sourcePath) {
            return sourcePath === "/assets/grass.png"
                ? ["texture:grass", "texture:grass-alias"]
                : [];
        },
    };
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse(entries),
        getAssetMetadata: () => assetCatalog,
    });
    context.after(() => panel.Dispose());
    const { details, entryList, typeSelect } = GetPanelElements(root);
    typeSelect.value = "all";

    await panel.Refresh();
    assert.equal(details.children.length, 2);

    const [registeredButton, unregisteredButton] = entryList.children.map(
        (item) => item.children[0],
    );
    assert.equal(
        registeredButton.children[2].dataset.catalogStatus,
        "registered",
    );
    assert.match(registeredButton.children[2].textContent, /^Registered/);
    assert.equal(
        unregisteredButton.children[2].dataset.catalogStatus,
        "unregistered",
    );
    assert.match(unregisteredButton.children[2].textContent, /^Unregistered/);

    entryList.Dispatch("click", { target: registeredButton });
    assert.equal(details.children.length, 2);
    const metadata = FindByClass(details, "asset-browser-detail-list");
    assert.equal(metadata.children[3].textContent, "Registered");
    assert.equal(
        metadata.children[5].textContent,
        "texture:grass, texture:grass-alias",
    );

});

test("panel filters GLB files and shows their name, type, path, and size", async (context) => {
    InstallFakeDom(context);
    const entries = [
        {
            name: "character.glb",
            relativePath: "models/character.glb",
            kind: "file",
            type: "glb",
            sizeBytes: 4096,
        },
        {
            name: "level.gltf",
            relativePath: "models/level.gltf",
            kind: "file",
            type: "model",
            sizeBytes: 128,
        },
    ];
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse(entries),
    });
    context.after(() => panel.Dispose());

    const { details, entryList, typeSelect, searchInput } = GetPanelElements(root);
    await panel.Refresh();
    typeSelect.value = "glb";
    typeSelect.Dispatch("change");
    assert.equal(entryList.children.length, 1);
    assert.equal(
        entryList.children[0].children[0].children[1].textContent,
        "character.glb",
    );

    searchInput.value = "character";
    searchInput.Dispatch("input");
    entryList.Dispatch("click", {
        target: entryList.children[0].children[0],
    });

    const detailHeading = details.children[0];
    const metadata = FindByClass(details, "asset-browser-detail-list");
    assert.equal(detailHeading.textContent, "character.glb");
    assert.deepEqual(
        metadata.children.filter((child) => child.tagName === "DD").map(
            (child) => child.textContent,
        ),
        ["GLB model", "Unregistered", "—", "models/character.glb", "4.0 KiB (4,096 bytes)"],
    );
});

test("shows the placement button only for prefab entries with placement actions", async (context) => {
    InstallFakeDom(context);
    const entries = [
        { name: "crate.prefab.json", relativePath: "prefabs/crate.prefab.json", kind: "file", type: "json", sizeBytes: 10 },
        { name: "grass.png", relativePath: "grass.png", kind: "file", type: "image", sizeBytes: 10 },
    ];
    const assetCatalog = {
        GetAssetIdsBySourcePath(path) {
            return path === "/assets/prefabs/crate.prefab.json" ? ["prefab:crate"] : [];
        },
        GetRequired(id) { return { id, typeId: "prefab" }; },
    };
    const prefabPlacement = {
        GetPlaceBlockMessage: () => null,
        PlacePrefab: async () => ({ ok: true, message: "Placed Crate in Level." }),
        Subscribe: () => () => {},
    };
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse(entries),
        getAssetMetadata: () => assetCatalog,
        prefabPlacement,
    });
    context.after(() => panel.Dispose());
    const { details, entryList, typeSelect } = GetPanelElements(root);
    typeSelect.value = "all";
    await panel.Refresh();

    entryList.Dispatch("click", { target: entryList.children[0].children[0] });
    const button = FindByClass(details, "asset-browser-place-prefab");
    assert.equal(button.textContent, "Place in Active Scene");
    assert.equal(button.dataset.assetPath, "prefabs/crate.prefab.json");

    entryList.Dispatch("click", { target: entryList.children[1].children[0] });
    assert.equal(FindByClass(details, "asset-browser-place-prefab"), null);

    const noActionsRoot = new FakeElement();
    const noActionsPanel = new AssetBrowserPanel(noActionsRoot, {
        fetcher: async () => CreateAssetResponse(entries),
        getAssetMetadata: () => assetCatalog,
    });
    context.after(() => noActionsPanel.Dispose());
    const noActions = GetPanelElements(noActionsRoot);
    noActions.typeSelect.value = "all";
    await noActionsPanel.Refresh();
    noActions.entryList.Dispatch("click", {
        target: noActions.entryList.children[0].children[0],
    });
    assert.equal(
        FindByClass(noActions.details, "asset-browser-place-prefab"),
        null,
    );
    assert.throws(
        () => new AssetBrowserPanel(new FakeElement(), { prefabPlacement: {} }),
        TypeError,
    );
});

test("updates the placement button from policy notifications and unsubscribes on dispose", async (context) => {
    InstallFakeDom(context);
    const entry = {
        name: "crate.prefab.json",
        relativePath: "prefabs/crate.prefab.json",
        kind: "file",
        type: "prefab",
        sizeBytes: 10,
    };
    let blockMessage = "Stop play mode to place a prefab.";
    let listener = null;
    let unsubscribed = false;
    const opened = [];
    const prefabPlacement = {
        GetPlaceBlockMessage: () => blockMessage,
        PlacePrefab: async () => ({ ok: true, message: "Placed Crate in Level." }),
        Subscribe(callback) {
            listener = callback;
            return () => { unsubscribed = true; };
        },
    };
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse([entry]),
        prefabPlacement,
        onOpenScene: (...args) => opened.push(args),
        onOpenSpriteAnimation: (...args) => opened.push(args),
    });
    const { details, entryList, typeSelect } = GetPanelElements(root);
    typeSelect.value = "all";
    await panel.Refresh();
    const entryButton = entryList.children[0].children[0];
    entryList.Dispatch("click", { target: entryButton });

    let placeButton = FindByClass(details, "asset-browser-place-prefab");
    assert.equal(placeButton.disabled, true);
    assert.equal(placeButton.title, "Stop play mode to place a prefab.");

    blockMessage = null;
    listener();
    placeButton = FindByClass(details, "asset-browser-place-prefab");
    assert.equal(placeButton.disabled, false);
    assert.equal(placeButton.title, "");

    entryList.Dispatch("dblclick", { target: entryButton });
    assert.deepEqual(opened, []);

    panel.Dispose();
    assert.equal(unsubscribed, true);
});

test("placing a prefab shows its result message and status state", async (context) => {
    InstallFakeDom(context);
    const entry = {
        name: "crate.prefab.json",
        relativePath: "prefabs/crate.prefab.json",
        kind: "file",
        type: "prefab",
        sizeBytes: 10,
    };
    const results = [
        { ok: true, message: "Placed Crate in Level." },
        { ok: false, message: "Could not place prefab: Invalid data." },
    ];
    const placedPaths = [];
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse([entry]),
        prefabPlacement: {
            GetPlaceBlockMessage: () => null,
            async PlacePrefab(path) {
                placedPaths.push(path);
                return results.shift();
            },
            Subscribe: () => () => {},
        },
    });
    context.after(() => panel.Dispose());
    const { details, entryList, status, typeSelect } = GetPanelElements(root);
    typeSelect.value = "all";
    await panel.Refresh();
    entryList.Dispatch("click", { target: entryList.children[0].children[0] });

    details.Dispatch("click", {
        target: FindByClass(details, "asset-browser-place-prefab"),
    });
    assert.equal(status.textContent, "Placing prefab…");
    await Promise.resolve();
    assert.equal(status.textContent, "Placed Crate in Level.");
    assert.equal(status.dataset.state, "");

    details.Dispatch("click", {
        target: FindByClass(details, "asset-browser-place-prefab"),
    });
    await Promise.resolve();
    assert.equal(status.textContent, "Could not place prefab: Invalid data.");
    assert.equal(status.dataset.state, "error");
    assert.deepEqual(placedPaths, [
        "prefabs/crate.prefab.json",
        "prefabs/crate.prefab.json",
    ]);
});


test("panel uses SVG icons for directories and non-image assets", async (context) => {
    InstallFakeDom(context);
    const entries = [
        {
            name: "audio",
            relativePath: "audio",
            kind: "directory",
            type: "folder",
            sizeBytes: 0,
        },
        {
            name: "theme.ogg",
            relativePath: "theme.ogg",
            kind: "file",
            type: "audio",
            sizeBytes: 10,
        },
    ];
    const root = new FakeElement();
    const panel = new AssetBrowserPanel(root, {
        fetcher: async () => CreateAssetResponse(entries),
    });
    context.after(() => panel.Dispose());
    const { details, entryList, typeSelect } = GetPanelElements(root);
    typeSelect.value = "all";

    await panel.Refresh();

    const directoryButton = entryList.children
        .map((item) => item.children[0])
        .find((button) => button.dataset.assetKind === "directory");
    const directoryIcon = directoryButton.children[0];
    assert.equal(directoryIcon.className, "asset-browser-entry-icon");
    assert.equal(directoryIcon.dataset.icon, "folder");
    assert.equal(directoryIcon.textContent, "");
    assert.equal(directoryIcon.children.length, 0);

    const audioButton = entryList.children
        .map((item) => item.children[0])
        .find((button) => button.dataset.assetType === "audio");
    const audioIcon = audioButton.children[0];
    assert.equal(audioIcon.className, "asset-browser-entry-icon");
    assert.equal(audioIcon.dataset.icon, "audio");
    assert.equal(audioIcon.textContent, "");

    entryList.Dispatch("click", { target: audioButton });
    const previewIcon = FindByClass(details, "asset-browser-preview-icon");
    assert.equal(previewIcon.dataset.icon, "audio");
    assert.equal(previewIcon.textContent, "AUDIO");
});
