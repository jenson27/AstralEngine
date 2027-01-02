import { AstralLogger } from "../../diagnostics/logger.js";
import { ProjectJsonConflictError } from "../documents/project-json-file-store.js";
import { GetErrorMessage } from "../shared/error-message.js";
import { PROJECT_ASSETS_CHANGED_EVENT } from "../shared/project-constants.js";
import { SceneAction } from "../scene/editor-scene-change-policy.js";
import { JsonFormat } from "../../serialization/json-format.js";
import { SanitizeProjectFileName } from "../shared/project-file-name.js";
import { PrefabSaveDialog } from "./prefab-save-dialog.js";

function IsObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function ValidateSceneReferences(sceneManager, selection) {
    if (!IsObject(sceneManager)) {
        throw new TypeError("Editor prefab controller requires a scene manager.");
    }
    if (!IsObject(selection)) {
        throw new TypeError("Editor prefab controller requires a selection.");
    }
}

function ValidatePrefabServices(documentAdapter, fileStore, authoring) {
    if (
        !documentAdapter ||
        typeof documentAdapter.SerializePrefab !== "function"
    ) {
        throw new TypeError("Editor prefab controller requires a prefab document adapter.");
    }
    if (
        !fileStore ||
        typeof fileStore.Create !== "function" ||
        typeof fileStore.Read !== "function"
    ) {
        throw new TypeError("Editor prefab controller requires a project JSON file store.");
    }
    if (!IsObject(authoring) || typeof authoring.PlacePrefab !== "function") {
        throw new TypeError("Editor prefab controller requires prefab authoring.");
    }
}

function ValidateControllerServices(
    sceneChangePolicy,
    showStatus,
    eventTarget,
    logger,
) {
    if (
        !sceneChangePolicy ||
        typeof sceneChangePolicy.GetPlayModeBlockMessage !== "function" ||
        typeof sceneChangePolicy.Subscribe !== "function"
    ) {
        throw new TypeError("Editor prefab controller requires a scene change policy.");
    }
    if (typeof showStatus !== "function") {
        throw new TypeError("Editor prefab controller requires a status callback.");
    }
    if (
        eventTarget !== undefined &&
        (!IsObject(eventTarget) ||
            typeof eventTarget.dispatchEvent !== "function")
    ) {
        throw new TypeError("Editor prefab controller requires an event target.");
    }
    if (!logger || typeof logger.Error !== "function") {
        throw new TypeError("Editor prefab controller requires a logger.");
    }
}

function ValidateOptions(options) {
    if (!IsObject(options)) {
        throw new TypeError("Editor prefab controller requires an options object.");
    }

    const {
        sceneManager,
        selection,
        documentAdapter,
        fileStore,
        authoring,
        sceneChangePolicy,
        showStatus,
        eventTarget,
        logger,
    } = options;

    ValidateSceneReferences(sceneManager, selection);
    ValidatePrefabServices(documentAdapter, fileStore, authoring);
    ValidateControllerServices(
        sceneChangePolicy,
        showStatus,
        eventTarget,
        logger,
    );
}

export class EditorPrefabController {
    constructor(options = {}) {
        if (!IsObject(options)) {
            throw new TypeError("Editor prefab controller requires an options object.");
        }

        const {
            rootElement = null,
            sceneManager,
            selection,
            documentAdapter,
            fileStore,
            authoring,
            sceneChangePolicy,
            showStatus,
            eventTarget = globalThis.window,
            logger = AstralLogger,
        } = options;

        ValidateOptions({
            sceneManager,
            selection,
            documentAdapter,
            fileStore,
            authoring,
            sceneChangePolicy,
            showStatus,
            eventTarget,
            logger,
        });

        this._sceneManager = sceneManager;
        this._selection = selection;
        this._documentAdapter = documentAdapter;
        this._fileStore = fileStore;
        this._authoring = authoring;
        this._sceneChangePolicy = sceneChangePolicy;
        this._showStatus = showStatus;
        this._eventTarget = eventTarget;
        this._logger = logger;
        this._saveButton =
            rootElement?.ownerDocument?.getElementById("editor-save-prefab") ??
            null;
        this._saveButtonRefreshTimer = null;
        this._onSaveButtonClick = () => this.OpenSaveDialog();
        this._saveDialog = rootElement
            ? new PrefabSaveDialog(rootElement, {
                  onSave: (path) => this._SaveFromDialog(path),
              })
            : null;
    }

    Mount() {
        this._saveDialog?.Mount();
        if (!this._saveButton || this._saveButtonRefreshTimer !== null) {
            return;
        }

        this._saveButton.addEventListener("click", this._onSaveButtonClick);
        this._UpdateSaveButton();
        this._saveButtonRefreshTimer = globalThis.setInterval(
            () => this._UpdateSaveButton(),
            500,
        );
    }

    Dispose() {
        this._saveDialog?.Dispose();
        this._saveButton?.removeEventListener(
            "click",
            this._onSaveButtonClick,
        );
        if (this._saveButtonRefreshTimer !== null) {
            globalThis.clearInterval(this._saveButtonRefreshTimer);
            this._saveButtonRefreshTimer = null;
        }
    }

    _UpdateSaveButton() {
        if (!this._saveButton) {
            return;
        }

        const message = this.GetSaveBlockMessage();
        this._saveButton.disabled = message !== null;
        this._saveButton.title =
            message ??
            "Save the selected entity and its children as a prefab.";
    }

    OpenSaveDialog() {
        const message = this.GetSaveBlockMessage();
        if (message !== null) {
            this._showStatus(message);
            return false;
        }
        if (!this._saveDialog?.IsAvailable) {
            return false;
        }

        const { scene, entityId } = this._selection.Current;
        const entityName = scene.EntityManager.GetEntityName(entityId);
        const safeName = SanitizeProjectFileName(entityName, "prefab");
        this._saveDialog.Open(`prefabs/${safeName}.prefab.json`);
        return true;
    }

    async _SaveFromDialog(path) {
        const result = await this.SaveSelection(path);
        if (result.ok) {
            this._saveDialog?.Close();
        } else {
            this._saveDialog?.ShowMessage(result.message);
        }
    }

    GetSaveBlockMessage() {
        const playModeMessage =
            this._sceneChangePolicy.GetPlayModeBlockMessage(
                SceneAction.SavePrefab,
            );
        if (playModeMessage !== null) {
            return playModeMessage;
        }
        if (this._authoring.IsBusy) {
            return "Wait for the current editor action to finish.";
        }

        const activeScene = this._sceneManager.ActiveScene;
        if (
            !activeScene ||
            this._selection.Current?.scene !== activeScene
        ) {
            return "Select an entity to save as a prefab.";
        }

        return null;
    }

    GetPlaceBlockMessage() {
        const playModeMessage =
            this._sceneChangePolicy.GetPlayModeBlockMessage(
                SceneAction.PlacePrefab,
            );
        if (playModeMessage !== null) {
            return playModeMessage;
        }
        if (this._authoring.IsBusy) {
            return "Wait for the current editor action to finish.";
        }
        if (!this._sceneManager.ActiveScene) {
            return "Open a scene to place a prefab.";
        }

        return null;
    }

    async PlacePrefab(relativePath) {
        const blockMessage = this.GetPlaceBlockMessage();
        if (blockMessage !== null) {
            return { ok: false, message: blockMessage };
        }

        const scene = this._sceneManager.ActiveScene;
        try {
            const { content } = await this._fileStore.Read(relativePath);
            const data = JsonFormat.Parse(content);
            const rootEntityId = await this._authoring.PlacePrefab(
                scene,
                data,
            );
            const rootEntityName = scene.EntityManager.GetEntityName(
                rootEntityId,
            );
            return {
                ok: true,
                message:
                    "Placed " + rootEntityName + " in " + scene.Name + ".",
            };
        } catch (error) {
            this._logger.Error("Prefab placement failed.", error);
            return {
                ok: false,
                message:
                    "Could not place prefab: " + GetErrorMessage(error),
            };
        }
    }

    Subscribe(listener) {
        return this._sceneChangePolicy.Subscribe(listener) ?? (() => {});
    }

    async SaveSelection(relativePath) {
        const blockMessage = this.GetSaveBlockMessage();
        if (blockMessage !== null) {
            return { ok: false, message: blockMessage };
        }

        const { scene, entityId } = this._selection.Current;
        const pendingChangeMessage =
            "Wait for the scene update to finish before saving this prefab.";

        try {
            if (scene.HasPendingParentChanges) {
                return { ok: false, message: pendingChangeMessage };
            }

            const data = this._documentAdapter.SerializePrefab(
                scene,
                entityId,
            );
            if (
                data.entities.some(({ id }) =>
                    scene.CommandBuffer.IsEntityPendingDestroy(id),
                )
            ) {
                return { ok: false, message: pendingChangeMessage };
            }

            await this._fileStore.Create(
                relativePath,
                JsonFormat.Stringify(data),
            );

            if (this._eventTarget) {
                this._eventTarget.dispatchEvent(
                    new Event(PROJECT_ASSETS_CHANGED_EVENT),
                );
            }

            const message = "Saved " + relativePath + ".";
            this._showStatus(message);
            return { ok: true, message };
        } catch (error) {
            if (error instanceof ProjectJsonConflictError) {
                return {
                    ok: false,
                    message: "A prefab already exists at this path. Choose another name.",
                };
            }

            this._logger.Error("Prefab save failed.", error);
            return {
                ok: false,
                message: "Prefab save failed: " + GetErrorMessage(error),
            };
        }
    }
}
