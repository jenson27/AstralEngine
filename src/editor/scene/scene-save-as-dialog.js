export class SceneSaveAsDialog {
    constructor(rootElement, { canSave, onSave }) {
        this._dialog = rootElement.ownerDocument.getElementById(
            "editor-save-scene-as-dialog",
        );
        this._input = this._dialog?.querySelector(
            '[data-role="scene-save-path"]',
        );
        this._message = this._dialog?.querySelector(
            '[data-role="scene-save-message"]',
        );
        this._canSave = canSave;
        this._onSave = onSave;
        this._onClick = (event) => this._HandleClick(event);
    }

    get IsAvailable() {
        return Boolean(this._dialog);
    }

    get HasMessage() {
        return Boolean(this._message);
    }

    get IsOpen() {
        return Boolean(this._dialog?.open);
    }

    Open(sceneName, { suggestCopy = false } = {}) {
        this._input.value = `scenes/${sceneName}${suggestCopy ? "-copy" : ""}.scene.json`;
        if (this._message) {
            this.ShowMessage(
                "Save under assets/scenes. Use a new file name to create a copy.",
            );
        }
        if (!this.IsOpen) {
            this._dialog.showModal();
        }
    }

    Close() {
        this._dialog?.close();
    }

    ShowMessage(text) {
        this._message.textContent = text;
    }

    Mount() {
        this._dialog?.addEventListener("click", this._onClick);
    }

    Dispose() {
        this._dialog?.removeEventListener("click", this._onClick);
    }

    _HandleClick(event) {
        const button = event.target.closest("[data-scene-save-action]");
        if (!button || !this._dialog?.contains(button)) {
            return;
        }
        if (button.dataset.sceneSaveAction === "cancel") {
            this._dialog.close();
            return;
        }
        if (button.dataset.sceneSaveAction !== "save") {
            return;
        }
        if (!this._canSave()) {
            return;
        }
        const value = this._input?.value.trim() ?? "";
        const relativePath = value.startsWith("scenes/") ? value : `scenes/${value}`;
        if (!relativePath.endsWith(".scene.json")) {
            this.ShowMessage("Use a .scene.json file name.");
            return;
        }
        this._onSave(relativePath);
    }
}
