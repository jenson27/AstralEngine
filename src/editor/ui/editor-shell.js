import { EditorDockResizeController } from "./editor-dock-resize-controller.js";

function RequireNonEmptyString(value, name) {
    if (typeof value !== "string" || value.trim() === "") {
        throw new TypeError(`${name} must be a non-empty string.`);
    }
}

export class EditorShell {
    constructor(rootElement, { uiStateStore = null } = {}) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError("EditorShell requires a root element.");
        }

        this._root = rootElement;
        this._workspace = this._root.querySelector(".editor-workspace");

        if (!(this._workspace instanceof HTMLElement)) {
            throw new TypeError("EditorShell requires a workspace element.");
        }

        this._docks = new Map([
            ["left", this._RequireDock("left")],
            ["bottom", this._RequireDock("bottom")],
        ]);
        const rightDock = this._root.querySelector(
            '[data-editor-dock="right"]',
        );
        this._dockTabs = new Map([
            ["bottom", this._RequireDockTabs("bottom")],
        ]);
        this._splitters = new Map([
            ["left", this._RequireSplitter("left")],
            ["bottom", this._RequireSplitter("bottom")],
        ]);
        const rightSplitter = this._root.querySelector(
            '[data-editor-splitter="right"]',
        );
        if (rightDock || rightSplitter) {
            if (
                !(rightDock instanceof HTMLElement) ||
                !(rightSplitter instanceof HTMLElement)
            ) {
                throw new TypeError(
                    "EditorShell requires both the right dock and its splitter.",
                );
            }

            this._docks.set("right", rightDock);
            this._splitters.set("right", rightSplitter);

            const rightDockTabs = this._root.querySelector(
                '[data-editor-dock-tabs="right"]',
            );
            if (rightDockTabs) {
                this._dockTabs.set("right", rightDockTabs);
            }
        }
        this._uiStateStore = uiStateStore;
        this._dockResizer = null;
        this._layoutState = { dockSizes: {}, activeTabs: {} };
        this._activePanelIds = new Map();
        this._panelDefinitions = [];
        this._panelIds = new Set();
        this._mountedPanels = [];
        this._isMounted = false;
        this._onDockTabClick = (event) => this._HandleDockTabClick(event);
        this._onDockTabKeyDown = (event) =>
            this._HandleDockTabKeyDown(event);
    }

    RegisterPanel(id, { title, dock = "bottom", create } = {}) {
        RequireNonEmptyString(id, "Panel ID");
        RequireNonEmptyString(title, "Panel title");

        if (!this._docks.has(dock)) {
            throw new TypeError(`Unsupported editor dock: ${dock}.`);
        }

        if (typeof create !== "function") {
            throw new TypeError("Editor panel factory must be a function.");
        }

        if (this._isMounted) {
            throw new Error("Editor panels cannot be registered after mounting.");
        }

        if (this._panelIds.has(id)) {
            throw new Error(`Editor panel ID is already registered: ${id}.`);
        }

        this._panelIds.add(id);
        this._panelDefinitions.push({ id, title, dock, create });
    }

    _CreatePanelElement(definition) {
        const isBottomPanel = definition.dock === "bottom";
        const isTabbedPanel = this._dockTabs.has(definition.dock);
        const panelElement = document.createElement("section");
        panelElement.className = isBottomPanel
            ? "editor-bottom-panel"
            : "editor-panel";
        panelElement.id = `editor-panel-${definition.id}`;
        panelElement.dataset.panelId = definition.id;

        if (isTabbedPanel) {
            panelElement.setAttribute("role", "tabpanel");
            panelElement.setAttribute(
                "aria-labelledby",
                `editor-tab-${definition.id}`,
            );
        } else {
            const header = document.createElement("header");
            header.className = "editor-panel-header";

            const title = document.createElement("h2");
            title.textContent = definition.title;
            header.append(title);
            panelElement.append(header);
        }

        const contentElement = document.createElement("div");
        contentElement.className = isBottomPanel
            ? "editor-bottom-panel-content"
            : "editor-panel-content";
        panelElement.append(contentElement);

        return { panelElement, contentElement };
    }

    _CreateDockTab(definition, panelElement, isActive) {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "editor-dock-tab";
        tab.id = `editor-tab-${definition.id}`;
        tab.dataset.editorPanelTab = definition.id;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", panelElement.id);
        tab.setAttribute("aria-selected", String(isActive));
        tab.tabIndex = isActive ? 0 : -1;
        tab.textContent = definition.title;
        this._dockTabs.get(definition.dock).append(tab);
    }

    _MountPanel(definition, context) {
        const { panelElement, contentElement } =
            this._CreatePanelElement(definition);
        const isTabbedPanel = this._dockTabs.has(definition.dock);
        const isActive =
            !isTabbedPanel || !this._activePanelIds.has(definition.dock);

        if (isActive && isTabbedPanel) {
            this._activePanelIds.set(definition.dock, definition.id);
            this._layoutState.activeTabs[definition.dock] ??= definition.id;
        }

        panelElement.hidden = !isActive;
        contentElement.hidden = !isActive;
        this._docks.get(definition.dock).append(panelElement);

        if (isTabbedPanel) {
            this._CreateDockTab(definition, panelElement, isActive);
        }

        const mountedPanel = {
            definition,
            element: panelElement,
            contentElement,
            instance: null,
        };
        this._mountedPanels.push(mountedPanel);
        mountedPanel.instance = definition.create(contentElement, context);

        if (
            !mountedPanel.instance ||
            typeof mountedPanel.instance.Dispose !== "function"
        ) {
            throw new TypeError(
                `Editor panel '${definition.id}' must provide Dispose().`,
            );
        }

        if (isActive) {
            mountedPanel.instance.OnShow?.();
        } else {
            mountedPanel.instance.OnHide?.();
        }
    }

    Mount(context = {}) {
        if (this._isMounted) {
            throw new Error("EditorShell is already mounted.");
        }

        this._isMounted = true;

        try {
            this._ReadUiState();
            this._dockResizer = new EditorDockResizeController({
                rootElement: this._root,
                workspaceElement: this._workspace,
                docks: this._docks,
                splitters: this._splitters,
                initialSizes: this._layoutState.dockSizes,
                onResizeEnd: (sizes) => {
                    this._layoutState.dockSizes = sizes;
                    this._WriteUiState();
                },
            });
            this._dockResizer.Mount();
            this._layoutState.dockSizes = this._dockResizer.GetDockSizes();
            this._AttachDockTabListeners("addEventListener");

            for (const definition of this._panelDefinitions) {
                this._MountPanel(definition, context);
            }

            for (const panelId of Object.values(this._layoutState.activeTabs)) {
                this._SetActivePanel(panelId);
            }
        } catch (error) {
            try {
                this.Dispose();
            } catch {
                // Keep the panel creation error as the reported failure.
            }

            throw error;
        }
    }

    Dispose() {
        this._dockResizer?.Dispose();
        this._AttachDockTabListeners("removeEventListener");
        let disposeError = null;

        for (let index = this._mountedPanels.length - 1; index >= 0; index -= 1) {
            const mountedPanel = this._mountedPanels[index];

            if (!mountedPanel.element.hidden) {
                try {
                    mountedPanel.instance?.OnHide?.();
                } catch (error) {
                    disposeError ??= error;
                }
            }

            try {
                mountedPanel.instance?.Dispose();
            } catch (error) {
                disposeError ??= error;
            }

            mountedPanel.element.remove();
        }

        for (const tabs of this._dockTabs.values()) {
            tabs.replaceChildren();
        }

        this._mountedPanels.length = 0;
        this._activePanelIds.clear();
        this._isMounted = false;

        if (disposeError) {
            throw disposeError;
        }
    }

    _RequireDock(dockName) {
        return this._RequireElement(
            `[data-editor-dock="${dockName}"]`,
            `the ${dockName} dock`,
        );
    }

    _RequireDockTabs(dockName) {
        return this._RequireElement(
            `[data-editor-dock-tabs="${dockName}"]`,
            `${dockName} dock tabs`,
        );
    }

    _RequireSplitter(dockName) {
        return this._RequireElement(
            `[data-editor-splitter="${dockName}"]`,
            `the ${dockName} resize handle`,
        );
    }

    _RequireElement(selector, description) {
        const element = this._root.querySelector(selector);

        if (!(element instanceof HTMLElement)) {
            throw new TypeError(`EditorShell requires ${description}.`);
        }

        return element;
    }

    _AttachDockTabListeners(methodName) {
        for (const tabs of this._dockTabs.values()) {
            tabs[methodName]("click", this._onDockTabClick);
            tabs[methodName]("keydown", this._onDockTabKeyDown);
        }
    }

    _HandleDockTabClick(event) {
        const tab = event.target.closest("[data-editor-panel-tab]");

        if (!tab || !event.currentTarget.contains(tab)) {
            return;
        }

        this._SetActivePanel(tab.dataset.editorPanelTab);
    }

    _HandleDockTabKeyDown(event) {
        const tabs = [...event.currentTarget.querySelectorAll("[role='tab']")];
        const currentIndex = tabs.indexOf(event.target);

        if (currentIndex < 0 || tabs.length < 1) {
            return;
        }

        let nextIndex = currentIndex;

        if (event.key === "ArrowRight") {
            nextIndex = (currentIndex + 1) % tabs.length;
        } else if (event.key === "ArrowLeft") {
            nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        } else if (event.key === "Home") {
            nextIndex = 0;
        } else if (event.key === "End") {
            nextIndex = tabs.length - 1;
        } else {
            return;
        }

        event.preventDefault();
        tabs[nextIndex].focus();
        this._SetActivePanel(tabs[nextIndex].dataset.editorPanelTab);
    }

    _SetActivePanel(panelId) {
        const mountedPanel = this._mountedPanels.find(
            (panel) => panel.definition.id === panelId,
        );

        if (
            !mountedPanel ||
            !this._dockTabs.has(mountedPanel.definition.dock)
        ) {
            return;
        }

        const dockName = mountedPanel.definition.dock;
        const previousPanelId = this._activePanelIds.get(dockName);

        if (previousPanelId === panelId) {
            return;
        }

        const previousPanel = this._mountedPanels.find(
            (panel) => panel.definition.id === previousPanelId,
        );
        let lifecycleError = null;

        try {
            previousPanel?.instance?.OnHide?.();
        } catch (error) {
            lifecycleError = error;
        }

        this._activePanelIds.set(dockName, panelId);
        this._UpdateDockPanelVisibility(panelId, dockName);
        this._UpdateDockTabSelection(panelId, dockName);
        this._layoutState.activeTabs[dockName] = panelId;
        this._WriteUiState();

        try {
            mountedPanel.instance.OnShow?.();
        } catch (error) {
            lifecycleError ??= error;
        }

        if (lifecycleError) {
            throw lifecycleError;
        }
    }

    _ReadUiState() {
        const savedState = this._uiStateStore?.Read("layout.v1", null);

        if (
            !savedState ||
            typeof savedState !== "object" ||
            Array.isArray(savedState)
        ) {
            return;
        }

        for (const dockName of this._docks.keys()) {
            const size = savedState.dockSizes?.[dockName];

            if (Number.isFinite(size)) {
                this._layoutState.dockSizes[dockName] = size;
            }
        }

        for (const dockName of this._dockTabs.keys()) {
            const panelId = savedState.activeTabs?.[dockName];
            const panelIsRegistered = this._panelDefinitions.some(
                (definition) =>
                    definition.id === panelId && definition.dock === dockName,
            );

            if (panelIsRegistered) {
                this._layoutState.activeTabs[dockName] = panelId;
            }
        }
    }

    _WriteUiState() {
        this._uiStateStore?.Write("layout.v1", {
            dockSizes: { ...this._layoutState.dockSizes },
            activeTabs: { ...this._layoutState.activeTabs },
        });
    }

    _UpdateDockPanelVisibility(panelId, dockName) {
        for (const panel of this._mountedPanels) {
            if (panel.definition.dock !== dockName) {
                continue;
            }

            const isActive = panel.definition.id === panelId;
            panel.element.hidden = !isActive;
            panel.contentElement.hidden = !isActive;
        }
    }

    _UpdateDockTabSelection(panelId, dockName) {
        for (const tab of this._dockTabs
            .get(dockName)
            .querySelectorAll("[data-editor-panel-tab]")) {
            const isActive = tab.dataset.editorPanelTab === panelId;
            tab.setAttribute("aria-selected", String(isActive));
            tab.tabIndex = isActive ? 0 : -1;
        }
    }

}
