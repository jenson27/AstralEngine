import { AssetBrowserPanel } from "./asset-browser/asset-browser-panel.js";
import { ConsolePanel } from "./diagnostics/console-panel.js";
import { MemoryTrackerPanel } from "./diagnostics/memory-tracker/panel.js";
import { ProfilerPanel } from "./diagnostics/profiler/panel.js";
import { InspectorPanel } from "./inspector/panel.js";
import { PhysicsLayerSettingsPanel } from "./physics-layer-settings-panel.js";
import { PhysicsColliderCookerPanel } from "./physics-collider-cooker-panel.js";
import { SceneHierarchyPanel } from "./scene-hierarchy-panel.js";

export function RegisterEditorPanels(editorShell) {
    if (!editorShell || typeof editorShell.RegisterPanel !== "function") {
        throw new TypeError(
            "Editor panel registration requires an editor shell.",
        );
    }

    editorShell.RegisterPanel("asset-browser", {
        title: "Asset Browser",
        dock: "bottom",
        create: (contentElement, context) =>
            new AssetBrowserPanel(contentElement, {
                logger: context.logger,
                getAssetMetadata: context.getAssetMetadata,
                onOpenScene: context.openScene,
                onOpenSpriteAnimation: context.openSpriteAnimation,
                prefabPlacement: context.prefabController ?? null,
            }),
    });
    editorShell.RegisterPanel("console", {
        title: "Console",
        dock: "bottom",
        create: (contentElement, context) =>
            new ConsolePanel(context.logger, contentElement),
    });
    editorShell.RegisterPanel("profiler", {
        title: "Profiler",
        dock: "bottom",
        create: (contentElement, context) =>
            new ProfilerPanel(
                context.profiler,
                contentElement,
                context.gpuTiming,
            ),
    });
    editorShell.RegisterPanel("memory-tracker", {
        title: "Memory Tracker",
        dock: "bottom",
        create: (contentElement, context) =>
            new MemoryTrackerPanel(context.memoryTracker, contentElement),
    });
    editorShell.RegisterPanel("physics-layers", {
        title: "Physics Layers",
        dock: "bottom",
        create: (contentElement, context) =>
            new PhysicsLayerSettingsPanel(
                contentElement,
                context.physicsLayerSettings,
            ),
    });
    editorShell.RegisterPanel("physics-collider-cooker", {
        title: "Physics Colliders",
        dock: "bottom",
        create: (contentElement, context) =>
            new PhysicsColliderCookerPanel(contentElement, {
                getAssetMetadata: context.getAssetMetadata,
                fileStore: context.projectFileStore,
                onSaved: context.onPhysicsColliderSaved,
                logger: context.logger,
            }),
    });
    editorShell.RegisterPanel("hierarchy", {
        title: "Hierarchy",
        dock: "left",
        create: (contentElement, context) =>
            new SceneHierarchyPanel(
                context.sceneManager,
                context.selection,
                contentElement,
                context.sceneAuthoringController,
            ),
    });
    editorShell.RegisterPanel("inspector", {
        title: "Inspector",
        dock: "right",
        create: (contentElement, context) =>
            new InspectorPanel(
                context.sceneManager,
                context.selection,
                contentElement,
                context.getAssetMetadata,
                context.commandHistory,
                context.componentCatalog,
                context.sceneAuthoringController,
                context.assetTracker,
                context.physicsLayerSettings,
                context.getInputActionNames ?? null,
                context.uiStateStore,
            ),
    });
}
