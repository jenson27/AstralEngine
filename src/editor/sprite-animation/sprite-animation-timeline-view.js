import { CreateElement } from "../ui/dom-utils.js";
import { DrawSpriteFrame } from "./sprite-animation-frame-renderer.js";
import { GetFrameTriggers } from "./sprite-animation-editor-utils.js";
import { SpriteAnimationPreviewPlayback } from "./sprite-animation-preview-playback.js";

function CreateButton(action, label, className = "") {
    const button = CreateElement("button", className, label);
    button.type = "button";
    button.dataset.action = action;
    return button;
}

export class SpriteAnimationTimelineView {
    constructor(rootElement) {
        this._root = rootElement;
        this._state = null;
        this._timelineZoom = 1;
        this._displayedPreviewStep = null;
        this._frameElements = new Map();
        this._previewPlayback = new SpriteAnimationPreviewPlayback(
            (drawPreview) => {
                this._UpdatePreviewDisplay();
                if (drawPreview) {
                    this._DrawPreview();
                }
            },
        );
        this._onTimelineScroll = () => this._UpdateTimelineNavigation();
        this._resizeObserver = typeof ResizeObserver === "function"
            ? new ResizeObserver(() => {
                this._DrawPreview();
                this._UpdateTimelineNavigation();
            })
            : null;
        this._resizeObserver?.observe(this._root);
        this._frameObserver = typeof IntersectionObserver === "function"
            ? new IntersectionObserver((entries) => {
                const state = this._state;
                const grid = state?.snapshot?.definition?.grid;
                for (const entry of entries) {
                    if (!entry.isIntersecting || !this._root.contains(entry.target)) {
                        continue;
                    }
                    this._frameObserver.unobserve(entry.target);
                    DrawSpriteFrame(
                        entry.target,
                        state.texture,
                        grid,
                        Number(entry.target.dataset.frameIndex),
                        true,
                    );
                }
            })
            : null;
    }

    Render(state) {
        this._frameObserver?.disconnect();
        this._frameElements.clear();
        const documentId = state.snapshot?.id ?? null;
        const currentClipName = state.clipName ?? null;
        const definition = state.snapshot?.definition;
        const clips = definition?.clips &&
            typeof definition.clips === "object" &&
            !Array.isArray(definition.clips)
            ? definition.clips
            : {};
        this._previewPlayback.SetAnimation({
            documentId,
            clipName: currentClipName,
            frames: state.frames ?? [],
            loopEnabled: clips[currentClipName]?.loop === true,
            hasValidationError: Boolean(state.snapshot?.validationError),
        });
        this._state = state;
        this._displayedPreviewStep = null;
        const center = CreateElement("div", "sprite-animation-center");
        const snapshot = state.snapshot;
        if (!snapshot?.definition) {
            return center;
        }

        const { clipName, frames, selectedStep, texture } = state;
        const preview = CreateElement("section", "sprite-animation-preview");
        const previewHeading = CreateElement("div", "sprite-animation-preview-heading");
        previewHeading.append(CreateElement("h2", "", "Preview"));
        const previewCanvas = CreateElement("canvas", "sprite-animation-preview-canvas");
        previewCanvas.dataset.role = "animation-preview";
        previewCanvas.tabIndex = 0;
        previewCanvas.setAttribute(
            "aria-label",
            "Animation preview. Press Space to play or pause.",
        );
        const previewMessage = CreateElement("output", "sprite-animation-preview-message");
        previewMessage.dataset.role = "preview-status";
        previewMessage.setAttribute("aria-live", "polite");
        preview.append(previewHeading, previewCanvas, previewMessage);
        center.append(preview, this._RenderTimeline(
            clipName,
            frames,
            selectedStep,
            texture,
            definition.grid,
        ));
        return center;
    }

    AfterRender() {
        this._root.querySelector(".sprite-animation-track")
            ?.addEventListener("scroll", this._onTimelineScroll, { passive: true });
        this._ApplyTimelineZoom();
        this._UpdateTimelineNavigation();
        this._UpdatePreviewDisplay();
        this._DrawPreview();
        this._RestoreInvalidDurationEdit();
    }

    UpdateSelection(selectedStep) {
        this._previewPlayback.UpdateSelection();
        this._UpdatePreviewDisplay();
        this._DrawPreview();
    }

    SetDurationEditValidity(isInvalid) {
        if (this._state) {
            this._state.hasInvalidDurationEdit = isInvalid;
        }
        const save = this._root.querySelector('[data-action="save"]');
        if (save) {
            save.disabled = !this._state?.snapshot?.isDirty ||
                Boolean(this._state?.snapshot?.validationError) || isInvalid;
        }
    }

    _RestoreInvalidDurationEdit() {
        const edit = this._state?.invalidDurationEdit;
        if (
            !edit ||
            edit.documentId !== this._state.snapshot?.id ||
            edit.clipName !== this._state.clipName
        ) {
            return;
        }
        const input = this.BeginFrameDurationEdit(edit.stepIndex);
        if (!input) {
            return;
        }
        input.value = edit.value;
        this.ShowFrameDurationError(input, edit.error);
    }

    ClearFrameDurationError(input) {
        input?.removeAttribute("aria-invalid");
        input?.parentElement
            ?.querySelector(".sprite-animation-duration-error")
            ?.remove();
    }

    Dispose() {
        this._previewPlayback.Dispose();
        this._resizeObserver?.disconnect();
        this._frameObserver?.disconnect();
        this._frameElements.clear();
    }

    TogglePreviewPlayback() {
        this._previewPlayback.Toggle();
    }

    PausePreview() {
        this._previewPlayback.Pause();
    }

    StopPreview() {
        this._previewPlayback.Stop();
    }

    ScrollTimeline(direction) {
        const track = this._root.querySelector(".sprite-animation-track");
        if (!track) {
            return;
        }
        const distance = Math.max(180, track.clientWidth * 0.75) * direction;
        if (typeof track.scrollBy === "function") {
            track.scrollBy({ left: distance, behavior: "smooth" });
        } else {
            track.scrollLeft += distance;
        }
    }

    ZoomTimeline(action) {
        const track = this._root.querySelector(".sprite-animation-track");
        if (!track) {
            return;
        }
        if (action === "timeline-zoom-in") {
            this._timelineZoom = Math.min(4, this._timelineZoom * 1.25);
        } else if (action === "timeline-zoom-out") {
            this._timelineZoom = Math.max(0.25, this._timelineZoom / 1.25);
        } else {
            const cards = [...track.querySelectorAll(".sprite-animation-frame")];
            const totalWidth = cards.reduce(
                (total, card) => total + Number(card.dataset.baseWidth),
                Math.max(0, cards.length - 1) * 6,
            );
            const availableWidth = Math.max(0, track.clientWidth - 24);
            this._timelineZoom = totalWidth > 0
                ? Math.max(0.25, Math.min(1, availableWidth / totalWidth))
                : 1;
        }
        this._ApplyTimelineZoom();
        this._UpdateTimelineNavigation();
    }

    BeginFrameDurationEdit(stepIndex) {
        const frame = this._state?.frames?.[stepIndex];
        const display = this._root.querySelector(
            `[data-action="edit-frame-duration"][data-step-index="${stepIndex}"]`,
        );
        if (!frame || !display) {
            return null;
        }
        this.ClearFrameDurationError(display);
        const input = CreateElement("input", "sprite-animation-duration-input");
        input.type = "number";
        input.min = "0.001";
        input.step = "any";
        input.value = String(frame.durationMs);
        input.dataset.role = "timeline-frame-duration";
        input.dataset.stepIndex = String(stepIndex);
        input.dataset.documentId = String(this._state.snapshot.id);
        input.dataset.clipName = this._state.clipName;
        input.setAttribute("aria-label", `Duration for frame ${stepIndex + 1} in milliseconds`);
        display.replaceWith(input);
        input.focus();
        input.select();
        return input;
    }

    CancelFrameDurationEdit(input) {
        const stepIndex = Number(input?.dataset.stepIndex);
        const frame = this._state?.frames?.[stepIndex];
        if (!frame || !input?.isConnected) {
            return;
        }
        this.ClearFrameDurationError(input);
        input.replaceWith(this._CreateFrameDurationButton(stepIndex, frame.durationMs));
    }

    ShowFrameDurationError(input, message) {
        this.SetDurationEditValidity(true);
        if (!input?.isConnected) {
            return;
        }
        input.setAttribute("aria-invalid", "true");
        let error = input.parentElement.querySelector(".sprite-animation-duration-error");
        if (!error) {
            error = CreateElement("span", "sprite-animation-duration-error");
            input.insertAdjacentElement("afterend", error);
        }
        error.textContent = message;
    }

    UpdateFrameDuration(stepIndex, durationMs, snapshot, frames, message) {
        this._state.snapshot = snapshot;
        this._state.frames = frames;
        this._previewPlayback.SetFrames(frames);
        const input = this._root.querySelector(
            `[data-role="timeline-frame-duration"][data-step-index="${stepIndex}"]`,
        );
        if (input) {
            input.replaceWith(this._CreateFrameDurationButton(stepIndex, durationMs));
        }
        this._root.querySelectorAll(".sprite-animation-duration-error")
            .forEach((error) => error.remove());
        const card = this._root.querySelector(
            `.sprite-animation-frame[data-step-index="${stepIndex}"]`,
        );
        if (card) {
            const baseWidth = Math.max(84, Math.min(320, durationMs * 0.8));
            card.dataset.baseWidth = String(baseWidth);
            this._ApplyCardZoom(card, baseWidth);
        }
        const inspectorInput = this._root.querySelector('[data-role="frame-duration"]');
        if (inspectorInput && Number(this._root.querySelector(
            ".sprite-animation-inspector",
        )?.dataset.selectedStep) === stepIndex) {
            inspectorInput.value = String(durationMs);
        }
        this._UpdateToolbar(snapshot, message);
        this._UpdatePreviewDisplay();
        this._UpdateTimelineNavigation();
    }

    _RenderTimeline(clipName, frames, selectedStep, texture, grid) {
        const section = CreateElement("section", "sprite-animation-timeline");
        const heading = CreateElement("div", "sprite-animation-timeline-heading");
        const zoomControls = CreateElement("div", "sprite-animation-zoom-controls");
        zoomControls.append(
            CreateButton("timeline-zoom-out", "−", "sprite-animation-icon-button"),
            CreateButton("timeline-zoom-in", "+", "sprite-animation-icon-button"),
            CreateButton("timeline-zoom-fit", "Fit"),
            CreateElement("output", "sprite-animation-zoom-value", "100%"),
        );
        zoomControls.children[0].setAttribute("aria-label", "Zoom timeline out");
        zoomControls.children[1].setAttribute("aria-label", "Zoom timeline in");
        zoomControls.children[0].title = "Zoom out";
        zoomControls.children[1].title = "Zoom in";
        zoomControls.children[2].title = "Fit frames in the timeline";
        const headingInfo = CreateElement("div", "sprite-animation-timeline-info");
        const playbackControls = CreateElement(
            "div",
            "sprite-animation-timeline-playback-controls",
        );
        const playButton = CreateButton(
            "preview-toggle",
            "",
            "sprite-animation-icon-button",
        );
        playButton.setAttribute("aria-label", "Play animation");
        playButton.title = "Play animation";
        const stopButton = CreateButton(
            "preview-stop",
            "",
            "sprite-animation-icon-button",
        );
        stopButton.dataset.icon = "stop";
        stopButton.setAttribute("aria-label", "Stop animation");
        stopButton.title = "Stop animation and return to the first frame";
        playbackControls.append(playButton, stopButton);
        headingInfo.append(
            CreateElement("h2", "", "Timeline"),
            CreateElement("span", "", clipName ?? "No clip selected"),
            playbackControls,
        );
        heading.append(headingInfo, zoomControls);
        const scroller = CreateElement("div", "sprite-animation-track-scroller");
        const scrollLeft = CreateButton("timeline-scroll-left", "‹", "sprite-animation-scroll-button");
        scrollLeft.setAttribute("aria-label", "Scroll timeline left");
        scrollLeft.title = "Scroll timeline left";
        const scrollRight = CreateButton("timeline-scroll-right", "›", "sprite-animation-scroll-button");
        scrollRight.setAttribute("aria-label", "Scroll timeline right");
        scrollRight.title = "Scroll timeline right";
        const track = CreateElement("div", "sprite-animation-track");
        track.setAttribute("role", "group");
        track.setAttribute("aria-label", "Animation frames. Use Left and Right Arrow to move between frames.");
        track.tabIndex = 0;
        section.append(heading);
        if (frames.length === 0) {
            track.append(CreateElement("p", "sprite-animation-muted", "Add frames from the sprite sheet."));
        }
        const previewStep = this._previewPlayback.GetDisplayStep(selectedStep);
        for (const [index, frame] of frames.entries()) {
            track.append(this._RenderTimelineFrame(
                frame,
                index,
                selectedStep,
                previewStep,
                texture,
                grid,
            ));
        }
        scroller.append(scrollLeft, track, scrollRight);
        section.append(scroller);
        return section;
    }

    _RenderTimelineFrame(frame, index, selectedStep, previewStep, texture, grid) {
        const safeFrame = frame && typeof frame === "object"
            ? frame
            : {};
        const duration = Number(safeFrame.durationMs);
        const baseWidth = Math.max(84, Math.min(
            320,
            (Number.isFinite(duration) ? duration : 100) * 0.8,
        ));
        const card = CreateElement("div", "sprite-animation-frame");
        card.dataset.stepIndex = String(index);
        card.dataset.baseWidth = String(baseWidth);
        card.dataset.previewActive = String(previewStep === index);
        card.draggable = true;
        this._ApplyCardZoom(card, baseWidth);
        const select = CreateButton(
            "select-timeline-frame",
            "",
            "sprite-animation-frame-select",
        );
        select.dataset.stepIndex = String(index);
        select.setAttribute("aria-pressed", String(index === selectedStep));
        select.setAttribute("aria-current", String(previewStep === index));
        const image = CreateElement("canvas", "sprite-animation-frame-image");
        image.width = 72;
        image.height = 72;
        image.dataset.frameIndex = String(safeFrame.frame);
        this._ObserveFrameCanvas(image, texture, grid, safeFrame.frame);
        select.append(
            image,
            CreateElement(
                "span",
                "sprite-animation-frame-number",
                `Frame ${index + 1} · Sheet ${Number.isSafeInteger(safeFrame.frame) ? safeFrame.frame : "?"}`,
            ),
        );
        const removeButton = CreateButton(
            "delete-frame",
            "",
            "sprite-animation-frame-remove",
        );
        removeButton.dataset.stepIndex = String(index);
        removeButton.dataset.icon = "close";
        removeButton.setAttribute("aria-label", `Remove frame ${index + 1}`);
        removeButton.title = `Remove frame ${index + 1}`;
        card.append(
            removeButton,
            select,
            this._CreateFrameDurationButton(index, safeFrame.durationMs),
        );
        const triggers = GetFrameTriggers(frame);
        if (triggers.length > 0) {
            const names = triggers.map((trigger) =>
                typeof trigger?.action === "string" && trigger.action
                    ? trigger.action
                    : "Action",
            );
            const badge = CreateElement(
                "span",
                "sprite-animation-frame-trigger",
                names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0],
            );
            badge.title = names.join(", ");
            badge.setAttribute("aria-label", `Frame actions: ${names.join(", ")}`);
            card.append(badge);
        }
        this._frameElements.set(index, { card, select });
        return card;
    }

    _CreateFrameDurationButton(stepIndex, durationMs) {
        const button = CreateButton(
            "edit-frame-duration",
            `${durationMs ?? "Invalid"} ms`,
            "sprite-animation-frame-duration",
        );
        button.dataset.stepIndex = String(stepIndex);
        button.setAttribute("aria-label", `Edit duration for frame ${stepIndex + 1}: ${durationMs ?? "Invalid"} milliseconds`);
        return button;
    }

    _ApplyCardZoom(card, baseWidth) {
        const width = Math.min(
            320,
            Math.max(this._timelineZoom < 1 ? 40 : 84, baseWidth * this._timelineZoom),
        );
        card.style.flexBasis = `${width}px`;
        card.style.minWidth = `${Math.min(width, this._timelineZoom < 1 ? 40 : 84)}px`;
    }

    _ApplyTimelineZoom() {
        for (const card of this._root.querySelectorAll(".sprite-animation-frame")) {
            this._ApplyCardZoom(card, Number(card.dataset.baseWidth));
        }
        const fit = this._root.querySelector('[data-action="timeline-zoom-fit"]');
        if (fit) {
            fit.title = `Fit frames in the timeline (${Math.round(this._timelineZoom * 100)}%)`;
        }
        const zoomValue = this._root.querySelector(".sprite-animation-zoom-value");
        if (zoomValue) {
            zoomValue.textContent = `${Math.round(this._timelineZoom * 100)}%`;
        }
    }

    _UpdateTimelineNavigation() {
        const track = this._root.querySelector(".sprite-animation-track");
        const left = this._root.querySelector('[data-action="timeline-scroll-left"]');
        const right = this._root.querySelector('[data-action="timeline-scroll-right"]');
        if (!track || !left || !right) {
            return;
        }
        const hasOverflow = track.scrollWidth > track.clientWidth + 1;
        left.hidden = !hasOverflow;
        right.hidden = !hasOverflow;
        left.disabled = !hasOverflow || track.scrollLeft <= 1;
        right.disabled = !hasOverflow ||
            track.scrollLeft + track.clientWidth >= track.scrollWidth - 1;
    }

    _UpdateToolbar(snapshot, message) {
        const undo = this._root.querySelector('[data-action="undo"]');
        const redo = this._root.querySelector('[data-action="redo"]');
        const save = this._root.querySelector('[data-action="save"]');
        const status = this._root.querySelector(".sprite-animation-status");
        if (undo) {
            undo.disabled = !snapshot?.canUndo;
        }
        if (redo) {
            redo.disabled = !snapshot?.canRedo;
        }
        if (save) {
            save.disabled = !snapshot?.isDirty || Boolean(snapshot?.validationError) || Boolean(this._state?.hasInvalidDurationEdit);
        }
        if (status) {
            status.dataset.state = "";
            status.textContent = message || snapshot?.validationError ||
                (snapshot?.isDirty ? "Unsaved changes" : "Saved");
        }
    }

    _UpdatePreviewDisplay() {
        const state = this._state;
        if (!state?.snapshot?.definition) {
            return;
        }
        const frames = state.frames ?? [];
        const playback = this._previewPlayback.GetState();
        const previewStep = this._previewPlayback.GetDisplayStep(state.selectedStep);
        const frame = frames[previewStep] ?? null;
        const status = this._root.querySelector('[data-role="preview-status"]');
        if (status) {
            status.textContent = this._GetPreviewStatusText(
                state,
                frames,
                playback,
                previewStep,
                frame,
            );
        }
        const toggle = this._root.querySelector('[data-action="preview-toggle"]');
        if (toggle) {
            toggle.dataset.icon = playback.isPlaying ? "pause" : "play";
            toggle.textContent = "";
            toggle.setAttribute(
                "aria-label",
                playback.isPlaying ? "Pause animation" : "Play animation",
            );
            toggle.title = playback.isPlaying ? "Pause animation" : "Play animation";
            toggle.setAttribute("aria-pressed", String(playback.isPlaying));
            toggle.disabled = frames.length === 0 || Boolean(state.snapshot.validationError);
        }
        const stop = this._root.querySelector('[data-action="preview-stop"]');
        if (stop) {
            stop.disabled = frames.length === 0 || Boolean(state.snapshot.validationError);
        }
        if (this._displayedPreviewStep !== previewStep) {
            this._SetPreviewCardActive(this._displayedPreviewStep, false);
            this._SetPreviewCardActive(previewStep, true);
            this._displayedPreviewStep = previewStep;
        }
    }

    _GetPreviewStatusText(state, frames, playback, previewStep, frame) {
        const validationError = state.snapshot.validationError;
        if (validationError !== null && validationError !== undefined) {
            return validationError;
        }
        if (!frame) {
            return "Add frames to preview the animation.";
        }

        let playbackLabel = "";
        if (playback.isPlaying) {
            playbackLabel = "Playing · ";
        } else if (playback.showPosition && !playback.completed) {
            playbackLabel = "Paused · ";
        }
        return `${playbackLabel}Frame ${previewStep + 1} of ${frames.length} · ${frame.durationMs} ms`;
    }

    _SetPreviewCardActive(stepIndex, isActive) {
        if (!Number.isSafeInteger(stepIndex) || stepIndex < 0) {
            return;
        }
        const frameElements = this._frameElements.get(stepIndex);
        if (!frameElements) {
            return;
        }
        frameElements.card.dataset.previewActive = String(isActive);
        frameElements.select.setAttribute("aria-current", String(isActive));
    }

    _ObserveFrameCanvas(canvas, texture, grid, frameIndex) {
        if (!Number.isSafeInteger(frameIndex) || frameIndex < 0) {
            return;
        }
        if (this._frameObserver) {
            this._frameObserver.observe(canvas);
        } else {
            DrawSpriteFrame(canvas, texture, grid, frameIndex, true);
        }
    }

    _DrawPreview() {
        const canvas = this._root.querySelector('[data-role="animation-preview"]');
        const state = this._state;
        if (!canvas || !state?.snapshot) {
            return;
        }
        const previewStep = this._previewPlayback.GetDisplayStep(state.selectedStep);
        const frame = state.frames[previewStep];
        DrawSpriteFrame(
            canvas,
            state.texture,
            state.snapshot.definition?.grid,
            frame?.frame,
            false,
        );
    }

}
