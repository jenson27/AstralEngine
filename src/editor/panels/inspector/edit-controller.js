import { AreDataValuesEqual } from "./component-value-utils.js";
import { InspectorAssetAccess } from "./asset-access.js";
import { GetComponentEnabledKey } from "./field-ids.js";

const BUILT_IN_EDIT_HANDLERS = new Map([
    [
        "entity.name",
        {
            capture: ({ entityManager, entityId }) =>
                entityManager.GetEntityName(entityId),
            apply: ({ entityManager, entityId, value }) =>
                entityManager.SetEntityName(entityId, value),
            label: "Rename entity",
        },
    ],
    [
        "entity.active",
        {
            capture: ({ entityManager, entityId }) =>
                entityManager.IsEntityActive(entityId),
            apply: ({ scene, entityId, value }) =>
                scene.SetEntityActive(entityId, value),
            label: "Change entity active state",
        },
    ],
]);

const BUILT_IN_FIELD_EDITOR = Object.freeze({
    CaptureState(_controller, { entityManager, entityId, fieldId }) {
        const handler = BUILT_IN_EDIT_HANDLERS.get(fieldId);
        return {
            kind: fieldId,
            value: handler.capture({ entityManager, entityId }),
        };
    },
    ApplyInput(_controller, { scene, entityManager, entityId, input, fieldId }) {
        const handler = BUILT_IN_EDIT_HANDLERS.get(fieldId);
        const value = input.type === "checkbox" ? input.checked : input.value;
        const result = handler.apply({
            scene,
            entityManager,
            entityId,
            value,
        });
        if (typeof result === "string") {
            input.value = result;
        }
    },
    ApplyState(_controller, { scene, entityManager, entityId }, state) {
        const handler = BUILT_IN_EDIT_HANDLERS.get(state.kind);
        handler.apply({ scene, entityManager, entityId, value: state.value });
    },
    RestoreRejectedInput(controller, target) {
        const { entityManager, entityId, input, fieldId } = target;
        if (fieldId === "entity.active") {
            input.checked = entityManager.IsEntityActive(entityId);
            return;
        }

        try {
            const context = controller.CreateFieldContext(target);
            context.definition?.restoreInput?.(context);
        } catch {
            // Keep the validation message visible if the component disappeared.
        }
    },
    GetEditLabel(_controller, { fieldId }) {
        return BUILT_IN_EDIT_HANDLERS.get(fieldId).label;
    },
    GetStateAssetIds() {
        return [];
    },
});

const ENABLED_FIELD_EDITOR = Object.freeze({
    CaptureState(controller, { entityManager, entityId, fieldId }) {
        const componentType = controller.GetEnabledComponentType(fieldId);
        if (!componentType) {
            throw new Error("Inspector component is no longer available.");
        }
        return {
            kind: "component-enabled",
            componentType,
            value: entityManager.IsComponentEnabled(entityId, componentType),
        };
    },
    ApplyInput(controller, { scene, entityId, input, fieldId }) {
        const componentType = controller.GetEnabledComponentType(fieldId);
        if (!componentType) {
            throw new Error("Inspector component is no longer available.");
        }
        scene.SetComponentEnabled(entityId, componentType, input.checked);
    },
    ApplyState(_controller, { scene, entityId }, state) {
        scene.SetComponentEnabled(entityId, state.componentType, state.value);
    },
    RestoreRejectedInput(controller, { entityManager, entityId, input, fieldId }) {
        const componentType = controller.GetEnabledComponentType(fieldId);
        if (componentType) {
            input.checked = entityManager.IsComponentEnabled(
                entityId,
                componentType,
            );
        }
    },
    GetEditLabel(controller, { fieldId }) {
        const componentType = controller.GetEnabledComponentType(fieldId);
        return `Toggle ${componentType?.name ?? "component"}`;
    },
    GetStateAssetIds() {
        return [];
    },
});

const COMPONENT_FIELD_EDITOR = Object.freeze({
    CaptureState(controller, target) {
        const context = controller.CreateFieldContext(target);
        if (!context.definition?.capture || !context.definition.restore) {
            return null;
        }
        return {
            kind: "component",
            componentType: context.componentType,
            value: context.definition.capture(context),
        };
    },
    async ApplyInput(controller, target) {
        const context = controller.CreateFieldContext(target);
        if (typeof context.definition?.prepareApply === "function") {
            const prepared = await context.definition.prepareApply(context);
            if (!prepared || typeof prepared.Commit !== "function") {
                throw new TypeError(
                    "Inspector preparation must return a Commit function.",
                );
            }
            controller.RequireCurrentTarget(
                target,
                context.componentType,
                context.component,
            );
            prepared.Commit();
            return;
        }
        if (typeof context.definition?.apply !== "function") {
            throw new Error("This Inspector field cannot be edited.");
        }
        await context.definition.apply(context);
    },
    async ApplyState(controller, target, state) {
        const context = controller.CreateFieldContext(
            target,
            state.componentType,
        );
        if (!context.definition?.restore) {
            throw new Error("Inspector component cannot restore this history command.");
        }
        await context.definition.restore({ ...context, value: state.value });
    },
    RestoreRejectedInput(controller, target) {
        try {
            const context = controller.CreateFieldContext(target);
            context.definition?.restoreInput?.(context);
        } catch {
            // Keep the validation message visible if the component disappeared.
        }
    },
    GetEditLabel(controller, target) {
        const context = controller.CreateFieldContext(target);
        return (
            context.definition?.getEditLabel?.(target.fieldId) ??
            `Edit ${target.fieldId}`
        );
    },
    GetStateAssetIds(controller, { scene, entityId }, state) {
        if (state.kind !== "component") {
            return [];
        }
        return controller.ComponentCatalog.GetAssetIdsForState(
            state.componentType,
            state.value,
            { scene, entityId },
        );
    },
});

export class InspectorEditController {
    constructor({
        sceneManager,
        selection,
        history,
        componentCatalog,
        getAssetMetadata,
        componentTypesByKey = new Map(),
        onPendingChange = () => {},
    }) {
        this._sceneManager = sceneManager;
        this._selection = selection;
        this._history = history;
        this._componentCatalog = componentCatalog;
        this._assetAccess = new InspectorAssetAccess(sceneManager, getAssetMetadata);
        this._componentTypesByKey = componentTypesByKey;
        this._onPendingChange = onPendingChange;
        this._pendingEdits = 0;
    }

    get IsBusy() {
        return this._history.IsBusy || this._pendingEdits > 0;
    }

    get AssetAccess() {
        return this._assetAccess;
    }

    ClearComponentTypes() {
        this._componentTypesByKey.clear();
    }

    RegisterComponentType(key, componentType) {
        this._componentTypesByKey.set(key, componentType);
    }

    GetComponentType(key) {
        return this._componentTypesByKey.get(key);
    }

    GetDefinition(componentType) {
        return this._componentCatalog.GetInspectorByType(componentType);
    }

    get ComponentCatalog() {
        return this._componentCatalog;
    }

    GetEnabledComponentType(fieldId) {
        return this.GetComponentType(GetComponentEnabledKey(fieldId));
    }

    CreateFieldContext(target, componentType = null) {
        const { scene, entityId, entityManager, input, fieldId } = target;
        const resolved = componentType
            ? { componentType, definition: this.GetDefinition(componentType) }
            : this._GetDefinitionForField(input, fieldId);
        return {
            scene,
            entityId,
            entityManager,
            componentType: resolved?.componentType,
            definition: resolved?.definition,
            component: resolved?.componentType
                ? entityManager.GetComponent(entityId, resolved.componentType)
                : null,
            ...(input === undefined ? {} : { input }),
            fieldId,
            readNumber: (field) => this._ReadNumber(field),
            assetAccess: this._assetAccess,
        };
    }

    RequireCurrentTarget(target, componentType, component) {
        const { scene, entityId, entityManager, input } = target;
        const selection = this._selection.Current;
        if (
            this._sceneManager.ActiveScene !== scene ||
            selection?.scene !== scene ||
            selection.entityId !== entityId ||
            !input.isConnected
        ) {
            throw new Error(
                "Scene, selection, or Inspector field changed before the edit completed.",
            );
        }

        try {
            if (entityManager.GetComponent(entityId, componentType) === component) {
                return;
            }
        } catch {
            // Treat removed entities and components as stale edit targets.
        }

        throw new Error("Inspector component changed before the edit completed.");
    }

    async ApplyInput(scene, entityId, input) {
        const fieldId = input.dataset.inspectorField;
        const definition = this._GetDefinitionForField(input, fieldId)?.definition;
        const isPending = typeof definition?.prepareApply === "function";
        if (isPending) {
            this._SetPendingEdit(1);
        }

        try {
            const previousState = this._CaptureState(
                scene,
                entityId,
                input,
                fieldId,
            );
            await this._ApplyField(scene, entityId, input, fieldId);
            this._RecordChange(
                scene,
                entityId,
                input,
                fieldId,
                previousState,
            );
            return {
                refresh: Boolean(definition?.refreshOnChange?.includes(fieldId)),
            };
        } finally {
            if (isPending) {
                this._SetPendingEdit(-1);
            }
        }
    }

    RestoreRejectedInput(scene, entityId, input, fieldId) {
        if (!input.isConnected) {
            return;
        }
        this._ResolveFieldEditor(fieldId).RestoreRejectedInput(
            this,
            this._CreateEditTarget(scene, entityId, input, fieldId),
        );
    }

    _SetPendingEdit(delta) {
        this._pendingEdits += delta;
        this._onPendingChange(delta, this._pendingEdits);
    }

    // One edit target per call: scene, entity, input and field, read once.
    _CreateEditTarget(scene, entityId, input, fieldId) {
        return {
            scene,
            entityId,
            entityManager: scene.EntityManager,
            input,
            fieldId,
        };
    }

    async _ApplyField(scene, entityId, input, fieldId) {
        return this._ResolveFieldEditor(fieldId).ApplyInput(
            this,
            this._CreateEditTarget(scene, entityId, input, fieldId),
        );
    }

    _CaptureState(scene, entityId, input, fieldId) {
        return this._ResolveFieldEditor(fieldId).CaptureState(
            this,
            this._CreateEditTarget(scene, entityId, input, fieldId),
        );
    }

    _RecordChange(scene, entityId, input, fieldId, previousState) {
        if (previousState === null) {
            return;
        }

        const nextState = this._CaptureState(scene, entityId, input, fieldId);
        if (this._EditStatesEqual(previousState, nextState)) {
            return;
        }

        this._history.RecordApplied({
            scene,
            label: this._GetEditLabel(input, fieldId, scene, entityId),
            undo: this._CreateHistoryAction(
                scene,
                entityId,
                fieldId,
                previousState,
            ),
            redo: this._CreateHistoryAction(
                scene,
                entityId,
                fieldId,
                nextState,
            ),
            retainedAssetIds: [
                ...new Set([
                    ...this._GetStateAssetIds(previousState, scene, entityId),
                    ...this._GetStateAssetIds(nextState, scene, entityId),
                ]),
            ],
        });
    }

    _CreateHistoryAction(scene, entityId, fieldId, state) {
        return () => this._ApplyState(scene, entityId, fieldId, state);
    }

    _GetStateAssetIds(state, scene, entityId) {
        return this._ResolveStateEditor(state).GetStateAssetIds(
            this,
            this._CreateEditTarget(scene, entityId, undefined, undefined),
            state,
        );
    }

    async _ApplyState(scene, entityId, fieldId, state) {
        if (this._sceneManager.ActiveScene !== scene) {
            throw new Error("Cannot apply history to an inactive scene.");
        }

        return this._ResolveStateEditor(state).ApplyState(
            this,
            this._CreateEditTarget(scene, entityId, undefined, fieldId),
            state,
        );
    }

    _EditStatesEqual(left, right) {
        if (!left || !right || left.kind !== right.kind) {
            return false;
        }
        if (left.kind === "component") {
            if (left.componentType !== right.componentType) {
                return false;
            }
            const equals = this.GetDefinition(left.componentType)?.equals;
            return equals ? equals(left.value, right.value) : Object.is(left.value, right.value);
        }
        return AreDataValuesEqual(left.value, right.value);
    }

    _GetEditLabel(input, fieldId, scene, entityId) {
        return this._ResolveFieldEditor(fieldId).GetEditLabel(
            this,
            this._CreateEditTarget(scene, entityId, input, fieldId),
        );
    }

    _ResolveFieldEditor(fieldId) {
        if (BUILT_IN_EDIT_HANDLERS.get(fieldId)) {
            return BUILT_IN_FIELD_EDITOR;
        }
        return GetComponentEnabledKey(fieldId) === null
            ? COMPONENT_FIELD_EDITOR
            : ENABLED_FIELD_EDITOR;
    }

    _ResolveStateEditor(state) {
        if (state.kind === "component-enabled") {
            return ENABLED_FIELD_EDITOR;
        }
        return BUILT_IN_EDIT_HANDLERS.get(state.kind)
            ? BUILT_IN_FIELD_EDITOR
            : COMPONENT_FIELD_EDITOR;
    }

    _GetDefinitionForField(input, fieldId) {
        const section = input?.closest("[data-component-key]");
        const componentType = this.GetComponentType(
            section?.dataset.componentKey,
        );
        const definition = componentType
            ? this.GetDefinition(componentType)
            : null;
        if (
            !definition ||
            (definition.fieldPrefix && !fieldId.startsWith(definition.fieldPrefix))
        ) {
            return null;
        }
        return { componentType, definition };
    }

    _ReadNumber(input) {
        if (!Number.isFinite(input.valueAsNumber)) {
            throw new TypeError("Enter a finite number.");
        }
        return input.valueAsNumber;
    }
}
