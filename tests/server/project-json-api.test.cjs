const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
    CreateProjectJson,
    NormalizeProjectJsonPath,
    ReadProjectJson,
    SaveProjectJson,
    SaveProjectAssetTransaction,
} = require("../../server/project-json-api.cjs");

test("creates, reads, and does not overwrite prefab JSON files", async (context) => {
    const assetRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-project-prefab-"),
    );
    context.after(() => fs.rm(assetRoot, { recursive: true, force: true }));

    const prefabPath = "prefabs/crate.prefab.json";
    const content = JSON.stringify({ name: "crate" });
    const created = await CreateProjectJson(assetRoot, {
        path: prefabPath,
        content,
    });

    assert.equal(created.path, prefabPath);
    assert.equal(
        created.hash,
        crypto.createHash("sha256").update(content).digest("hex"),
    );
    assert.deepEqual(await ReadProjectJson(assetRoot, prefabPath), {
        path: prefabPath,
        content,
        hash: created.hash,
    });
    await assert.rejects(
        CreateProjectJson(assetRoot, { path: prefabPath, content }),
        (error) => error.statusCode === 409,
    );
});

test("creates nested prefab folders", async (context) => {
    const assetRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-project-prefab-"),
    );
    context.after(() => fs.rm(assetRoot, { recursive: true, force: true }));

    const prefabPath = "prefabs/props/crate.prefab.json";
    const content = JSON.stringify({ name: "crate" });
    const created = await CreateProjectJson(assetRoot, {
        path: prefabPath,
        content,
    });

    assert.equal(created.path, prefabPath);
    assert.equal(
        await fs.readFile(
            path.join(assetRoot, "prefabs", "props", "crate.prefab.json"),
            "utf8",
        ),
        content,
    );
});

test("rejects unsupported prefab paths and traversal", async (context) => {
    const assetRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-project-prefab-"),
    );
    context.after(() => fs.rm(assetRoot, { recursive: true, force: true }));

    for (const prefabPath of [
        "prefabs/crate.json",
        "models/crate.prefab.json",
        "crate.prefab.json",
        "prefabs/../scenes/x.prefab.json",
    ]) {
        await assert.rejects(
            CreateProjectJson(assetRoot, {
                path: prefabPath,
                content: "{}",
            }),
            (error) =>
                error.statusCode === 403 &&
                error.message ===
                    "Only scene, animation, prefab, physics collider, and physics layer settings JSON can be saved.",
        );
    }
});

test("keeps scene and animation JSON paths allowed", () => {
    assert.equal(
        NormalizeProjectJsonPath("scenes/main.scene.json"),
        "scenes/main.scene.json",
    );
    assert.equal(
        NormalizeProjectJsonPath("animations/walk.json"),
        "animations/walk.json",
    );
});

test("concurrent saves with one expected hash allow one writer", async (context) => {
    const assetRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-project-json-"),
    );
    context.after(() => fs.rm(assetRoot, { recursive: true, force: true }));

    const animationDirectory = path.join(assetRoot, "animations");
    await fs.mkdir(animationDirectory);
    const originalContent = JSON.stringify({ version: 0 });
    const filePath = path.join(animationDirectory, "test.json");
    await fs.writeFile(filePath, originalContent, "utf8");
    const expectedHash = crypto
        .createHash("sha256")
        .update(originalContent)
        .digest("hex");

    const saves = await Promise.allSettled(
        Array.from({ length: 8 }, (_, version) =>
            SaveProjectJson(assetRoot, {
                path: "animations/test.json",
                content: JSON.stringify({ version: version + 1 }),
                expectedHash,
            }),
        ),
    );

    const successfulSaves = saves.filter((save) => save.status === "fulfilled");
    const conflicts = saves.filter((save) => save.status === "rejected");
    assert.equal(successfulSaves.length, 1);
    assert.equal(conflicts.length, saves.length - 1);
    assert.ok(conflicts.every((save) => save.reason.statusCode === 409));

    const savedContent = JSON.parse(await fs.readFile(filePath, "utf8"));
    assert.ok(savedContent.version >= 1 && savedContent.version <= saves.length);
});

test("asset transaction writes files and registers their manifest entries", async (context) => {
    const assetRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-asset-transaction-"),
    );
    context.after(() => fs.rm(assetRoot, { recursive: true, force: true }));
    await fs.mkdir(path.join(assetRoot, "animations"));
    await fs.writeFile(
        path.join(assetRoot, "asset-manifest.json"),
        JSON.stringify({ format: "astral-assets", version: 1, assets: [] }),
    );

    const texture = {
        id: "texture:sheet",
        typeId: "texture",
        loaderId: "image:texture",
        source: { kind: "image", url: "/assets/textures/sheet.png" },
        version: 1,
        dependencies: [],
    };
    const animation = {
        id: "sprite-animation:walk",
        typeId: "sprite-animation",
        loaderId: "sprite:animation",
        source: {
            kind: "sprite-animation",
            url: "/assets/animations/walk.sprite-animation.json",
            textureAssetId: texture.id,
        },
        version: 1,
        dependencies: [texture.id],
    };
    const content = JSON.stringify({ version: 1 });
    const result = await SaveProjectAssetTransaction(assetRoot, {
        files: [{
            path: "animations/walk.sprite-animation.json",
            content,
            expectedHash: null,
        }],
        manifestUpserts: [
            { id: texture.id, expectedDescriptor: null, descriptor: texture },
            { id: animation.id, expectedDescriptor: null, descriptor: animation },
        ],
    });

    assert.deepEqual(result.manifestUpserts, [texture, animation]);
    assert.equal(result.files[0].hash, crypto.createHash("sha256").update(content).digest("hex"));
    assert.equal(
        await fs.readFile(
            path.join(assetRoot, "animations", "walk.sprite-animation.json"),
            "utf8",
        ),
        content,
    );
    const manifest = JSON.parse(
        await fs.readFile(path.join(assetRoot, "asset-manifest.json"), "utf8"),
    );
    assert.deepEqual(manifest.assets.map((asset) => asset.id), [texture.id, animation.id]);
});

test("asset transaction conflicts leave the project file and manifest unchanged", async (context) => {
    const assetRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-asset-conflict-"),
    );
    context.after(() => fs.rm(assetRoot, { recursive: true, force: true }));
    await fs.mkdir(path.join(assetRoot, "animations"));
    await fs.writeFile(
        path.join(assetRoot, "asset-manifest.json"),
        JSON.stringify({ format: "astral-assets", version: 1, assets: [] }),
    );
    const filePath = path.join(assetRoot, "animations", "walk.sprite-animation.json");
    const originalContent = JSON.stringify({ version: 1 });
    const originalManifest = await fs.readFile(
        path.join(assetRoot, "asset-manifest.json"),
        "utf8",
    );
    await fs.writeFile(filePath, originalContent, "utf8");

    await assert.rejects(
        SaveProjectAssetTransaction(assetRoot, {
            files: [{
                path: "animations/walk.sprite-animation.json",
                content: JSON.stringify({ version: 2 }),
                expectedHash: "0".repeat(64),
            }],
            manifestUpserts: [],
        }),
        (error) => error.statusCode === 409,
    );

    assert.equal(await fs.readFile(filePath, "utf8"), originalContent);
    assert.equal(
        await fs.readFile(path.join(assetRoot, "asset-manifest.json"), "utf8"),
        originalManifest,
    );
});

test("asset transaction rolls back created and replaced files when manifest validation fails", async (context) => {
    const assetRoot = await fs.mkdtemp(
        path.join(os.tmpdir(), "astral-asset-rollback-"),
    );
    context.after(() => fs.rm(assetRoot, { recursive: true, force: true }));
    await fs.mkdir(path.join(assetRoot, "animations"));
    await fs.writeFile(
        path.join(assetRoot, "asset-manifest.json"),
        JSON.stringify({ format: "astral-assets", version: 1, assets: [] }),
    );
    const existingContent = JSON.stringify({ version: 1 });
    const updatedContent = JSON.stringify({ version: 2 });
    const existingPath = path.join(assetRoot, "animations", "existing.sprite-animation.json");
    const createdPath = path.join(assetRoot, "animations", "new.sprite-animation.json");
    await fs.writeFile(existingPath, existingContent, "utf8");

    await assert.rejects(
        SaveProjectAssetTransaction(assetRoot, {
            files: [
                {
                    path: "animations/existing.sprite-animation.json",
                    content: updatedContent,
                    expectedHash: crypto.createHash("sha256").update(existingContent).digest("hex"),
                },
                { path: "animations/new.sprite-animation.json", content: updatedContent, expectedHash: null },
            ],
            manifestUpserts: [{
                id: "sprite-animation:broken",
                expectedDescriptor: null,
                descriptor: {
                    id: "sprite-animation:broken",
                    typeId: "sprite-animation",
                    loaderId: "sprite:animation",
                    source: {
                        kind: "sprite-animation",
                        url: "/assets/animations/broken.sprite-animation.json",
                        textureAssetId: "texture:missing",
                    },
                    version: 1,
                    dependencies: ["texture:missing"],
                },
            }],
        }),
        (error) => error.statusCode === 400,
    );

    assert.equal(await fs.readFile(existingPath, "utf8"), existingContent);
    await assert.rejects(fs.access(createdPath), { code: "ENOENT" });
});
