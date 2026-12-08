import assert from "node:assert/strict";
import test from "node:test";
import {
    GetAssetRelativePath,
    GetFileName,
} from "../../src/editor/shared/asset-file-url.js";

test("GetAssetRelativePath decodes asset URLs and preserves malformed escapes", () => {
    assert.equal(
        GetAssetRelativePath("/assets/folder%20name/scene.scene.json"),
        "folder name/scene.scene.json",
    );
    assert.equal(GetAssetRelativePath("/other/scene.scene.json"), null);
    assert.equal(GetAssetRelativePath(null), null);
    assert.equal(GetAssetRelativePath("/assets/folder/%zz"), "folder/%zz");
});

test("scene path helpers preserve title and asset URL parsing", () => {
    assert.equal(
        GetFileName("scenes/level.scene.json"),
        "level.scene.json",
    );
    assert.equal(GetFileName("scenes/"), "scenes");
    assert.equal(GetFileName(""), "Scene");
    assert.equal(
        GetAssetRelativePath(
            "/assets/folder%20name/level.scene.json",
        ),
        "folder name/level.scene.json",
    );
    assert.equal(GetAssetRelativePath("/other/level.scene.json"), null);
    assert.equal(GetAssetRelativePath(null), null);
    assert.equal(GetAssetRelativePath("/assets/folder/%zz"), "folder/%zz");
});

test("GetFileName uses the supplied fallback for paths without a file name", () => {
    assert.equal(GetFileName("scenes/level.scene.json", "Scene"), "level.scene.json");
    assert.equal(GetFileName("scenes/", "Scene"), "scenes");
    assert.equal(GetFileName("", "Sprite Animation"), "Sprite Animation");
});
