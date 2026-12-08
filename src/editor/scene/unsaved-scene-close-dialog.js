import { ShowDialogForResult } from "../ui/dom-utils.js";

export class UnsavedSceneCloseDialog {
    constructor(rootElement) {
        this._dialog = rootElement.ownerDocument.getElementById(
            "editor-unsaved-close-dialog",
        );
        this._message = rootElement.ownerDocument.getElementById(
            "editor-unsaved-close-message",
        );
        this._onClick = (event) => this._HandleClick(event);
    }

    get CanChoose() {
        return Boolean(
            this._dialog && typeof this._dialog.showModal === "function",
        );
    }

    get IsOpen() {
        return Boolean(this._dialog?.open);
    }

    Choose(title) {
        if (
            !this._dialog ||
            typeof this._dialog.showModal !== "function"
        ) {
            return Promise.resolve("cancel");
        }

        this._message.textContent =
            title +
            " has unsaved changes. Save writes them to the project. Export Copy downloads a JSON copy and closes this tab without saving to the project.";
        return ShowDialogForResult(this._dialog);
    }

    ShowConflictMessage(text) {
        this._message.textContent = text;
    }

    Mount() {
        this._dialog?.addEventListener("click", this._onClick);
    }

    Dispose() {
        this._dialog?.removeEventListener("click", this._onClick);
    }

    _HandleClick(event) {
        if (!this._dialog) {
            return;
        }
        const button = event.target.closest("[data-unsaved-action]");
        if (!button || !this._dialog.contains(button)) {
            return;
        }
        this._dialog.close(button.dataset.unsavedAction);
    }
}
