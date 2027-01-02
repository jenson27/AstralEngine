import { RequireIndex, RequireObject } from "./glb-container-reader.js";
import {
    ReadAnimationTimes,
    ReadAnimationValues,
    ReadMatrices,
} from "./gltf-accessor-reader.js";
import { AnimationClip } from "../../animation/animation-clip.js";

function ReadChannelTarget(document, gltfNodeMap, channel, channelIndex, onWarning, targets) {
    const target = RequireObject(channel.target, "Animation target");
    if (target.path === "weights") {
        onWarning("Skipping GLB animation weights channel.", { channelIndex });
        return null;
    }
    if (target.node === undefined) {
        onWarning("Skipping GLB animation channel outside the selected scene.", { channelIndex });
        return null;
    }
    const node = RequireIndex(target.node, document.nodes.length, "Animation target node");
    if (!gltfNodeMap.has(node)) {
        onWarning("Skipping GLB animation channel outside the selected scene.", { channelIndex, node });
        return null;
    }
    if (!["translation", "rotation", "scale"].includes(target.path)) {
        throw new TypeError("Animation target path is unsupported.");
    }
    if (document.nodes[node].matrix !== undefined) {
        throw new TypeError("Animation cannot target a matrix node.");
    }
    const nodeIndex = gltfNodeMap.get(node);
    const targetKey = `${nodeIndex}:${target.path}`;
    if (targets.has(targetKey)) {
        throw new TypeError("Animation targets the same node path more than once.");
    }
    return { target, nodeIndex, targetKey };
}

function ValidateAnimationTimes(times, interpolation) {
    if (interpolation === "CUBICSPLINE" && times.length < 2) {
        throw new RangeError("Cubic animation requires at least two keys.");
    }
    for (let index = 0; index < times.length; index += 1) {
        if (times[index] < 0 || (index > 0 && times[index] <= times[index - 1])) {
            throw new RangeError("Animation times must be non-negative and strictly increasing.");
        }
    }
}

function ValidateRotationKeys(values, times, stride, components, interpolation, targetPath) {
    if (targetPath !== "rotation") return;
    for (let index = 0; index < times.length; index += 1) {
        const offset = index * stride + (interpolation === "CUBICSPLINE" ? components : 0);
        if (Math.hypot(values[offset], values[offset + 1], values[offset + 2], values[offset + 3]) === 0) {
            throw new RangeError("Animation rotation keys cannot be zero.");
        }
    }
}

function ReadChannelData(document, buffers, animation, channel, targetPath) {
    const samplers = animation.samplers ?? [];
    if (!Array.isArray(samplers)) {
        throw new TypeError("Animation samplers must be an array.");
    }
    const sampler = RequireObject(
        samplers[RequireIndex(channel.sampler, samplers.length, "Animation sampler")],
        "Animation sampler",
    );
    const interpolation = sampler.interpolation ?? "LINEAR";
    if (!["STEP", "LINEAR", "CUBICSPLINE"].includes(interpolation)) {
        throw new TypeError("Animation interpolation is unsupported.");
    }
    const times = ReadAnimationTimes(document, buffers, sampler.input);
    const values = ReadAnimationValues(document, buffers, sampler.output, targetPath);
    ValidateAnimationTimes(times, interpolation);
    const components = targetPath === "rotation" ? 4 : 3;
    const stride = components * (interpolation === "CUBICSPLINE" ? 3 : 1);
    if (values.length !== times.length * stride) {
        throw new RangeError("Animation output count does not match the input and interpolation.");
    }
    ValidateRotationKeys(values, times, stride, components, interpolation, targetPath);
    return { interpolation, times, values };
}

function ReadChannel(document, buffers, gltfNodeMap, animation, channelIndex, onWarning, targets) {
    const channel = RequireObject(animation.channels[channelIndex], "Animation channel");
    const resolvedTarget = ReadChannelTarget(
        document,
        gltfNodeMap,
        channel,
        channelIndex,
        onWarning,
        targets,
    );
    if (resolvedTarget === null) return null;
    const { target, nodeIndex, targetKey } = resolvedTarget;
    const { interpolation, times, values } = ReadChannelData(
        document,
        buffers,
        animation,
        channel,
        target.path,
    );
    targets.add(targetKey);
    return { nodeIndex, path: target.path, interpolation, times, values };
}

function ReadAnimationChannels(document, buffers, gltfNodeMap, animation, baseName, channels, onWarning) {
    const validChannels = [];
    const targets = new Set();
    for (let channelIndex = 0; channelIndex < channels.length; channelIndex += 1) {
        try {
            const channel = ReadChannel(document, buffers, gltfNodeMap, animation, channelIndex, onWarning, targets);
            if (channel !== null) validChannels.push(channel);
        } catch (error) {
            const ErrorType = error instanceof RangeError ? RangeError : TypeError;
            throw new ErrorType(`Animation "${baseName}" channel ${channelIndex}: ${error.message}`, { cause: error });
        }
    }
    return validChannels;
}

export function ReadGlbAnimations(document, buffers, gltfNodeMap, onWarning = () => {}) {
    const animations = document.animations ?? [];
    if (!Array.isArray(animations)) {
        throw new TypeError("GLB animations must be an array.");
    }
    const clips = [];
    const names = new Set();
    for (let index = 0; index < animations.length; index += 1) {
        const animation = RequireObject(animations[index], `Animation ${index}`);
        if (animation.name !== undefined && typeof animation.name !== "string") {
            throw new TypeError(`Animation ${index} name must be a string.`);
        }
        const baseName = animation.name || `animation-${index}`;
        const channels = animation.channels ?? [];
        if (!Array.isArray(channels)) {
            throw new TypeError(`Animation "${baseName}" channels must be an array.`);
        }
        const validChannels = ReadAnimationChannels(
            document,
            buffers,
            gltfNodeMap,
            animation,
            baseName,
            channels,
            onWarning,
        );
        if (validChannels.length === 0) {
            onWarning("Skipping GLB animation with no valid channels.", { animation: baseName, animationIndex: index });
            continue;
        }
        let name = baseName;
        if (names.has(name)) {
            do {
                name = `${name}-${index}`;
            } while (names.has(name));
            onWarning("Renaming duplicate GLB animation.", { animation: baseName, name, animationIndex: index });
        }
        names.add(name);
        clips.push(new AnimationClip(name, validChannels));
    }
    return clips;
}

export function ReadGlbSkins(document, buffers, gltfNodeMap, onWarning = () => {}) {
    const skins = document.skins ?? [];
    if (!Array.isArray(skins)) {
        throw new TypeError("GLB skins must be an array.");
    }
    return skins.map((definition, skinIndex) => {
        const skin = RequireObject(definition, `Skin ${skinIndex}`);
        if (skin.name !== undefined && typeof skin.name !== "string") {
            throw new TypeError(`Skin ${skinIndex} name must be a string.`);
        }
        if (!Array.isArray(skin.joints) || skin.joints.length === 0) {
            throw new TypeError(`Skin ${skinIndex} joints must be a non-empty array.`);
        }
        const jointNodeIndices = skin.joints.map((jointNode, jointIndex) => {
            const nodeIndex = RequireIndex(
                jointNode,
                document.nodes.length,
                `Skin ${skinIndex} joint ${jointIndex} node`,
            );
            if (!gltfNodeMap.has(nodeIndex)) {
                throw new RangeError(`Skin ${skinIndex} joint node ${nodeIndex} is outside the selected scene.`);
            }
            return gltfNodeMap.get(nodeIndex);
        });
        if (skin.skeleton !== undefined) {
            const skeletonNode = RequireIndex(
                skin.skeleton,
                document.nodes.length,
                `Skin ${skinIndex} skeleton node`,
            );
            if (!gltfNodeMap.has(skeletonNode)) {
                onWarning("Ignoring GLB skin skeleton outside the selected scene.", {
                    skinIndex,
                    nodeIndex: skeletonNode,
                });
            }
        }
        let inverseBindMatrices;
        if (skin.inverseBindMatrices === undefined) {
            inverseBindMatrices = new Float32Array(jointNodeIndices.length * 16);
            for (let index = 0; index < jointNodeIndices.length; index += 1) {
                const offset = index * 16;
                inverseBindMatrices[offset] = 1;
                inverseBindMatrices[offset + 5] = 1;
                inverseBindMatrices[offset + 10] = 1;
                inverseBindMatrices[offset + 15] = 1;
            }
        } else {
            inverseBindMatrices = ReadMatrices(document, buffers, skin.inverseBindMatrices);
            if (inverseBindMatrices.length !== jointNodeIndices.length * 16) {
                throw new RangeError(`Skin ${skinIndex} inverse bind matrix count must match its joint count.`);
            }
        }
        return {
            name: skin.name ?? null,
            jointNodeIndices,
            inverseBindMatrices,
        };
    });
}
