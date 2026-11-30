import { GetClipNames, GetFrameTriggers } from "./sprite-animation-editor-utils.js";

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

function GetRows(texture, grid) {
    if (!texture || !grid) {
        return 0;
    }
    const marginY = Array.isArray(grid.margin) ? grid.margin[1] : 0;
    const spacingY = Array.isArray(grid.spacing) ? grid.spacing[1] : 0;
    if (
        !Number.isSafeInteger(grid.frameHeight) || grid.frameHeight <= 0 ||
        !Number.isSafeInteger(grid.columns) || grid.columns <= 0 ||
        !Number.isFinite(marginY) || !Number.isFinite(spacingY)
    ) {
        return 0;
    }
    return Math.floor(
        (texture.height - marginY * 2 + spacingY) /
            (grid.frameHeight + spacingY),
    );
}

function GetFrameRect(texture, grid, frameIndex) {
    const columns = grid?.columns;
    if (
        !texture || !grid || !Number.isSafeInteger(frameIndex) || frameIndex < 0 ||
        !Number.isSafeInteger(columns) || columns <= 0 ||
        !Number.isSafeInteger(grid.frameWidth) || grid.frameWidth <= 0 ||
        !Number.isSafeInteger(grid.frameHeight) || grid.frameHeight <= 0
    ) {
        return null;
    }
    const margin = Array.isArray(grid.margin) ? grid.margin : [0, 0];
    const spacing = Array.isArray(grid.spacing) ? grid.spacing : [0, 0];
    const rect = {
        x: margin[0] + (frameIndex % columns) * (grid.frameWidth + spacing[0]),
        y: margin[1] + Math.floor(frameIndex / columns) * (grid.frameHeight + spacing[1]),
        width: grid.frameWidth,
        height: grid.frameHeight,
    };
    return rect.x + rect.width <= texture.width && rect.y + rect.height <= texture.height
        ? rect
        : null;
}

export class SpriteAnimationEditorView {
    constructor(rootElement) {
        this._root = rootElement;
        this._state = null;
        this._resizeObserver = typeof ResizeObserver === "function"
            ? new ResizeObserver(() => this._DrawPreview())
            : null;
        this._resizeObserver?.observe(this._root);
    }

    Render(state) {
        this._state = state;
        const snapshot = state.snapshot;
        this._root.replaceChildren();
        const editor = CreateElement("section", "sprite-animation-editor");
        editor.setAttribute("aria-label", "Sprite animation editor");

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
        save.disabled = !snapshot?.isDirty || Boolean(snapshot?.validationError);
        const status = CreateElement("output", "sprite-animation-status");
        status.setAttribute("aria-live", "polite");
        status.dataset.state = state.messageState;
        status.textContent = state.message || snapshot?.validationError ||
            (snapshot?.isDirty ? "Unsaved changes" : "Saved");
        toolbar.append(heading, undo, redo, save, status);
        editor.append(toolbar);

        if (!snapshot) {
            editor.append(CreateElement("p", "sprite-animation-empty", "Double-click a registered sprite animation in Asset Browser to edit it."));
            this._root.append(editor);
            return;
        }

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

        if (snapshot.parseError || !snapshot.definition) {
            const errorPanel = CreateElement("section", "sprite-animation-error");
            errorPanel.append(
                CreateElement("h2", "", "Animation data could not be opened"),
                CreateElement("p", "", snapshot.validationError ?? "Invalid JSON."),
                CreateButton("reload-latest", "Reload file"),
            );
            editor.append(errorPanel);
            this._root.append(editor);
            return;
        }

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
        left.append(this._RenderSpriteSheet(definition, texture, selectedSheetFrames));
        left.append(this._RenderClipList(definition, clipName));

        const center = CreateElement("div", "sprite-animation-center");
        const preview = CreateElement("section", "sprite-animation-preview");
        preview.append(CreateElement("h2", "", "Preview"));
        const previewCanvas = CreateElement("canvas", "sprite-animation-preview-canvas");
        previewCanvas.dataset.role = "animation-preview";
        const previewMessage = CreateElement("p", "sprite-animation-preview-message");
        previewMessage.textContent = snapshot.validationError ??
            (selectedFrame ? `Frame ${selectedFrame.frame}` : "Select a clip frame to preview.");
        preview.append(previewCanvas, previewMessage);
        center.append(preview);
        center.append(this._RenderTimeline(clipName, frames, selectedStep, texture, definition.grid));

        const inspector = this._RenderInspector(
            definition,
            clipName,
            selectedClip,
            selectedFrame,
            selectedStep,
        );
        layout.append(left, center, inspector);
        editor.append(layout);
        this._root.append(editor);
        this._DrawPreview();
    }

    Dispose() {
        this._resizeObserver?.disconnect();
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

    _RenderSpriteSheet(definition, texture, selectedSheetFrames) {
        const section = CreateElement("section", "sprite-animation-sheet");
        section.append(CreateElement("h2", "", "Sprite sheet"));
        const grid = definition.grid;
        section.append(CreateButton("change-image", "Change Image…", "sprite-animation-change-image"));
        const gridSettings = CreateElement("details", "sprite-animation-grid-settings");
        gridSettings.append(
            CreateElement("summary", "", "Grid settings"),
            this._RenderGridFields(grid),
        );
        section.append(gridSettings);
        const rows = GetRows(texture, grid);
        const frameCount = rows * (grid?.columns ?? 0);
        if (!texture?.bitmap || frameCount <= 0) {
            section.append(CreateElement("p", "sprite-animation-muted", "Sprite sheet preview is unavailable."));
            return section;
        }
        section.append(CreateElement("h3", "sprite-animation-frames-heading", "Frames"));
        const cells = CreateElement("div", "sprite-animation-sheet-grid");
        cells.style.setProperty("--sprite-sheet-columns", grid.columns);
        for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
            const cell = CreateButton("select-sheet-frame", String(frameIndex), "sprite-animation-sheet-cell");
            cell.dataset.frameIndex = String(frameIndex);
            cell.setAttribute("aria-pressed", String(selectedSheetFrames.has(frameIndex)));
            const canvas = CreateElement("canvas");
            canvas.width = 72;
            canvas.height = 72;
            cell.prepend(canvas);
            this._DrawFrame(canvas, texture, grid, frameIndex, true);
            cells.append(cell);
        }
        const add = CreateButton("add-frames", "Add selected frames to clip", "sprite-animation-add-frames");
        add.disabled = selectedSheetFrames.size === 0;
        section.append(cells, add);
        return section;
    }

    _RenderGridFields(grid = {}) {
        const section = CreateElement("fieldset", "sprite-animation-grid-fields");
        section.append(CreateElement("legend", "", "Frame grid"));
        const fields = [
            ["frameWidth", "Frame width"],
            ["frameHeight", "Frame height"],
            ["columns", "Columns"],
            ["marginX", "Margin X"],
            ["marginY", "Margin Y"],
            ["spacingX", "Spacing X"],
            ["spacingY", "Spacing Y"],
        ];
        for (const [field, label] of fields) {
            const wrapper = CreateElement("label", "sprite-animation-grid-field", label);
            const input = CreateElement("input");
            input.type = "number";
            input.step = "1";
            input.min = field.startsWith("margin") || field.startsWith("spacing") ? "0" : "1";
            input.value = field === "marginX"
                ? grid.margin?.[0] ?? 0
                : field === "marginY"
                    ? grid.margin?.[1] ?? 0
                    : field === "spacingX"
                        ? grid.spacing?.[0] ?? 0
                        : field === "spacingY"
                            ? grid.spacing?.[1] ?? 0
                            : grid[field] ?? "";
            input.dataset.gridField = field;
            input.setAttribute("aria-label", label);
            wrapper.append(input);
            section.append(wrapper);
        }
        return section;
    }

    _RenderTimeline(clipName, frames, selectedStep, texture, grid) {
        const section = CreateElement("section", "sprite-animation-timeline");
        const heading = CreateElement("div", "sprite-animation-timeline-heading");
        heading.append(
            CreateElement("h2", "", "Timeline"),
            CreateElement("span", "", clipName ?? "No clip selected"),
        );
        section.append(heading);
        const track = CreateElement("div", "sprite-animation-track");
        track.setAttribute("aria-label", "Animation frames");
        if (frames.length === 0) {
            track.append(CreateElement("p", "sprite-animation-muted", "Add frames from the sprite sheet."));
        }
        for (const [index, frame] of frames.entries()) {
            const safeFrame = frame && typeof frame === "object"
                ? frame
                : {};
            const duration = Number(safeFrame.durationMs);
            const card = CreateButton("select-timeline-frame", "", "sprite-animation-frame");
            card.dataset.stepIndex = String(index);
            card.draggable = true;
            card.setAttribute("aria-pressed", String(index === selectedStep));
            card.style.flexBasis = `${Math.max(84, Math.min(320, (Number.isFinite(duration) ? duration : 100) * 0.8))}px`;
            const image = CreateElement("canvas", "sprite-animation-frame-image");
            image.width = 72;
            image.height = 72;
            this._DrawFrame(
                image,
                texture,
                grid,
                safeFrame.frame,
                true,
            );
            card.append(
                image,
                CreateElement(
                    "span",
                    "sprite-animation-frame-number",
                    `Sheet ${Number.isSafeInteger(safeFrame.frame) ? safeFrame.frame : "?"}`,
                ),
                CreateElement(
                    "span",
                    "sprite-animation-frame-duration",
                    `${safeFrame.durationMs ?? "Invalid"} ms`,
                ),
            );
            if (GetFrameTriggers(frame).length > 0) {
                card.append(CreateElement("span", "sprite-animation-frame-trigger", "Action"));
            }
            track.append(card);
        }
        section.append(track);
        return section;
    }

    _RenderInspector(definition, clipName, clip, frame, stepIndex) {
        const section = CreateElement("aside", "sprite-animation-inspector");
        section.append(CreateElement("h2", "", "Properties"));
        if (!clip) {
            section.append(CreateElement("p", "sprite-animation-muted", "Select or create a clip."));
            return section;
        }

        const name = CreateElement("label", "sprite-animation-field", "Clip name");
        const nameInput = CreateElement("input");
        nameInput.value = clipName;
        nameInput.dataset.role = "clip-name";
        name.append(nameInput, CreateButton("rename-clip", "Rename"));
        section.append(name);

        const loopLabel = CreateElement("label", "sprite-animation-checkbox", "Loop");
        const loop = CreateElement("input");
        loop.type = "checkbox";
        loop.checked = clip.loop === true;
        loop.dataset.change = "loop";
        loopLabel.prepend(loop);
        section.append(loopLabel);

        const defaultLabel = CreateElement("label", "sprite-animation-field", "Default clip");
        const defaultSelect = CreateElement("select");
        defaultSelect.dataset.change = "default-clip";
        for (const nameOption of GetClipNames(definition)) {
            const option = CreateElement("option", "", nameOption);
            option.value = nameOption;
            option.selected = definition.defaultClip === nameOption;
            defaultSelect.append(option);
        }
        defaultLabel.append(defaultSelect);
        section.append(defaultLabel);

        section.append(this._RenderEventMappings(definition));
        section.append(CreateButton("delete-clip", "Delete clip", "sprite-animation-danger"));
        if (frame) {
            const durationLabel = CreateElement("label", "sprite-animation-field", "Frame duration (ms)");
            const duration = CreateElement("input");
            duration.type = "number";
            duration.min = "0.001";
            duration.step = "any";
            duration.value = String(frame.durationMs);
            duration.dataset.role = "frame-duration";
            durationLabel.append(duration, CreateButton("set-duration", "Apply"));
            section.append(durationLabel, CreateButton("delete-frame", "Remove frame", "sprite-animation-danger"));
            const triggers = GetFrameTriggers(frame);
            if (triggers.length > 0) {
                section.append(CreateElement(
                    "p",
                    "sprite-animation-trigger-note",
                    `This frame carries ${triggers.length} gameplay action${triggers.length === 1 ? "" : "s"}. Actions are preserved when frames move.`,
                ));
            }
        }
        section.dataset.selectedStep = String(stepIndex);
        return section;
    }

    _RenderEventMappings(definition) {
        const section = CreateElement("section", "sprite-animation-events");
        section.append(CreateElement("h3", "", "Event mappings"));
        for (const [eventName, clipName] of Object.entries(definition.eventToClip ?? {})) {
            const row = CreateElement("div", "sprite-animation-event-row");
            const event = CreateElement("span", "sprite-animation-event-name", eventName);
            const select = CreateElement("select");
            select.dataset.eventName = eventName;
            select.dataset.change = "event-clip";
            for (const name of GetClipNames(definition)) {
                const option = CreateElement("option", "", name);
                option.value = name;
                option.selected = clipName === name;
                select.append(option);
            }
            row.append(event, select, CreateButton("remove-event", "×", "sprite-animation-icon-button"));
            row.dataset.eventName = eventName;
            section.append(row);
        }
        const addRow = CreateElement("div", "sprite-animation-event-add");
        const eventInput = CreateElement("input");
        eventInput.type = "text";
        eventInput.placeholder = "Gameplay event";
        eventInput.dataset.role = "new-event-name";
        const target = CreateElement("select");
        target.dataset.role = "new-event-clip";
        for (const name of GetClipNames(definition)) {
            const option = CreateElement("option", "", name);
            option.value = name;
            target.append(option);
        }
        addRow.append(eventInput, target, CreateButton("add-event", "Add"));
        section.append(addRow);
        return section;
    }

    _DrawPreview() {
        const canvas = this._root.querySelector('[data-role="animation-preview"]');
        const state = this._state;
        if (!canvas || !state?.snapshot) {
            return;
        }
        const frame = state.frames[state.selectedStep];
        this._DrawFrame(
            canvas,
            state.texture,
            state.snapshot.definition?.grid,
            frame?.frame,
            false,
        );
    }

    _DrawFrame(canvas, texture, grid, frameIndex, small) {
        const rectangle = canvas.getBoundingClientRect();
        const pixelRatio = globalThis.devicePixelRatio || 1;
        const width = small ? canvas.width : Math.max(1, Math.floor(rectangle.width * pixelRatio));
        const height = small ? canvas.height : Math.max(1, Math.floor(rectangle.height * pixelRatio));
        if (canvas.width !== width) {
            canvas.width = width;
        }
        if (canvas.height !== height) {
            canvas.height = height;
        }
        const context = canvas.getContext("2d");
        if (!context) {
            return;
        }
        context.clearRect(0, 0, width, height);
        const checkerSize = small ? 12 : 18 * pixelRatio;
        for (let y = 0; y < height; y += checkerSize) {
            for (let x = 0; x < width; x += checkerSize) {
                context.fillStyle = ((x / checkerSize + y / checkerSize) % 2) < 1
                    ? "#252b34"
                    : "#1a1f27";
                context.fillRect(x, y, checkerSize, checkerSize);
            }
        }
        const source = GetFrameRect(texture, grid, frameIndex);
        if (!texture?.bitmap || !source) {
            return;
        }
        const inset = small ? 5 : 28 * pixelRatio;
        const scale = Math.min(
            (width - inset * 2) / source.width,
            (height - inset * 2) / source.height,
        );
        if (!Number.isFinite(scale) || scale <= 0) {
            return;
        }
        const drawWidth = source.width * scale;
        const drawHeight = source.height * scale;
        context.imageSmoothingEnabled = false;
        context.drawImage(
            texture.bitmap,
            source.x,
            source.y,
            source.width,
            source.height,
            (width - drawWidth) / 2,
            (height - drawHeight) / 2,
            drawWidth,
            drawHeight,
        );
    }

}
