export const SceneAction = Object.freeze({
    Switch: "switch",
    Close: "close",
    Open: "open",
    Create: "create",
    Save: "save",
});

export class EditorSceneChangePolicy {
    constructor({
        isHistoryBusy,
        isAuthoringBusy,
        isWorkspaceBusy,
        isPlayModeActive,
        subscribeToPlayMode,
    }) {
        this._isHistoryBusy = isHistoryBusy;
        this._isAuthoringBusy = isAuthoringBusy;
        this._isWorkspaceBusy = isWorkspaceBusy;
        this._isPlayModeActive = isPlayModeActive;
        this._subscribeToPlayMode = subscribeToPlayMode;
    }

    get IsPlayModeActive() {
        return this._isPlayModeActive();
    }

    CanChangeScene() {
        return !this._isAuthoringBusy() && !this.IsPlayModeActive;
    }

    CanStartPlayMode() {
        return (
            !this._isHistoryBusy() &&
            !this._isAuthoringBusy() &&
            !this._isWorkspaceBusy()
        );
    }

    GetPlayModeBlockMessage(action) {
        if (!this.IsPlayModeActive) {
            return null;
        }

        switch (action) {
            case SceneAction.Save:
                return "Stop play mode to save the scene.";
            case SceneAction.Create:
                return "Stop play mode to create a scene.";
            case SceneAction.Open:
                return "Stop play mode to open another scene.";
            case SceneAction.Close:
                return "Stop play mode to close this scene.";
            case SceneAction.Switch:
                return "Stop play mode to switch scenes.";
            default:
                return null;
        }
    }

    Subscribe(listener) {
        return this._subscribeToPlayMode(listener);
    }
}
