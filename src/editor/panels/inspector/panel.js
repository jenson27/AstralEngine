import { GetErrorMessage } from "../../shared/error-message.js";
import { EditorCommandHistory } from "../../state/editor-command-history.js";
import { InspectorEditController } from "./edit-controller.js";
import { InspectorComponentView } from "./component-view.js";
import { InspectorNumberScrub } from "./number-field-scrub.js";
import { CreateDefaultPhysicsLayerRegistry3D } from "../../../physics/3d/physics-layer-registry-3d.js";

const REFRESH_INTERVAL_MS = 250;

function HasMethods(value, methods) {
    return methods.every(
        (methodName) => typeof value[methodName] === "function",
    );
}

function HasRequiredMethods(value, methods) {
    return Boolean(value) && HasMethods(value, methods);
}

function HasOptionalMethods(value, methods) {
    return value === null || HasMethods(value, methods);
}

function IsOptionalFunction(value) {
    return value === null || typeof value === "function";
}

function ValidateDependencies(
    sceneManager,
    selection,
    rootElement,
    getAssetMetadata,
    commandHistory,
    componentCatalog,
    authoringController,
    assetTracker,
    physicsLayerSettings,
    getInputActionNames,
) {
    if (!HasRequiredMethods(sceneManager, ["LoadScene", "FixedUpdate"])) {
        throw new TypeError("InspectorPanel requires a scene manager.");
    }
    if (!HasRequiredMethods(selection, ["Subscribe", "Clear"])) {
        throw new TypeError("InspectorPanel requires editor selection.");
    }
    if (!(rootElement instanceof HTMLElement)) {
        throw new TypeError("InspectorPanel requires a content element.");
    }
    if (!IsOptionalFunction(getInputActionNames)) {
        throw new TypeError("InspectorPanel input action names must be a function.");
    }
    if (!IsOptionalFunction(getAssetMetadata)) {
        throw new TypeError("InspectorPanel asset catalog must be a function.");
    }
    if (
        !HasOptionalMethods(commandHistory, [
            "SetScene",
            "RecordApplied",
            "Undo",
            "Redo",
            "Subscribe",
        ])
    ) {
        throw new TypeError("InspectorPanel requires editor command history.");
    }
    if (
        !HasRequiredMethods(componentCatalog, [
            "GetAddable",
            "GetById",
            "GetByType",
            "GetInspectorByType",
            "GetAssetIds",
            "CanRemove",
        ])
    ) {
        throw new TypeError("InspectorPanel requires component authoring data.");
    }
    if (
        !HasRequiredMethods(authoringController, [
            "AddComponent",
            "RemoveComponent",
            "DeleteEntity",
        ])
    ) {
        throw new TypeError("InspectorPanel requires scene authoring.");
    }
    if (!HasOptionalMethods(assetTracker, ["Refresh"])) {
        throw new TypeError("InspectorPanel asset tracker must support refresh.");
    }
    if (
        !HasOptionalMethods(physicsLayerSettings, ["GetLayers", "Subscribe"])
    ) {
        throw new TypeError("InspectorPanel requires physics layer settings.");
    }
}

const NO_AUTHORING_ACTION = Symbol("no-authoring-action");

export class InspectorPanel {
    constructor(
        sceneManager,
        selection,
        rootElement,
        getAssetMetadata = null,
        commandHistory = null,
        componentCatalog,
        authoringController,
        assetTracker = null,
        physicsLayerSettings = null,
        getInputActionNames = null,
        uiStateStore = null,
    ) {
        ValidateDependencies(
            sceneManager,
            selection,
            rootElement,
            getAssetMetadata,
            commandHistory,
            componentCatalog,
            authoringController,
            assetTracker,
            physicsLayerSettings,
            getInputActionNames,
        );

        this._sceneManager = sceneManager;
        this._selection = selection;
        this._root = rootElement;
        this._numberScrub = new InspectorNumberScrub();
        this._getAssetMetadata = getAssetMetadata;
        this._history = commandHistory ?? new EditorCommandHistory();
        this._componentCatalog = componentCatalog;
        this._authoringController = authoringController;
        this._assetTracker = assetTracker;
        this._physicsLayerSettings = physicsLayerSettings;
        this._getInputActionNames = getInputActionNames;
        this._uiStateStore = uiStateStore;
        this._collapsedComponentTypes = this._ReadCollapsedComponentTypes();
        this._componentTypesByKey = new Map();
        this._refreshTimer = null;
        this._isVisible = true;
        this._lastScene = null;
        this._lastEntityId = null;
        this._lastStructuralRevision = null;
        // Only add-component is awaited; the other actions refresh in the same tick.
        this._authoringActions = new Map([
            ["add-component", {
                invoke: (selection) => this._AddSelectedComponent(selection),
                awaitResult: true,
            }],
            ["remove-component", {
                invoke: (selection, button) =>
                    this._RemoveComponent(selection, button),
                awaitResult: false,
            }],
            ["delete-entity", {
                invoke: (selection) => this._DeleteEntity(selection),
                awaitResult: false,
            }],
        ]);
        this._editController = new InspectorEditController({
            sceneManager,
            selection,
            history: this._history,
            componentCatalog: this._componentCatalog,
            getAssetMetadata,
            componentTypesByKey: this._componentTypesByKey,
            onPendingChange: (delta, pendingEditCount) => {
                this._UpdateHistoryControls();
                this._assetTracker?.Refresh({
                    force: delta < 0 && pendingEditCount === 0,
                });
            },
        });
        this._componentView = new InspectorComponentView({
            root: this._root,
            componentCatalog: this._componentCatalog,
            getAssetMetadata: this._getAssetMetadata,
            assetAccess: this._editController.AssetAccess,
            componentTypesByKey: this._componentTypesByKey,
            isBusy: () =>
                this._editController.IsBusy || this._authoringController.IsBusy,
            getInputActionNames: () => this._getInputActionNames?.() ?? [],
            getPhysicsLayers: () =>
                this._physicsLayerSettings?.GetLayers() ??
                CreateDefaultPhysicsLayerRegistry3D().layers,
            isComponentCollapsed: (componentTypeName) =>
                this._collapsedComponentTypes.has(componentTypeName),
            onComponentError: (componentTypeName) =>
                this._SetComponentCollapsed(componentTypeName, false),
        });
        this._onChange = (event) => void this._HandleChange(event);
        this._onHistoryClick = (event) => this._HandleHistoryClick(event);
        this._onAuthoringClick = (event) =>
            void this._HandleAuthoringClick(event);

        this._MountView();
        this._SubscribeToChanges();
    }

    Dispose() {
        this._isVisible = false;
        this._StopRefreshTimer();
        this._numberScrub.Dispose();

        this._root.removeEventListener("change", this._onChange);
        this._root.removeEventListener("click", this._onHistoryClick);
        this._root.removeEventListener("click", this._onAuthoringClick);
        this._unsubscribeSelection?.();
        this._unsubscribeSelection = null;
        this._unsubscribeHistory?.();
        this._unsubscribeHistory = null;
        this._unsubscribePhysicsLayers?.();
        this._unsubscribePhysicsLayers = null;
    }

    _ReadCollapsedComponentTypes() {
        const collapsed = this._uiStateStore?.Read("inspector.v1", null)
            ?.collapsed;

        if (
            !collapsed ||
            typeof collapsed !== "object" ||
            Array.isArray(collapsed)
        ) {
            return new Set();
        }

        return new Set(
            Object.entries(collapsed)
                .filter(([, isCollapsed]) => isCollapsed === true)
                .map(([componentTypeName]) => componentTypeName),
        );
    }

    _SetComponentCollapsed(componentTypeName, isCollapsed) {
        const wasCollapsed = this._collapsedComponentTypes.has(componentTypeName);
        if (wasCollapsed === isCollapsed) {
            return;
        }

        if (isCollapsed) {
            this._collapsedComponentTypes.add(componentTypeName);
        } else {
            this._collapsedComponentTypes.delete(componentTypeName);
        }

        this._uiStateStore?.Write("inspector.v1", {
            collapsed: Object.fromEntries(
                [...this._collapsedComponentTypes].map((name) => [name, true]),
            ),
        });
    }

    OnHide() {
        this._isVisible = false;
        this._StopRefreshTimer();
    }

    OnShow() {
        if (this._isVisible) {
            return;
        }

        this._isVisible = true;
        this._Refresh(true);
        this._StartRefreshTimer();
    }

    _StartRefreshTimer() {
        if (this._refreshTimer !== null) {
            return;
        }

        this._refreshTimer = globalThis.setInterval(
            () => this._Refresh(),
            REFRESH_INTERVAL_MS,
        );
    }

    _StopRefreshTimer() {
        if (this._refreshTimer === null) {
            return;
        }

        globalThis.clearInterval(this._refreshTimer);
        this._refreshTimer = null;
    }

    _MountView() {
        this._root.classList.add("inspector-panel");
        this._root.innerHTML = `
            <div class="inspector-history" role="toolbar" aria-label="Inspector history">
                <button type="button" data-history-action="undo" disabled>Undo</button>
                <button type="button" data-history-action="redo" disabled>Redo</button>
                <span data-role="history-status" role="status" aria-live="polite"></span>
            </div>
            <div class="inspector-empty" data-role="empty" role="status">
                Select an entity to inspect it.
            </div>
            <div class="inspector-content" data-role="content" hidden>
                <section class="inspector-entity">
                    <header class="inspector-entity-header">
                        <h3>Entity</h3>
                    </header>
                    <div data-role="entity-fields"></div>
                </section>
                <div class="inspector-component-authoring" data-role="component-authoring"></div>
                <div class="inspector-components" data-role="components"></div>
                <div class="inspector-entity-actions">
                    <button
                        type="button"
                        class="inspector-entity-delete"
                        data-authoring-action="delete-entity"
                        disabled
                        title="Delete the selected entity hierarchy"
                    >Delete Entity</button>
                </div>
            </div>`;
    }

    _SubscribeToChanges() {
        this._numberScrub.Attach(this._root);
        this._root.addEventListener("change", this._onChange);
        this._root.addEventListener("click", this._onHistoryClick);
        this._root.addEventListener("click", this._onAuthoringClick);
        this._unsubscribeSelection = this._selection.Subscribe(() => {
            if (this._isVisible) {
                this._Refresh(true);
            }
        });
        this._unsubscribeHistory = this._history.Subscribe(() =>
            this._UpdateHistoryControls(),
        );
        this._unsubscribePhysicsLayers = this._physicsLayerSettings?.Subscribe(
            () => {
                if (this._isVisible) {
                    this._Refresh(true);
                }
            },
        );
        this._Refresh(true);
        this._StartRefreshTimer();
    }

    _EntityExists(scene, entityId) {
        try {
            scene.EntityManager.GetEntityName(entityId);
            return true;
        } catch {
            return false;
        }
    }

    _GetCurrentSelection() {
        const selection = this._selection.Current;
        const scene = this._sceneManager.ActiveScene;
        if (!selection || selection.scene !== scene) {
            return null;
        }
        if (this._EntityExists(scene, selection.entityId)) {
            return selection;
        }

        this._selection.Clear();
        return null;
    }

    _Refresh(forceRebuild = false) {
        this._history.SetScene(this._sceneManager.ActiveScene);
        const selection = this._GetCurrentSelection();
        const empty = this._root.querySelector('[data-role="empty"]');
        const content = this._root.querySelector('[data-role="content"]');

        if (!selection) {
            this._ShowEmptyState(empty, content);
            return;
        }

        const { scene, entityId } = selection;
        const entityManager = scene.EntityManager;
        const shouldRebuild =
            forceRebuild ||
            this._lastScene !== scene ||
            this._lastEntityId !== entityId ||
            this._lastStructuralRevision !== entityManager.StructuralRevision;

        if (shouldRebuild) {
            this._componentView.Build(scene, entityId);
        }

        this._lastScene = scene;
        this._lastEntityId = entityId;
        this._lastStructuralRevision = entityManager.StructuralRevision;
        empty.hidden = true;
        content.hidden = false;
        this._SyncValues(scene, entityId);
        this._UpdateHistoryControls();
    }

    _ShowEmptyState(empty, content) {
        empty.hidden = false;
        content.hidden = true;
        this._lastScene = null;
        this._lastEntityId = null;
        this._lastStructuralRevision = null;
        this._UpdateHistoryControls();
    }

    _HandleHistoryClick(event) {
        const button = event.target.closest("[data-history-action]");
        if (!button || !this._root.contains(button)) {
            return;
        }
        void this._RunHistoryAction(button.dataset.historyAction);
    }

    async _HandleAuthoringClick(event) {
        const toggle = event.target.closest("[data-component-toggle]");
        if (toggle && this._root.contains(toggle)) {
            this._ToggleComponentSection(toggle);
            return;
        }

        const button = event.target.closest("[data-authoring-action]");
        if (!button || !this._root.contains(button)) {
            return;
        }
        if (this._editController.IsBusy || this._authoringController.IsBusy) {
            return;
        }

        const selection = this._GetCurrentSelection();
        if (!selection) {
            return;
        }

        const status = this._root.querySelector(
            '[data-role="authoring-status"]',
        );
        status.textContent = "";
        try {
            const action = this._authoringActions.get(
                button.dataset.authoringAction,
            );
            if (!action) {
                return;
            }

            const actionResult = action.invoke(selection, button);
            if (actionResult === NO_AUTHORING_ACTION) {
                return;
            }
            if (action.awaitResult) {
                await actionResult;
            }
            this._Refresh(true);
        } catch (error) {
            status.textContent = GetErrorMessage(error);
        } finally {
            this._UpdateHistoryControls();
        }
    }

    _ToggleComponentSection(toggle) {
        const section = toggle.closest("[data-component-key]");
        if (!section || !this._root.contains(section)) {
            return;
        }

        const componentType = this._componentTypesByKey.get(
            section.dataset.componentKey,
        );
        const bodyId = toggle.getAttribute("aria-controls");
        const body = [...section.children].find((child) => child.id === bodyId);
        if (!componentType || !body) {
            return;
        }

        const isCollapsed = toggle.getAttribute("aria-expanded") === "true";
        toggle.setAttribute("aria-expanded", String(!isCollapsed));
        body.hidden = isCollapsed;
        this._SetComponentCollapsed(componentType.name, isCollapsed);
    }

    _AddSelectedComponent(selection) {
        const typeId = this._root.querySelector(
            '[data-role="component-type"]',
        ).value;
        if (!typeId) {
            return NO_AUTHORING_ACTION;
        }

        const values = this._ReadComponentCreationValues();
        const addOperation = this._authoringController.AddComponent(
            selection.scene,
            selection.entityId,
            typeId,
            values,
        );
        this._UpdateHistoryControls();
        return addOperation;
    }

    _RemoveComponent(selection, button) {
        this._authoringController.RemoveComponent(
            selection.scene,
            selection.entityId,
            button.dataset.componentTypeId,
        );
    }

    _DeleteEntity(selection) {
        this._authoringController.DeleteEntity(
            selection.scene,
            selection.entityId,
        );
    }

    _ReadComponentCreationValues() {
        return Object.fromEntries(
            [...this._root.querySelectorAll(
                "[data-component-create-field]",
            )].map((field) => [
                field.dataset.componentCreateField,
                field.value,
            ]),
        );
    }

    async _RunHistoryAction(action) {
        if (
            this._editController.IsBusy ||
            this._authoringController.IsBusy
        ) {
            return;
        }

        this._history.SetScene(this._sceneManager.ActiveScene);
        const status = this._root.querySelector(
            '[data-role="history-status"]',
        );
        status.textContent = "";

        try {
            if (action === "undo") {
                await this._history.Undo();
            } else if (action === "redo") {
                await this._history.Redo();
            } else {
                return;
            }
            this._Refresh();
        } catch (error) {
            status.textContent = GetErrorMessage(error);
        }
    }

    _UpdateHistoryControls() {
        const undoButton = this._root.querySelector(
            '[data-history-action="undo"]',
        );
        const redoButton = this._root.querySelector(
            '[data-history-action="redo"]',
        );
        const content = this._root.querySelector('[data-role="content"]');
        const isBusy =
            this._editController.IsBusy || this._authoringController.IsBusy;
        const selection = this._selection.Current;
        const activeScene = this._sceneManager.ActiveScene;
        const hasCurrentSelection =
            selection?.scene === activeScene &&
            this._EntityExists(activeScene, selection.entityId);

        undoButton.disabled = isBusy || !this._history.CanUndo;
        redoButton.disabled = isBusy || !this._history.CanRedo;
        undoButton.title = this._history.UndoLabel
            ? `Undo ${this._history.UndoLabel}`
            : "Nothing to undo";
        redoButton.title = this._history.RedoLabel
            ? `Redo ${this._history.RedoLabel}`
            : "Nothing to redo";
        content.inert = isBusy;
        const deleteButton = this._root.querySelector(
            '[data-authoring-action="delete-entity"]',
        );
        deleteButton.disabled = isBusy || !hasCurrentSelection;
    }

    async _HandleChange(event) {
        if (this._HandleComponentCreationChange(event)) {
            return;
        }
        return this._HandleInspectorFieldChange(event);
    }

    _HandleComponentCreationChange(event) {
        const componentSelect = event.target.closest(
            '[data-role="component-type"]',
        );
        if (componentSelect && this._root.contains(componentSelect)) {
            const fields = this._root.querySelector(
                '[data-role="component-create-fields"]',
            );
            this._componentView.RenderCreationFields(
                componentSelect.value,
                fields,
            );
            this._componentView.UpdateAuthoringControls();
            return true;
        }

        const componentCreateField = event.target.closest(
            "[data-component-create-field]",
        );
        if (
            componentCreateField &&
            this._root.contains(componentCreateField)
        ) {
            this._componentView.UpdateAuthoringControls();
            return true;
        }

        return false;
    }

    async _HandleInspectorFieldChange(event) {
        const input = event.target.closest("[data-inspector-field]");
        if (
            !input ||
            !this._root.contains(input) ||
            this._editController.IsBusy
        ) {
            return;
        }

        const selection = this._GetCurrentSelection();
        if (!selection) {
            return;
        }

        const fieldId = input.dataset.inspectorField;
        try {
            const result = await this._editController.ApplyInput(
                selection.scene,
                selection.entityId,
                input,
            );
            if (input.isConnected) {
                this._SetFieldError(fieldId, "");
                this._ClearHistoryStatus();
                if (result.refresh) {
                    this._Refresh(true);
                }
            }
        } catch (error) {
            this._editController.RestoreRejectedInput(
                selection.scene,
                selection.entityId,
                input,
                fieldId,
            );
            if (input.isConnected) {
                this._SetFieldError(fieldId, GetErrorMessage(error));
            }
        }
    }

    _ClearHistoryStatus() {
        this._root.querySelector(
            '[data-role="history-status"]',
        ).textContent = "";
    }

    _SetFieldError(fieldId, message) {
        for (const element of this._root.querySelectorAll(
            "[data-inspector-field], [data-error-for]",
        )) {
            if (element.dataset.inspectorField === fieldId) {
                if (message) {
                    element.setAttribute("aria-invalid", "true");
                } else {
                    element.removeAttribute("aria-invalid");
                }
            }
            if (element.dataset.errorFor === fieldId) {
                element.textContent = message;
            }
        }
    }

    _SyncValues(scene, entityId) {
        this._componentView.SyncValues(scene, entityId);
    }
}
