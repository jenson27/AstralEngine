import { ModelAnimator } from "../components/graphics/model-animator.js";
import { ModelRenderer } from "../components/graphics/model-renderer.js";
import { Transform } from "../components/transform.js";
import { IsEntityId } from "../core/ecs/entity-id.js";
import { AstralLogger } from "../diagnostics/logger.js";

const PLAY_OPTIONS = new Set(["loop", "speed", "fadeSeconds", "restart"]);
const STOP_OPTIONS = new Set(["fadeSeconds"]);

function ValidateEntityId(entityId) {
    if (!IsEntityId(entityId)) {
        throw new TypeError("Model animation methods need a valid entity ID.");
    }
}

function ReadOptions(options, allowedNames, methodName) {
    if (options === undefined) {
        return {};
    }
    if (options === null || typeof options !== "object" || Array.isArray(options)) {
        throw new TypeError(`Model animation ${methodName} options must be an object or undefined.`);
    }

    for (const name of Reflect.ownKeys(options)) {
        if (!allowedNames.has(name)) {
            throw new TypeError(`Model animation ${methodName} does not support option "${String(name)}".`);
        }
    }

    return { ...options };
}

function ReadBooleanOption(options, name, defaultValue) {
    const value = options[name] === undefined ? defaultValue : options[name];
    if (typeof value !== "boolean") {
        throw new TypeError(`Model animation ${name} must be a boolean.`);
    }
    return value;
}

function ReadNumberOption(options, name, defaultValue) {
    const value = options[name] === undefined ? defaultValue : options[name];
    if (typeof value !== "number") {
        throw new TypeError(`Model animation ${name} must be a number.`);
    }
    if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(`Model animation ${name} must be finite and non-negative.`);
    }
    return value;
}

export class ModelAnimationSystem {
    constructor() {
        this._scene = null;
        this._animators = new Map();
        this._animatorEntries = new Map();
        this._commands = [];
        this._spareCommands = [];
        this._warnedCommands = new Map();
        this.API = Object.freeze({
            Play: (entityId, clipName, options) =>
                this._QueuePlay(entityId, clipName, options),
            Stop: (entityId, options) => this._QueueStop(entityId, options),
            GetState: (entityId) => this._GetState(entityId),
        });
    }

    get ProfileName() {
        return "ModelAnimationSystem";
    }

    Initialize(scene) {
        this._scene = scene;
        this._animators.clear();
        this._animatorEntries.clear();
        this._warnedCommands.clear();
        this._commands.length = 0;
        this._spareCommands.length = 0;
        this._RebuildAnimatorMap(scene);
    }

    Shutdown() {
        this._commands.length = 0;
        this._spareCommands.length = 0;
        this._animators.clear();
        this._animatorEntries.clear();
        this._warnedCommands.clear();
        this._scene = null;
    }

    FixedUpdate(scene, { deltaTime }) {
        const currentScene = this._scene ?? scene;
        if (!currentScene) {
            return;
        }

        this._RebuildAnimatorMap(currentScene);
        this._ApplyCommands();
        for (const entry of this._animators.values()) {
            entry.animator.Step(entry.modelRenderer.Model, deltaTime);
        }
    }

    _QueuePlay(entityId, clipName, options) {
        ValidateEntityId(entityId);
        if (typeof clipName !== "string" || clipName.trim() === "") {
            throw new TypeError("Model animation clip name must be a non-empty string.");
        }

        const suppliedOptions = ReadOptions(options, PLAY_OPTIONS, "Play");
        const copiedOptions = {
            loop: ReadBooleanOption(suppliedOptions, "loop", true),
            speed: ReadNumberOption(suppliedOptions, "speed", 1),
            fadeSeconds: ReadNumberOption(suppliedOptions, "fadeSeconds", 0),
            restart: ReadBooleanOption(suppliedOptions, "restart", false),
        };
        this._commands.push({ type: "play", entityId, clipName, options: copiedOptions });
    }

    _QueueStop(entityId, options) {
        ValidateEntityId(entityId);
        const suppliedOptions = ReadOptions(options, STOP_OPTIONS, "Stop");
        const copiedOptions = {
            fadeSeconds: ReadNumberOption(suppliedOptions, "fadeSeconds", 0),
        };
        this._commands.push({ type: "stop", entityId, options: copiedOptions });
    }

    _GetState(entityId) {
        ValidateEntityId(entityId);
        if (this._scene === null) {
            return null;
        }

        const entry = this._animators.get(entityId);
        return entry ? entry.animator.State : null;
    }

    _RebuildAnimatorMap(scene) {
        this._animators.clear();
        const entityManager = scene.EntityManager;
        for (const entityId of scene.QueryActive(
            Transform,
            ModelRenderer,
            ModelAnimator,
        )) {
            let entry = this._animatorEntries.get(entityId);
            if (!entry) {
                entry = { animator: null, modelRenderer: null };
                this._animatorEntries.set(entityId, entry);
            }
            entry.modelRenderer = entityManager.GetComponent(entityId, ModelRenderer);
            entry.animator = entityManager.GetComponent(entityId, ModelAnimator);
            this._animators.set(entityId, entry);
        }

        for (const entityId of this._animatorEntries.keys()) {
            if (!this._animators.has(entityId)) {
                this._animatorEntries.delete(entityId);
            }
        }
    }

    _ApplyCommands() {
        const commands = this._commands;
        this._commands = this._spareCommands;
        this._spareCommands = commands;

        try {
            for (const command of commands) {
                const entry = this._animators.get(command.entityId);
                if (!entry) {
                    this._WarnCommand(command.entityId, command.clipName ?? null);
                    continue;
                }

                const model = entry.modelRenderer.Model;
                if (command.type === "play") {
                    if (model.GetClip(command.clipName) === null) {
                        this._WarnCommand(command.entityId, command.clipName);
                        continue;
                    }
                    entry.animator.Play(model, command.clipName, command.options);
                } else {
                    entry.animator.Stop(model, command.options);
                }
            }
        } finally {
            commands.length = 0;
        }
    }

    _WarnCommand(entityId, clipName) {
        let warnedNames = this._warnedCommands.get(entityId);
        if (!warnedNames) {
            warnedNames = new Set();
            this._warnedCommands.set(entityId, warnedNames);
        }
        if (warnedNames.has(clipName)) {
            return;
        }

        warnedNames.add(clipName);
        AstralLogger.Warn("Model animation command was not applied.", {
            entityId,
            clipName,
        });
    }
}
