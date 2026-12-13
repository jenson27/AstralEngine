import assert from "node:assert/strict";
import test from "node:test";
import { CreateBrowserSceneManager } from "../../src/browser/browser-scene-runtime.js";
import { EditorCommandHistory } from "../../src/editor/state/editor-command-history.js";
import { EditorSelection } from "../../src/editor/state/editor-selection.js";
import { EditorSceneWorkspace } from "../../src/editor/scene/editor-scene-workspace.js";
import {
    EditorPlayModeController,
    PlayModeState,
} from "../../src/editor/scene/editor-play-mode-controller.js";
import { SpriteActionRegistry } from "../../src/systems/sprite-action-registry.js";

const CAMERA_ID = "00000000-0000-4000-8000-000000000001";
const ENTITY_ID = "00000000-0000-4000-8000-000000000002";

function CreateSceneData({ includeEntity = true } = {}) {
    return {
        format: "astral-scene",
        version: 1,
        name: "play-mode-scene",
        assets: [],
        activeCameraEntityId: CAMERA_ID,
        entities: [
            {
                id: CAMERA_ID,
                name: "Main Camera",
                components: [
                    {
                        typeId: "transform",
                        version: 1,
                        data: {
                            position: [0, 0, 5],
                            rotation: [0, 0, 0],
                            scale: [1, 1, 1],
                        },
                    },
                    {
                        typeId: "camera",
                        version: 1,
                        data: {
                            fieldOfView: Math.PI / 3,
                            nearPlane: 0.1,
                            farPlane: 100,
                        },
                    },
                ],
            },
            ...(includeEntity
                ? [
                      {
                          id: ENTITY_ID,
                          name: "Selected Entity",
                          components: [
                              {
                                  typeId: "transform",
                                  version: 1,
                                  data: {
                                      position: [0, 0, 0],
                                      rotation: [0, 0, 0],
                                      scale: [1, 1, 1],
                                  },
                              },
                          ],
                      },
                  ]
                : []),
        ],
    };
}

function CreateSceneManager() {
    return CreateBrowserSceneManager({
        renderer: {
            ClearRenderItems() {},
            SetRenderItems() {},
        },
        inputManager: {
            IsActionDown: () => false,
            GetPointerDelta: () => ({ x: 0, y: 0 }),
            IsPointerLocked: () => false,
            WasActionPressed: () => false,
        },
        audioMixer: {
            Play: () => null,
            Stop: () => false,
            StopOwner: () => 0,
        },
        assetRuntime: {
            catalog: {
                GetRequired(assetId) {
                    throw new Error(`Unexpected asset lookup: ${assetId}`);
                },
            },
            manager: {
                Acquire(assetId) {
                    throw new Error(`Unexpected asset load: ${assetId}`);
                },
            },
        },
        spriteActionRegistry: new SpriteActionRegistry(),
        game: {
            RegisterSceneTypes() {},
            CreateSystems: () => [],
        },
    });
}

async function CreateHarness(context, {
    canStart = () => true,
    onExitPlayMode = () => {},
    serialize = () => CreateSceneData(),
    logger = null,
    openDocument = true,
} = {}) {
    const sceneManager = CreateSceneManager();
    const commandHistory = new EditorCommandHistory();
    const selection = new EditorSelection();
    const sceneWorkspace = new EditorSceneWorkspace({
        sceneManager,
        commandHistory,
        selection,
    });
    const authoredDocument = openDocument
        ? await sceneWorkspace.OpenImportedScene(
              CreateSceneData(),
              "play-mode.scene.json",
          )
        : null;
    const serializeCalls = [];
    const documentAdapter = {
        Serialize(scene) {
            serializeCalls.push(scene);
            return serialize(scene);
        },
    };
    const errors = [];
    const testLogger = logger ?? {
        Error(message, error) {
            errors.push({ message, error });
        },
    };
    const controller = new EditorPlayModeController({
        sceneWorkspace,
        sceneManager,
        documentAdapter,
        selection,
        canStart,
        onExitPlayMode,
        logger: testLogger,
    });

    context.after(async () => {
        controller.Dispose();
        sceneWorkspace.Dispose();
        await sceneManager.Dispose();
    });

    return {
        authoredDocument,
        commandHistory,
        controller,
        documentAdapter,
        errors,
        sceneManager,
        sceneWorkspace,
        selection,
        serializeCalls,
    };
}

test("Play attaches a copy and enables simulation only for that scene", async (context) => {
    const {
        authoredDocument,
        controller,
        sceneManager,
        sceneWorkspace,
        serializeCalls,
    } = await CreateHarness(context);
    const stateChanges = [];
    controller.Subscribe((_controller, change) => {
        if (change.type === "state") {
            stateChanges.push(change.state);
        }
    });

    assert.equal(controller.IsActive, false);
    assert.equal(await controller.Play(), true);

    const playSession = sceneWorkspace.PlaySession.session;
    assert.equal(controller.IsActive, true);
    assert.deepEqual(stateChanges, [PlayModeState.Starting, PlayModeState.Playing]);
    assert.strictEqual(sceneManager.ActiveSceneSession, playSession);
    assert.notStrictEqual(playSession.Scene, authoredDocument.sceneSession.Scene);
    assert.equal(controller.IsSimulationEnabled(playSession.Scene), true);
    assert.equal(
        controller.IsSimulationEnabled(authoredDocument.sceneSession.Scene),
        false,
    );
    assert.deepEqual(serializeCalls, [authoredDocument.sceneSession.Scene]);
});

test("Pause and Resume switch simulation off and on", async (context) => {
    const { controller, sceneWorkspace } = await CreateHarness(context);
    assert.equal(await controller.Play(), true);
    const playScene = sceneWorkspace.PlaySession.session.Scene;

    assert.equal(controller.Pause(), true);
    assert.equal(controller.State, PlayModeState.Paused);
    assert.equal(controller.IsSimulationEnabled(playScene), false);

    assert.equal(controller.Resume(), true);
    assert.equal(controller.State, PlayModeState.Playing);
    assert.equal(controller.IsSimulationEnabled(playScene), true);
});

test("Stop restores the authored session and disposes the play copy", async (context) => {
    let exitCount = 0;
    const {
        authoredDocument,
        controller,
        sceneManager,
        sceneWorkspace,
    } = await CreateHarness(context, {
        onExitPlayMode: () => {
            exitCount += 1;
        },
    });
    await controller.Play();
    controller.Pause();
    const playSession = sceneWorkspace.PlaySession.session;

    assert.equal(await controller.Stop(), true);

    assert.equal(controller.State, PlayModeState.Edit);
    assert.equal(controller.IsActive, false);
    assert.strictEqual(
        sceneManager.ActiveSceneSession,
        authoredDocument.sceneSession,
    );
    assert.equal(sceneWorkspace.PlaySession, null);
    assert.equal(exitCount, 1);
    assert.throws(
        () => sceneManager.ActivateSceneSession(playSession),
        /not owned/i,
    );
});

test("Restart from paused loads the saved data into a new playing copy", async (context) => {
    const {
        controller,
        sceneManager,
        sceneWorkspace,
        serializeCalls,
    } = await CreateHarness(context);
    await controller.Play();
    const previousSession = sceneWorkspace.PlaySession.session;
    controller.Pause();

    assert.equal(await controller.Restart(), true);

    const nextSession = sceneWorkspace.PlaySession.session;
    assert.notStrictEqual(nextSession, previousSession);
    assert.strictEqual(sceneManager.ActiveSceneSession, nextSession);
    assert.equal(controller.State, PlayModeState.Playing);
    assert.equal(controller.IsSimulationEnabled(nextSession.Scene), true);
    assert.equal(controller.IsSimulationEnabled(previousSession.Scene), false);
    assert.equal(serializeCalls.length, 1);
    assert.throws(
        () => sceneManager.ActivateSceneSession(previousSession),
        /not owned/i,
    );
});

test("selection stays on its entity across Play and Stop", async (context) => {
    const { authoredDocument, controller, selection, sceneWorkspace } =
        await CreateHarness(context);
    const authoredScene = authoredDocument.sceneSession.Scene;
    selection.Select(authoredScene, ENTITY_ID);

    await controller.Play();

    const playScene = sceneWorkspace.PlaySession.session.Scene;
    assert.deepEqual(selection.Current, { scene: playScene, entityId: ENTITY_ID });

    await controller.Stop();

    assert.deepEqual(selection.Current, {
        scene: authoredScene,
        entityId: ENTITY_ID,
    });
});

test("Play does not restore a selected entity missing from the copy", async (context) => {
    const { authoredDocument, controller, selection } = await CreateHarness(
        context,
        { serialize: () => CreateSceneData({ includeEntity: false }) },
    );
    selection.Select(authoredDocument.sceneSession.Scene, ENTITY_ID);

    assert.equal(await controller.Play(), true);
    assert.equal(selection.Current, null);
});

test("Play is ignored when it cannot start, has no document, or is already active", async (context) => {
    const blockedHarness = await CreateHarness(context, {
        canStart: () => false,
    });
    assert.equal(await blockedHarness.controller.Play(), false);
    assert.equal(blockedHarness.controller.State, PlayModeState.Edit);
    assert.equal(blockedHarness.serializeCalls.length, 0);

    const emptyHarness = await CreateHarness(context, { openDocument: false });
    assert.equal(await emptyHarness.controller.Play(), false);
    assert.equal(emptyHarness.controller.State, PlayModeState.Edit);
    assert.equal(emptyHarness.serializeCalls.length, 0);

    const activeHarness = await CreateHarness(context);
    assert.equal(await activeHarness.controller.Play(), true);
    assert.equal(await activeHarness.controller.Play(), false);
    assert.equal(activeHarness.serializeCalls.length, 1);
});

test("a serialization failure returns to Edit and reports an error", async (context) => {
    const harness = await CreateHarness(context, {
        serialize() {
            throw new Error("Could not serialize the scene.");
        },
    });
    const events = [];
    harness.controller.Subscribe((_controller, change) => events.push(change));

    assert.equal(await harness.controller.Play(), false);

    assert.equal(harness.controller.State, PlayModeState.Edit);
    assert.equal(harness.sceneWorkspace.PlaySession, null);
    assert.strictEqual(
        harness.sceneManager.ActiveSceneSession,
        harness.authoredDocument.sceneSession,
    );
    assert.deepEqual(
        events.filter(({ type }) => type === "error").map(({ message }) => message),
        ["Could not start play mode: Could not serialize the scene."],
    );
    assert.equal(harness.errors[0].message, "Play mode failed to start.");
});

test("a scene load failure returns to Edit and reports an error", async (context) => {
    const harness = await CreateHarness(context, {
        serialize: () => ({ format: "invalid-scene" }),
    });
    const events = [];
    harness.controller.Subscribe((_controller, change) => events.push(change));

    assert.equal(await harness.controller.Play(), false);

    assert.equal(harness.controller.State, PlayModeState.Edit);
    assert.equal(harness.sceneWorkspace.PlaySession, null);
    assert.strictEqual(
        harness.sceneManager.ActiveSceneSession,
        harness.authoredDocument.sceneSession,
    );
    assert.match(
        events.find(({ type }) => type === "error").message,
        /^Could not start play mode:/,
    );
    assert.equal(harness.errors[0].message, "Play mode failed to start.");
});

test("a copy loaded after controller disposal is disposed without attaching", async (context) => {
    const harness = await CreateHarness(context);
    const originalLoad = harness.sceneManager.LoadSceneDataSession.bind(
        harness.sceneManager,
    );
    let signalLoadStarted;
    let finishLoad;
    let loadedSession = null;
    const loadStarted = new Promise((resolve) => {
        signalLoadStarted = resolve;
    });
    harness.sceneManager.LoadSceneDataSession = (data) =>
        new Promise((resolve, reject) => {
            finishLoad = async () => {
                try {
                    loadedSession = await originalLoad(data);
                    resolve(loadedSession);
                } catch (error) {
                    reject(error);
                }
            };
            signalLoadStarted();
        });

    const playPromise = harness.controller.Play();
    await loadStarted;
    harness.controller.Dispose();
    await finishLoad();

    assert.equal(await playPromise, false);
    assert.equal(harness.sceneWorkspace.PlaySession, null);
    assert.strictEqual(
        harness.sceneManager.ActiveSceneSession,
        harness.authoredDocument.sceneSession,
    );
    assert.throws(
        () => harness.sceneManager.ActivateSceneSession(loadedSession),
        /not owned/i,
    );
});

test("Play does not enter Playing when disposed during attachment", async (context) => {
    const harness = await CreateHarness(context);
    const originalAttach =
        harness.sceneWorkspace.AttachPlaySession.bind(harness.sceneWorkspace);
    let signalAttachStarted;
    let finishAttach;
    const attachStarted = new Promise((resolve) => {
        signalAttachStarted = resolve;
    });
    harness.sceneWorkspace.AttachPlaySession = (...args) =>
        new Promise((resolve, reject) => {
            finishAttach = async () => {
                try {
                    resolve(await originalAttach(...args));
                } catch (error) {
                    reject(error);
                }
            };
            signalAttachStarted();
        });

    const playPromise = harness.controller.Play();
    await attachStarted;
    harness.controller.Dispose();
    await finishAttach();

    assert.equal(await playPromise, false);
    assert.equal(harness.controller.State, PlayModeState.Starting);
    assert.equal(
        harness.controller.IsSimulationEnabled(
            harness.sceneWorkspace.PlaySession.session.Scene,
        ),
        false,
    );
});

test("Restart does not enter Playing when disposed during attachment", async (context) => {
    const harness = await CreateHarness(context);
    await harness.controller.Play();
    harness.controller.Pause();
    const originalAttach =
        harness.sceneWorkspace.AttachPlaySession.bind(harness.sceneWorkspace);
    let signalAttachStarted;
    let finishAttach;
    const attachStarted = new Promise((resolve) => {
        signalAttachStarted = resolve;
    });
    harness.sceneWorkspace.AttachPlaySession = (...args) =>
        new Promise((resolve, reject) => {
            finishAttach = async () => {
                try {
                    resolve(await originalAttach(...args));
                } catch (error) {
                    reject(error);
                }
            };
            signalAttachStarted();
        });

    const restartPromise = harness.controller.Restart();
    await attachStarted;
    harness.controller.Dispose();
    await finishAttach();

    assert.equal(await restartPromise, false);
    assert.equal(harness.controller.State, PlayModeState.Starting);
    assert.equal(
        harness.controller.IsSimulationEnabled(
            harness.sceneWorkspace.PlaySession.session.Scene,
        ),
        false,
    );
});

test("a restart failure keeps the current copy and restores the prior state", async (context) => {
    const harness = await CreateHarness(context);
    await harness.controller.Play();
    harness.controller.Pause();
    const previousSession = harness.sceneWorkspace.PlaySession.session;
    const events = [];
    harness.controller.Subscribe((_controller, change) => events.push(change));
    harness.sceneManager.LoadSceneDataSession = async () => {
        throw new Error("Could not reload the play scene.");
    };

    assert.equal(await harness.controller.Restart(), false);

    assert.equal(harness.controller.State, PlayModeState.Paused);
    assert.strictEqual(harness.sceneWorkspace.PlaySession.session, previousSession);
    assert.strictEqual(harness.sceneManager.ActiveSceneSession, previousSession);
    assert.equal(
        events.find(({ type }) => type === "error").message,
        "Could not restart play mode: Could not reload the play scene.",
    );
});

test("controller validates its dependencies", () => {
    const validDependencies = {
        sceneWorkspace: {
            ActiveDocument: null,
            PlaySession: null,
            AttachPlaySession() {},
            DetachPlaySession() {},
        },
        sceneManager: {
            LoadSceneDataSession() {},
            DisposeSceneSession() {},
        },
        documentAdapter: { Serialize() {} },
        selection: {
            Current: null,
            Select() {},
        },
        canStart: () => true,
        onExitPlayMode: () => {},
        logger: { Error() {} },
    };
    const invalidDependencies = [
        { sceneWorkspace: null },
        {
            sceneWorkspace: {
                AttachPlaySession() {},
                DetachPlaySession() {},
            },
        },
        { sceneManager: null },
        { documentAdapter: null },
        { selection: null },
        { canStart: false },
        { onExitPlayMode: false },
        { logger: null },
    ];

    for (const invalid of invalidDependencies) {
        assert.throws(
            () =>
                new EditorPlayModeController({
                    ...validDependencies,
                    ...invalid,
                }),
            TypeError,
        );
    }
});

test("accepts the default AstralLogger", async (context) => {
    const harness = await CreateHarness(context);
    const controller = new EditorPlayModeController({
        sceneWorkspace: harness.sceneWorkspace,
        sceneManager: harness.sceneManager,
        documentAdapter: harness.documentAdapter,
        selection: harness.selection,
    });

    assert.equal(controller.State, PlayModeState.Edit);
    controller.Dispose();
});

test("listener failures are logged and do not stop Play", async (context) => {
    const harness = await CreateHarness(context);
    harness.controller.Subscribe(() => {
        throw new Error("Listener failed.");
    });

    assert.equal(await harness.controller.Play(), true);
    assert.equal(harness.controller.State, PlayModeState.Playing);
    assert.ok(
        harness.errors.some(
            ({ message }) => message === "Play mode listener failed.",
        ),
    );
});

test("Stop and Restart honor the start guard", async (context) => {
    let canStart = true;
    const harness = await CreateHarness(context, {
        canStart: () => canStart,
    });
    await harness.controller.Play();
    const playSession = harness.sceneWorkspace.PlaySession.session;
    canStart = false;

    assert.equal(await harness.controller.Restart(), false);
    assert.strictEqual(harness.sceneWorkspace.PlaySession.session, playSession);
    assert.equal(harness.controller.State, PlayModeState.Playing);

    harness.controller.Pause();
    assert.equal(await harness.controller.Stop(), false);
    assert.strictEqual(harness.sceneWorkspace.PlaySession.session, playSession);
    assert.equal(harness.controller.State, PlayModeState.Paused);
});
