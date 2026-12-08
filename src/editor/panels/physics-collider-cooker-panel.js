import { GetErrorMessage } from "../shared/error-message.js";
import { PROJECT_ASSETS_CHANGED_EVENT } from "../shared/project-constants.js";
import { AstralLogger } from "../../diagnostics/logger.js";
import { PhysicsColliderCookerController } from "../physics-collider/physics-collider-cooker-controller.js";

function CreateOption(value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
}

function FormatByteSize(value) {
    if (value < 1024) {
        return `${value} bytes`;
    }
    if (value < 1024 * 1024) {
        return `${(value / 1024).toFixed(1)} KiB`;
    }
    return `${(value / (1024 * 1024)).toFixed(2)} MiB`;
}

export class PhysicsColliderCookerPanel {
    constructor(
        rootElement,
        {
            getAssetMetadata,
            fileStore,
            onSaved = () => {},
            logger = AstralLogger,
            eventTarget = globalThis.window,
        },
    ) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError("Physics collider cooker requires a panel element.");
        }
        if (typeof onSaved !== "function") {
            throw new TypeError("Physics collider cooker save handler must be a function.");
        }
        this._root = rootElement;
        this._controller = new PhysicsColliderCookerController({
            getAssetMetadata,
            fileStore,
        });
        this._onSaved = onSaved;
        this._logger = logger;
        this._eventTarget = eventTarget;
        this._snapshot = null;
        this._preview = null;
        this._existingAssetId = null;
        this._isBusy = false;
        this._isDisposed = false;
        this._onClick = (event) => void this._HandleClick(event);
        this._onChange = (event) => void this._HandleChange(event);
        this._onInput = (event) => this._HandleInput(event);
        this._onProjectAssetsChanged = () => void this.Refresh();
        this._Mount();
        this._eventTarget?.addEventListener(
            PROJECT_ASSETS_CHANGED_EVENT,
            this._onProjectAssetsChanged,
        );
    }

    OnShow() {
        void this.Refresh();
    }

    Dispose() {
        this._isDisposed = true;
        this._root.removeEventListener("click", this._onClick);
        this._root.removeEventListener("change", this._onChange);
        this._root.removeEventListener("input", this._onInput);
        this._eventTarget?.removeEventListener(
            PROJECT_ASSETS_CHANGED_EVENT,
            this._onProjectAssetsChanged,
        );
    }

    _Mount() {
        this._root.classList.add("physics-collider-cooker-panel");
        this._root.innerHTML = `
            <p class="physics-collider-cooker-description">
                Cook a dedicated collision GLB into version 1 convex hulls or a static mesh BVH. Each GLB primitive is one explicit collision piece.
            </p>
            <section class="physics-collider-cooker-section">
                <h3>Existing cooked assets</h3>
                <div class="physics-collider-cooker-row">
                    <select data-role="existing-asset" aria-label="Existing physics collider asset">
                        <option value="">No cooked assets</option>
                    </select>
                    <button type="button" data-action="load-existing">Load for recook</button>
                    <button type="button" data-action="refresh">Refresh stale status</button>
                </div>
            </section>
            <section class="physics-collider-cooker-section">
                <h3>Cook source</h3>
                <label class="physics-collider-cooker-field">
                    Collision-only GLB asset
                    <select data-role="source-asset" aria-label="Collision-only GLB asset">
                        <option value="">No GLB assets</option>
                    </select>
                </label>
                <div class="physics-collider-cooker-row">
                    <label class="physics-collider-cooker-field">
                        Asset name
                        <input data-role="asset-name" type="text" autocomplete="off" spellcheck="false" placeholder="crate-collision" />
                    </label>
                    <button type="button" data-action="load-source">Load GLB</button>
                </div>
                <div data-role="primitive-list" class="physics-collider-primitive-list"></div>
                <div class="physics-collider-cooker-actions">
                    <button type="button" data-action="preview" disabled>Cook Preview</button>
                    <button type="button" data-action="save" disabled>Save Cooked Asset</button>
                    <output data-role="asset-size" aria-live="polite"></output>
                </div>
            </section>
            <output data-role="cooker-status" aria-live="polite"></output>`;
        this._root.addEventListener("click", this._onClick);
        this._root.addEventListener("change", this._onChange);
        this._root.addEventListener("input", this._onInput);
    }

    async Refresh() {
        if (this._isDisposed || this._isBusy) {
            return;
        }
        this._SetBusy(true);
        this._SetStatus("Checking cooked assets against their source GLBs…");
        try {
            const { sources, cookedAssets } =
                await this._controller.GetAssetChoices();
            if (this._isDisposed) {
                return;
            }
            const sourceSelect = this._root.querySelector('[data-role="source-asset"]');
            const selectedSource = sourceSelect.value;
            sourceSelect.replaceChildren(CreateOption("", "Choose a GLB source"));
            for (const source of sources) {
                sourceSelect.append(CreateOption(source.id, source.id));
            }
            if (sources.some((source) => source.id === selectedSource)) {
                sourceSelect.value = selectedSource;
            }

            const assetSelect = this._root.querySelector('[data-role="existing-asset"]');
            const selectedAsset = assetSelect.value;
            assetSelect.replaceChildren(CreateOption("", "Choose a cooked asset"));
            for (const report of cookedAssets) {
                let state = report.sourceError
                    ? "Source unavailable"
                    : report.stale
                        ? "Stale"
                        : "Current";
                assetSelect.append(CreateOption(
                    report.descriptor.id,
                    `${state} · ${report.descriptor.id}`,
                ));
            }
            if (cookedAssets.some((report) => report.descriptor.id === selectedAsset)) {
                assetSelect.value = selectedAsset;
            }
            this._SetStatus(
                cookedAssets.some((report) => report.stale)
                    ? "Stale assets require an explicit recook."
                    : "Cooked asset status is current.",
            );
        } catch (error) {
            this._logger.Error("Physics collider status refresh failed.", error);
            this._SetStatus(GetErrorMessage(error), true);
        } finally {
            this._SetBusy(false);
        }
    }

    async _HandleClick(event) {
        const button = event.target.closest("[data-action]");
        if (!button || !this._root.contains(button) || this._isBusy) {
            return;
        }
        const action = button.dataset.action;
        if (action === "refresh") {
            await this.Refresh();
        } else if (action === "load-source") {
            await this._LoadSource();
        } else if (action === "load-existing") {
            await this._LoadExisting();
        } else if (action === "preview") {
            this._CreatePreview();
        } else if (action === "save") {
            await this._Save();
        }
    }

    async _HandleChange(event) {
        const input = event.target;
        if (input.matches("[data-primitive-shape]")) {
            const primitive = this._snapshot?.primitives[Number(input.dataset.primitiveIndex)];
            if (primitive) {
                primitive.shape = input.value;
                this._InvalidatePreview();
            }
        } else if (input.matches('[data-role="source-asset"]')) {
            this._snapshot = null;
            this._existingAssetId = null;
            this._root.querySelector('[data-role="asset-name"]').disabled = false;
            this._root.querySelector('[data-role="primitive-list"]').replaceChildren();
            this._InvalidatePreview();
            this._SetStatus("Load the selected GLB before cooking it.");
        }
    }

    _HandleInput(event) {
        if (event.target.matches('[data-role="asset-name"]')) {
            this._InvalidatePreview();
        }
    }

    async _LoadSource() {
        const sourceAssetId = this._root.querySelector('[data-role="source-asset"]').value;
        if (!sourceAssetId) {
            this._SetStatus("Choose a GLB source first.", true);
            return;
        }
        this._SetBusy(true);
        this._SetStatus("Loading GLB collision geometry…");
        try {
            this._snapshot = await this._controller.LoadSource(sourceAssetId);
            this._existingAssetId = null;
            const name = this._root.querySelector('[data-role="asset-name"]');
            name.disabled = false;
            name.value = "";
            this._RenderPrimitives();
            this._InvalidatePreview();
            this._SetStatus(`Loaded ${this._snapshot.primitives.length} GLB primitives.`);
        } catch (error) {
            this._logger.Error("Physics collider source load failed.", error);
            this._SetStatus(GetErrorMessage(error), true);
        } finally {
            this._SetBusy(false);
        }
    }

    async _LoadExisting() {
        const assetId = this._root.querySelector('[data-role="existing-asset"]').value;
        if (!assetId) {
            this._SetStatus("Choose a cooked asset to recook.", true);
            return;
        }
        this._SetBusy(true);
        this._SetStatus("Loading cooked asset provenance…");
        try {
            const existing = await this._controller.LoadExisting(assetId);
            this._snapshot = existing.snapshot;
            this._existingAssetId = assetId;
            const name = this._root.querySelector('[data-role="asset-name"]');
            name.value = assetId.slice("physics-collider:".length);
            name.disabled = true;
            this._root.querySelector('[data-role="source-asset"]').value =
                existing.definition.source.glbAssetId;
            this._RenderPrimitives();
            this._InvalidatePreview();
            this._SetStatus(
                existing.definition.source.sha256 === this._snapshot.sourceHash
                    ? "Source loaded. Review primitive choices, then cook and save explicitly."
                    : "Source is stale. Review primitive choices, then cook and save explicitly.",
            );
        } catch (error) {
            this._logger.Error("Physics collider recook source load failed.", error);
            this._SetStatus(GetErrorMessage(error), true);
        } finally {
            this._SetBusy(false);
        }
    }

    _RenderPrimitives() {
        const list = this._root.querySelector('[data-role="primitive-list"]');
        list.replaceChildren();
        for (const primitive of this._snapshot?.primitives ?? []) {
            const row = document.createElement("div");
            row.className = "physics-collider-primitive-row";
            const description = document.createElement("span");
            const triangleCount = primitive.indices.length / 3;
            description.textContent = `Primitive ${primitive.sourcePrimitiveIndex} · ${primitive.vertices.length} vertices · ${triangleCount} triangles`;
            const select = document.createElement("select");
            select.dataset.primitiveShape = "true";
            select.dataset.primitiveIndex = String(primitive.sourcePrimitiveIndex);
            for (const [value, label] of [
                ["ignore", "Ignore"],
                ["convex", "Convex hull"],
                ["staticMesh", "Static mesh"],
            ]) {
                select.append(CreateOption(value, label));
            }
            select.value = primitive.shape;
            row.append(description, select);
            list.append(row);
        }
    }

    _CreatePreview() {
        if (!this._snapshot) {
            return;
        }
        try {
            const name = this._root.querySelector('[data-role="asset-name"]').value.trim();
            this._preview = this._controller.Cook(this._snapshot, name);
            this._root.querySelector('[data-role="asset-size"]').textContent =
                `JSON size: ${FormatByteSize(this._preview.byteSize)}`;
            this._SetStatus("Cook preview is ready. Save to register this version 1 asset.");
        } catch (error) {
            this._preview = null;
            this._logger.Error("Physics collider cook preview failed.", error);
            this._SetStatus(GetErrorMessage(error), true);
        }
        this._UpdateButtons();
    }

    async _Save() {
        if (!this._preview) {
            return;
        }
        const preview = this._preview;
        const existingAssetId = this._existingAssetId;
        this._SetBusy(true);
        this._SetStatus("Saving cooked geometry and asset manifest…");
        try {
            await this._controller.Save(preview, existingAssetId);
            this._eventTarget?.dispatchEvent(new Event(PROJECT_ASSETS_CHANGED_EVENT));
            await this._onSaved();
            this._SetStatus(`Saved ${preview.descriptor.id} (${FormatByteSize(preview.byteSize)}).`);
            this._preview = null;
        } catch (error) {
            this._logger.Error("Physics collider asset save failed.", error);
            this._SetStatus(GetErrorMessage(error), true);
        } finally {
            this._SetBusy(false);
        }
    }

    _InvalidatePreview() {
        this._preview = null;
        this._root.querySelector('[data-role="asset-size"]').textContent = "";
        this._UpdateButtons();
    }

    _UpdateButtons() {
        this._root.querySelector('[data-action="preview"]').disabled =
            this._isBusy || !this._snapshot;
        this._root.querySelector('[data-action="save"]').disabled =
            this._isBusy || !this._preview;
        this._root.querySelector('[data-action="load-source"]').disabled = this._isBusy;
        this._root.querySelector('[data-action="load-existing"]').disabled = this._isBusy;
        this._root.querySelector('[data-action="refresh"]').disabled = this._isBusy;
    }

    _SetBusy(isBusy) {
        this._isBusy = isBusy;
        this._UpdateButtons();
    }

    _SetStatus(message, isError = false) {
        const status = this._root.querySelector('[data-role="cooker-status"]');
        status.textContent = message;
        status.dataset.error = String(isError);
    }
}
