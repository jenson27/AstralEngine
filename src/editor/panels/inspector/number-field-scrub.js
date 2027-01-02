import { AstralLogger } from "../../../diagnostics/logger.js";

const DRAG_THRESHOLD_PIXELS = 3;

export function ComputeScrubbedValue(
    currentValue,
    deltaPixels,
    step,
    { shiftKey = false, altKey = false } = {},
) {
    let adjustedStep = step;
    if (shiftKey) {
        adjustedStep *= 10;
    }
    if (altKey) {
        adjustedStep *= 0.1;
    }

    return Math.round((currentValue + deltaPixels * adjustedStep) * 10000) / 10000;
}

export class InspectorNumberScrub {
    constructor() {
        this._root = null;
        this._pointer = null;
        this._interactionStyle = null;
        this._suppressedClickLabel = null;
        this._onPointerDown = (event) =>
            this._RunSafely(() => this._HandlePointerDown(event));
        this._onPointerMove = (event) =>
            this._RunSafely(() => this._HandlePointerMove(event));
        this._onPointerUp = (event) =>
            this._RunSafely(() => this._HandlePointerUp(event));
        this._onPointerCancel = (event) =>
            this._RunSafely(() => this._HandlePointerCancel(event));
        this._onLostPointerCapture = (event) =>
            this._RunSafely(() => this._HandlePointerCancel(event));
        this._onKeyDown = (event) =>
            this._RunSafely(() => this._HandleKeyDown(event));
        this._onClick = (event) =>
            this._RunSafely(() => this._HandleClick(event));
    }

    Attach(root) {
        if (!root || typeof root.addEventListener !== "function") {
            throw new TypeError("Inspector number scrub requires a root element.");
        }
        if (root === this._root) {
            return;
        }

        this.Dispose();
        this._root = root;
        root.addEventListener("pointerdown", this._onPointerDown);
        root.addEventListener("pointermove", this._onPointerMove);
        root.addEventListener("pointerup", this._onPointerUp);
        root.addEventListener("pointercancel", this._onPointerCancel);
        root.addEventListener("lostpointercapture", this._onLostPointerCapture);
        root.addEventListener("keydown", this._onKeyDown);
        root.addEventListener("click", this._onClick);
    }

    Dispose() {
        if (!this._root) {
            return;
        }

        this._CancelPointer(true);
        this._suppressedClickLabel = null;
        this._root.removeEventListener("pointerdown", this._onPointerDown);
        this._root.removeEventListener("pointermove", this._onPointerMove);
        this._root.removeEventListener("pointerup", this._onPointerUp);
        this._root.removeEventListener("pointercancel", this._onPointerCancel);
        this._root.removeEventListener(
            "lostpointercapture",
            this._onLostPointerCapture,
        );
        this._root.removeEventListener("keydown", this._onKeyDown);
        this._root.removeEventListener("click", this._onClick);
        this._root = null;
    }

    _HandlePointerDown(event) {
        this._suppressedClickLabel = null;
        if (event.button !== 0 || this._pointer) {
            return;
        }

        const label = event.target.closest(".inspector-field-label");
        if (!label || !this._root.contains(label)) {
            return;
        }

        const input = label.nextElementSibling;
        if (
            !input ||
            input.tagName !== "INPUT" ||
            input.type !== "number" ||
            input.dataset.inspectorField === undefined ||
            input.disabled
        ) {
            return;
        }

        const startValue = input.valueAsNumber;
        if (!Number.isFinite(startValue)) {
            return;
        }

        this._pointer = {
            pointerId: event.pointerId,
            label,
            input,
            startValue,
            value: startValue,
            startX: event.clientX,
            lastX: event.clientX,
            step:
                input.dataset.inspectorScrubStep === undefined
                    ? 0.01
                    : Number(input.dataset.inspectorScrubStep),
            isDragging: false,
        };
        label.setPointerCapture(event.pointerId);
    }

    _HandlePointerMove(event) {
        const pointer = this._GetPointer(event);
        if (!pointer || !Number.isFinite(event.clientX)) {
            return;
        }

        if (!pointer.isDragging) {
            if (Math.abs(event.clientX - pointer.startX) < DRAG_THRESHOLD_PIXELS) {
                pointer.lastX = event.clientX;
                return;
            }
            pointer.isDragging = true;
            pointer.input.focus({ preventScroll: true });
            this._SetInteractionStyles(pointer.label);
        }

        const deltaPixels = event.clientX - pointer.lastX;
        pointer.lastX = event.clientX;
        if (deltaPixels === 0) {
            return;
        }

        pointer.value = ComputeScrubbedValue(
            pointer.value,
            deltaPixels,
            pointer.step,
            event,
        );
        pointer.input.value = String(pointer.value);
        event.preventDefault();
    }

    _HandlePointerUp(event) {
        const pointer = this._GetPointer(event);
        if (!pointer) {
            return;
        }

        this._pointer = null;
        this._RestoreInteractionStyles();
        if (!pointer.isDragging) {
            return;
        }

        this._suppressedClickLabel = pointer.label;
        if (pointer.value !== pointer.startValue) {
            pointer.input.dispatchEvent(new Event("change", { bubbles: true }));
        }
    }

    _HandlePointerCancel(event) {
        if (this._GetPointer(event)) {
            this._CancelPointer();
        }
    }

    _HandleKeyDown(event) {
        if (event.key !== "Escape" || !this._pointer?.isDragging) {
            return;
        }

        event.preventDefault();
        this._CancelPointer(true);
    }

    _HandleClick(event) {
        const label = event.target.closest(".inspector-field-label");
        if (!this._suppressedClickLabel || label !== this._suppressedClickLabel) {
            return;
        }

        this._suppressedClickLabel = null;
        event.preventDefault();
        event.stopImmediatePropagation();
    }

    _GetPointer(event) {
        return this._pointer?.pointerId === event.pointerId
            ? this._pointer
            : null;
    }

    _CancelPointer(releaseCapture = false) {
        const pointer = this._pointer;
        if (!pointer) {
            return;
        }

        this._pointer = null;
        if (pointer.isDragging) {
            pointer.input.value = String(pointer.startValue);
        }
        this._RestoreInteractionStyles();

        if (
            releaseCapture &&
            pointer.label.hasPointerCapture?.(pointer.pointerId)
        ) {
            pointer.label.releasePointerCapture(pointer.pointerId);
        }
    }

    _SetInteractionStyles(label) {
        const body = globalThis.document?.body ?? null;
        this._interactionStyle = {
            label,
            body,
            labelCursor: label.style.cursor,
            labelUserSelect: label.style.userSelect,
            bodyCursor: body?.style.cursor,
            bodyUserSelect: body?.style.userSelect,
        };
        label.style.cursor = "ew-resize";
        label.style.userSelect = "none";
        if (body) {
            body.style.cursor = "ew-resize";
            body.style.userSelect = "none";
        }
    }

    _RestoreInteractionStyles() {
        const style = this._interactionStyle;
        if (!style) {
            return;
        }

        style.label.style.cursor = style.labelCursor;
        style.label.style.userSelect = style.labelUserSelect;
        if (style.body) {
            style.body.style.cursor = style.bodyCursor;
            style.body.style.userSelect = style.bodyUserSelect;
        }
        this._interactionStyle = null;
    }

    _RunSafely(action) {
        try {
            action();
        } catch (error) {
            this._CancelPointer();
            AstralLogger.Error("Inspector number scrub failed.", error);
        }
    }
}
