import {
    BuildFilterOptions,
    RefreshFrameSelection,
    SetOptions,
} from "../diagnostic-panel-utils.js";
import {
    BuildChildDurationByParent,
    GetScopeDepth,
} from "./model.js";
import { ProfilerPanelView } from "./panel-view.js";

const REFRESH_INTERVAL_MS = 1000;
const MAX_RECENT_FRAMES = 120;
const MAX_TIMELINE_SCOPES = 250;
const MAX_SCOPE_ROWS = 500;

export class ProfilerPanel {
    constructor(profiler, panelElement, gpuTiming = null) {
        if (
            !profiler ||
            typeof profiler.GetFrames !== "function" ||
            typeof profiler.GetAsyncSpans !== "function" ||
            !Number.isSafeInteger(profiler.DroppedAsyncSpanCount)
        ) {
            throw new TypeError("ProfilerPanel requires a profiler.");
        }

        if (!(panelElement instanceof HTMLElement)) {
            throw new TypeError("ProfilerPanel requires a panel element.");
        }

        this._profiler = profiler;
        this._root = panelElement;
        this._view = new ProfilerPanelView(panelElement, profiler, gpuTiming);
        this._refreshTimer = null;
        this._selectedFrameNumber = null;
        this._frameGraphScale = "auto";
        this._systemFilter = "";
        this._scopeFilter = "";
        this._lastRevision = -1;

        this._onClick = this._HandleClick.bind(this);
        this._onChange = this._HandleChange.bind(this);
        this._onInput = this._HandleInput.bind(this);

        this._root.addEventListener("click", this._onClick);
        this._root.addEventListener("change", this._onChange);
        this._root.addEventListener("input", this._onInput);
        this._UpdateCaptureButton();
        this._UpdateGpuTimingStatus();
        this._Refresh(true);
    }

    OnShow() {
        if (this._refreshTimer !== null) {
            return;
        }

        this._Refresh(true);
        this._refreshTimer = globalThis.setInterval(
            () => this._Refresh(),
            REFRESH_INTERVAL_MS,
        );
    }

    OnHide() {
        if (this._refreshTimer === null) {
            return;
        }

        globalThis.clearInterval(this._refreshTimer);
        this._refreshTimer = null;
    }

    Dispose() {
        this.OnHide();
        this._root.removeEventListener("click", this._onClick);
        this._root.removeEventListener("change", this._onChange);
        this._root.removeEventListener("input", this._onInput);
    }

    _HandleClick(event) {
        const button = event.target.closest("button");

        if (!button || !this._root.contains(button)) {
            return;
        }

        if (button.dataset.action === "capture") {
            this._profiler.SetEnabled(!this._profiler.IsEnabled);
            this._UpdateCaptureButton();
            this._RefreshFrames();
        }
    }

    _HandleChange(event) {
        const role = event.target.dataset.role;

        if (role === "frame-select") {
            this._selectedFrameNumber = Number(event.target.value);
            this._RefreshFrames();
        } else if (role === "system-filter") {
            this._systemFilter = event.target.value;
            this._RefreshFrames();
        } else if (role === "frame-graph-scale") {
            this._frameGraphScale = event.target.value;
            this._RefreshFrames();
        }
    }

    _HandleInput(event) {
        if (event.target.dataset.role === "scope-filter") {
            this._scopeFilter = event.target.value.trim().toLowerCase();
            this._RefreshFrames();
        }
    }

    _Refresh(force = false) {
        if (this._root.hidden) {
            return;
        }

        const gpuStatusChanged = this._UpdateGpuTimingStatus();
        const asyncSpans = this._profiler.GetAsyncSpans();
        const hasRunningAsyncSpans = asyncSpans.some(
            (span) => span.status === "running",
        );

        const profilerRevisionChanged =
            this._lastRevision !== this._profiler.Revision;

        if (!force && !gpuStatusChanged && !profilerRevisionChanged) {
            if (hasRunningAsyncSpans) {
                this._view.RenderAsyncSpans(asyncSpans);
            }

            return;
        }

        this._UpdateCaptureButton();
        this._RefreshFrames(asyncSpans);
    }

    _UpdateCaptureButton() {
        this._view.UpdateCaptureButton(this._profiler.IsEnabled);
    }

    _UpdateGpuTimingStatus() {
        return this._view.UpdateGpuTimingStatus();
    }

    _RefreshFrames(asyncSpans = this._profiler.GetAsyncSpans()) {
        const frames = this._profiler.GetFrames();
        this._RefreshSystemFilter(frames);
        const selectedFrame = RefreshFrameSelection(
            this._root.querySelector('[data-role="frame-select"]'),
            frames,
            this._selectedFrameNumber,
            (frameNumber) => {
                this._selectedFrameNumber = frameNumber;
                this._Refresh(true);
            },
        );
        this._selectedFrameNumber = selectedFrame?.frameNumber ?? null;
        const recentFrames = frames.slice(-MAX_RECENT_FRAMES);

        const visibleScopes = selectedFrame
            ? this._BuildVisibleScopes(selectedFrame)
            : [];
        const timelineScopes = visibleScopes.slice(0, MAX_TIMELINE_SCOPES);
        const tableScopes = visibleScopes.slice(0, MAX_SCOPE_ROWS);

        this._view.Render({
            recentFrames,
            selectedFrame,
            timelineScopes,
            tableScopes,
            totalVisibleScopes: visibleScopes.length,
            asyncSpans,
            frameGraphScale: this._frameGraphScale,
        });
        this._lastRevision = this._profiler.Revision;
    }

    _RefreshSystemFilter(frames) {
        const systemSelect = this._root.querySelector(
            '[data-role="system-filter"]',
        );
        const systemNames = new Set();

        for (const frame of frames) {
            for (const scope of frame.scopes) {
                if (scope.category === "system" && !scope.isAsync) {
                    systemNames.add(scope.name);
                }
            }
        }

        this._systemFilter = SetOptions(
            systemSelect,
            BuildFilterOptions(systemNames, "All systems"),
            this._systemFilter,
            (value) => {
                this._systemFilter = value;
                this._Refresh(true);
            },
        );
    }

    _BuildVisibleScopes(frame) {
        const scopes = frame.scopes;
        const childDurationByParent =
            BuildChildDurationByParent(scopes);
        const visibleScopes = [];

        for (let index = 0; index < scopes.length; index += 1) {
            const scope = scopes[index];

            if (scope.isAsync) {
                continue;
            }

            const depth = GetScopeDepth(
                scopes,
                index,
                this._systemFilter,
            );

            if (depth < 0) {
                continue;
            }

            if (
                this._scopeFilter !== "" &&
                !scope.name.toLowerCase().includes(this._scopeFilter)
            ) {
                continue;
            }

            visibleScopes.push({
                scope,
                depth,
                selfTime: Math.max(
                    0,
                    scope.durationMs -
                        (childDurationByParent.get(index) ?? 0),
                ),
            });
        }

        return visibleScopes;
    }

}
