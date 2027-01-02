import { CreateElement } from "./dom-utils.js";

function GetParentPath(path) {
    if (!path) {
        return "";
    }
    const separatorIndex = path.lastIndexOf("/");
    return separatorIndex < 0 ? "" : path.slice(0, separatorIndex);
}

export class EditorDocumentTabs {
    constructor(rootElement, { onSelect, onClose }) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError("Editor document tabs require a root element.");
        }
        if (typeof onSelect !== "function" || typeof onClose !== "function") {
            throw new TypeError("Editor document tabs require select and close handlers.");
        }

        this._root = rootElement;
        this._handlers = { onSelect, onClose };
        this._onClick = (event) => this._HandleClick(event);
        this._onKeyDown = (event) => this._HandleKeyDown(event);
        this._root.addEventListener("click", this._onClick);
        this._root.addEventListener("keydown", this._onKeyDown);
    }

    Render(snapshot) {
        this._root.replaceChildren();
        if (snapshot.documents.length === 0) {
            const empty = CreateElement("span", "editor-document-tabs-empty");
            empty.textContent = "No open documents";
            this._root.append(empty);
            return;
        }

        const titleCounts = this._CountTitles(snapshot.documents);
        snapshot.documents.forEach((document, index) =>
            this._root.append(
                this._CreateTabItem(
                    document,
                    index,
                    snapshot.activeDocumentId,
                    titleCounts,
                ),
            ),
        );
    }

    Dispose() {
        this._root.removeEventListener("click", this._onClick);
        this._root.removeEventListener("keydown", this._onKeyDown);
        this._root.replaceChildren();
    }

    _CountTitles(documents) {
        const titleCounts = new Map();
        for (const document of documents) {
            const key = document.title.toLocaleLowerCase();
            titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
        }
        return titleCounts;
    }

    _CreateTabItem(document, index, activeDocumentId, titleCounts) {
        const isActive = document.id === activeDocumentId;
        const item = CreateElement("div", "editor-document-tab-item");
        item.dataset.active = String(isActive);

        const tab = CreateElement("button", "editor-document-tab");
        tab.type = "button";
        tab.dataset.documentTab = document.id;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(isActive));
        tab.setAttribute("aria-controls", "editor-document-view");
        tab.tabIndex = isActive || (!activeDocumentId && index === 0) ? 0 : -1;

        const title = CreateElement("span", "editor-document-tab-title");
        title.textContent = this._GetTabLabel(document, titleCounts);
        tab.title = document.relativePath ?? document.title;
        tab.setAttribute(
            "aria-label",
            document.isDirty ? `${title.textContent}, unsaved changes` : title.textContent,
        );
        tab.append(title);
        if (document.isDirty) {
            const dirtyMark = CreateElement("span", "editor-document-tab-dirty");
            dirtyMark.textContent = "•";
            dirtyMark.setAttribute("aria-hidden", "true");
            tab.append(dirtyMark);
        }

        const close = CreateElement("button", "editor-document-tab-close");
        close.type = "button";
        close.dataset.documentClose = document.id;
        close.dataset.icon = "close";
        close.textContent = "";
        close.setAttribute("aria-label", `Close ${title.textContent}`);
        close.title = `Close ${title.textContent}`;
        item.append(tab, close);
        return item;
    }

    _GetTabLabel(document, titleCounts) {
        const parentPath = GetParentPath(document.relativePath);
        const isDuplicate =
            (titleCounts.get(document.title.toLocaleLowerCase()) ?? 0) > 1;
        return isDuplicate && parentPath
            ? `${parentPath}/${document.title}`
            : document.title;
    }

    _HandleClick(event) {
        const close = event.target.closest("[data-document-close]");
        if (close && this._root.contains(close)) {
            this._handlers.onClose(close.dataset.documentClose);
            return;
        }
        const tab = event.target.closest("[data-document-tab]");
        if (tab && this._root.contains(tab)) {
            this._handlers.onSelect(tab.dataset.documentTab);
        }
    }

    _HandleKeyDown(event) {
        const tab = event.target.closest("[data-document-tab]");
        if (!tab || !this._root.contains(tab)) {
            return;
        }
        const tabs = [...this._root.querySelectorAll("[data-document-tab]")];
        const currentIndex = tabs.indexOf(tab);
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
        const nextTab = tabs[nextIndex];
        this._handlers.onSelect(nextTab.dataset.documentTab);
        this._root
            .querySelector(`[data-document-tab="${CSS.escape(nextTab.dataset.documentTab)}"]`)
            ?.focus();
    }
}
