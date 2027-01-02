function GetDockPointerCoordinate(dockName, event) {
    return DOCK_RESIZE_CONFIG[dockName].axis === "x"
        ? event.clientX
        : event.clientY;
}

const DOCK_RESIZE_CONFIG = Object.freeze({
    left: Object.freeze({
        initial: 272,
        minimum: 192,
        maximum: 480,
        axis: "x",
        decreaseKey: "ArrowLeft",
        increaseKey: "ArrowRight",
        styleProperty: "--editor-left-dock-width",
    }),
    right: Object.freeze({
        initial: 320,
        minimum: 224,
        maximum: 480,
        axis: "x",
        decreaseKey: "ArrowRight",
        increaseKey: "ArrowLeft",
        styleProperty: "--editor-right-dock-width",
    }),
    bottom: Object.freeze({
        initial: 320,
        minimum: 192,
        maximum: 600,
        axis: "y",
        decreaseKey: "ArrowUp",
        increaseKey: "ArrowDown",
        styleProperty: "--editor-bottom-dock-height",
    }),
});
const RESIZE_HANDLE_SIZE = 6;
const MIN_VIEWPORT_WIDTH = 320;
const MIN_VIEWPORT_HEIGHT = 220;
const STACKED_LAYOUT_WIDTH = 760;

export class EditorDockResizeController {
    constructor({
        rootElement,
        workspaceElement,
        docks,
        splitters,
        initialSizes = null,
        onResizeEnd = null,
    }) {
        this._root = rootElement;
        this._workspace = workspaceElement;
        this._docks = docks;
        this._splitters = splitters;
        this._initialSizes = initialSizes;
        this._onResizeEnd = onResizeEnd;
        this._dockSizes = {
            left: DOCK_RESIZE_CONFIG.left.initial,
            right: DOCK_RESIZE_CONFIG.right.initial,
            bottom: DOCK_RESIZE_CONFIG.bottom.initial,
        };
        this._activeResize = null;
        this._resizeListenersAttached = false;
        this._onSplitterPointerDown = (event) => this._StartDockResize(event);
        this._onSplitterPointerMove = (event) => this._ResizeDock(event);
        this._onSplitterPointerEnd = (event) => this._EndDockResize(event);
        this._onSplitterKeyDown = (event) => this._HandleSplitterKeyDown(event);
        this._onWindowResize = () => this._ClampDockSizesToWorkspace();
    }

    Mount() {
        this._InitializeDockSizes();

        if (this._initialSizes && typeof this._initialSizes === "object") {
            for (const [dockName, size] of Object.entries(this._initialSizes)) {
                if (this._docks.has(dockName) && Number.isFinite(size)) {
                    this._SetDockSize(dockName, size);
                }
            }
        }

        this._AttachResizeListeners();
    }

    GetDockSizes() {
        return { ...this._dockSizes };
    }

    Dispose() {
        this._DetachResizeListeners();
    }

    _InitializeDockSizes() {
        const isStackedLayout = window.matchMedia(
            `(max-width: ${STACKED_LAYOUT_WIDTH}px)`,
        ).matches;

        const dockNames = ["left"];
        if (this._docks.has("right")) {
            dockNames.push("right");
        }
        dockNames.push("bottom");

        for (const dockName of dockNames) {
            const dockElement =
                dockName === "bottom"
                    ? this._root.querySelector(".editor-bottom-dock")
                    : this._docks.get(dockName);
            const dockBounds = dockElement.getBoundingClientRect();
            const measuredSize =
                DOCK_RESIZE_CONFIG[dockName].axis === "x"
                    ? dockBounds.width
                    : dockBounds.height;
            const size =
                (dockName !== "bottom" && isStackedLayout) ||
                measuredSize === 0
                    ? DOCK_RESIZE_CONFIG[dockName].initial
                    : measuredSize;
            this._SetDockSize(dockName, size);
        }
    }

    _ForEachResizeListener(methodName) {
        const bindings = [
            ["pointerdown", this._onSplitterPointerDown],
            ["pointermove", this._onSplitterPointerMove],
            ["pointerup", this._onSplitterPointerEnd],
            ["pointercancel", this._onSplitterPointerEnd],
            ["lostpointercapture", this._onSplitterPointerEnd],
            ["keydown", this._onSplitterKeyDown],
        ];

        for (const splitter of this._splitters.values()) {
            for (const [eventName, handler] of bindings) {
                splitter[methodName](eventName, handler);
            }
        }

        window[methodName]("resize", this._onWindowResize);
    }

    _AttachResizeListeners() {
        if (this._resizeListenersAttached) {
            return;
        }

        this._ForEachResizeListener("addEventListener");
        this._resizeListenersAttached = true;
    }

    _DetachResizeListeners() {
        if (!this._resizeListenersAttached) {
            return;
        }

        this._ForEachResizeListener("removeEventListener");
        this._activeResize = null;
        this._resizeListenersAttached = false;
    }

    _StartDockResize(event) {
        if (event.button !== 0) {
            return;
        }

        const dockName = event.currentTarget.dataset.editorSplitter;
        const splitter = this._splitters.get(dockName);

        if (!splitter) {
            return;
        }

        const coordinate = GetDockPointerCoordinate(dockName, event);
        event.preventDefault();
        this._activeResize = {
            dockName,
            pointerId: event.pointerId,
            startCoordinate: coordinate,
            startSize: this._dockSizes[dockName],
        };
        splitter.setPointerCapture(event.pointerId);
    }

    _ResizeDock(event) {
        const activeResize = this._activeResize;

        if (!activeResize || activeResize.pointerId !== event.pointerId) {
            return;
        }

        const coordinate = GetDockPointerCoordinate(
            activeResize.dockName,
            event,
        );
        const distance = coordinate - activeResize.startCoordinate;
        const direction = activeResize.dockName === "left" ? 1 : -1;
        this._SetDockSize(
            activeResize.dockName,
            activeResize.startSize + distance * direction,
        );
    }

    _EndDockResize(event) {
        if (this._activeResize?.pointerId !== event.pointerId) {
            return;
        }

        this._activeResize = null;
        this._onResizeEnd?.(this.GetDockSizes());
    }

    _HandleSplitterKeyDown(event) {
        const dockName = event.currentTarget.dataset.editorSplitter;
        const config = DOCK_RESIZE_CONFIG[dockName];

        if (!config) {
            return;
        }

        const step = event.shiftKey ? 32 : 16;
        let size = this._dockSizes[dockName];

        if (event.key === "Home") {
            size = config.minimum;
        } else if (event.key === "End") {
            size = this._GetMaximumDockSize(dockName);
        } else if (event.key === config.decreaseKey) {
            size -= step;
        } else if (event.key === config.increaseKey) {
            size += step;
        } else {
            return;
        }

        event.preventDefault();
        this._SetDockSize(dockName, size);
        this._onResizeEnd?.(this.GetDockSizes());
    }

    _ClampDockSizesToWorkspace() {
        if (
            !window.matchMedia(`(max-width: ${STACKED_LAYOUT_WIDTH}px)`).matches
        ) {
            for (const dockName of ["left", "right"]) {
                if (this._docks.has(dockName)) {
                    this._SetDockSize(dockName, this._dockSizes[dockName]);
                }
            }
        }

        this._SetDockSize("bottom", this._dockSizes.bottom);
    }

    _GetMaximumDockSize(dockName) {
        const config = DOCK_RESIZE_CONFIG[dockName];
        let availableSize;

        if (config.axis === "x") {
            const horizontalSplitterCount = ["left", "right"].filter(
                (name) => this._splitters.has(name),
            );
            const availableWidth =
                dockName === "right"
                    ? this._root.getBoundingClientRect().width
                    : this._workspace.getBoundingClientRect().width;
            const leftDockSize =
                dockName === "right" && this._docks.has("left")
                    ? this._dockSizes.left
                    : 0;
            const splitterCount =
                dockName === "right" ? horizontalSplitterCount.length : 1;

            availableSize =
                availableWidth -
                MIN_VIEWPORT_WIDTH -
                leftDockSize -
                RESIZE_HANDLE_SIZE * splitterCount;
        } else {
            const toolbarHeight = this._root.querySelector(
                ".editor-toolbar",
            ).getBoundingClientRect().height;
            availableSize =
                this._root.getBoundingClientRect().height -
                toolbarHeight -
                MIN_VIEWPORT_HEIGHT -
                RESIZE_HANDLE_SIZE;
        }

        return Math.max(
            config.minimum,
            Math.min(config.maximum, Math.floor(availableSize)),
        );
    }

    _SetDockSize(dockName, size) {
        const config = DOCK_RESIZE_CONFIG[dockName];
        const maximumSize = this._GetMaximumDockSize(dockName);
        const clampedSize = Math.min(
            maximumSize,
            Math.max(config.minimum, size),
        );

        this._dockSizes[dockName] = clampedSize;
        const styleTarget =
            dockName === "left" ? this._workspace : this._root;
        styleTarget.style.setProperty(
            config.styleProperty,
            `${clampedSize}px`,
        );
        this._UpdateSplitterValues();
    }

    _UpdateSplitterValues() {
        for (const dockName of this._splitters.keys()) {
            const splitter = this._splitters.get(dockName);
            const config = DOCK_RESIZE_CONFIG[dockName];
            splitter.setAttribute("aria-valuemin", String(config.minimum));
            splitter.setAttribute(
                "aria-valuemax",
                String(this._GetMaximumDockSize(dockName)),
            );
            splitter.setAttribute(
                "aria-valuenow",
                String(Math.round(this._dockSizes[dockName])),
            );
        }
    }
}
