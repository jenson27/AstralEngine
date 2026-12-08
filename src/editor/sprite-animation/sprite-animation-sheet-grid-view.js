import { GetSpriteSheetGridRows } from "../../graphics/sprite-animation-asset.js";
import { DrawSpriteFrame } from "./sprite-animation-frame-renderer.js";

const SPRITE_SHEET_ROW_HEIGHT = 96;
const SPRITE_SHEET_OVERSCAN_ROWS = 2;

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

export class SpriteAnimationSheetGridView {
    constructor() {
        this._scrollTop = 0;
        this._documentId = null;
        this._viewport = null;
        this._spacer = null;
        this._metrics = null;
        this._visibleRange = null;
        this._focusedFrame = 0;
        this._frameButtons = new Map();
        this._selectedFrames = new Set();
        this._section = null;
        this._addButton = null;
        this._frameObserver = typeof IntersectionObserver === "function"
            ? new IntersectionObserver((entries) => this._DrawVisibleFrames(entries))
            : null;
    }

    BeginRender() {
        if (this._viewport) {
            this._scrollTop = this._viewport.scrollTop;
        }
        this._frameObserver?.disconnect();
        this._viewport = null;
        this._spacer = null;
        this._metrics = null;
        this._visibleRange = null;
        this._section = null;
        this._addButton = null;
        this._frameButtons.clear();
    }

    Render({ documentId, definition, texture, selectedFrames }) {
        this.BeginRender();
        if (documentId !== this._documentId) {
            this._scrollTop = 0;
            this._focusedFrame = 0;
        }
        this._documentId = documentId;
        this._selectedFrames = selectedFrames;

        const section = CreateElement("section", "sprite-animation-sheet");
        section.append(CreateElement("h2", "", "Sprite sheet"));
        const grid = definition?.grid;
        section.append(
            CreateButton(
                "change-image",
                "Change Image…",
                "sprite-animation-change-image",
            ),
        );
        const gridSettings = CreateElement("details", "sprite-animation-grid-settings");
        gridSettings.append(
            CreateElement("summary", "", "Grid settings"),
            this._RenderGridFields(grid),
        );
        section.append(gridSettings);

        const rows = GetSpriteSheetGridRows(texture, grid);
        const frameCount = rows * (grid?.columns ?? 0);
        if (!texture?.bitmap || frameCount <= 0) {
            section.append(
                CreateElement(
                    "p",
                    "sprite-animation-muted",
                    "Sprite sheet preview is unavailable.",
                ),
            );
            this._section = section;
            return section;
        }

        section.append(CreateElement("h3", "sprite-animation-frames-heading", "Frames"));
        const viewport = CreateElement("div", "sprite-animation-sheet-grid");
        viewport.style.setProperty("--sprite-sheet-columns", grid.columns);
        viewport.setAttribute("role", "grid");
        viewport.setAttribute("aria-label", "Sprite sheet frames");
        viewport.setAttribute("aria-rowcount", String(rows));
        viewport.setAttribute("aria-colcount", String(grid.columns));
        const spacer = CreateElement("div", "sprite-animation-sheet-spacer");
        spacer.style.height = `${rows * SPRITE_SHEET_ROW_HEIGHT}px`;
        viewport.append(spacer);
        this._viewport = viewport;
        this._spacer = spacer;
        this._metrics = {
            rowCount: rows,
            frameCount,
            columns: grid.columns,
            texture,
            grid,
        };
        viewport.addEventListener("scroll", () => {
            this._scrollTop = viewport.scrollTop;
            this._RenderVisibleRows();
        });
        viewport.addEventListener("focusin", (event) => {
            const cell = event.target.closest(
                ".sprite-animation-sheet-cell[data-frame-index]",
            );
            if (cell) {
                const previousCell = this._frameButtons.get(this._focusedFrame);
                if (previousCell && previousCell !== cell) {
                    previousCell.tabIndex = -1;
                }
                cell.tabIndex = 0;
                this._focusedFrame = Number(cell.dataset.frameIndex);
            }
        });
        viewport.addEventListener("keydown", (event) =>
            this._HandleGridKeyDown(event),
        );
        this._addButton = CreateButton(
            "add-frames",
            "Add selected frames to clip",
            "sprite-animation-add-frames",
        );
        this._addButton.disabled = selectedFrames.size === 0;
        section.append(viewport, this._addButton);
        this._section = section;
        this._RenderVisibleRows();
        return section;
    }

    AfterRender() {
        if (!this._viewport) {
            return;
        }
        this._viewport.scrollTop = this._scrollTop;
        this._visibleRange = null;
        this._RenderVisibleRows();
    }

    UpdateSelection(selectedFrames) {
        this._selectedFrames = selectedFrames;
        for (const [frameIndex, button] of this._frameButtons) {
            button.setAttribute(
                "aria-pressed",
                String(selectedFrames.has(frameIndex)),
            );
        }
        if (this._addButton) {
            this._addButton.disabled = selectedFrames.size === 0;
        }
    }

    Dispose() {
        this.BeginRender();
        this._documentId = null;
        this._scrollTop = 0;
    }

    _RenderVisibleRows() {
        const viewport = this._viewport;
        const spacer = this._spacer;
        const metrics = this._metrics;
        if (!viewport || !spacer || !metrics) {
            return;
        }

        const viewportHeight = viewport.clientHeight || 192;
        const firstRow = Math.max(
            0,
            Math.floor(viewport.scrollTop / SPRITE_SHEET_ROW_HEIGHT) -
                SPRITE_SHEET_OVERSCAN_ROWS,
        );
        const endRow = Math.min(
            metrics.rowCount,
            Math.ceil(
                (viewport.scrollTop + viewportHeight) /
                    SPRITE_SHEET_ROW_HEIGHT,
            ) + SPRITE_SHEET_OVERSCAN_ROWS,
        );
        const range = `${firstRow}:${endRow}`;
        if (range === this._visibleRange) {
            return;
        }

        const activeElement = globalThis.document?.activeElement;
        const activeCell = activeElement && viewport.contains(activeElement)
            ? activeElement.closest?.(
                ".sprite-animation-sheet-cell[data-frame-index]",
            )
            : null;
        const firstFrame = firstRow * metrics.columns;
        const endFrame = Math.min(
            metrics.frameCount,
            endRow * metrics.columns,
        );
        if (
            this._focusedFrame < firstFrame ||
            this._focusedFrame >= endFrame
        ) {
            this._focusedFrame = firstFrame;
        }

        for (const canvas of spacer.querySelectorAll("canvas")) {
            this._frameObserver?.unobserve(canvas);
        }
        spacer.replaceChildren();
        this._frameButtons.clear();
        this._visibleRange = range;

        this._AppendVisibleRows(spacer, firstRow, endRow, metrics);

        if (activeCell) {
            this._frameButtons.get(this._focusedFrame)?.focus?.({
                preventScroll: true,
            });
        }
    }

    _AppendVisibleRows(spacer, firstRow, endRow, metrics) {
        for (let rowIndex = firstRow; rowIndex < endRow; rowIndex += 1) {
            const row = CreateElement("div", "sprite-animation-sheet-row");
            row.style.top = `${rowIndex * SPRITE_SHEET_ROW_HEIGHT}px`;
            row.setAttribute("role", "row");
            row.setAttribute("aria-rowindex", String(rowIndex + 1));
            for (let column = 0; column < metrics.columns; column += 1) {
                const frameIndex = rowIndex * metrics.columns + column;
                if (frameIndex >= metrics.frameCount) {
                    break;
                }
                row.append(this._CreateFrameCell(frameIndex, column));
            }
            spacer.append(row);
        }
    }

    _CreateFrameCell(frameIndex, column) {
        const cell = CreateButton(
            "select-sheet-frame",
            String(frameIndex),
            "sprite-animation-sheet-cell",
        );
        cell.dataset.frameIndex = String(frameIndex);
        cell.tabIndex = frameIndex === this._focusedFrame ? 0 : -1;
        cell.setAttribute("role", "gridcell");
        cell.setAttribute("aria-label", `Frame ${frameIndex}`);
        cell.setAttribute("aria-colindex", String(column + 1));
        cell.setAttribute(
            "aria-pressed",
            String(this._selectedFrames.has(frameIndex)),
        );
        const canvas = CreateElement("canvas");
        canvas.width = 72;
        canvas.height = 72;
        canvas.dataset.frameIndex = String(frameIndex);
        cell.prepend(canvas);
        this._ObserveFrameCanvas(canvas, frameIndex);
        this._frameButtons.set(frameIndex, cell);
        return cell;
    }

    _HandleGridKeyDown(event) {
        const cell = event.target.closest(
            ".sprite-animation-sheet-cell[data-frame-index]",
        );
        const metrics = this._metrics;
        if (!cell || !metrics) {
            return;
        }

        const frameIndex = Number(cell.dataset.frameIndex);
        let nextFrame = frameIndex;
        switch (event.key) {
            case "ArrowLeft":
                nextFrame = Math.max(0, frameIndex - 1);
                break;
            case "ArrowRight":
                nextFrame = Math.min(metrics.frameCount - 1, frameIndex + 1);
                break;
            case "ArrowUp":
                nextFrame = Math.max(0, frameIndex - metrics.columns);
                break;
            case "ArrowDown":
                nextFrame = Math.min(
                    metrics.frameCount - 1,
                    frameIndex + metrics.columns,
                );
                break;
            default:
                return;
        }

        event.preventDefault();
        this._focusedFrame = nextFrame;
        const rowIndex = Math.floor(nextFrame / metrics.columns);
        const rowTop = rowIndex * SPRITE_SHEET_ROW_HEIGHT;
        const viewportHeight = this._viewport.clientHeight || 192;
        if (rowTop < this._viewport.scrollTop) {
            this._viewport.scrollTop = rowTop;
        } else if (
            rowTop + SPRITE_SHEET_ROW_HEIGHT >
            this._viewport.scrollTop + viewportHeight
        ) {
            this._viewport.scrollTop =
                rowTop + SPRITE_SHEET_ROW_HEIGHT - viewportHeight;
        }
        this._scrollTop = this._viewport.scrollTop;
        this._RenderVisibleRows();
        this._frameButtons.get(nextFrame)?.focus?.({ preventScroll: true });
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
            input.min = field.startsWith("margin") || field.startsWith("spacing")
                ? "0"
                : "1";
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

    _ObserveFrameCanvas(canvas, frameIndex) {
        if (this._frameObserver) {
            this._frameObserver.observe(canvas);
        } else {
            DrawSpriteFrame(
                canvas,
                this._metrics.texture,
                this._metrics.grid,
                frameIndex,
                true,
            );
        }
    }

    _DrawVisibleFrames(entries) {
        for (const entry of entries) {
            if (!entry.isIntersecting || !this._section?.contains(entry.target)) {
                continue;
            }
            this._frameObserver.unobserve(entry.target);
            DrawSpriteFrame(
                entry.target,
                this._metrics.texture,
                this._metrics.grid,
                Number(entry.target.dataset.frameIndex),
                true,
            );
        }
    }
}
