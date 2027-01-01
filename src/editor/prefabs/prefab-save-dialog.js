export class PrefabSaveDialog {
    constructor(rootElement, { onSave }) {
        this._dialog = rootElement?.ownerDocument?.getElementById(
            "editor-save-prefab-dialog",
        );
        this._input = this._dialog?.querySelector(
            '[data-role="prefab-save-path"]',
        );
        this._message = this._dialog?.querySelector(
            '[data-role="prefab-save-message"]',
        );
        this._onSave = onSave;
        this._isSaving = false;
        this._onClick = (event) => this._HandleClick(event);
    }

    get IsAvailable() {
        return Boolean(this._dialog);
    }

    get IsOpen() {
        return Boolean(this._dialog?.open);
    }

    Open(suggestedPath) {
        if (!this.IsAvailable) {
            return;
        }

        this._input.value = suggestedPath;
        this.ShowMessage(
            "Save under assets/prefabs. Existing files are not replaced.",
        );
        if (!this.IsOpen) {
            this._dialog.showModal();
        }
    }

    Close() {
        this._dialog?.close();
    }

    ShowMessage(text) {
        if (this._message) {
            this._message.textContent = text;
        }
    }

    Mount() {
        this._dialog?.addEventListener("click", this._onClick);
    }

    Dispose() {
        this._dialog?.removeEventListener("click", this._onClick);
    }

    async _HandleClick(event) {
        const button = event.target.closest("[data-prefab-save-action]");
        if (!button || !this._dialog?.contains(button)) {
            return;
        }
        if (button.dataset.prefabSaveAction === "cancel") {
            this._dialog.close();
            return;
        }
        if (
            button.dataset.prefabSaveAction !== "save" ||
            this._isSaving
        ) {
            return;
        }

        const value = this._input?.value.trim() ?? "";
        const relativePath = value.startsWith("prefabs/")
            ? value
            : `prefabs/${value}`;
        if (!relativePath.endsWith(".prefab.json")) {
            this.ShowMessage("Use a .prefab.json file name.");
            return;
        }

        this._isSaving = true;
        try {
            await this._onSave(relativePath);
        } finally {
            this._isSaving = false;
        }
    }
}
