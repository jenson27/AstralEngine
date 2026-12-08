import { AstralLogger } from "../../diagnostics/logger.js";

export const PlayModeState = Object.freeze({
    Edit: "edit",
    Starting: "starting",
    Playing: "playing",
    Paused: "paused",
});

function GetErrorMessage(error) {
    return error instanceof Error ? error.message : String(error);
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
    if (
        !sceneWorkspace ||
        typeof sceneWorkspace !== "object" ||
        !("ActiveDocument" in sceneWorkspace) ||
        !("PlaySession" in sceneWorkspace) ||
        typeof sceneWorkspace.AttachPlaySession !== "function" ||
        typeof sceneWorkspace.DetachPlaySession !== "function"
    ) {
        throw new TypeError("Play mode requires a scene workspace.");
    }
    if (
        !sceneManager ||
        typeof sceneManager !== "object" ||
        typeof sceneManager.LoadSceneDataSession !== "function" ||
        typeof sceneManager.DisposeSceneSession !== "function"
    ) {
        throw new TypeError("Play mode requires scene session management.");
    }
    if (
        !documentAdapter ||
        typeof documentAdapter !== "object" ||
        typeof documentAdapter.Serialize !== "function"
    ) {
        throw new TypeError("Play mode requires a scene document adapter.");
    }
    if (
        !selection ||
        typeof selection !== "object" ||
        !("Current" in selection) ||
        typeof selection.Select !== "function"
    ) {
        throw new TypeError("Play mode requires editor selection.");
    }
    if (typeof canStart !== "function") {
        throw new TypeError("Play mode start guard must be a function.");
    }
    if (typeof onExitPlayMode !== "function") {
        throw new TypeError("Play mode exit callback must be a function.");
    }
    if (
        !logger ||
        (typeof logger !== "object" && typeof logger !== "function") ||
        typeof logger.Error !== "function"
    ) {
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
        this._playSession = null;
        this._playData = null;
        this._documentId = null;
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
            scene === this._playSession?.Scene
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
        const selectedEntityId =
            this._selection.Current?.scene === authoredScene
                ? this._selection.Current.entityId
                : null;
        this._SetState(PlayModeState.Starting);

        let session = null;
        try {
            this._playData = this._documentAdapter.Serialize(authoredScene);
            this._documentId = document.id;
            session = await this._sceneManager.LoadSceneDataSession(
                this._playData,
            );

            if (this._isDisposed) {
                await this._sceneManager.DisposeSceneSession(session);
                return false;
            }

            await this._sceneWorkspace.AttachPlaySession(
                document.id,
                session,
            );
            if (this._isDisposed) {
                return false;
            }

            this._playSession = session;
            this._RestoreSelection(session.Scene, selectedEntityId);
            this._SetState(PlayModeState.Playing);
            return true;
        } catch (error) {
            this._logger.Error("Play mode failed to start.", error);
            await this._DisposeUnattachedSession(session);
            this._playData = null;
            this._documentId = null;
            this._playSession = null;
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

        const playScene = this._playSession?.Scene;
        const selectedEntityId =
            this._selection.Current?.scene === playScene
                ? this._selection.Current.entityId
                : null;
        const authoredScene =
            this._sceneWorkspace.ActiveDocument?.sceneSession.Scene ?? null;
        const disposal = this._sceneWorkspace.DetachPlaySession();

        this._playSession = null;
        this._playData = null;
        this._documentId = null;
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
        const previousSession = this._playSession;
        const selectedEntityId =
            this._selection.Current?.scene === previousSession?.Scene
                ? this._selection.Current.entityId
                : null;
        this._SetState(PlayModeState.Starting);

        let session = null;
        try {
            session = await this._sceneManager.LoadSceneDataSession(
                this._playData,
            );
            if (this._isDisposed) {
                await this._sceneManager.DisposeSceneSession(session);
                return false;
            }

            await this._sceneWorkspace.AttachPlaySession(
                this._documentId,
                session,
            );
            if (this._isDisposed) {
                return false;
            }

            this._playSession = session;
            this._RestoreSelection(session.Scene, selectedEntityId);
            this._SetState(PlayModeState.Playing);
            return true;
        } catch (error) {
            this._logger.Error("Play mode failed to restart.", error);
            await this._DisposeUnattachedSession(session);
            this._playSession = previousSession;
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
