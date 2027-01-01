import { CreateElement } from "../../ui/dom-utils.js";
import { AssetBrowserDetailsView } from "./asset-browser-details-view.js";
import { AssetBrowserDirectoryTreeView } from "./asset-browser-directory-tree-view.js";
import { AssetBrowserEntryListView } from "./asset-browser-entry-list-view.js";

function CreateButton(className, label) {
    const button = CreateElement("button", className);
    button.type = "button";
    button.textContent = label;
    return button;
}

export class AssetBrowserView {
    constructor(
        rootElement,
        {
            onRefresh,
            onSelectDirectory,
            onToggleDirectory,
            onSelect,
            onSelectGridDirectory,
            onOpenDirectory,
            onOpenScene,
            onOpenSpriteAnimation,
            onRetryDirectory,
            getCatalogAssetIds,
            getCatalogAssetDescriptor = () => null,
            prefabActions = null,
        },
    ) {
        this._rootElement = rootElement;
        this._handlers = {
            onRefresh,
            onSelectDirectory,
            onToggleDirectory,
            onSelect,
            onSelectGridDirectory,
            onOpenDirectory,
            onOpenScene,
            onOpenSpriteAnimation,
            onRetryDirectory,
        };
        this._getCatalogAssetIds = getCatalogAssetIds;
        this._getCatalogAssetDescriptor = getCatalogAssetDescriptor;
        this._prefabActions = prefabActions;
        this._CreateView();
        this._CreateSubViews();
        this._BindEvents();
        this.Render({
            currentPath: "",
            entries: [],
            directoryTree: {
                path: "",
                name: "Assets",
                isExpanded: true,
                canExpand: false,
                isLoading: false,
                error: "",
                children: [],
            },
            selectedRelativePath: null,
            selectedGridDirectoryPath: null,
            isLoading: true,
            loadFailed: false,
            loadError: "",
            statusMessage: "",
            statusState: "",
        });
    }

    _CreateView() {
        this._root = CreateElement("div", "asset-browser-panel");
        this._toolbar = this._CreateToolbar();
        this._breadcrumb = CreateElement("nav", "asset-browser-breadcrumbs");
        this._breadcrumb.setAttribute("aria-label", "Asset folder path");
        this._status = CreateElement("output", "asset-browser-status");
        this._status.setAttribute("aria-live", "polite");

        const body = this._CreateContent();
        this._root.append(this._toolbar, this._breadcrumb, this._status, body);
        this._rootElement.append(this._root);
    }

    _CreateToolbar() {
        const toolbar = CreateElement("div", "asset-browser-toolbar");
        this._refreshButton = CreateButton("asset-browser-refresh", "Refresh");
        this._refreshButton.setAttribute("aria-label", "Refresh asset files");
        toolbar.append(this._refreshButton);
        return toolbar;
    }

    _CreateContent() {
        const body = CreateElement("div", "asset-browser-body");
        this._folderTreeNavigation = CreateElement(
            "nav",
            "asset-browser-folder-tree",
        );
        this._entryList = CreateElement("div", "asset-browser-entry-list");
        this._entryList.setAttribute("role", "list");
        this._entryList.setAttribute("aria-label", "Assets in this folder");
        this._details = CreateElement("section", "asset-browser-details");
        this._details.setAttribute("aria-label", "Selected file details");
        body.append(
            this._folderTreeNavigation,
            this._entryList,
            this._details,
        );
        return body;
    }

    _CreateSubViews() {
        this._directoryTreeView = new AssetBrowserDirectoryTreeView(
            this._folderTreeNavigation,
            {
                onSelectDirectory: this._handlers.onSelectDirectory,
                onToggleDirectory: this._handlers.onToggleDirectory,
                onRetryDirectory: this._handlers.onRetryDirectory,
            },
        );
        this._entryListView = new AssetBrowserEntryListView({
            rootElement: this._entryList,
            toolbarElement: this._toolbar,
            getCatalogAssetIds: this._getCatalogAssetIds,
            getCatalogAssetDescriptor: this._getCatalogAssetDescriptor,
            onStatus: (message, state) => this.SetStatus(message, state),
            handlers: {
                onSelect: this._handlers.onSelect,
                onSelectGridDirectory: this._handlers.onSelectGridDirectory,
                onOpenDirectory: this._handlers.onOpenDirectory,
                onOpenScene: this._handlers.onOpenScene,
                onOpenSpriteAnimation: this._handlers.onOpenSpriteAnimation,
            },
        });
        this._detailsView = new AssetBrowserDetailsView(this._details, {
            getCatalogAssetIds: this._getCatalogAssetIds,
            prefabActions: this._prefabActions,
        });
    }

    _BindEvents() {
        this._onRefreshClick = () => this._handlers.onRefresh();
        this._onBreadcrumbClick = (event) =>
            this._HandleBreadcrumbClick(event);
        this._refreshButton.addEventListener("click", this._onRefreshClick);
        this._breadcrumb.addEventListener(
            "click",
            this._onBreadcrumbClick,
        );
    }

    SetStatus(message, state = "") {
        this._status.textContent = message;
        this._status.dataset.state = state;
    }

    SetRefreshDisabled(disabled) {
        this._refreshButton.disabled = disabled;
    }

    RenderBreadcrumbs(path) {
        this._breadcrumb.replaceChildren();
        this._breadcrumb.append(this._CreateBreadcrumbButton("", "Assets"));
        let currentPath = "";
        for (const segment of path.split("/").filter(Boolean)) {
            currentPath = currentPath ? currentPath + "/" + segment : segment;
            const separator = CreateElement(
                "span",
                "asset-browser-breadcrumb-separator",
            );
            separator.textContent = "/";
            this._breadcrumb.append(
                separator,
                this._CreateBreadcrumbButton(currentPath, segment),
            );
        }
    }

    _CreateBreadcrumbButton(path, label) {
        const button = CreateButton("asset-browser-breadcrumb", label);
        button.dataset.assetDirectory = path;
        return button;
    }

    Render(state) {
        this.RenderBreadcrumbs(state.currentPath);
        this._directoryTreeView.Render(state);
        this._entryListView.Render(state);
        this._detailsView.Render({
            entries: state.entries,
            selectedRelativePath: state.selectedRelativePath,
        });
    }

    RenderSelection(state) {
        this._entryListView.RenderSelection(state);
        this._detailsView.Render({
            entries: state.entries,
            selectedRelativePath: state.selectedRelativePath,
        });
    }

    RenderTree(state) {
        this._directoryTreeView.Render(state);
    }

    _HandleBreadcrumbClick(event) {
        const button = event.target.closest("[data-asset-directory]");
        if (!button || !this._breadcrumb.contains(button)) {
            return;
        }
        this._handlers.onSelectDirectory(button.dataset.assetDirectory);
    }

    Dispose() {
        this._directoryTreeView.Dispose();
        this._entryListView.Dispose();
        this._detailsView.Dispose();
        this._refreshButton.removeEventListener(
            "click",
            this._onRefreshClick,
        );
        this._breadcrumb.removeEventListener(
            "click",
            this._onBreadcrumbClick,
        );
        this._root.remove();
    }
}
