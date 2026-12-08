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
    CaptureState(_controller, _scene, entityId, _input, fieldId, entityManager) {
        const handler = BUILT_IN_EDIT_HANDLERS.get(fieldId);
        return {
            kind: fieldId,
            value: handler.capture({ entityManager, entityId }),
        };
    },
    ApplyInput(_controller, scene, entityId, input, fieldId, entityManager) {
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
    ApplyState(_controller, scene, entityId, _input, _fieldId, state, entityManager) {
        const handler = BUILT_IN_EDIT_HANDLERS.get(state.kind);
        handler.apply({ scene, entityManager, entityId, value: state.value });
    },
    RestoreRejectedInput(controller, scene, entityId, input, fieldId, entityManager) {
        if (fieldId === "entity.active") {
            input.checked = entityManager.IsEntityActive(entityId);
            return;
        }

        try {
            const context = controller._CreateFieldContext(
                scene,
                entityId,
                input,
                fieldId,
            );
            context.definition?.restoreInput?.(context);
        } catch {
            // Keep the validation message visible if the component disappeared.
        }
    },
    GetEditLabel(_controller, _input, fieldId) {
        return BUILT_IN_EDIT_HANDLERS.get(fieldId).label;
    },
    GetStateAssetIds() {
        return [];
    },
});

const ENABLED_FIELD_EDITOR = Object.freeze({
    CaptureState(controller, _scene, entityId, _input, fieldId, entityManager) {
        const { componentType } = controller._ResolveEnabledField(fieldId);
        if (!componentType) {
            throw new Error("Inspector component is no longer available.");
        }
        return {
            kind: "component-enabled",
            componentType,
            value: entityManager.IsComponentEnabled(entityId, componentType),
        };
    },
    ApplyInput(controller, scene, entityId, input, fieldId) {
        const { componentType } = controller._ResolveEnabledField(fieldId);
        if (!componentType) {
            throw new Error("Inspector component is no longer available.");
        }
        scene.SetComponentEnabled(entityId, componentType, input.checked);
    },
    ApplyState(_controller, scene, entityId, _input, _fieldId, state) {
        scene.SetComponentEnabled(entityId, state.componentType, state.value);
    },
    RestoreRejectedInput(controller, _scene, entityId, input, fieldId, entityManager) {
        const { componentType } = controller._ResolveEnabledField(fieldId);
        if (componentType) {
            input.checked = entityManager.IsComponentEnabled(
                entityId,
                componentType,
            );
        }
    },
    GetEditLabel(controller, _input, fieldId) {
        const { componentType } = controller._ResolveEnabledField(fieldId);
        return `Toggle ${componentType?.name ?? "component"}`;
    },
    GetStateAssetIds() {
        return [];
    },
});

const COMPONENT_FIELD_EDITOR = Object.freeze({
    CaptureState(controller, scene, entityId, input, fieldId) {
        const context = controller._CreateFieldContext(
            scene,
            entityId,
            input,
            fieldId,
        );
        if (!context.definition?.capture || !context.definition.restore) {
            return null;
        }
        return {
            kind: "component",
            componentType: context.componentType,
            value: context.definition.capture(context),
        };
    },
    async ApplyInput(controller, scene, entityId, input, fieldId) {
        const context = controller._CreateFieldContext(
            scene,
            entityId,
            input,
            fieldId,
        );
        if (typeof context.definition?.prepareApply === "function") {
            const prepared = await context.definition.prepareApply(context);
            if (!prepared || typeof prepared.Commit !== "function") {
                throw new TypeError(
                    "Inspector preparation must return a Commit function.",
                );
            }
            controller._RequireCurrentTarget(
                scene,
                entityId,
                input,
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
    async ApplyState(controller, scene, entityId, _input, fieldId, state) {
        const context = controller._CreateFieldContext(
            scene,
            entityId,
            undefined,
            fieldId,
            state.componentType,
        );
        if (!context.definition?.restore) {
            throw new Error("Inspector component cannot restore this history command.");
        }
        await context.definition.restore({ ...context, value: state.value });
    },
    RestoreRejectedInput(controller, scene, entityId, input, fieldId) {
        try {
            const context = controller._CreateFieldContext(
                scene,
                entityId,
                input,
                fieldId,
            );
            context.definition?.restoreInput?.(context);
        } catch {
            // Keep the validation message visible if the component disappeared.
        }
    },
    GetEditLabel(controller, input, fieldId, scene, entityId) {
        const context = controller._CreateFieldContext(
            scene,
            entityId,
            input,
            fieldId,
        );
        return context.definition?.getEditLabel?.(fieldId) ?? `Edit ${fieldId}`;
    },
    GetStateAssetIds(controller, state, scene, entityId) {
        if (state.kind !== "component") {
            return [];
        }
        return controller._componentCatalog.GetAssetIdsForState(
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
        const entityManager = scene.EntityManager;
        this._ResolveFieldEditor(fieldId).RestoreRejectedInput(
            this,
            scene,
            entityId,
            input,
            fieldId,
            entityManager,
        );
    }

    _SetPendingEdit(delta) {
        this._pendingEdits += delta;
        this._onPendingChange(delta, this._pendingEdits);
    }

    async _ApplyField(scene, entityId, input, fieldId) {
        const entityManager = scene.EntityManager;
        return this._ResolveFieldEditor(fieldId).ApplyInput(
            this,
            scene,
            entityId,
            input,
            fieldId,
            entityManager,
        );
    }

    _RequireCurrentTarget(scene, entityId, input, componentType, component) {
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
            if (
                scene.EntityManager.GetComponent(entityId, componentType) ===
                component
            ) {
                return;
            }
        } catch {
            // Treat removed entities and components as stale edit targets.
        }

        throw new Error("Inspector component changed before the edit completed.");
    }

    _CaptureState(scene, entityId, input, fieldId) {
        const entityManager = scene.EntityManager;
        return this._ResolveFieldEditor(fieldId).CaptureState(
            this,
            scene,
            entityId,
            input,
            fieldId,
            entityManager,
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
            state,
            scene,
            entityId,
        );
    }

    async _ApplyState(scene, entityId, fieldId, state) {
        if (this._sceneManager.ActiveScene !== scene) {
            throw new Error("Cannot apply history to an inactive scene.");
        }

        const entityManager = scene.EntityManager;
        return this._ResolveStateEditor(state).ApplyState(
            this,
            scene,
            entityId,
            undefined,
            fieldId,
            state,
            entityManager,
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
            input,
            fieldId,
            scene,
            entityId,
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

    _ResolveEnabledField(fieldId) {
        const componentKey = GetComponentEnabledKey(fieldId);
        return componentKey === null
            ? null
            : {
                  componentType: this.GetComponentType(componentKey),
              };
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

    _CreateFieldContext(scene, entityId, input, fieldId, componentType = null) {
        const entityManager = scene.EntityManager;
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

    _ReadNumber(input) {
        if (!Number.isFinite(input.valueAsNumber)) {
            throw new TypeError("Enter a finite number.");
        }
        return input.valueAsNumber;
    }
}
