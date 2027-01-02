import { GetErrorMessage } from "../shared/error-message.js";
import { PlayModeState } from "../shared/play-mode-state.js";
import { AstralLogger } from "../../diagnostics/logger.js";

export { PlayModeState };

export function IsPlayModeAudioPaused(state) {
    return (
        state === PlayModeState.Paused ||
        state === PlayModeState.Starting
    );
}

function IsSceneWorkspaceValid(sceneWorkspace) {
    return (
        !!sceneWorkspace &&
        typeof sceneWorkspace === "object" &&
        ("ActiveDocument" in sceneWorkspace) &&
        ("PlaySession" in sceneWorkspace) &&
        typeof sceneWorkspace.AttachPlaySession === "function" &&
        typeof sceneWorkspace.DetachPlaySession === "function"
    );
}

function IsSceneManagerValid(sceneManager) {
    return (
        !!sceneManager &&
        typeof sceneManager === "object" &&
        typeof sceneManager.LoadSceneDataSession === "function" &&
        typeof sceneManager.DisposeSceneSession === "function"
    );
}

function IsDocumentAdapterValid(documentAdapter) {
    return (
        !!documentAdapter &&
        typeof documentAdapter === "object" &&
        typeof documentAdapter.Serialize === "function"
    );
}

function IsSelectionValid(selection) {
    return (
        !!selection &&
        typeof selection === "object" &&
        ("Current" in selection) &&
        typeof selection.Select === "function"
    );
}

function IsLoggerValid(logger) {
    return (
        !!logger &&
        (typeof logger === "object" || typeof logger === "function") &&
        typeof logger.Error === "function"
    );
}

function ValidateDependencies({
    sceneWorkspace,
    sceneManager,
    documentAdapter,
    selection,
    canStart,
    onExitPlayMode,
    logger,
}) {
    if (!IsSceneWorkspaceValid(sceneWorkspace)) {
        throw new TypeError("Play mode requires a scene workspace.");
    }
    if (!IsSceneManagerValid(sceneManager)) {
        throw new TypeError("Play mode requires scene session management.");
    }
    if (!IsDocumentAdapterValid(documentAdapter)) {
        throw new TypeError("Play mode requires a scene document adapter.");
    }
    if (!IsSelectionValid(selection)) {
        throw new TypeError("Play mode requires editor selection.");
    }
    if (typeof canStart !== "function") {
        throw new TypeError("Play mode start guard must be a function.");
    }
    if (typeof onExitPlayMode !== "function") {
        throw new TypeError("Play mode exit callback must be a function.");
    }
    if (!IsLoggerValid(logger)) {
        throw new TypeError("Play mode requires a logger.");
    }
}

export class EditorPlayModeController {
    constructor({
        sceneWorkspace,
        sceneManager,
        documentAdapter,
        selection,
        canStart = () => true,
        onExitPlayMode = () => {},
        logger = AstralLogger,
    }) {
        ValidateDependencies({
            sceneWorkspace,
            sceneManager,
            documentAdapter,
            selection,
            canStart,
            onExitPlayMode,
            logger,
        });

        this._sceneWorkspace = sceneWorkspace;
        this._sceneManager = sceneManager;
        this._documentAdapter = documentAdapter;
        this._selection = selection;
        this._canStart = canStart;
        this._onExitPlayMode = onExitPlayMode;
        this._logger = logger;
        this._state = PlayModeState.Edit;
        this._playData = null;
        this._listeners = new Set();
        this._isDisposed = false;
    }

    get State() {
        return this._state;
    }

    get IsActive() {
        return this._state !== PlayModeState.Edit;
    }

    IsSimulationEnabled(scene) {
        return (
            this._state === PlayModeState.Playing &&
            scene === this._sceneWorkspace.PlaySession?.session.Scene
        );
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError("Play mode listener must be a function.");
        }

        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    async Play() {
        if (
            this._isDisposed ||
            this._state !== PlayModeState.Edit ||
            !this._canStart()
        ) {
            return false;
        }

        const document = this._sceneWorkspace.ActiveDocument;
        if (!document) {
            return false;
        }

        const authoredScene = document.sceneSession.Scene;
        const selectedEntityId = this._GetSelectedEntityId(authoredScene);
        this._SetState(PlayModeState.Starting);

        let session = null;
        try {
            this._playData = this._documentAdapter.Serialize(authoredScene);
            return await this._LoadAndAttachCopy(
                document.id,
                this._playData,
                selectedEntityId,
                (loadedSession) => {
                    session = loadedSession;
                },
            );
        } catch (error) {
            this._logger.Error("Play mode failed to start.", error);
            await this._DisposeUnattachedSession(session);
            this._playData = null;
            this._SetState(PlayModeState.Edit);
            this._Notify({
                type: "error",
                message: "Could not start play mode: " + GetErrorMessage(error),
            });
            return false;
        }
    }

    Pause() {
        if (this._isDisposed || this._state !== PlayModeState.Playing) {
            return false;
        }

        this._SetState(PlayModeState.Paused);
        return true;
    }

    Resume() {
        if (this._isDisposed || this._state !== PlayModeState.Paused) {
            return false;
        }

        this._SetState(PlayModeState.Playing);
        return true;
    }

    async Stop() {
        if (
            this._isDisposed ||
            ![PlayModeState.Playing, PlayModeState.Paused].includes(
                this._state,
            ) ||
            !this._canStart()
        ) {
            return false;
        }

        const playScene = this._sceneWorkspace.PlaySession?.session.Scene;
        const selectedEntityId = this._GetSelectedEntityId(playScene);
        const authoredScene =
            this._sceneWorkspace.ActiveDocument?.sceneSession.Scene ?? null;
        const disposal = this._sceneWorkspace.DetachPlaySession();

        this._playData = null;
        if (authoredScene) {
            this._RestoreSelection(authoredScene, selectedEntityId);
        }
        this._SetState(PlayModeState.Edit);
        try {
            this._onExitPlayMode();
        } catch (error) {
            this._logger.Error("Play mode exit callback failed.", error);
        }

        try {
            await disposal;
        } catch (error) {
            this._logger.Error("Play mode failed to stop.", error);
        }
        return true;
    }

    async Restart() {
        if (
            this._isDisposed ||
            ![PlayModeState.Playing, PlayModeState.Paused].includes(
                this._state,
            ) ||
            !this._canStart()
        ) {
            return false;
        }

        const previousState = this._state;
        const playSession = this._sceneWorkspace.PlaySession;
        const selectedEntityId = this._GetSelectedEntityId(
            playSession?.session.Scene,
        );
        this._SetState(PlayModeState.Starting);

        let session = null;
        try {
            return await this._LoadAndAttachCopy(
                playSession.documentId,
                this._playData,
                selectedEntityId,
                (loadedSession) => {
                    session = loadedSession;
                },
            );
        } catch (error) {
            this._logger.Error("Play mode failed to restart.", error);
            await this._DisposeUnattachedSession(session);
            this._SetState(previousState);
            this._Notify({
                type: "error",
                message: "Could not restart play mode: " + GetErrorMessage(error),
            });
            return false;
        }
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._listeners.clear();
    }

    _SetState(state) {
        this._state = state;
        this._Notify({ type: "state", state });
    }

    _Notify(change) {
        for (const listener of [...this._listeners]) {
            try {
                listener(this, change);
            } catch (error) {
                this._logger.Error("Play mode listener failed.", error);
            }
        }
    }

    async _LoadAndAttachCopy(documentId, data, selectedEntityId, onSessionLoaded) {
        const session = await this._sceneManager.LoadSceneDataSession(data);
        onSessionLoaded(session);
        if (this._isDisposed) {
            await this._sceneManager.DisposeSceneSession(session);
            return false;
        }

        await this._sceneWorkspace.AttachPlaySession(documentId, session);
        if (this._isDisposed) {
            return false;
        }

        this._RestoreSelection(session.Scene, selectedEntityId);
        this._SetState(PlayModeState.Playing);
        return true;
    }

    _GetSelectedEntityId(scene) {
        return this._selection.Current?.scene === scene
            ? this._selection.Current.entityId
            : null;
    }

    _RestoreSelection(scene, entityId) {
        if (
            typeof entityId === "string" &&
            scene.EntityManager.GetEntityIds().includes(entityId)
        ) {
            this._selection.Select(scene, entityId);
        }
    }

    async _DisposeUnattachedSession(session) {
        if (
            !session ||
            this._sceneWorkspace.PlaySession?.session === session
        ) {
            return;
        }

        try {
            await this._sceneManager.DisposeSceneSession(session);
        } catch (error) {
            this._logger.Error("Play mode session cleanup failed.", error);
        }
    }
}
