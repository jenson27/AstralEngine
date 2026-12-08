import { GetClipNames, GetFrameTriggers } from "./sprite-animation-editor-utils.js";
import { SpriteAnimationSheetGridView } from "./sprite-animation-sheet-grid-view.js";

function CreateElement(tagName, className = "", text = "") {
    const element = document.createElement(tagName);
    if (className) {
        element.className = className;
    }
    if (text) {
        element.textContent = text;
    }
    return element;
}

function CreateButton(action, label, className = "") {
    const button = CreateElement("button", className, label);
    button.type = "button";
    button.dataset.action = action;
    return button;
}

export class SpriteAnimationEditorView {
    constructor(rootElement, { resolveEntityName = null, timelineView } = {}) {
        this._root = rootElement;
        this._resolveEntityName = resolveEntityName;
        this._state = null;
        this._sheetGridView = new SpriteAnimationSheetGridView();
        this._timelineView = timelineView;
    }

    Render(state) {
        this._sheetGridView.BeginRender();
        this._state = state;
        const snapshot = state.snapshot;
        const center = this._timelineView.Render(state);
        this._root.replaceChildren();
        const editor = CreateElement("section", "sprite-animation-editor");
        editor.setAttribute("aria-label", "Sprite animation editor");
        editor.append(this._RenderToolbar(state, snapshot));

        if (!snapshot) {
            editor.append(CreateElement("p", "sprite-animation-empty", "Double-click a registered sprite animation in Asset Browser to edit it."));
            this._root.append(editor);
            return;
        }

        this._RenderNotices(editor, state, snapshot);
        if (this._RenderLoadError(editor, snapshot)) {
            this._root.append(editor);
            return;
        }

        this._RenderAnimationLayout(editor, state, snapshot, center);
        this._root.append(editor);
        this._sheetGridView.AfterRender();
        this._timelineView.AfterRender();
    }

    _RenderToolbar(state, snapshot) {
        const toolbar = CreateElement("header", "sprite-animation-toolbar");
        const heading = CreateElement("h1", "sprite-animation-title", snapshot?.title ?? "Sprite Animation");
        if (snapshot?.isDraft) {
            const draftName = CreateElement("input", "sprite-animation-draft-name");
            draftName.type = "text";
            draftName.value = snapshot.title.replace(/\.sprite-animation\.json$/, "");
            draftName.dataset.role = "draft-name";
            draftName.setAttribute("aria-label", "Sprite animation asset name");
            toolbar.append(draftName, CreateButton("rename-draft", "Use Name"));
        }
        const undo = CreateButton("undo", "Undo");
        undo.disabled = !snapshot?.canUndo;
        const redo = CreateButton("redo", "Redo");
        redo.disabled = !snapshot?.canRedo;
        const save = CreateButton("save", snapshot?.isDraft ? "Create Asset" : "Save");
        save.disabled = !snapshot?.isDirty || Boolean(snapshot?.validationError) ||
            Boolean(state.hasInvalidDurationEdit);
        const status = CreateElement("output", "sprite-animation-status");
        status.setAttribute("aria-live", "polite");
        status.dataset.state = state.messageState;
        status.textContent = state.message || snapshot?.validationError ||
            (snapshot?.isDirty ? "Unsaved changes" : "Saved");
        toolbar.append(heading, undo, redo, save, status);
        return toolbar;
    }

    _RenderNotices(editor, state, snapshot) {
        if (state.conflict) {
            const conflictPanel = CreateElement("section", "sprite-animation-conflict");
            conflictPanel.append(CreateElement(
                "p",
                "",
                state.conflict.canOverwrite
                    ? "This file changed outside the editor."
                    : "The asset manifest entry changed. Save or discard the scene before retrying, or rename this draft if its ID is in use.",
            ));
            conflictPanel.append(CreateButton("reload-latest", "Reload latest file"));
            if (state.conflict.canOverwrite) {
                conflictPanel.append(CreateButton("overwrite-latest", "Overwrite with editor version"));
            }
            editor.append(conflictPanel);
        }

        if (snapshot.isDraft) {
            editor.append(CreateElement(
                "p",
                "sprite-animation-draft-notice",
                "This is a new draft. Create Asset writes the animation file and registers it in the project.",
            ));
        }
    }

    _RenderLoadError(editor, snapshot) {
        if (snapshot.parseError || !snapshot.definition) {
            const errorPanel = CreateElement("section", "sprite-animation-error");
            errorPanel.append(
                CreateElement("h2", "", "Animation data could not be opened"),
                CreateElement("p", "", snapshot.validationError ?? "Invalid JSON."),
                CreateButton("reload-latest", "Reload file"),
            );
            editor.append(errorPanel);
            return true;
        }
        return false;
    }

    _RenderAnimationLayout(editor, state, snapshot, center) {
        const definition = snapshot.definition;
        const { clipName, frames, selectedStep, texture, selectedSheetFrames } = state;
        const selectedClip = Object.hasOwn(
            definition.clips && typeof definition.clips === "object" && !Array.isArray(definition.clips)
                ? definition.clips
                : {},
            clipName,
        )
            ? definition.clips[clipName]
            : null;
        const selectedFrame = frames[selectedStep] ?? frames[0] ?? null;
        const layout = CreateElement("div", "sprite-animation-layout");

        const left = CreateElement("aside", "sprite-animation-sidebar");
        left.append(this._sheetGridView.Render({
            documentId: snapshot.id,
            definition,
            texture,
            selectedFrames: selectedSheetFrames,
        }));
        left.append(this._RenderClipList(definition, clipName));


        const inspector = this._RenderInspector(
            definition,
            clipName,
            selectedClip,
            selectedFrame,
            selectedStep,
        );
        layout.append(left, center, inspector);
        editor.append(layout);
    }

    UpdateSheetFrameSelection(selectedSheetFrames) {
        this._sheetGridView.UpdateSelection(selectedSheetFrames);
    }

    UpdateTimelineSelection(selectedStep) {
        const state = this._state;
        if (!state?.snapshot?.definition) {
            return;
        }

        const frames = state.frames ?? [];
        const nextStep = Number.isSafeInteger(selectedStep) &&
            selectedStep >= 0 && selectedStep < frames.length
            ? selectedStep
            : 0;
        state.selectedStep = nextStep;

        for (const button of this._root.querySelectorAll(
            '[data-action="select-timeline-frame"]',
        )) {
            button.setAttribute(
                "aria-pressed",
                String(Number(button.dataset.stepIndex) === nextStep),
            );
        }
        const definition = state.snapshot.definition;
        const clips = definition.clips &&
            typeof definition.clips === "object" &&
            !Array.isArray(definition.clips)
            ? definition.clips
            : {};
        const selectedClip = Object.hasOwn(clips, state.clipName)
            ? clips[state.clipName]
            : null;
        const selectedFrame = frames[nextStep] ?? frames[0] ?? null;
        const inspector = this._root.querySelector(".sprite-animation-inspector");
        inspector?.replaceWith(this._RenderInspector(
            definition,
            state.clipName,
            selectedClip,
            selectedFrame,
            nextStep,
        ));

        this._timelineView.UpdateSelection(nextStep);
    }

    UpdateFrameDuration(stepIndex, durationMs, snapshot, frames, message) {
        this._state.snapshot = snapshot;
        this._state.frames = frames;
        this._timelineView.UpdateFrameDuration(stepIndex, durationMs, snapshot, frames, message);
    }

    Dispose() {
        this._timelineView.Dispose();
        this._sheetGridView.Dispose();
        this._root.replaceChildren();
    }

    _RenderClipList(definition, selectedClipName) {
        const section = CreateElement("section", "sprite-animation-clips");
        section.append(CreateElement("h2", "", "Clips"));
        const addRow = CreateElement("div", "sprite-animation-add-clip");
        const nameInput = CreateElement("input");
        nameInput.type = "text";
        nameInput.placeholder = "New clip name";
        nameInput.dataset.role = "new-clip-name";
        nameInput.setAttribute("aria-label", "New clip name");
        addRow.append(nameInput, CreateButton("add-clip", "Add"));
        section.append(addRow);
        const list = CreateElement("div", "sprite-animation-clip-list");
        for (const name of GetClipNames(definition)) {
            const button = CreateButton("select-clip", name, "sprite-animation-clip");
            button.dataset.clipName = name;
            button.setAttribute("aria-pressed", String(name === selectedClipName));
            list.append(button);
        }
        section.append(list);
        return section;
    }

    _RenderInspector(definition, clipName, clip, frame, stepIndex) {
        const section = CreateElement("aside", "sprite-animation-inspector");
        section.append(CreateElement("h2", "", "Properties"));

        const routing = CreateElement("section", "sprite-animation-inspector-group");
        routing.append(CreateElement("h3", "", "Animation routing"));
        const defaultLabel = CreateElement("label", "sprite-animation-field", "Default clip");
        const defaultSelect = CreateElement("select");
        defaultSelect.dataset.change = "default-clip";
        for (const name of GetClipNames(definition)) {
            const option = CreateElement("option", "", name);
            option.value = name;
            option.selected = definition.defaultClip === name;
            defaultSelect.append(option);
        }
        defaultLabel.append(defaultSelect);
        routing.append(
            defaultLabel,
            CreateElement(
                "p",
                "sprite-animation-help",
                "Used when the animator starts or returns to default. Named gameplay events use the mappings below; unmapped events do not use this setting.",
            ),
            this._RenderEventMappings(definition),
        );
        section.append(routing);

        if (!clip) {
            section.append(CreateElement("p", "sprite-animation-muted", "Select or create a clip."));
            return section;
        }

        const clipGroup = CreateElement("section", "sprite-animation-inspector-group");
        clipGroup.append(CreateElement("h3", "", "Selected clip"));
        const name = CreateElement("label", "sprite-animation-field", "Clip name");
        const nameInput = CreateElement("input");
        nameInput.value = clipName;
        nameInput.dataset.role = "clip-name";
        name.append(nameInput, CreateButton("rename-clip", "Rename"));

        const loopLabel = CreateElement("label", "sprite-animation-checkbox", "Loop");
        const loop = CreateElement("input");
        loop.type = "checkbox";
        loop.checked = clip.loop === true;
        loop.dataset.change = "loop";
        loopLabel.prepend(loop);
        clipGroup.append(
            name,
            loopLabel,
            CreateButton("delete-clip", "Delete clip", "sprite-animation-danger"),
        );
        section.append(clipGroup);

        if (frame) {
            const frameGroup = CreateElement("section", "sprite-animation-inspector-group");
            frameGroup.append(CreateElement("h3", "", "Selected frame"));
            const durationLabel = CreateElement("label", "sprite-animation-field", "Frame duration (ms)");
            const duration = CreateElement("input");
            duration.type = "number";
            duration.min = "0.001";
            duration.step = "any";
            duration.value = String(frame.durationMs);
            duration.dataset.role = "frame-duration";
            durationLabel.append(duration, CreateButton("set-duration", "Apply"));
            frameGroup.append(
                durationLabel,
                this._RenderFrameActions(frame),
            );
            section.append(frameGroup);
        }
        section.dataset.selectedStep = String(stepIndex);
        return section;
    }

    _RenderEventMappings(definition) {
        const section = CreateElement("section", "sprite-animation-events");
        section.append(CreateElement("h4", "", "Gameplay event → clip"));
        section.append(CreateElement(
            "p",
            "sprite-animation-help",
            "When gameplay sends an event, its mapped clip plays. Frame actions run when playback enters a frame.",
        ));
        for (const [eventName, clipName] of Object.entries(definition.eventToClip ?? {})) {
            const row = CreateElement("div", "sprite-animation-event-row");
            row.dataset.eventName = eventName;
            const prompt = CreateElement(
                "span",
                "sprite-animation-event-prompt",
                `When ${eventName} occurs, play:`,
            );
            const controls = CreateElement("div", "sprite-animation-event-controls");
            const select = CreateElement("select");
            select.dataset.eventName = eventName;
            select.dataset.change = "event-clip";
            select.setAttribute("aria-label", `Clip to play when ${eventName} occurs`);
            for (const name of GetClipNames(definition)) {
                const option = CreateElement("option", "", name);
                option.value = name;
                option.selected = clipName === name;
                select.append(option);
            }
            const remove = CreateButton("remove-event", "×", "sprite-animation-icon-button");
            remove.setAttribute("aria-label", `Remove ${eventName} event mapping`);
            controls.append(select, remove);
            row.append(prompt, controls);
            section.append(row);
        }
        const addRow = CreateElement("div", "sprite-animation-event-add");
        const eventLabel = CreateElement("label", "sprite-animation-event-field", "Event name");
        const eventInput = CreateElement("input");
        eventInput.type = "text";
        eventInput.dataset.role = "new-event-name";
        eventLabel.append(eventInput);
        const clipLabel = CreateElement("label", "sprite-animation-event-field", "Clip to play");
        const target = CreateElement("select");
        target.dataset.role = "new-event-clip";
        for (const name of GetClipNames(definition)) {
            const option = CreateElement("option", "", name);
            option.value = name;
            target.append(option);
        }
        clipLabel.append(target);
        addRow.append(eventLabel, clipLabel, CreateButton("add-event", "Add"));
        section.append(addRow);
        return section;
    }

    _RenderFrameActions(frame) {
        const section = CreateElement("section", "sprite-animation-frame-actions");
        section.append(CreateElement("h4", "", "Frame actions"));
        const triggers = GetFrameTriggers(frame);
        if (triggers.length === 0) {
            section.append(CreateElement(
                "p",
                "sprite-animation-muted",
                "No actions are assigned to this frame.",
            ));
            return section;
        }

        for (const trigger of triggers) {
            const card = CreateElement("article", "sprite-animation-action-card");
            card.append(
                CreateElement(
                    "h5",
                    "",
                    typeof trigger?.action === "string" && trigger.action
                        ? trigger.action
                        : "Unnamed action",
                ),
                CreateElement(
                    "p",
                    "sprite-animation-help",
                    "Runs when playback enters this frame. Game code defines what the action does.",
                ),
                this._RenderActionPayload(trigger?.payload),
            );
            section.append(card);
        }
        return section;
    }

    _RenderActionPayload(payload) {
        const isRecord = payload !== null && typeof payload === "object" && !Array.isArray(payload);
        const entries = isRecord ? Object.entries(payload) : [];
        if (payload == null || (isRecord && entries.length === 0)) {
            return CreateElement("p", "sprite-animation-muted", "No payload.");
        }

        if (!this._IsSimpleActionPayload(entries)) {
            const details = CreateElement("details", "sprite-animation-payload-details");
            details.append(CreateElement("summary", "", "Payload details"));
            details.append(CreateElement("pre", "", JSON.stringify(payload, null, 2)));
            return details;
        }

        return this._RenderSimpleActionPayload(entries);
    }

    _IsSimpleActionPayload(entries) {
        return entries.length > 0 && entries.length <= 4 && entries.every(
            ([, value]) =>
                value === null ||
                typeof value === "number" ||
                typeof value === "boolean" ||
                (typeof value === "string" && value.length <= 64),
        );
    }

    _RenderSimpleActionPayload(entries) {
        const list = CreateElement("dl", "sprite-animation-action-payload");
        for (const [key, value] of entries) {
            const label = key
                .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
                .replace(/[_-]+/g, " ")
                .replace(/\b\w/g, (letter) => letter.toUpperCase())
                .replace(/\bId\b/g, "ID");
            let displayValue = value === null ? "null" : String(value);
            if (/EntityId$/i.test(key) && typeof value === "string") {
                const entityName = this._resolveEntityName?.(value);
                if (entityName) {
                    displayValue = `${entityName} (${value})`;
                }
            }
            list.append(
                CreateElement("dt", "", label),
                CreateElement("dd", "", displayValue),
            );
        }
        return list;
    }


}
