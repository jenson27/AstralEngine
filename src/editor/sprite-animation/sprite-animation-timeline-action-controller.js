import { GetClipNames, GetFrameTriggers } from "./sprite-animation-editor-utils.js";

const ACTION_NOT_HANDLED = null;

export class SpriteAnimationTimelineActionController {
    constructor({
        rootElement,
        workspace,
        view,
        timelineView,
        logger,
        onRender,
        setMessage,
        handleError,
        saveDocument,
    }) {
        this._root = rootElement;
        this._workspace = workspace;
        this._view = view;
        this._timelineView = timelineView;
        this._logger = logger;
        this._onRender = onRender;
        this._setMessage = setMessage;
        this._handleError = handleError;
        this._saveDocument = saveDocument;
        this._activeDocument = null;
        this._selectedClipById = new Map();
        this._selectedStepById = new Map();
        this._selectedSheetFrames = new Set();
        this._lastSheetFrame = null;
        this._invalidDurationEdit = null;
    }

    GetActiveDocument() {
        return this._activeDocument;
    }

    HandleClick(event) {
        const sheetCell = event.target.closest(
            ".sprite-animation-sheet-cell[data-frame-index]",
        );
        if (sheetCell && this._root.contains(sheetCell)) {
            this._SelectSheetFrame(Number(sheetCell.dataset.frameIndex), event);
            return true;
        }
        const timelineFrame = event.target.closest(
            '[data-action="select-timeline-frame"]',
        );
        if (timelineFrame && this._root.contains(timelineFrame)) {
            const selectedStep = Number(timelineFrame.dataset.stepIndex);
            this._selectedStepById.set(this._activeDocument.Id, selectedStep);
            this._view.UpdateTimelineSelection(selectedStep);
            return true;
        }
        return false;
    }

    RunTimelineAction(action, button) {
        return this._RunTimelineAction(action, button, this._activeDocument);
    }

    RunClipAction(action, button) {
        return this._RunClipAction(
            action,
            button,
            this._activeDocument,
            this._GetSelectedClipName(),
        );
    }

    SetActiveDocument(document) {
        if (document === this._activeDocument) {
            return;
        }

        this._activeDocument = document;
        this._selectedSheetFrames.clear();
        this._lastSheetFrame = null;
        if (!document) {
            return;
        }

        const definition = document.GetSnapshot().definition;
        const clipName = definition?.defaultClip;
        const clipNames = GetClipNames(definition);
        this._selectedClipById.set(
            document.Id,
            clipNames.includes(clipName) ? clipName : clipNames[0] ?? null,
        );
        this._selectedStepById.set(document.Id, 0);
    }

    GetViewState() {
        const document = this._activeDocument;
        const clipName = this._GetSelectedClipName();
        const frames = document && clipName
            ? document.GetFrameSequence(clipName)
            : [];
        const invalidDurationEdit = this._invalidDurationEdit;

        return {
            document,
            clipName,
            frames,
            selectedStep: document
                ? this._selectedStepById.get(document.Id) ?? 0
                : 0,
            selectedSheetFrames: this._selectedSheetFrames,
            invalidDurationEdit,
            hasInvalidDurationEdit:
                invalidDurationEdit?.documentId === document?.Id,
        };
    }

    HasInvalidDurationEdit(documentId) {
        return this._invalidDurationEdit?.documentId === documentId;
    }

    HandleFocusOut(event) {
        const input = event.target;
        if (
            !input.matches?.('[data-role="timeline-frame-duration"]') ||
            input.dataset.cancelled === "true"
        ) {
            return;
        }
        const durationMs = Number(input.value);
        if (!Number.isFinite(durationMs) || durationMs <= 0) {
            this._RememberInvalidDurationEdit(
                input,
                "Enter a duration greater than 0 ms.",
            );
            return;
        }
        const document = this._workspace.GetDocument(input.dataset.documentId);
        if (!document) {
            return;
        }
        this._ApplyFrameDurationEdit(input, document, durationMs);
    }

    _RememberInvalidDurationEdit(input, error, documentId = input.dataset.documentId) {
        this._invalidDurationEdit = {
            documentId,
            clipName: input.dataset.clipName,
            stepIndex: Number(input.dataset.stepIndex),
            value: String(input.value),
            error,
        };
        this._timelineView.ShowFrameDurationError(input, error);
    }

    _ApplyFrameDurationEdit(input, document, durationMs) {
        const stepIndex = Number(input.dataset.stepIndex);
        const clipName = input.dataset.clipName;
        const isActiveEdit = document === this._activeDocument &&
            clipName === this._GetSelectedClipName() &&
            input.isConnected;
        try {
            if (
                this._invalidDurationEdit?.documentId === document.Id &&
                this._invalidDurationEdit.clipName === clipName &&
                this._invalidDurationEdit.stepIndex === stepIndex
            ) {
                this._invalidDurationEdit = null;
            }
            this._timelineView.ClearFrameDurationError(input);
            this._timelineView.SetDurationEditValidity(
                this._invalidDurationEdit?.documentId === this._activeDocument?.Id,
            );
            if (isActiveEdit) {
                this._timelineView.PausePreview();
            }
            document.SetFrameDuration(clipName, stepIndex, durationMs);
            if (isActiveEdit) {
                this._message = "Frame duration updated.";
                this._messageState = "";
                this._view.UpdateFrameDuration(
                    stepIndex,
                    durationMs,
                    document.GetSnapshot(),
                    document.GetFrameSequence(clipName),
                    this._message,
                );
            }
        } catch (error) {
            this._RememberInvalidDurationEdit(input, error.message, document.Id);
            this._logger?.Error("Sprite animation frame duration update failed.", error);
        }
    }

    HandleChange(event) {
        const gridControl = event.target.closest("[data-grid-field]");
        if (gridControl && this._activeDocument) {
            this._SetGridField(gridControl.dataset.gridField, Number(gridControl.value));
            return true;
        }
        const control = event.target.closest("[data-change]");
        if (!control || !this._activeDocument || control.dataset.change !== "loop") {
            return false;
        }
        const clipName = this._GetSelectedClipName();
        try {
            this._timelineView.PausePreview();
            this._activeDocument.SetLoop(clipName, control.checked);
            this._setMessage("Changes applied.");
        } catch (error) {
            this._handleError(error);
        }
        return true;
    }

    HandleDragStart(event) {
        if (event.target.closest(
            '[data-action="delete-frame"], [data-action="edit-frame-duration"], [data-role="timeline-frame-duration"]',
        )) {
            event.preventDefault();
            return;
        }
        const frame = event.target.closest("[data-step-index]");
        if (!frame || !this._activeDocument) {
            return;
        }
        event.dataTransfer?.setData(
            "text/plain",
            JSON.stringify({ documentId: this._activeDocument.Id, stepIndex: Number(frame.dataset.stepIndex) }),
        );
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
        }
    }

    HandleDragOver(event) {
        const target = event.target.closest(".sprite-animation-frame");
        this._ClearDropTarget(target);
        if (!target) {
            return;
        }
        event.preventDefault();
        target.dataset.dropTarget = "true";
    }

    HandleDragEnd() {
        this._ClearDropTarget();
    }

    HandleDrop(event) {
        const target = event.target.closest(".sprite-animation-frame");
        this._ClearDropTarget();
        if (!target || !this._activeDocument) {
            return;
        }
        event.preventDefault();
        try {
            const dragged = JSON.parse(event.dataTransfer?.getData("text/plain") ?? "null");
            if (dragged?.documentId !== this._activeDocument.Id) {
                return;
            }
            const clipName = this._GetSelectedClipName();
            const fromIndex = dragged.stepIndex;
            const toIndex = Number(target.dataset.stepIndex);
            this._AdjustInvalidDurationEditStepForMove(
                this._activeDocument.Id,
                clipName,
                fromIndex,
                toIndex,
            );
            this._timelineView.PausePreview();
            this._activeDocument.MoveFrame(
                clipName,
                fromIndex,
                toIndex,
            );
            this._selectedStepById.set(this._activeDocument.Id, toIndex);
            this._onRender();
        } catch (error) {
            this._handleError(error);
        }
    }

    _ClearDropTarget(exceptTarget = null) {
        for (const frame of this._root.querySelectorAll(
            '.sprite-animation-frame[data-drop-target="true"]',
        )) {
            if (frame !== exceptTarget) {
                delete frame.dataset.dropTarget;
            }
        }
    }

    _AdjustInvalidDurationEditStepForMove(documentId, clipName, fromIndex, toIndex) {
        const edit = this._invalidDurationEdit;
        if (edit?.documentId === documentId && edit.clipName === clipName) {
            if (edit.stepIndex === fromIndex) {
                edit.stepIndex = toIndex;
            } else if (fromIndex < toIndex && edit.stepIndex > fromIndex && edit.stepIndex <= toIndex) {
                edit.stepIndex -= 1;
            } else if (fromIndex > toIndex && edit.stepIndex >= toIndex && edit.stepIndex < fromIndex) {
                edit.stepIndex += 1;
            }
        }
    }

    HandleKeyDown(event) {
        if (this._HandleDurationInputKeyDown(event)) {
            return;
        }
        if (!event.ctrlKey && !event.metaKey) {
            this._HandleTimelineNavigationKeyDown(event);
            return;
        }
        this._HandleEditorShortcutKeyDown(event);
    }

    _HandleDurationInputKeyDown(event) {
        const target = event.target;
        if (target.matches?.('[data-role="timeline-frame-duration"]')) {
            if (event.key === "Enter") {
                event.preventDefault();
                target.blur();
            } else if (event.key === "Escape") {
                event.preventDefault();
                target.dataset.cancelled = "true";
                if (
                    this._invalidDurationEdit?.documentId === target.dataset.documentId &&
                    this._invalidDurationEdit.clipName === target.dataset.clipName &&
                    this._invalidDurationEdit.stepIndex === Number(target.dataset.stepIndex)
                ) {
                    this._invalidDurationEdit = null;
                }
                this._timelineView.SetDurationEditValidity(
                    this._invalidDurationEdit?.documentId === this._activeDocument?.Id,
                );
                this._timelineView.CancelFrameDurationEdit(target);
            }
            return true;
        }
        return false;
    }

    _HandleTimelineNavigationKeyDown(event) {
        const target = event.target;
        const frameButton = target.closest?.(
            '[data-action="select-timeline-frame"]',
        );
        if (
            (frameButton || target === this._root.querySelector(".sprite-animation-track")) &&
            (event.key === "ArrowLeft" || event.key === "ArrowRight")
        ) {
            event.preventDefault();
            const frames = this._activeDocument?.GetFrameSequence(
                this._GetSelectedClipName(),
            ) ?? [];
            const currentStep = Number(frameButton?.dataset.stepIndex ??
                this._selectedStepById.get(this._activeDocument?.Id) ?? 0);
            const direction = event.key === "ArrowRight" ? 1 : -1;
            const nextStep = Math.max(0, Math.min(frames.length - 1, currentStep + direction));
            this._SelectTimelineStep(nextStep);
            return;
        }
        if (
            event.code === "Space" &&
            (
                target === this._root.querySelector(".sprite-animation-track") ||
                frameButton ||
                target.matches?.('[data-role="animation-preview"]')
            )
        ) {
            event.preventDefault();
            this._timelineView.TogglePreviewPlayback();
        }
    }

    _HandleEditorShortcutKeyDown(event) {
        const target = event.target;
        if (
            target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            target instanceof HTMLSelectElement
        ) {
            return;
        }
        if (event.key.toLowerCase() === "s") {
            event.preventDefault();
            void this._SaveActiveDocument();
        } else if (event.key.toLowerCase() === "z") {
            event.preventDefault();
            if (event.shiftKey) {
                this._activeDocument?.Redo();
            } else {
                this._activeDocument?.Undo();
            }
        } else if (event.key.toLowerCase() === "y") {
            event.preventDefault();
            this._activeDocument?.Redo();
        }
    }

    _SelectTimelineStep(stepIndex) {
        const document = this._activeDocument;
        if (!document) {
            return;
        }
        const frames = document.GetFrameSequence(this._GetSelectedClipName());
        if (frames.length === 0) {
            return;
        }
        const nextStep = Math.max(0, Math.min(frames.length - 1, stepIndex));
        this._selectedStepById.set(document.Id, nextStep);
        this._view.UpdateTimelineSelection(nextStep);
        this._root.querySelector(
            `[data-action="select-timeline-frame"][data-step-index="${nextStep}"]`,
        )?.focus();
    }

    _RunClipAction(action, button, document, clipName) {
        const clipAction = this._RunClipDefinitionAction(
            action,
            button,
            document,
            clipName,
        );
        if (clipAction !== ACTION_NOT_HANDLED) {
            return clipAction;
        }
        return this._RunFrameAction(action, button, document, clipName);
    }

    _RunClipDefinitionAction(action, button, document, clipName) {
        switch (action) {
            case "add-clip": {
                const input = this._root.querySelector(
                    '[data-role="new-clip-name"]',
                );
                const name = document.AddClip(input?.value ?? "");
                this._selectedClipById.set(document.Id, name);
                this._selectedStepById.set(document.Id, 0);
                input.value = "";
                return true;
            }
            case "select-clip":
                this._selectedClipById.set(document.Id, button.dataset.clipName);
                this._selectedStepById.set(document.Id, 0);
                return true;
            case "rename-clip": {
                const input = this._root.querySelector('[data-role="clip-name"]');
                const nextName = input?.value ?? "";
                document.RenameClip(clipName, nextName);
                this._selectedClipById.set(document.Id, nextName.trim());
                if (
                    this._invalidDurationEdit?.documentId === document.Id &&
                    this._invalidDurationEdit.clipName === clipName
                ) {
                    this._invalidDurationEdit.clipName = nextName.trim();
                }
                return true;
            }
            case "delete-clip":
                return this._DeleteClip(document, clipName);
            default:
                return ACTION_NOT_HANDLED;
        }
    }

    _DeleteClip(document, clipName) {
        const frames = document.GetFrameSequence(clipName);
        const hasTriggers = frames.some(
            (frame) => GetFrameTriggers(frame).length > 0,
        );
        if (
            hasTriggers &&
            !globalThis.confirm(
                "This clip contains gameplay actions. Delete the clip and its actions?",
            )
        ) {
            return false;
        }
        if (
            this._invalidDurationEdit?.documentId === document.Id &&
            this._invalidDurationEdit.clipName === clipName
        ) {
            this._invalidDurationEdit = null;
        }
        this._timelineView.SetDurationEditValidity(
            this._invalidDurationEdit?.documentId === document.Id,
        );
        document.DeleteClip(clipName);
        const definition = document.GetSnapshot().definition;
        this._selectedClipById.set(
            document.Id,
            definition.defaultClip ?? GetClipNames(definition)[0] ?? null,
        );
        this._selectedStepById.set(document.Id, 0);
        return true;
    }

    _RunFrameAction(action, button, document, clipName) {
        switch (action) {
            case "add-frames": {
                this._timelineView.PausePreview();
                const clip = this._RequireSelectedClip();
                const frameIndices = [...this._selectedSheetFrames]
                    .sort((a, b) => a - b);
                const selectedStep = this._selectedStepById.get(document.Id) ?? null;
                document.AddFrames(clip, frameIndices, selectedStep);
                this._selectedSheetFrames.clear();
                this._selectedStepById.set(
                    document.Id,
                    document.GetFrameSequence(clip).length - 1,
                );
                return true;
            }
            case "delete-frame":
                return this._RemoveFrame(document, clipName, button);
            case "set-duration": {
                this._timelineView.PausePreview();
                const input = this._root.querySelector(
                    '[data-role="frame-duration"]',
                );
                document.SetFrameDuration(
                    clipName,
                    this._selectedStepById.get(document.Id) ?? 0,
                    Number(input?.value),
                );
                return true;
            }
            default:
                return ACTION_NOT_HANDLED;
        }
    }

    _RunTimelineAction(action, button, document) {
        switch (action) {
            case "preview-toggle":
                this._timelineView.TogglePreviewPlayback();
                return true;
            case "preview-stop":
                this._timelineView.StopPreview();
                return true;
            case "timeline-scroll-left":
                this._timelineView.ScrollTimeline(-1);
                return true;
            case "timeline-scroll-right":
                this._timelineView.ScrollTimeline(1);
                return true;
            case "timeline-zoom-in":
            case "timeline-zoom-out":
            case "timeline-zoom-fit":
                this._timelineView.ZoomTimeline(action);
                return true;
            case "edit-frame-duration": {
                if (this._invalidDurationEdit?.documentId === document.Id) {
                    this._setMessage("Fix or cancel the invalid frame duration first.", "error");
                    return true;
                }
                const stepIndex = Number(button.dataset.stepIndex);
                this._selectedStepById.set(document.Id, stepIndex);
                this._view.UpdateTimelineSelection(stepIndex);
                this._timelineView.BeginFrameDurationEdit(stepIndex);
                return true;
            }
            default:
                return false;
        }
    }

    _RemoveFrame(document, clipName, button) {
        const frames = document.GetFrameSequence(clipName);
        const requestedStep = Number(button.dataset.stepIndex);
        const selectedStep = this._selectedStepById.get(document.Id) ?? 0;
        const step = button.dataset.stepIndex !== undefined &&
            Number.isSafeInteger(requestedStep) &&
            requestedStep >= 0 &&
            requestedStep < frames.length
            ? requestedStep
            : selectedStep;
        const frame = frames[step];
        const hasTriggers = GetFrameTriggers(frame).length > 0;
        if (hasTriggers && !globalThis.confirm("Remove this frame and its gameplay actions?")) {
            return false;
        }

        this._timelineView.PausePreview();
        let nextSelectedStep = selectedStep;
        if (selectedStep > step) {
            nextSelectedStep -= 1;
        } else if (selectedStep === step) {
            nextSelectedStep = Math.min(step, frames.length - 2);
        }
        this._selectedStepById.set(document.Id, Math.max(0, nextSelectedStep));
        if (
            this._invalidDurationEdit?.documentId === document.Id &&
            this._invalidDurationEdit.clipName === clipName
        ) {
            if (this._invalidDurationEdit.stepIndex === step) {
                this._invalidDurationEdit = null;
            } else if (this._invalidDurationEdit.stepIndex > step) {
                this._invalidDurationEdit.stepIndex -= 1;
            }
        }
        this._timelineView.SetDurationEditValidity(
            this._invalidDurationEdit?.documentId === document.Id,
        );
        document.RemoveFrame(clipName, step, true);
        return true;
    }

    _SelectSheetFrame(frameIndex, event) {
        if (event.shiftKey && Number.isSafeInteger(this._lastSheetFrame)) {
            const minimum = Math.min(frameIndex, this._lastSheetFrame);
            const maximum = Math.max(frameIndex, this._lastSheetFrame);
            for (let index = minimum; index <= maximum; index += 1) {
                this._selectedSheetFrames.add(index);
            }
        } else if (event.ctrlKey || event.metaKey) {
            if (this._selectedSheetFrames.has(frameIndex)) {
                this._selectedSheetFrames.delete(frameIndex);
            } else {
                this._selectedSheetFrames.add(frameIndex);
            }
            this._lastSheetFrame = frameIndex;
        } else {
            this._selectedSheetFrames = new Set([frameIndex]);
            this._lastSheetFrame = frameIndex;
        }
        this._view.UpdateSheetFrameSelection(this._selectedSheetFrames);
    }

    async _SaveActiveDocument() {
        if (!this._activeDocument) {
            return false;
        }
        return this._saveDocument(this._activeDocument);
    }

    _SetGridField(field, value) {
        const definition = this._activeDocument?.GetSnapshot().definition;
        if (!definition?.grid) {
            return;
        }
        const grid = {
            ...definition.grid,
            margin: [...(definition.grid.margin ?? [0, 0])],
            spacing: [...(definition.grid.spacing ?? [0, 0])],
        };
        if (field === "marginX") {
            grid.margin[0] = value;
        } else if (field === "marginY") {
            grid.margin[1] = value;
        } else if (field === "spacingX") {
            grid.spacing[0] = value;
        } else if (field === "spacingY") {
            grid.spacing[1] = value;
        } else {
            grid[field] = value;
        }
        this._activeDocument.SetGrid(grid);
    }

    _RequireSelectedClip() {
        const clipName = this._GetSelectedClipName();
        if (!clipName) {
            throw new Error("Select a clip before adding frames.");
        }
        return clipName;
    }

    _GetSelectedClipName() {
        return this._activeDocument
            ? this._selectedClipById.get(this._activeDocument.Id) ?? null
            : null;
    }
}
