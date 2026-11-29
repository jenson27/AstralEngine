const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { SaveProjectJson } = require("../../server/project-json-api.cjs");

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
