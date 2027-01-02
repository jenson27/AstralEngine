import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const EDITOR_ROOT = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../src/editor",
);
const EDITOR_PACKAGES = new Set(["documents", "scene", "ui", "viewport"]);

function ListJavaScriptFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const entryPath = path.join(directory, entry.name);
        return entry.isDirectory()
            ? ListJavaScriptFiles(entryPath)
            : entry.isFile() && entry.name.endsWith(".js")
              ? [entryPath]
              : [];
    });
}

function GetPackageName(filePath) {
    const relativePath = path.relative(EDITOR_ROOT, filePath);
    const [packageName, ...fileParts] = relativePath.split(path.sep);
    return fileParts.length > 0 ? packageName : null;
}

function FindPackageCycle(dependencies) {
    const activePackages = [];
    const completePackages = new Set();

    function Visit(packageName) {
        const activeIndex = activePackages.indexOf(packageName);
        if (activeIndex >= 0) {
            return [...activePackages.slice(activeIndex), packageName];
        }
        if (completePackages.has(packageName)) {
            return null;
        }

        activePackages.push(packageName);
        for (const dependency of dependencies.get(packageName) ?? []) {
            const cycle = Visit(dependency);
            if (cycle) {
                return cycle;
            }
        }
        activePackages.pop();
        completePackages.add(packageName);
        return null;
    }

    for (const packageName of dependencies.keys()) {
        const cycle = Visit(packageName);
        if (cycle) {
            return cycle;
        }
    }
    return null;
}

test("editor packages do not have a relative import cycle", () => {
    const dependencies = new Map(
        [...EDITOR_PACKAGES].map((packageName) => [
            packageName,
            new Set(),
        ]),
    );

    for (const filePath of ListJavaScriptFiles(EDITOR_ROOT)) {
        const sourcePackage = GetPackageName(filePath);
        if (!dependencies.has(sourcePackage)) {
            continue;
        }

        const source = fs.readFileSync(filePath, "utf8");
        const importPattern =
            /(?:import|export)\s+(?:[\s\S]*?\s+from\s*)?["'](\.{1,2}\/[^"']+)["']/g;

        for (const match of source.matchAll(importPattern)) {
            const targetPath = path.resolve(path.dirname(filePath), match[1]);
            const targetPackage = GetPackageName(targetPath);
            if (
                dependencies.has(targetPackage) &&
                targetPackage !== sourcePackage
            ) {
                dependencies.get(sourcePackage).add(targetPackage);
            }
        }
    }

    const cycle = FindPackageCycle(dependencies);
    assert.equal(
        cycle,
        null,
        cycle
            ? `Editor package cycle: ${cycle.join(" -> ")}`
            : "Editor packages must not have a dependency cycle.",
    );
});
