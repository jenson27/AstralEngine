import { GetErrorMessage } from "../shared/error-message.js";

export class PhysicsLayerSettingsPanel {
    constructor(rootElement, settingsController) {
        if (!(rootElement instanceof HTMLElement)) {
            throw new TypeError(
                "Physics layer settings require a panel content element.",
            );
        }
        if (
            !settingsController ||
            typeof settingsController.GetLayers !== "function" ||
            typeof settingsController.SetLayerNames !== "function" ||
            typeof settingsController.Save !== "function"
        ) {
            throw new TypeError(
                "Physics layer settings require a settings controller.",
            );
        }

        this._root = rootElement;
        this._settingsController = settingsController;
        this._hasDraftChanges = false;
        this._isSaving = false;
        this._onInput = (event) => this._HandleInput(event);
        this._onClick = (event) => void this._HandleClick(event);
        this._Mount();
    }

    Dispose() {
        this._root.removeEventListener("input", this._onInput);
        this._root.removeEventListener("click", this._onClick);
    }

    _Mount() {
        this._root.classList.add("physics-layer-settings-panel");
        this._root.innerHTML = `
            <p class="physics-layer-settings-description">
                Layer slots keep their bit positions. Names can change without changing collision behavior.
            </p>
            <div class="physics-layer-settings-grid" data-role="physics-layers"></div>
            <div class="physics-layer-settings-actions">
                <button type="button" data-action="save-layers" disabled>Save Layers</button>
                <output data-role="physics-layer-status" aria-live="polite"></output>
            </div>`;

        const grid = this._root.querySelector('[data-role="physics-layers"]');
        for (const layer of this._settingsController.GetLayers()) {
            const label = document.createElement("label");
            label.className = "physics-layer-setting";
            const caption = document.createElement("span");
            caption.textContent = `${layer.slot}:`;
            const input = document.createElement("input");
            input.type = "text";
            input.value = layer.name;
            input.maxLength = 32;
            input.dataset.physicsLayerSlot = String(layer.slot);
            input.setAttribute("aria-label", `Physics layer ${layer.slot} name`);
            input.disabled = layer.slot === 0;
            label.append(caption, input);
            grid.append(label);
        }
        this._root.addEventListener("input", this._onInput);
        this._root.addEventListener("click", this._onClick);
    }

    _HandleInput(event) {
        if (!event.target.closest("[data-physics-layer-slot]")) {
            return;
        }
        this._hasDraftChanges = true;
        this._SetStatus("");
        this._UpdateSaveButton();
    }

    async _HandleClick(event) {
        const button = event.target.closest('[data-action="save-layers"]');
        if (!button || !this._root.contains(button) || this._isSaving) {
            return;
        }

        const names = [...this._root.querySelectorAll("[data-physics-layer-slot]")]
            .sort(
                (left, right) =>
                    Number(left.dataset.physicsLayerSlot) -
                    Number(right.dataset.physicsLayerSlot),
            )
            .map((input) => input.value);
        this._isSaving = true;
        this._UpdateSaveButton();
        this._SetStatus("");
        try {
            this._settingsController.SetLayerNames(names);
            await this._settingsController.Save();
            this._hasDraftChanges = false;
            for (const layer of this._settingsController.GetLayers()) {
                const input = this._root.querySelector(
                    `[data-physics-layer-slot="${layer.slot}"]`,
                );
                if (input) {
                    input.value = layer.name;
                }
            }
            this._SetStatus("Physics layers saved.");
        } catch (error) {
            this._SetStatus(
                GetErrorMessage(error),
                true,
            );
        } finally {
            this._isSaving = false;
            this._UpdateSaveButton();
        }
    }

    _UpdateSaveButton() {
        const button = this._root.querySelector('[data-action="save-layers"]');
        if (button) {
            button.disabled = !this._hasDraftChanges || this._isSaving;
        }
    }

    _SetStatus(message, isError = false) {
        const status = this._root.querySelector(
            '[data-role="physics-layer-status"]',
        );
        if (status) {
            status.textContent = message;
            status.dataset.error = isError ? "true" : "false";
        }
    }
}
