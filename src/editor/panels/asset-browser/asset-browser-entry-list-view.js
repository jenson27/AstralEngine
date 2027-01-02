import { CreateElement } from "../../ui/dom-utils.js";
import {
    ASSET_FILE_TYPE_OPTIONS,
    FilterAssetEntries,
    FormatAssetFileSize,
    GetAssetIconName,
    GetAssetFileUrl,
} from "./asset-browser-model.js";

function CreateButton(className, label) {
    const button = CreateElement("button", className);
    button.type = "button";
    button.textContent = label;
    return button;
}

export class AssetBrowserEntryListView {
    constructor({
        rootElement,
        toolbarElement,
        getCatalogAssetIds,
        getCatalogAssetDescriptor,
        onStatus,
        handlers,
    }) {
        this._root = rootElement;
        this._handlers = handlers;
        this._getCatalogAssetIds = getCatalogAssetIds;
        this._getCatalogAssetDescriptor = getCatalogAssetDescriptor;
        this._onStatus = onStatus;
        this._entryButtons = new Map();
        this._entryItems = new Map();
        this._state = {
            entries: [],
            selectedRelativePath: null,
            selectedGridDirectoryPath: null,
            isLoading: true,
            loadFailed: false,
            loadError: "",
            statusMessage: "",
            statusState: "",
        };

        toolbarElement.append(
            this._CreateSearchControl(),
            this._CreateTypeFilterControl(),
        );
        this._onSearchInput = () => {
            clearTimeout(this._searchRenderTimer);
            this._searchRenderTimer = setTimeout(
                () => this._RenderEntries(),
                120,
            );
        };
        this._onTypeChange = () => this._RenderEntries();
        this._onClick = (event) => this._HandleEntryClick(event);
        this._onDoubleClick = (event) => this._HandleEntryDoubleClick(event);
        this._onKeyDown = (event) => this._HandleEntryKeyDown(event);
        this._searchInput.addEventListener("input", this._onSearchInput);
        this._typeSelect.addEventListener("change", this._onTypeChange);
        this._root.addEventListener("click", this._onClick);
        this._root.addEventListener("dblclick", this._onDoubleClick);
        this._root.addEventListener("keydown", this._onKeyDown);
    }

    Render(state) {
        this._state = state;
        this._RenderEntries(true);
    }

    RenderSelection(state) {
        this._state = state;
        for (const [path, button] of this._entryButtons) {
            button.setAttribute(
                "aria-pressed",
                String(
                    path === state.selectedRelativePath ||
                        path === state.selectedGridDirectoryPath,
                ),
            );
        }
    }

    Dispose() {
        clearTimeout(this._searchRenderTimer);
        this._searchInput.removeEventListener("input", this._onSearchInput);
        this._typeSelect.removeEventListener("change", this._onTypeChange);
        this._root.removeEventListener("click", this._onClick);
        this._root.removeEventListener("dblclick", this._onDoubleClick);
        this._root.removeEventListener("keydown", this._onKeyDown);
        this._entryButtons.clear();
        this._entryItems.clear();
    }

    _CreateSearchControl() {
        const label = CreateElement("label", "asset-browser-search");
        const caption = CreateElement("span", "asset-browser-control-label");
        caption.textContent = "Name";
        this._searchInput = document.createElement("input");
        this._searchInput.type = "search";
        this._searchInput.placeholder = "Search this folder";
        this._searchInput.setAttribute("aria-label", "Search file names");
        label.append(caption, this._searchInput);
        return label;
    }

    _CreateTypeFilterControl() {
        const label = CreateElement("label", "asset-browser-type-filter");
        const caption = CreateElement("span", "asset-browser-control-label");
        caption.textContent = "Type";
        this._typeSelect = document.createElement("select");
        this._typeSelect.setAttribute("aria-label", "Filter files by type");
        for (const optionDefinition of ASSET_FILE_TYPE_OPTIONS) {
            const option = document.createElement("option");
            option.value = optionDefinition.value;
            option.textContent = optionDefinition.label;
            this._typeSelect.append(option);
        }
        label.append(caption, this._typeSelect);
        return label;
    }

    _RenderEntries(rebuild = false) {
        clearTimeout(this._searchRenderTimer);
        this._searchRenderTimer = null;
        const {
            entries,
            selectedRelativePath,
            selectedGridDirectoryPath,
            isLoading,
            loadFailed,
            loadError,
            statusMessage,
            statusState,
        } = this._state;

        if (rebuild) {
            this._entryButtons.clear();
            this._entryItems.clear();
            const fragment = document.createDocumentFragment();
            for (const entry of entries) {
                const item = this._CreateEntryItem(
                    entry,
                    selectedRelativePath,
                    selectedGridDirectoryPath,
                );
                this._entryItems.set(entry.relativePath, item);
                fragment.append(item);
            }
            this._root.replaceChildren(fragment);
        }

        const filteredEntries = FilterAssetEntries(entries, {
            searchText: this._searchInput.value,
            typeFilter: this._typeSelect.value,
        });
        this._SetFilteredEntryCount(
            filteredEntries,
            isLoading,
            loadFailed,
            statusMessage,
            statusState,
        );

        const fragment = document.createDocumentFragment();
        for (const entry of filteredEntries) {
            const item = this._entryItems.get(entry.relativePath);
            if (item) {
                fragment.append(item);
            }
        }
        this._root.replaceChildren(fragment);
        if (filteredEntries.length === 0) {
            this._root.append(
                this._CreateEmptyEntryMessage(
                    entries,
                    isLoading,
                    loadFailed,
                    loadError,
                ),
            );
        }
    }

    _SetFilteredEntryCount(
        entries,
        isLoading,
        loadFailed,
        statusMessage,
        statusState,
    ) {
        if (statusMessage) {
            this._onStatus(statusMessage, statusState);
            return;
        }
        if (isLoading || loadFailed) {
            if (loadFailed) {
                this._onStatus("This folder could not be listed.", "error");
            }
            return;
        }

        const fileCount = entries.filter(
            (entry) => entry.kind === "file",
        ).length;
        const folderCount = entries.length - fileCount;
        this._onStatus(
            fileCount + (fileCount === 1 ? " file · " : " files · ") +
                folderCount + (folderCount === 1 ? " folder" : " folders"),
        );
    }

    _CreateEmptyEntryMessage(entries, isLoading, loadFailed, loadError) {
        const empty = CreateElement("p", "asset-browser-empty");
        empty.textContent = isLoading && entries.length === 0
            ? "Loading files…"
            : loadFailed
              ? "This folder could not be listed: " + loadError
              : entries.length
                ? "No files match the current search and type filter."
                : "This folder is empty.";
        return empty;
    }

    _CreateEntryItem(entry, selectedRelativePath, selectedGridDirectoryPath) {
        const item = CreateElement("div", "asset-browser-entry-item");
        item.setAttribute("role", "listitem");
        const button = CreateButton("asset-browser-entry", "");
        button.dataset.assetPath = entry.relativePath;
        button.dataset.assetKind = entry.kind;
        button.dataset.assetType = entry.type;
        button.setAttribute(
            "aria-pressed",
            String(
                entry.relativePath === selectedRelativePath ||
                    entry.relativePath === selectedGridDirectoryPath,
            ),
        );
        this._entryButtons.set(entry.relativePath, button);
        button.append(
            this._CreateEntryIcon(entry),
            this._CreateEntryName(entry),
            this._CreateEntryMetadata(entry),
        );
        item.append(button);
        return item;
    }

    _CreateEntryIcon(entry) {
        const icon = CreateElement("span", "asset-browser-entry-icon");
        icon.setAttribute("aria-hidden", "true");
        icon.dataset.assetKind = entry.kind;
        if (entry.kind === "directory") {
            icon.dataset.icon = GetAssetIconName(entry);
            icon.textContent = "";
        } else if (entry.type === "image") {
            const image = document.createElement("img");
            image.alt = "";
            image.loading = "lazy";
            image.decoding = "async";
            image.addEventListener("error", () => {
                image.remove();
                icon.dataset.icon = GetAssetIconName(entry);
                icon.textContent = "";
            }, { once: true });
            image.src = GetAssetFileUrl(entry.relativePath);
            icon.append(image);
        } else {
            icon.dataset.icon = GetAssetIconName(entry);
            icon.textContent = "";
        }
        return icon;
    }

    _CreateEntryName(entry) {
        const name = CreateElement("span", "asset-browser-entry-name");
        name.textContent = entry.name;
        return name;
    }

    _CreateEntryMetadata(entry) {
        const detail = CreateElement("span", "asset-browser-entry-meta");
        if (entry.kind === "directory") {
            detail.textContent = "Folder";
            return detail;
        }
        const assetIds = this._getCatalogAssetIds(entry.relativePath);
        const catalogStatus = assetIds.length ? "Registered" : "Unregistered";
        detail.dataset.catalogStatus = catalogStatus.toLowerCase();
        detail.textContent = catalogStatus + " · " +
            FormatAssetFileSize(entry.sizeBytes);
        return detail;
    }

    _HandleEntryClick(event) {
        const button = this._GetEntryButton(event);
        if (!button) {
            return;
        }
        if (button.dataset.assetKind === "directory") {
            this._handlers.onSelectGridDirectory(button.dataset.assetPath);
            return;
        }
        this._handlers.onSelect(button.dataset.assetPath);
    }

    _HandleEntryDoubleClick(event) {
        const button = this._GetEntryButton(event);
        if (button) {
            this._OpenEntry(button);
        }
    }

    _HandleEntryKeyDown(event) {
        if (event.key !== "Enter") {
            return;
        }
        const button = this._GetEntryButton(event);
        if (!button || !this._OpenEntry(button)) {
            return;
        }
        event.preventDefault();
    }

    _GetEntryButton(event) {
        const button = event.target.closest("[data-asset-path]");
        return button && this._root.contains(button) ? button : null;
    }

    _OpenEntry(button) {
        if (button.dataset.assetKind === "directory") {
            this._handlers.onOpenDirectory(button.dataset.assetPath);
            return true;
        }

        const relativePath = button.dataset.assetPath;
        const descriptor = this._getCatalogAssetDescriptor(relativePath);
        if (descriptor?.typeId === "scene" || button.dataset.assetType === "scene") {
            this._handlers.onOpenScene(GetAssetFileUrl(relativePath), relativePath);
            return true;
        }
        if (descriptor?.typeId === "sprite-animation") {
            this._handlers.onOpenSpriteAnimation(relativePath, descriptor.id);
            return true;
        }
        return false;
    }
}
