import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const editorHtmlUrl = new URL("../../editor.html", import.meta.url);
const editorTokensUrl = new URL(
    "../../src/editor/ui/editor-tokens.css",
    import.meta.url,
);
const inspectorCssUrl = new URL(
    "../../src/editor/panels/inspector/inspector-panel.css",
    import.meta.url,
);
const diagnosticsCssUrl = new URL(
    "../../src/editor/panels/diagnostics/diagnostics-panel.css",
    import.meta.url,
);
const spriteAnimationCssUrl = new URL(
    "../../src/editor/sprite-animation/sprite-animation-editor.css",
    import.meta.url,
);
const spriteFrameRendererUrl = new URL(
    "../../src/editor/sprite-animation/sprite-animation-frame-renderer.js",
    import.meta.url,
);
const editorHtml = readFileSync(editorHtmlUrl, "utf8");
const editorTokensCss = existsSync(editorTokensUrl)
    ? readFileSync(editorTokensUrl, "utf8")
    : "";

const DESIGN_TOKEN_NAMES = [
    "--editor-surface-0",
    "--editor-surface-1",
    "--editor-surface-2",
    "--editor-surface-3",
    "--editor-surface-input",
    "--editor-surface-hover",
    "--editor-surface-pressed",
    "--editor-backdrop",
    "--editor-line-1",
    "--editor-line-2",
    "--editor-line-3",
    "--editor-text-1",
    "--editor-text-2",
    "--editor-text-3",
    "--editor-text-selection",
    "--editor-accent",
    "--editor-accent-hover",
    "--editor-accent-ink",
    "--editor-accent-wash",
    "--editor-cue-go",
    "--editor-cue-go-dim",
    "--editor-cue-hold",
    "--editor-warning",
    "--editor-error",
    "--editor-error-wash",
    "--editor-success",
    "--editor-checker-a",
    "--editor-checker-b",
    "--editor-axis-x",
    "--editor-axis-y",
    "--editor-axis-z",
    "--editor-font-ui",
    "--editor-font-mono",
    "--font-mono",
    "--editor-type-xs",
    "--editor-type-sm",
    "--editor-type-md",
    "--editor-type-lg",
    "--editor-space-half",
    "--editor-space-1",
    "--editor-space-2",
    "--editor-space-3",
    "--editor-space-4",
    "--editor-toolbar-height",
    "--editor-tabstrip-height",
    "--editor-row-height",
    "--editor-control-height",
    "--editor-icon-size",
    "--editor-radius-1",
    "--editor-radius-2",
    "--editor-radius-3",
    "--editor-shadow-pop",
    "--editor-duration",
    "--editor-ease",
];

const MIGRATED_CSS_FILES = [
    "src/editor/ui/editor.css",
    "src/editor/ui/editor-icons.css",
    "src/editor/panels/diagnostics/diagnostics-panel.css",
    "src/editor/panels/scene-hierarchy-panel.css",
    "src/editor/panels/inspector/inspector-panel.css",
    "src/editor/panels/asset-browser/asset-browser-panel.css",
    "src/editor/sprite-animation/sprite-animation-editor.css",
    "src/editor/documents/project-image-picker.css",
    "src/editor/panels/physics-layer-settings-panel.css",
    "src/editor/panels/physics-collider-cooker-panel.css",
];

test("editor loads tokens after style.css and before editor.css", () => {
    const stylesheets = [
        ...editorHtml.matchAll(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/g),
    ].map((match) => match[1]);

    assert.deepEqual(stylesheets.slice(0, 3), [
        "/style.css",
        "/src/editor/ui/editor-tokens.css",
        "/src/editor/ui/editor.css",
    ]);
});

test("editor token CSS defines every design token", () => {
    const rootBlock = editorTokensCss.match(/:root\s*\{([^}]*)\}/s)?.[1] ?? "";

    for (const tokenName of DESIGN_TOKEN_NAMES) {
        assert.match(
            rootBlock,
            new RegExp(`(?:^|\\s)${tokenName}\\s*:`),
            `Missing ${tokenName} from the editor token block`,
        );
    }
});

test("every editor stylesheet linked in editor.html is migrated", () => {
    const linkedEditorStylesheets = [
        ...editorHtml.matchAll(/<link\b[^>]*href=["'']([^"'']+)["''][^>]*>/g),
    ]
        .map((match) => match[1])
        .filter(
            (href) =>
                href !== "/style.css" &&
                href !== "/src/editor/ui/editor-tokens.css",
        )
        .map((href) => href.slice(1))
        .sort();

    assert.deepEqual(
        [...MIGRATED_CSS_FILES].sort(),
        linkedEditorStylesheets,
    );
});

test("collapsed inspector component bodies are hidden", () => {
    const inspectorCss = readFileSync(inspectorCssUrl, "utf8");

    assert.match(
        inspectorCss,
        /\.inspector-component-body\[hidden\]\s*\{\s*display:\s*none;\s*\}/,
    );
});

test("selected sprite frames keep their focus-visible outline", () => {
    const spriteCss = readFileSync(spriteAnimationCssUrl, "utf8");
    const suppressingRules = [
        ...spriteCss.matchAll(
            /([^{}]*\[aria-pressed="true"\][^{}]*)\{([^{}]*)\}/g,
        ),
    ].filter(
        ([, selector, declarations]) =>
            !selector.includes(":not(:focus-visible)") &&
            /\boutline\s*:\s*(?:0|none)\s*;/i.test(declarations),
    );

    assert.equal(suppressingRules.length, 0);
});

test("sprite checkerboard colors match editor tokens", () => {
    const rendererCss = readFileSync(spriteFrameRendererUrl, "utf8");
    const drawCheckerboard = rendererCss.match(
        /function DrawCheckerboard\([^)]*\)\s*\{([\s\S]*?)\n\}/,
    )?.[1] ?? "";
    const rendererColors = [
        ...drawCheckerboard.matchAll(/"#[0-9a-fA-F]{6}"/g),
    ].map(([color]) => color.slice(1, -1));
    const tokenValues = ["--editor-checker-a", "--editor-checker-b"].map(
        (tokenName) =>
            editorTokensCss.match(
                new RegExp(`${tokenName}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`),
            )?.[1] ?? null,
    );

    assert.deepEqual(tokenValues, ["#262628", "#1b1b1d"]);
    assert.deepEqual(rendererColors, tokenValues);
});

test("console timestamps use the text-3 token", () => {
    const diagnosticsCss = readFileSync(diagnosticsCssUrl, "utf8");
    const timestampRule = diagnosticsCss.match(
        /\.console-log-timestamp\s*\{([^}]*)\}/,
    )?.[1] ?? "";

    assert.match(timestampRule, /color:\s*var\(--editor-text-3\)\s*;/);
});

test("editor stylesheets omit retired profiler and unused spacing rules", () => {
    const diagnosticsCss = readFileSync(diagnosticsCssUrl, "utf8");
    const editorCss = readFileSync(
        new URL("../../src/editor/ui/editor.css", import.meta.url),
        "utf8",
    );
    const narrowLayout = editorCss.match(
        /@media \(max-width:\s*760px\)\s*\{([\s\S]*?)\n\}/,
    )?.[1] ?? "";
    const mobileWorkspace = narrowLayout.match(
        /\.editor-workspace\s*\{([^}]*)\}/,
    )?.[1] ?? "";

    assert.doesNotMatch(
        diagnosticsCss,
        /\.profiler-(?:header|title|tabs)\b|\.profiler-chart-memory-(?:allocated|released)-point\b/,
    );
    assert.doesNotMatch(editorTokensCss, /--editor-space-6\s*:/);
    assert.doesNotMatch(mobileWorkspace, /\bgrid-(?:column|row)\s*:/);
});

test("migrated editor CSS files use tokens for color values", () => {
    const forbiddenColor = /#[0-9a-fA-F]{3,8}|\b(?:rgba?|hsla?)\s*\(|\b(?:white|black)\b/i;

    for (const relativePath of MIGRATED_CSS_FILES) {
        const cssUrl = new URL(`../../${relativePath}`, import.meta.url);
        const css = readFileSync(cssUrl, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

        for (const [, block] of css.matchAll(/\{([^{}]*)\}/g)) {
            for (const declaration of block.split(";")) {
                const colonIndex = declaration.indexOf(":");
                if (colonIndex < 0) {
                    continue;
                }

                const value = declaration.slice(colonIndex + 1).trim();
                assert.doesNotMatch(
                    value,
                    forbiddenColor,
                    `${relativePath} has a hard-coded color value: ${value}`,
                );
            }
        }
    }
});
