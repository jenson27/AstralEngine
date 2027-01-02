import { CreateElement } from "../../ui/dom-utils.js";
import {
    FormatAssetFileSize,
    GetAssetFileTypeLabel,
    GetAssetIconName,
    GetAssetFileUrl,
} from "./asset-browser-model.js";

export class AssetBrowserDetailsView {
    constructor(rootElement, { getCatalogAssetIds, prefabActions = null }) {
        this._root = rootElement;
        this._getCatalogAssetIds = getCatalogAssetIds;
        this._prefabActions = prefabActions;
        this._onClick = (event) => this._HandleClick(event);
        this._root.addEventListener("click", this._onClick);
    }

    Render({ entries, selectedRelativePath }) {
        const selectedEntry = entries.find(
            (entry) =>
                entry.relativePath === selectedRelativePath &&
                entry.kind === "file",
        );
        if (selectedEntry) {
            this._RenderSelectedFileDetails(selectedEntry);
        } else {
            this._RenderEmptyDetails();
        }
    }

    _RenderEmptyDetails() {
        this._root.replaceChildren();
        const heading = CreateElement(
            "h3",
            "asset-browser-details-heading",
        );
        heading.textContent = "Details";
        const detailsBody = CreateElement(
            "div",
            "asset-browser-details-body asset-browser-details-body-empty",
        );
        const empty = CreateElement("p", "asset-browser-empty");
        empty.textContent = "Select a file to view its details.";
        detailsBody.append(empty);
        this._root.append(heading, detailsBody);
    }

    _RenderSelectedFileDetails(entry) {
        this._root.replaceChildren();
        const heading = CreateElement(
            "h3",
            "asset-browser-details-heading",
        );
        heading.textContent = entry.name;
        const detailsBody = CreateElement("div", "asset-browser-details-body");
        const metadata = this._CreateMetadata(entry);
        detailsBody.append(this._CreatePreview(entry), metadata);
        if (entry.type === "prefab" && this._prefabActions !== null) {
            const button = CreateElement(
                "button",
                "asset-browser-place-prefab",
            );
            button.type = "button";
            button.textContent = "Place in Active Scene";
            button.dataset.assetPath = entry.relativePath;
            const blockMessage = this._prefabActions.getBlockMessage();
            button.disabled = blockMessage !== null;
            button.title = blockMessage ?? "";
            detailsBody.append(button);
        }
        this._root.append(heading, detailsBody);
    }

    _HandleClick(event) {
        const button = event.target.closest("[data-asset-path]");
        if (
            !button ||
            !this._root.contains(button) ||
            button.className !== "asset-browser-place-prefab" ||
            button.disabled
        ) {
            return;
        }

        this._prefabActions.onPlace(button.dataset.assetPath);
    }

    Dispose() {
        this._root.removeEventListener("click", this._onClick);
    }

    _CreatePreview(entry) {
        const preview = CreateElement("div", "asset-browser-preview");
        if (entry.type === "image") {
            preview.append(this._CreateImagePreview(entry, preview));
            return preview;
        }

        const typeIcon = CreateElement(
            "span",
            "asset-browser-preview-icon",
        );
        typeIcon.setAttribute("aria-hidden", "true");
        typeIcon.dataset.icon = GetAssetIconName(entry);
        typeIcon.textContent = GetAssetFileTypeLabel(entry.type).toUpperCase();
        preview.append(typeIcon);
        return preview;
    }

    _CreateImagePreview(entry, preview) {
        const image = document.createElement("img");
        image.alt = "Preview of " + entry.name;
        image.addEventListener("error", () => {
            image.remove();
            const fallback = CreateElement(
                "span",
                "asset-browser-preview-icon",
            );
            fallback.dataset.icon = GetAssetIconName(entry);
            fallback.textContent = "Image preview unavailable.";
            preview.append(fallback);
        }, { once: true });
        image.src = GetAssetFileUrl(entry.relativePath);
        return image;
    }

    _CreateMetadata(entry) {
        const metadata = CreateElement("dl", "asset-browser-detail-list");
        const assetIds = this._getCatalogAssetIds(entry.relativePath);
        const fields = [
            ["Type", GetAssetFileTypeLabel(entry.type)],
            ["Catalog status", assetIds.length ? "Registered" : "Unregistered"],
            ["Asset IDs", assetIds.length ? assetIds.join(", ") : "—"],
            ["Path", entry.relativePath],
            ["Size", FormatAssetFileSize(entry.sizeBytes)],
        ];

        for (const [label, value] of fields) {
            this._AppendMetadataRow(metadata, label, value);
        }
        return metadata;
    }

    _AppendMetadataRow(metadata, labelText, value) {
        const term = CreateElement("dt", "asset-browser-detail-label");
        const description = CreateElement(
            "dd",
            "asset-browser-detail-value",
        );
        term.textContent = labelText;
        description.textContent = value;
        metadata.append(term, description);
    }
}
