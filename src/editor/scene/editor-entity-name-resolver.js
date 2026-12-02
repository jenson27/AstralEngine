export class EditorEntityNameResolver {
    constructor(workspace) {
        if (
            !workspace ||
            typeof workspace.GetSnapshot !== "function" ||
            typeof workspace.GetDocument !== "function" ||
            typeof workspace.Subscribe !== "function"
        ) {
            throw new TypeError(
                "Entity name resolver requires an editor scene workspace.",
            );
        }

        this._workspace = workspace;
        this._entityNames = null;
        this._unsubscribe = workspace.Subscribe(() => {
            this._entityNames = null;
        });
    }

    Resolve(entityId) {
        if (!this._entityNames) {
            this._entityNames = this._BuildEntityNameIndex();
        }
        return this._entityNames.get(entityId) ?? null;
    }

    Dispose() {
        this._unsubscribe?.();
        this._unsubscribe = null;
        this._entityNames = null;
    }

    _BuildEntityNameIndex() {
        const entityNames = new Map();
        const duplicateIds = new Set();
        for (const { id } of this._workspace.GetSnapshot().documents) {
            const entityManager = this._workspace
                .GetDocument(id)?.sceneSession?.Scene?.EntityManager;
            for (const entityId of entityManager?.GetEntityIds() ?? []) {
                if (entityNames.has(entityId)) {
                    duplicateIds.add(entityId);
                } else {
                    entityNames.set(
                        entityId,
                        entityManager.GetEntityName(entityId),
                    );
                }
            }
        }
        for (const entityId of duplicateIds) {
            entityNames.delete(entityId);
        }
        return entityNames;
    }
}
