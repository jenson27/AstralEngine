import { PROJECT_ASSETS_CHANGED_EVENT } from "../shared/project-constants.js";
import { GetAssetFileUrl } from "../shared/asset-file-url.js";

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

export class ProjectImagePicker {
    constructor({ rootElement = document.body, fetcher = globalThis.fetch?.bind(globalThis) } = {}) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError("ProjectImagePicker requires a root element.");
        }
        if (typeof fetcher !== "function") {
            throw new TypeError("ProjectImagePicker requires a fetch function.");
        }

        this._root = rootElement;
        this._fetcher = fetcher;
        this._dialog = this._CreateDialog();
        this._entries = [];
        this._entryButtons = new Map();
        this._emptyMessage = null;
        this._cachedImages = null;
        this._loadController = null;
        this._resolvePick = null;
        this._selectedPath = null;
        this._ignoreNextClose = false;
        this._isDisposed = false;
        this._onClick = (event) => this._HandleClick(event);
        this._onInput = () => {
            clearTimeout(this._searchRenderTimer);
            this._searchRenderTimer = setTimeout(() => this._RenderEntries(), 120);
        };
        this._onClose = () => {
            if (this._ignoreNextClose) {
                this._ignoreNextClose = false;
                return;
            }
            this._AbortImageLoad();
            this._Finish(null);
        };
        this._eventTarget = rootElement.ownerDocument?.defaultView ?? globalThis.window;
        this._onAssetsChanged = () => {
            this._cachedImages = null;
            if (this._dialog.open) {
                void this._LoadImages({ force: true });
            }
        };
        this._dialog.addEventListener("click", this._onClick);
        this._dialog.addEventListener("close", this._onClose);
        this._dialog.querySelector("[data-role='image-search']")
            .addEventListener("input", this._onInput);
        this._eventTarget?.addEventListener(
            PROJECT_ASSETS_CHANGED_EVENT,
            this._onAssetsChanged,
        );
        this._root.append(this._dialog);
    }

    PickImage({ initialPath = null } = {}) {
        if (this._isDisposed) {
            return Promise.resolve(null);
        }
        if (this._dialog.open) {
            this._ignoreNextClose = true;
            this._dialog.close();
            this._AbortImageLoad();
            this._Finish(null);
        }
        this._Finish(null);
        this._selectedPath = initialPath;
        this._dialog.querySelector("[data-role='image-search']").value = "";
        this._entries = this._cachedImages ?? [];
        this._dialog.showModal();
        const pick = new Promise((resolve) => {
            this._resolvePick = resolve;
        });
        void this._LoadImages();
        if (this._cachedImages === null) {
            this._RenderEntries(true);
        }
        return pick;
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }
        this._isDisposed = true;
        clearTimeout(this._searchRenderTimer);
        this._AbortImageLoad();
        this._Finish(null);
        this._dialog.removeEventListener("click", this._onClick);
        this._dialog.removeEventListener("close", this._onClose);
        this._dialog.querySelector("[data-role='image-search']")
            .removeEventListener("input", this._onInput);
        this._eventTarget?.removeEventListener(
            PROJECT_ASSETS_CHANGED_EVENT,
            this._onAssetsChanged,
        );
        this._dialog.remove();
    }

    _CreateDialog() {
        const dialog = CreateElement("dialog", "project-image-picker");
        dialog.setAttribute("aria-labelledby", "project-image-picker-title");
        const header = CreateElement("header", "project-image-picker-header");
        const title = CreateElement("h2", "", "Choose Sprite Sheet Image");
        title.id = "project-image-picker-title";
        header.append(
            title,
            this._CreateButton("refresh", "Refresh"),
            this._CreateButton("cancel", "Close"),
        );
        const search = document.createElement("input");
        search.type = "search";
        search.placeholder = "Search project images";
        search.setAttribute("aria-label", "Search project images");
        search.dataset.role = "image-search";
        const status = CreateElement("output", "project-image-picker-status");
        status.dataset.role = "image-picker-status";
        status.setAttribute("aria-live", "polite");
        const entries = CreateElement("div", "project-image-picker-entries");
        entries.dataset.role = "image-picker-entries";
        dialog.append(header, search, status, entries);
        return dialog;
    }

    _CreateButton(action, label) {
        const button = CreateElement("button", "", label);
        button.type = "button";
        button.dataset.action = action;
        return button;
    }

    async _LoadImages({ force = false } = {}) {
        this._AbortImageLoad();
        if (force) {
            this._cachedImages = null;
        }
        const controller = new AbortController();
        this._loadController = controller;
        this._dialog.querySelector("[data-role='image-picker-status']").textContent =
            "Loading project images…";
        try {
            const images = this._cachedImages ??
                await this._ScanImages(controller.signal);
            if (!images || !this._IsCurrentLoad(controller)) {
                return;
            }
            this._cachedImages = images;
            this._entries = images;
            this._dialog.querySelector("[data-role='image-picker-status']").textContent =
                images.length ? `${images.length} project image${images.length === 1 ? "" : "s"}` : "No images found in the project.";
            this._RenderEntries(true);
        } catch (error) {
            if (!this._IsCurrentLoad(controller)) {
                return;
            }
            controller.abort();
            this._loadController = null;
            this._dialog.querySelector("[data-role='image-picker-status']").textContent =
                "Could not load project images: " + error.message;
            this._entries = [];
            this._RenderEntries(true);
        } finally {
            if (this._loadController === controller) {
                this._loadController = null;
            }
        }
    }

    async _ScanImages(signal) {
        const pendingPaths = [""];
        const visitedPaths = new Set();
        const images = [];
        let pathIndex = 0;
        while (pathIndex < pendingPaths.length) {
            const paths = [];
            while (paths.length < 4 && pathIndex < pendingPaths.length) {
                const path = pendingPaths[pathIndex++];
                if (!visitedPaths.has(path)) {
                    visitedPaths.add(path);
                    paths.push(path);
                }
            }
            const listings = await Promise.all(paths.map(async (path) => {
                const query = new URLSearchParams({ path });
                const response = await this._fetcher(
                    "/api/assets?" + query.toString(),
                    { cache: "no-store", signal },
                );
                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data?.error?.message ?? `Could not list assets. HTTP ${response.status}.`);
                }
                return data.entries ?? [];
            }));
            if (signal.aborted) {
                return null;
            }
            for (const entries of listings) {
                for (const entry of entries) {
                    if (entry.kind === "directory") {
                        pendingPaths.push(entry.relativePath);
                    } else if (entry.type === "image") {
                        images.push(entry);
                    }
                }
            }
        }
        images.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
        return images;
    }

    _IsCurrentLoad(controller) {
        return !this._isDisposed &&
            this._loadController === controller &&
            this._dialog.open;
    }

    _AbortImageLoad() {
        this._loadController?.abort();
        this._loadController = null;
    }

    _RenderEntries(rebuild = false) {
        clearTimeout(this._searchRenderTimer);
        this._searchRenderTimer = null;
        const container = this._dialog.querySelector("[data-role='image-picker-entries']");
        if (rebuild) {
            this._entryButtons.clear();
            for (const entry of this._entries) {
                const button = this._CreateButton("select-image", "");
                button.className = "project-image-picker-entry";
                button.dataset.imagePath = entry.relativePath;
                button.setAttribute("aria-pressed", String(entry.relativePath === this._selectedPath));
                const image = document.createElement("img");
                image.alt = "";
                image.loading = "lazy";
                image.src = GetAssetFileUrl(entry.relativePath);
                button.append(image, CreateElement("span", "", entry.relativePath));
                this._entryButtons.set(entry.relativePath, button);
            }
        }
        const query = this._dialog.querySelector("[data-role='image-search']")
            .value.trim().toLocaleLowerCase();
        const entries = this._entries.filter((entry) =>
            !query || entry.relativePath.toLocaleLowerCase().includes(query),
        );
        const fragment = document.createDocumentFragment();
        for (const entry of entries) {
            const button = this._entryButtons.get(entry.relativePath);
            if (button) {
                fragment.append(button);
            }
        }
        container.replaceChildren(fragment);
        this._emptyMessage = null;
        if (entries.length === 0) {
            this._emptyMessage = CreateElement(
                "p",
                "",
                query
                    ? "No images match this search."
                    : this._loadController
                      ? "Loading project images…"
                      : "No project images are available.",
            );
            container.append(this._emptyMessage);
            return;
        }
    }

    _HandleClick(event) {
        const button = event.target.closest("[data-action]");
        if (!button || !this._dialog.contains(button)) {
            return;
        }
        if (button.dataset.action === "select-image") {
            const entry = this._entries.find(
                (item) => item.relativePath === button.dataset.imagePath,
            );
            if (entry) {
                this._selectedPath = entry.relativePath;
                this._Finish(entry.relativePath);
                this._dialog.close();
            }
        } else if (button.dataset.action === "cancel") {
            this._dialog.close();
        } else if (button.dataset.action === "refresh") {
            void this._LoadImages({ force: true });
        }
    }

    _Finish(value) {
        if (!this._resolvePick) {
            return;
        }
        const resolve = this._resolvePick;
        this._resolvePick = null;
        resolve(value);
    }
}
