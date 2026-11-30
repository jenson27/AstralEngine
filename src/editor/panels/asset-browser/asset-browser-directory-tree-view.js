import { CreateElement } from "../../ui/dom-utils.js";

function CreateButton(className, label) {
    const button = CreateElement("button", className);
    button.type = "button";
    button.textContent = label;
    return button;
}

function GetTreeButtonKey(action, path) {
    return JSON.stringify([action, path]);
}

export class AssetBrowserDirectoryTreeView {
    constructor(rootElement, { onSelectDirectory, onToggleDirectory, onRetryDirectory }) {
        this._root = rootElement;
        this._handlers = {
            onSelectDirectory,
            onToggleDirectory,
            onRetryDirectory,
        };
        this._treeButtons = new Map();
        this._state = {
            currentPath: "",
            directoryTree: {
                path: "",
                name: "Assets",
                isExpanded: true,
                canExpand: false,
                isLoading: false,
                error: "",
                children: [],
            },
        };
        this._tree = CreateElement("ul", "asset-browser-tree-list");
        this._tree.setAttribute("role", "list");
        this._root.setAttribute("aria-label", "Asset folders");
        this._root.append(this._tree);
        this._onClick = (event) => this._HandleClick(event);
        this._tree.addEventListener("click", this._onClick);
    }

    Render({ directoryTree, currentPath }) {
        this._state = { directoryTree, currentPath };
        this._Render();
    }

    Dispose() {
        this._tree.removeEventListener("click", this._onClick);
        this._treeButtons.clear();
    }

    _Render() {
        const activeElement = globalThis.document?.activeElement;
        const hasTreeFocus = Boolean(
            activeElement && this._tree.contains(activeElement),
        );
        const focusAction = hasTreeFocus
            ? activeElement.dataset.assetTreeAction
            : null;
        const focusPath = hasTreeFocus
            ? activeElement.dataset.assetPath
            : null;
        this._treeButtons.clear();
        this._tree.replaceChildren(
            this._CreateDirectoryTreeItem(this._state.directoryTree),
        );
        if (!hasTreeFocus) {
            return;
        }

        const focusButton = this._treeButtons.get(
            GetTreeButtonKey(focusAction, focusPath),
        ) ?? this._treeButtons.get(
            GetTreeButtonKey("select", focusPath),
        ) ?? this._treeButtons.get(
            GetTreeButtonKey("toggle", focusPath),
        );
        focusButton?.focus?.();
    }

    _CreateDirectoryTreeItem(directory) {
        const treeItem = CreateElement("li", "asset-browser-tree-item");
        treeItem.setAttribute("role", "listitem");
        const row = CreateElement("div", "asset-browser-tree-row");

        if (directory.canExpand) {
            const toggle = CreateButton(
                "asset-browser-tree-toggle",
                directory.isExpanded ? "▾" : "▸",
            );
            toggle.dataset.assetTreeAction = "toggle";
            toggle.dataset.assetPath = directory.path;
            this._treeButtons.set(
                GetTreeButtonKey("toggle", directory.path),
                toggle,
            );
            toggle.setAttribute(
                "aria-label",
                (directory.isExpanded ? "Collapse " : "Expand ") +
                    directory.name,
            );
            toggle.setAttribute("aria-expanded", String(directory.isExpanded));
            row.append(toggle);
        } else {
            row.append(CreateElement("span", "asset-browser-tree-spacer"));
        }

        const select = CreateButton("asset-browser-tree-select", "");
        select.dataset.assetTreeAction = "select";
        select.dataset.assetPath = directory.path;
        this._treeButtons.set(
            GetTreeButtonKey("select", directory.path),
            select,
        );
        select.setAttribute(
            "aria-current",
            String(directory.path === this._state.currentPath),
        );
        const icon = CreateElement("span", "asset-browser-folder-icon");
        icon.setAttribute("aria-hidden", "true");
        const label = CreateElement("span", "asset-browser-tree-name");
        label.textContent = directory.name;
        select.append(icon, label);
        row.append(select);
        treeItem.append(row);

        if (!directory.isExpanded) {
            return treeItem;
        }

        const childList = CreateElement("ul", "asset-browser-tree-children");
        childList.setAttribute("role", "list");
        if (directory.isLoading) {
            const loading = CreateElement("li", "asset-browser-tree-message");
            loading.textContent = "Loading folders…";
            childList.append(loading);
        } else if (directory.error) {
            childList.append(
                this._CreateDirectoryTreeError(
                    directory.path,
                    directory.error,
                ),
            );
        } else {
            for (const child of directory.children) {
                childList.append(this._CreateDirectoryTreeItem(child));
            }
        }

        if (childList.children.length > 0) {
            treeItem.append(childList);
        }
        return treeItem;
    }

    _CreateDirectoryTreeError(path, message) {
        const item = CreateElement("li", "asset-browser-tree-error");
        const text = CreateElement("span", "asset-browser-tree-error-text");
        text.textContent = message;
        const retry = CreateButton("asset-browser-tree-retry", "Retry");
        retry.dataset.assetTreeAction = "retry";
        retry.dataset.assetPath = path;
        this._treeButtons.set(GetTreeButtonKey("retry", path), retry);
        item.append(text, retry);
        return item;
    }

    _HandleClick(event) {
        const button = event.target.closest("[data-asset-tree-action]");
        if (!button || !this._tree.contains(button)) {
            return;
        }

        const path = button.dataset.assetPath;
        switch (button.dataset.assetTreeAction) {
            case "toggle":
                this._handlers.onToggleDirectory(path);
                break;
            case "select":
                this._handlers.onSelectDirectory(path);
                break;
            case "retry":
                this._handlers.onRetryDirectory(path);
                break;
        }
    }
}
