import assert from "node:assert/strict";
import test from "node:test";
import {
    ASSET_FILE_TYPE_OPTIONS,
    FilterAssetEntries,
    FormatAssetFileSize,
    GetAssetFileTypeLabel,
    GetAssetIconName,
    GetAssetFileUrl,
} from "../../src/editor/panels/asset-browser/asset-browser-model.js";

test("filters by case-insensitive name and type while keeping folders visible", () => {
    const entries = [
        { name: "textures", kind: "directory", type: "folder" },
        { name: "Grass.PNG", kind: "file", type: "image" },
        { name: "Enemy.glb", kind: "file", type: "glb" },
        { name: "Character.prefab.json", kind: "file", type: "prefab" },
    ];

    assert.deepEqual(
        FilterAssetEntries(entries, {
            searchText: "  grass ",
            typeFilter: "image",
        }),
        [entries[1]],
    );
    assert.deepEqual(
        FilterAssetEntries(entries, { typeFilter: "glb" }),
        [entries[0], entries[2]],
    );
    assert.deepEqual(
        FilterAssetEntries(entries, { typeFilter: "prefab" }),
        [entries[0], entries[3]],
    );
});

test("formats supported and unknown file types", () => {
    assert.equal(GetAssetFileTypeLabel("model"), "3D model");
    assert.equal(GetAssetFileTypeLabel("glb"), "GLB model");
    assert.equal(GetAssetFileTypeLabel("prefab"), "Prefab");
    assert.equal(GetAssetFileTypeLabel("unknown"), "Other");
});

test("offers prefabs after scenes in the type filter", () => {
    const sceneIndex = ASSET_FILE_TYPE_OPTIONS.findIndex(
        (option) => option.value === "scene",
    );

    assert.deepEqual(ASSET_FILE_TYPE_OPTIONS[sceneIndex + 1], {
        value: "prefab",
        label: "Prefabs",
    });
});

test("formats file sizes", () => {
    assert.equal(FormatAssetFileSize(0), "0 bytes");
    assert.equal(FormatAssetFileSize(1023), "1023 bytes");
    assert.match(
        FormatAssetFileSize(1024),
        /^1\.0 KiB \(.+ bytes\)$/,
    );
    assert.equal(FormatAssetFileSize(-1), "Unknown size");
});

test("encodes each asset URL path segment", () => {
    assert.equal(
        GetAssetFileUrl("textures/my folder/a#b.png"),
        "/assets/textures/my%20folder/a%23b.png",
    );
});


test("maps directory and every asset type to an icon", () => {
    assert.equal(
        GetAssetIconName({ kind: "directory", type: "unknown" }),
        "folder",
    );

    const expectedIcons = {
        folder: "folder",
        image: "image",
        audio: "audio",
        glb: "model",
        model: "model",
        scene: "scene",
        prefab: "prefab",
        "sprite-animation": "animation",
        "physics-collider": "file",
        data: "json",
        shader: "file",
        other: "file",
    };
    for (const [type, iconName] of Object.entries(expectedIcons)) {
        assert.equal(GetAssetIconName({ kind: "file", type }), iconName, type);
    }
    assert.equal(GetAssetIconName({ kind: "file", type: "unknown" }), "file");
});
