import { GetAssetFileUrl } from "../panels/asset-browser/asset-browser-model.js";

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
        this._resolvePick = null;
        this._selectedPath = null;
        this._isLoading = false;
        this._isDisposed = false;
        this._onClick = (event) => this._HandleClick(event);
        this._onInput = () => this._RenderEntries();
        this._onClose = () => this._Finish(null);
        this._dialog.addEventListener("click", this._onClick);
        this._dialog.addEventListener("close", this._onClose);
        this._dialog.querySelector("[data-role='image-search']")
            .addEventListener("input", this._onInput);
        this._root.append(this._dialog);
    }

    PickImage({ initialPath = null } = {}) {
        if (this._isDisposed) {
            return Promise.resolve(null);
        }
        if (this._dialog.open) {
            this._dialog.close();
        }
        this._Finish(null);
        this._selectedPath = initialPath;
        this._dialog.querySelector("[data-role='image-search']").value = "";
        this._dialog.querySelector("[data-role='image-picker-status']").textContent =
            "Loading project images…";
        this._dialog.showModal();
        void this._LoadImages();
        return new Promise((resolve) => {
            this._resolvePick = resolve;
        });
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }
        this._isDisposed = true;
        this._Finish(null);
        this._dialog.removeEventListener("click", this._onClick);
        this._dialog.removeEventListener("close", this._onClose);
        this._dialog.querySelector("[data-role='image-search']")
            .removeEventListener("input", this._onInput);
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

    async _LoadImages() {
        if (this._isLoading) {
            return;
        }
        this._isLoading = true;
        try {
            const pendingPaths = [""];
            const visitedPaths = new Set();
            const images = [];
            while (pendingPaths.length > 0) {
                const path = pendingPaths.shift();
                if (visitedPaths.has(path)) {
                    continue;
                }
                visitedPaths.add(path);
                const query = new URLSearchParams({ path });
                const response = await this._fetcher(
                    "/api/assets?" + query.toString(),
                    { cache: "no-store" },
                );
                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data?.error?.message ?? `Could not list assets. HTTP ${response.status}.`);
                }
                for (const entry of data.entries ?? []) {
                    if (entry.kind === "directory") {
                        pendingPaths.push(entry.relativePath);
                    } else if (entry.type === "image") {
                        images.push(entry);
                    }
                }
            }
            images.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
            this._entries = images;
            this._dialog.querySelector("[data-role='image-picker-status']").textContent =
                images.length ? `${images.length} project image${images.length === 1 ? "" : "s"}` : "No images found in the project.";
            this._RenderEntries();
        } catch (error) {
            this._dialog.querySelector("[data-role='image-picker-status']").textContent =
                "Could not load project images: " + error.message;
            this._entries = [];
            this._RenderEntries();
        } finally {
            this._isLoading = false;
        }
    }

    _RenderEntries() {
        const container = this._dialog.querySelector("[data-role='image-picker-entries']");
        const query = this._dialog.querySelector("[data-role='image-search']")
            .value.trim().toLocaleLowerCase();
        const entries = this._entries.filter((entry) =>
            !query || entry.relativePath.toLocaleLowerCase().includes(query),
        );
        container.replaceChildren();
        for (const entry of entries) {
            const button = this._CreateButton("select-image", "");
            button.className = "project-image-picker-entry";
            button.dataset.imagePath = entry.relativePath;
            button.setAttribute("aria-pressed", String(entry.relativePath === this._selectedPath));
            const image = document.createElement("img");
            image.alt = "";
            image.loading = "lazy";
            image.src = GetAssetFileUrl(entry.relativePath);
            button.append(image, CreateElement("span", "", entry.relativePath));
            container.append(button);
        }
        if (entries.length === 0) {
            container.append(CreateElement("p", "", query ? "No images match this search." : "No project images are available."));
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
