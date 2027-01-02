import { SpriteAnimationTimelineActionController } from "./sprite-animation-timeline-action-controller.js";

const ACTION_NOT_HANDLED = null;

export class SpriteAnimationEditorActionController {
    constructor({
        rootElement,
        workspace,
        view,
        timelineView,
        documentController,
        imagePicker,
        logger,
        onRender,
        setMessage,
        handleError,
    }) {
        this._root = rootElement;
        this._workspace = workspace;
        this._timelineView = timelineView;
        this._documentController = documentController;
        this._imagePicker = imagePicker;
        this._setMessage = setMessage;
        this._handleError = handleError;
        this._timelineActions = new SpriteAnimationTimelineActionController({
            rootElement,
            workspace,
            view,
            timelineView,
            logger,
            onRender,
            setMessage,
            handleError,
            saveDocument: (document) => this._documentController.SaveDocument(document),
        });
        this._isDisposed = false;
        this._onClick = (event) => this._HandleRootEvent(event);
        this._onChange = (event) => {
            if (!this._timelineActions.HandleChange(event)) {
                this._HandleChange(event);
            }
        };
        this._onFocusOut = (event) => this._timelineActions.HandleFocusOut(event);
        this._onDragStart = (event) => this._timelineActions.HandleDragStart(event);
        this._onDragOver = (event) => this._timelineActions.HandleDragOver(event);
        this._onDrop = (event) => this._timelineActions.HandleDrop(event);
        this._onDragEnd = () => this._timelineActions.HandleDragEnd();
        this._onKeyDown = (event) => this._timelineActions.HandleKeyDown(event);
        this._root.addEventListener("click", this._onClick);
        this._root.addEventListener("change", this._onChange);
        this._root.addEventListener("focusout", this._onFocusOut);
        this._root.addEventListener("dragstart", this._onDragStart);
        this._root.addEventListener("dragover", this._onDragOver);
        this._root.addEventListener("drop", this._onDrop);
        this._root.addEventListener("dragend", this._onDragEnd);
        this._root.addEventListener("keydown", this._onKeyDown);
    }

    SetActiveDocument(document) {
        this._timelineActions.SetActiveDocument(document);
    }

    GetViewState() {
        return this._timelineActions.GetViewState();
    }

    HasInvalidDurationEdit(documentId) {
        return this._timelineActions.HasInvalidDurationEdit(documentId);
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._root.removeEventListener("click", this._onClick);
        this._root.removeEventListener("change", this._onChange);
        this._root.removeEventListener("focusout", this._onFocusOut);
        this._root.removeEventListener("dragstart", this._onDragStart);
        this._root.removeEventListener("dragover", this._onDragOver);
        this._root.removeEventListener("drop", this._onDrop);
        this._root.removeEventListener("dragend", this._onDragEnd);
        this._root.removeEventListener("keydown", this._onKeyDown);
    }

    _HandleRootEvent(event) {
        if (this._timelineActions.HandleClick(event)) {
            return;
        }
        this._HandleClick(event);
    }

    _HandleClick(event) {
        const button = event.target.closest("[data-action]");
        const document = this._timelineActions.GetActiveDocument();
        if (!button || !this._root.contains(button) || !document) {
            return;
        }
        void this._RunAction(button.dataset.action, button);
    }

    _HandleChange(event) {
        const control = event.target.closest("[data-change]");
        const document = this._timelineActions.GetActiveDocument();
        if (!control || !document) {
            return;
        }

        try {
            if (control.dataset.change === "default-clip") {
                document.SetDefaultClip(control.value);
            } else if (control.dataset.change === "event-clip") {
                document.SetEventClip(control.dataset.eventName, control.value);
            } else {
                return;
            }
            this._setMessage("Changes applied.");
        } catch (error) {
            this._handleError(error);
        }
    }

    async _RunAction(action, button) {
        const document = this._timelineActions.GetActiveDocument();
        if (!document) {
            return;
        }
        try {
            if (this._timelineActions.RunTimelineAction(action, button)) {
                return;
            }
            const documentAction = this._documentController.HandleAction(
                action,
                document,
            );
            if (documentAction !== ACTION_NOT_HANDLED) {
                await documentAction;
                return;
            }

            let result = this._RunHistoryAction(action, document);
            if (result === ACTION_NOT_HANDLED) {
                result = this._timelineActions.RunClipAction(action, button);
            }
            if (result === ACTION_NOT_HANDLED) {
                result = this._RunEventAction(action, button, document);
            }
            if (result === ACTION_NOT_HANDLED) {
                result = await this._RunWorkspaceAction(action, document);
            }
            if (result === true) {
                this._setMessage("Changes applied.");
            }
        } catch (error) {
            this._handleError(error);
        }
    }

    _RunHistoryAction(action, document) {
        switch (action) {
            case "undo":
                this._timelineView.PausePreview();
                document.Undo();
                return true;
            case "redo":
                this._timelineView.PausePreview();
                document.Redo();
                return true;
            default:
                return ACTION_NOT_HANDLED;
        }
    }

    async _RunWorkspaceAction(action, document) {
        switch (action) {
            case "change-image": {
                const texturePath = await this._imagePicker?.PickImage();
                if (!texturePath) {
                    return false;
                }
                await this._workspace.ChangeTexture(document.Id, texturePath);
                return true;
            }
            case "rename-draft": {
                const name = this._root.querySelector(
                    '[data-role="draft-name"]',
                )?.value.trim() ?? "";
                await this._workspace.RenameDraft(document.Id, name);
                return true;
            }
            case "reload-latest":
                if (
                    document.IsDirty &&
                    !globalThis.confirm(
                        "Discard editor changes and reload the latest file?",
                    )
                ) {
                    return false;
                }
                await this._workspace.ReloadDocument(document.Id);
                this._documentController.ClearConflict(document.Id);
                return true;
            default:
                return ACTION_NOT_HANDLED;
        }
    }

    _RunEventAction(action, button, document) {
        switch (action) {
            case "add-event": {
                const eventName = this._root.querySelector(
                    '[data-role="new-event-name"]',
                )?.value ?? "";
                const targetClip = this._root.querySelector(
                    '[data-role="new-event-clip"]',
                )?.value ?? null;
                document.SetEventClip(eventName, targetClip);
                return true;
            }
            case "remove-event": {
                const row = button.closest("[data-event-name]");
                document.SetEventClip(row.dataset.eventName, null);
                return true;
            }
            default:
                return ACTION_NOT_HANDLED;
        }
    }

}
