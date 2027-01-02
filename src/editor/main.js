// Starts the editor shell and mounts its registered panels.

import { GetErrorMessage } from "./shared/error-message.js";
import { PROJECT_ASSETS_CHANGED_EVENT } from "./shared/project-constants.js";

import { StartBrowserEditor } from "../browser/browser-application.js";
import { AstralLogger } from "../diagnostics/logger.js";
import { MemoryTracker } from "../diagnostics/profiling/memory-tracker.js";
import { Profiler } from "../diagnostics/profiling/profiler.js";
import { CreateSceneComponentRegistry } from "../components/register-scene-components.js";
import { EcsDocumentAdapter } from "../serialization/adapters/ecs-document-adapter.js";
import { EditorSelection } from "./state/editor-selection.js";
import {
    EditorUiStateStore,
    GetBrowserStorage,
} from "./state/editor-ui-state-store.js";
import { EditorCommandHistory } from "./state/editor-command-history.js";
import {
    EditorTransformToolState,
    TransformTool,
} from "./state/editor-transform-tool-state.js";
import { EditorSceneAssetTracker } from "./scene/editor-scene-asset-tracker.js";
import { EditorSceneWorkspace } from "./scene/editor-scene-workspace.js";
import { EditorSceneChangePolicy } from "./scene/editor-scene-change-policy.js";
import {
    EditorPlayModeController,
    IsPlayModeAudioPaused,
    PlayModeState,
} from "./scene/editor-play-mode-controller.js";
import { EditorSceneCameras } from "./viewport/editor-scene-cameras.js";
import { EditorCameraInput } from "./viewport/editor-camera-input.js";
import { EditorGizmoTarget } from "./viewport/editor-gizmo-target.js";
import { EditorViewportPicker } from "./viewport/editor-viewport-picker.js";
import { EditorViewportSelectInput } from "./viewport/editor-viewport-select-input.js";
import { EditorMoveGizmo } from "./viewport/editor-move-gizmo.js";
import { EditorRotateGizmo } from "./viewport/editor-rotate-gizmo.js";
import { EditorScaleGizmo } from "./viewport/editor-scale-gizmo.js";
import { EditorTransformGizmoInput } from "./viewport/editor-transform-gizmo-input.js";
import { EditorSceneGridSettings } from "./state/editor-scene-grid-settings.js";
import { EditorTransformSnapSettings } from "./state/editor-transform-snap-settings.js";
import { EditorSceneGridSync } from "./scene/editor-scene-grid-sync.js";
import { EditorPlayModeToolbar } from "./ui/editor-play-mode-toolbar.js";
import { EditorSceneGridControls } from "./ui/editor-scene-grid-controls.js";
import { EditorSnapControls } from "./ui/editor-snap-controls.js";
import { EditorTransformToolControls } from "./ui/editor-transform-tool-controls.js";
import { EditorEntityNameResolver } from "./scene/editor-entity-name-resolver.js";
import { EditorSceneDocumentController } from "./scene/editor-scene-document-controller.js";
import { EditorPrefabController } from "./prefabs/editor-prefab-controller.js";
import { EditorDocumentWorkspace } from "./documents/editor-document-workspace.js";
import { ProjectJsonFileStore } from "./documents/project-json-file-store.js";
import { PhysicsLayerSettingsController } from "./documents/physics-layer-settings-controller.js";
import { ProjectImagePicker } from "./documents/project-image-picker.js";
import { SpriteAnimationWorkspace } from "./sprite-animation/sprite-animation-workspace.js";
import { SpriteAnimationEditorPanel } from "./sprite-animation/sprite-animation-editor-panel.js";
import { CreateEditorComponentAuthoringCatalog } from "./component-authoring/catalog.js";
import { EditorSceneAuthoringController } from "./scene/scene-authoring-controller.js";
import { EditorShell } from "./ui/editor-shell.js";
import { MountProjectMenuAutoClose } from "./ui/dom-utils.js";
import { RegisterEditorPanels } from "./panels/register-editor-panels.js";
import { NeutrophilGame } from "../games/neutrophil/game.js";

const root = document.getElementById("editor-shell");
const canvas = document.getElementById("game-canvas");
const status = document.getElementById("engine-status");
const profiler = new Profiler();
const memoryTracker = new MemoryTracker();
const uiStateStore = new EditorUiStateStore(GetBrowserStorage());
const editorShell = new EditorShell(root, { uiStateStore });
const editorSelection = new EditorSelection();
const editorSceneGridSettings = new EditorSceneGridSettings();
const editorTransformSnapSettings = new EditorTransformSnapSettings();
const editorTransformToolState = new EditorTransformToolState();
const editorCommandHistory = new EditorCommandHistory();
const editorComponentCatalog = CreateEditorComponentAuthoringCatalog();
NeutrophilGame.RegisterEditorComponents(editorComponentCatalog);
const sceneComponentRegistry = CreateSceneComponentRegistry();
NeutrophilGame.RegisterSceneTypes(sceneComponentRegistry);
const editorDocumentAdapter = new EcsDocumentAdapter(
    sceneComponentRegistry,
);
let application = null;
let editorSceneAuthoringController = null;
let editorSceneAssetTracker = null;
let editorSceneWorkspace = null;
let editorPlayModeController = null;
let editorSceneCameras = null;
let editorMoveGizmo = null;
let editorRotateGizmo = null;
let editorScaleGizmo = null;
let editorTransformGizmoInput = null;
let editorViewportSelectInput = null;
let editorCameraInput = null;
let editorPlayModeToolbar = null;
let editorSceneGridSync = null;
let editorSceneGridControls = null;
let editorSnapControls = null;
let editorTransformToolControls = null;
let editorEntityNameResolver = null;
let editorSceneDocumentController = null;
let editorPrefabController = null;
let disposeProjectMenuAutoClose = null;
let spriteAnimationWorkspace = null;
let spriteAnimationEditorPanel = null;
let editorDocumentWorkspace = null;
let projectImagePicker = null;
let physicsLayerSettingsController = null;
let isDisposed = false;
const startupAbortController = new AbortController();
const editorSceneChangePolicy = new EditorSceneChangePolicy({
    isHistoryBusy: () => editorCommandHistory.IsBusy,
    isAuthoringBusy: () => editorSceneAuthoringController?.IsBusy ?? false,
    isWorkspaceBusy: () => editorSceneWorkspace?.IsBusy ?? false,
    isPlayModeActive: () => editorPlayModeController?.IsActive ?? false,
    subscribeToPlayMode: (listener) =>
        editorPlayModeController?.Subscribe(listener) ?? (() => {}),
});

function DisposeEditor() {
    if (isDisposed) {
        return;
    }
    isDisposed = true;
    editorViewportSelectInput?.Dispose();
    editorViewportSelectInput = null;
    editorTransformGizmoInput?.Dispose();
    editorTransformGizmoInput = null;
    try {
        application?.SetTransformGizmoSource(null);
    } catch (error) {
        AstralLogger.Error(
            "Could not clear the transform gizmo source.",
            error,
        );
    }
    editorMoveGizmo = null;
    editorRotateGizmo = null;
    editorScaleGizmo = null;
    editorTransformToolControls?.Dispose();
    editorTransformToolControls = null;
    editorPlayModeToolbar?.Dispose();
    editorPlayModeToolbar = null;
    editorSceneGridControls?.Dispose();
    editorSceneGridControls = null;
    editorSnapControls?.Dispose();
    editorSnapControls = null;
    editorSceneGridSync?.Dispose();
    editorSceneGridSync = null;
    editorCameraInput?.Dispose();
    editorCameraInput = null;
    startupAbortController.abort();
    editorPlayModeController?.Dispose();
    editorPlayModeController = null;
    editorSceneDocumentController?.Dispose();
    editorSceneDocumentController = null;
    editorPrefabController?.Dispose();
    editorPrefabController = null;
    disposeProjectMenuAutoClose?.();
    disposeProjectMenuAutoClose = null;
    editorEntityNameResolver?.Dispose();
    editorEntityNameResolver = null;
    spriteAnimationEditorPanel?.Dispose();
    spriteAnimationEditorPanel = null;
    editorDocumentWorkspace?.Dispose();
    editorDocumentWorkspace = null;
    projectImagePicker?.Dispose();
    projectImagePicker = null;
    physicsLayerSettingsController = null;
    editorSceneAssetTracker?.Dispose();
    editorSceneAssetTracker = null;

    try {
        editorShell.Dispose();
    } finally {
        spriteAnimationWorkspace?.Dispose();
        spriteAnimationWorkspace = null;
        editorSceneWorkspace?.Dispose();
        editorSceneWorkspace = null;
        void application?.Dispose();
    }
}

async function MountRunningApplication(runningApplication) {
    if (isDisposed) {
        await runningApplication.Dispose();
        return;
    }

    application = runningApplication;
    editorSceneAssetTracker = new EditorSceneAssetTracker({
        sceneManager: runningApplication.SceneManager,
        history: editorCommandHistory,
        componentCatalog: editorComponentCatalog,
    });
    editorSceneAuthoringController = new EditorSceneAuthoringController({
        sceneManager: runningApplication.SceneManager,
        selection: editorSelection,
        history: editorCommandHistory,
        componentCatalog: editorComponentCatalog,
        componentRegistry: sceneComponentRegistry,
        getAssetMetadata: runningApplication.GetAssetMetadata,
        assetTracker: editorSceneAssetTracker,
    });
    const fileStore = new ProjectJsonFileStore();
    physicsLayerSettingsController = new PhysicsLayerSettingsController(
        fileStore,
    );
    await physicsLayerSettingsController.Load();
    if (isDisposed) {
        return;
    }
    projectImagePicker = new ProjectImagePicker();
    editorSceneWorkspace = new EditorSceneWorkspace({
        sceneManager: runningApplication.SceneManager,
        commandHistory: editorCommandHistory,
        selection: editorSelection,
        fileStore,
        canChangeActiveScene: () => editorSceneChangePolicy.CanChangeScene(),
        logger: AstralLogger,
    });
    editorPlayModeController = new EditorPlayModeController({
        sceneWorkspace: editorSceneWorkspace,
        sceneManager: runningApplication.SceneManager,
        documentAdapter: editorDocumentAdapter,
        selection: editorSelection,
        canStart: () => editorSceneChangePolicy.CanStartPlayMode(),
        onExitPlayMode: () =>
            runningApplication.NotifyManifestReloadMayProceed(),
        logger: AstralLogger,
    });
    editorPlayModeController.Subscribe((_playMode, change) => {
        if (change.type === "state") {
            runningApplication.SetAudioPaused(
                IsPlayModeAudioPaused(change.state),
            );
        }
    });
    editorSceneCameras = new EditorSceneCameras({
        playMode: editorPlayModeController,
    });
    const editorGizmoTarget = new EditorGizmoTarget({
        canvas,
        cameras: editorSceneCameras,
        sceneManager: runningApplication.SceneManager,
        playMode: editorPlayModeController,
        selection: editorSelection,
    });
    editorCameraInput = new EditorCameraInput({
        canvas,
        cameras: editorSceneCameras,
        sceneManager: runningApplication.SceneManager,
        playMode: editorPlayModeController,
        selection: editorSelection,
    });
    editorCameraInput.Mount();
    editorMoveGizmo = new EditorMoveGizmo({
        target: editorGizmoTarget,
        getSnapStep: () => editorSceneGridSettings.CellSize,
    });
    editorRotateGizmo = new EditorRotateGizmo({
        target: editorGizmoTarget,
        getSnapStepDegrees: () => editorTransformSnapSettings.RotationStepDegrees,
    });
    editorScaleGizmo = new EditorScaleGizmo({
        target: editorGizmoTarget,
        getSnapStep: () => editorTransformSnapSettings.ScaleStep,
    });
    const gizmos = {
        [TransformTool.Move]: editorMoveGizmo,
        [TransformTool.Rotate]: editorRotateGizmo,
        [TransformTool.Scale]: editorScaleGizmo,
    };
    const editorViewportPicker = new EditorViewportPicker({
        canvas,
        cameras: editorSceneCameras,
        sceneManager: runningApplication.SceneManager,
        playMode: editorPlayModeController,
    });
    runningApplication.SetTransformGizmoSource(
        () => gizmos[editorTransformToolState.ActiveTool].GetDrawState(),
    );
    editorTransformGizmoInput = new EditorTransformGizmoInput({
        canvas,
        gizmos,
        toolState: editorTransformToolState,
        authoring: editorSceneAuthoringController,
        target: editorGizmoTarget,
        selection: editorSelection,
        playMode: editorPlayModeController,
        snapSettings: editorTransformSnapSettings,
    });
    editorTransformGizmoInput.Mount();
    editorViewportSelectInput = new EditorViewportSelectInput({
        canvas,
        picker: editorViewportPicker,
        selection: editorSelection,
        sceneManager: runningApplication.SceneManager,
        playMode: editorPlayModeController,
        hitsGizmo: (x, y) =>
            gizmos[editorTransformToolState.ActiveTool].HitTest(x, y) !== null,
    });
    editorViewportSelectInput.Mount();
    editorEntityNameResolver = new EditorEntityNameResolver(
        editorSceneWorkspace,
    );
    spriteAnimationWorkspace = new SpriteAnimationWorkspace({
        getAssetMetadata: () => runningApplication.GetAssetMetadata(),
        fileStore,
    });
    editorDocumentWorkspace = new EditorDocumentWorkspace({
        rootElement: root,
        sceneWorkspace: editorSceneWorkspace,
        animationWorkspace: spriteAnimationWorkspace,
        onCloseDocument: (document) =>
            document.kind === "scene"
                ? editorSceneDocumentController.CloseDocument(document.id)
                : spriteAnimationEditorPanel.CloseDocument(document.id),
    });
    editorPlayModeToolbar = new EditorPlayModeToolbar({
        rootElement: root,
        playMode: editorPlayModeController,
        sceneWorkspace: editorSceneWorkspace,
        documentWorkspace: editorDocumentWorkspace,
        commandHistory: editorCommandHistory,
        canvas,
    });
    editorPlayModeToolbar.Mount();
    editorSceneGridSync = new EditorSceneGridSync({
        settings: editorSceneGridSettings,
        playMode: editorPlayModeController,
        setGridVisible: (visible) =>
            runningApplication.SetSceneGridVisible(visible),
        setGridCellSize: (cellSize) =>
            runningApplication.SetSceneGridCellSize(cellSize),
        logger: AstralLogger,
    });
    editorSceneGridSync.Mount();
    editorSceneGridControls = new EditorSceneGridControls({
        rootElement: root,
        settings: editorSceneGridSettings,
        playMode: editorPlayModeController,
    });
    editorSceneGridControls.Mount();
    editorTransformToolControls = new EditorTransformToolControls({
        rootElement: root,
        toolState: editorTransformToolState,
        playMode: editorPlayModeController,
        canvas,
        isInputBusy: () =>
            Boolean(
                editorCameraInput?.IsDragActive ||
                    editorTransformGizmoInput?.IsDragActive,
            ),
    });
    editorTransformToolControls.Mount();
    editorSnapControls = new EditorSnapControls({
        rootElement: root,
        snapSettings: editorTransformSnapSettings,
        playMode: editorPlayModeController,
    });
    editorSnapControls.Mount();
    editorSceneDocumentController = new EditorSceneDocumentController({
        rootElement: root,
        workspace: editorSceneWorkspace,
        documentWorkspace: editorDocumentWorkspace,
        documentAdapter: editorDocumentAdapter,
        fileStore,
        onSceneSaved: () => runningApplication.NotifyManifestReloadMayProceed(),
        sceneChangePolicy: editorSceneChangePolicy,
        logger: AstralLogger,
    });
    disposeProjectMenuAutoClose = MountProjectMenuAutoClose(root);
    editorSceneDocumentController.Mount();
    editorPrefabController = new EditorPrefabController({
        rootElement: root,
        sceneManager: runningApplication.SceneManager,
        selection: editorSelection,
        documentAdapter: editorDocumentAdapter,
        fileStore,
        authoring: editorSceneAuthoringController,
        sceneChangePolicy: editorSceneChangePolicy,
        showStatus: (message) =>
            editorDocumentWorkspace?.ShowStatusMessage(message),
        logger: AstralLogger,
    });
    editorPrefabController.Mount();
    spriteAnimationEditorPanel = new SpriteAnimationEditorPanel({
        rootElement: root.querySelector("#editor-sprite-animation-workspace"),
        workspace: spriteAnimationWorkspace,
        documentWorkspace: editorDocumentWorkspace,
        fileStore,
        imagePicker: projectImagePicker,
        resolveEntityName: (entityId) =>
            editorEntityNameResolver.Resolve(entityId),
        logger: AstralLogger,
    });

    editorShell.Mount({
        profiler,
        memoryTracker,
        uiStateStore,
        selection: editorSelection,
        commandHistory: editorCommandHistory,
        componentCatalog: editorComponentCatalog,
        assetTracker: editorSceneAssetTracker,
        physicsLayerSettings: physicsLayerSettingsController,
        projectFileStore: fileStore,
        onPhysicsColliderSaved: () =>
            runningApplication.NotifyManifestReloadMayProceed(),
        sceneAuthoringController: editorSceneAuthoringController,
        prefabController: editorPrefabController,
        logger: AstralLogger,
        sceneManager: runningApplication.SceneManager,
        gpuTiming: runningApplication.GpuTiming,
        getAssetMetadata: runningApplication.GetAssetMetadata,
        getInputActionNames: runningApplication.GetInputActionNames,
        openScene: (url, relativePath) =>
            void editorSceneDocumentController?.OpenAssetScene(
                url,
                relativePath,
            ),
        openSpriteAnimation: (relativePath, assetId) => {
            const activationIntent =
                editorDocumentWorkspace?.BeginActivationIntent();
            void spriteAnimationEditorPanel
                ?.OpenAsset(relativePath, assetId)
                .then((document) =>
                    editorDocumentWorkspace?.ActivateDocument(
                        document.Id,
                        activationIntent,
                    ),
                )
                .catch((error) => {
                    AstralLogger.Error(
                        "Sprite animation asset failed to open.",
                        error,
                    );
                    editorDocumentWorkspace?.ShowStatusMessage(
                        `Could not open sprite animation: ${error.message}`,
                    );
                });
        },
    });
}

function HandleEditorStartupFailure(error) {
    if (startupAbortController.signal.aborted) {
        return;
    }

    const message =
        GetErrorMessage(error);

    DisposeEditor();
    AstralLogger.Error("Editor startup failed.", error);

    if (status) {
        status.textContent = `Editor startup failed: ${message}`;
    }
}

RegisterEditorPanels(editorShell);

window.addEventListener(
    "pagehide",
    () => {
        DisposeEditor();
    },
    { once: true },
);

StartBrowserEditor({
    canvas,
    status,
    profiler,
    memoryTracker,
    game: NeutrophilGame,
    signal: startupAbortController.signal,
    getViewCamera: (scene) => editorSceneCameras?.GetView(scene) ?? null,
    shouldLockPointer: () =>
        editorPlayModeController?.State === PlayModeState.Playing,
    isSimulationEnabled: (scene) =>
        editorPlayModeController?.IsSimulationEnabled(scene) ?? false,
    shouldDeferManifestReload: () =>
        Boolean(
            editorSceneWorkspace?.ActiveDocument?.documentSession.IsDirty ||
                editorSceneChangePolicy.IsPlayModeActive,
        ),
    onManifestReloadDeferred: (isDeferred) => {
        const reloadStatus = root?.querySelector('[data-role="manifest-reload-status"]');
        if (reloadStatus) {
            const deferredMessage = editorSceneChangePolicy.IsPlayModeActive
                ? "Asset refresh pending · stop play mode"
                : "Asset refresh pending · save or discard the active scene";
            reloadStatus.textContent = isDeferred ? deferredMessage : "";
        }
    },
    onManifestReloaded: () =>
        window.dispatchEvent(new Event(PROJECT_ASSETS_CHANGED_EVENT)),
})
    .then(MountRunningApplication)
    .catch(HandleEditorStartupFailure);
