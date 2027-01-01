const COMPONENTS = Object.freeze({ translation: 3, rotation: 4, scale: 3 });
const INTERPOLATIONS = new Set(["STEP", "LINEAR", "CUBICSPLINE"]);

function ValidateChannel(channel) {
    if (!channel || !Number.isSafeInteger(channel.nodeIndex) || channel.nodeIndex < 0) {
        throw new RangeError("Animation channel node index must be a non-negative integer.");
    }
    const { nodeIndex, path, interpolation, times, values } = channel;
    if (!Object.hasOwn(COMPONENTS, path) || !INTERPOLATIONS.has(interpolation)) {
        throw new TypeError("Animation channel path or interpolation is invalid.");
    }
    if (!(times instanceof Float32Array) || !(values instanceof Float32Array)) {
        throw new TypeError("Animation channel times and values must be Float32Arrays.");
    }
    if (times.length === 0 || (interpolation === "CUBICSPLINE" && times.length < 2)) {
        throw new RangeError("Animation channel has too few keys.");
    }
    for (let index = 0; index < times.length; index += 1) {
        if (!Number.isFinite(times[index]) || times[index] < 0 ||
            (index > 0 && times[index] <= times[index - 1])) {
            throw new RangeError("Animation times must be finite, non-negative, and strictly increasing.");
        }
    }
    const components = COMPONENTS[path];
    const stride = components * (interpolation === "CUBICSPLINE" ? 3 : 1);
    if (values.length !== times.length * stride || !values.every(Number.isFinite)) {
        throw new RangeError("Animation values must be finite and match the key count.");
    }
    if (path === "rotation") {
        for (let index = 0; index < times.length; index += 1) {
            const offset = index * stride + (interpolation === "CUBICSPLINE" ? components : 0);
            if (Math.hypot(values[offset], values[offset + 1], values[offset + 2], values[offset + 3]) === 0) {
                throw new RangeError("Animation rotation keys cannot be zero.");
            }
        }
    }
    return { nodeIndex, path, interpolation, times: times.slice(), values: values.slice(), components, stride };
}

function SampleChannel(channel, time, pose) {
    const { nodeIndex, path, interpolation, times, values, components, stride } = channel;
    const target = path === "translation" ? pose.Translations : path === "rotation" ? pose.Rotations : pose.Scales;
    const targetOffset = nodeIndex * components;
    if (!target || targetOffset + components > target.length) {
        throw new RangeError("Animation channel node is outside the pose.");
    }

    let left = 0;
    let right = 0;
    if (time >= times[times.length - 1]) {
        left = right = times.length - 1;
    } else if (time > times[0]) {
        let high = times.length - 1;
        while (high - left > 1) {
            const middle = (left + high) >>> 1;
            if (times[middle] <= time) left = middle;
            else high = middle;
        }
        right = high;
    }

    const cubic = interpolation === "CUBICSPLINE";
    const leftOffset = left * stride + (cubic ? components : 0);
    const rightOffset = right * stride + (cubic ? components : 0);
    if (left === right || interpolation === "STEP") {
        for (let component = 0; component < components; component += 1) {
            target[targetOffset + component] = values[leftOffset + component];
        }
    } else {
        const interval = times[right] - times[left];
        const t = (time - times[left]) / interval;
        if (cubic) {
            const t2 = t * t;
            const t3 = t2 * t;
            const h00 = 2 * t3 - 3 * t2 + 1;
            const h10 = (t3 - 2 * t2 + t) * interval;
            const h01 = -2 * t3 + 3 * t2;
            const h11 = (t3 - t2) * interval;
            for (let component = 0; component < components; component += 1) {
                target[targetOffset + component] =
                    h00 * values[leftOffset + component] + h10 * values[leftOffset + components + component] +
                    h01 * values[rightOffset + component] + h11 * values[rightOffset - components + component];
            }
        } else if (path === "rotation") {
            const leftLength = Math.hypot(values[leftOffset], values[leftOffset + 1], values[leftOffset + 2], values[leftOffset + 3]);
            const rightLength = Math.hypot(values[rightOffset], values[rightOffset + 1], values[rightOffset + 2], values[rightOffset + 3]);
            let dot = 0;
            for (let component = 0; component < 4; component += 1) {
                dot += values[leftOffset + component] / leftLength * values[rightOffset + component] / rightLength;
            }
            const sign = dot < 0 ? -1 : 1;
            dot = Math.min(1, Math.abs(dot));
            let leftWeight = 1 - t;
            let rightWeight = t;
            if (dot < 0.9995) {
                const angle = Math.acos(dot);
                const sine = Math.sin(angle);
                leftWeight = Math.sin((1 - t) * angle) / sine;
                rightWeight = Math.sin(t * angle) / sine;
            }
            leftWeight /= leftLength;
            rightWeight = sign * rightWeight / rightLength;
            for (let component = 0; component < 4; component += 1) {
                target[targetOffset + component] = leftWeight * values[leftOffset + component] +
                    rightWeight * values[rightOffset + component];
            }
        } else {
            for (let component = 0; component < components; component += 1) {
                target[targetOffset + component] = (1 - t) * values[leftOffset + component] +
                    t * values[rightOffset + component];
            }
        }
    }

    if (path === "rotation") {
        const length = Math.hypot(target[targetOffset], target[targetOffset + 1],
            target[targetOffset + 2], target[targetOffset + 3]);
        if (length === 0) {
            throw new RangeError("Sampled animation rotation cannot be zero.");
        }
        for (let component = 0; component < 4; component += 1) {
            target[targetOffset + component] /= length;
        }
    }
}

export class AnimationClip {
    constructor(name, channels) {
        if (typeof name !== "string" || name.length === 0 || !Array.isArray(channels) || channels.length === 0) {
            throw new TypeError("Animation clips require a name and at least one channel.");
        }
        this._name = name;
        this._channels = [];
        this._duration = 0;
        this._memoryUsageBytes = 0;
        const targets = new Set();
        for (const channel of channels) {
            const validated = ValidateChannel(channel);
            const target = `${validated.nodeIndex}:${validated.path}`;
            if (targets.has(target)) {
                throw new TypeError("Animation channels must have unique node paths.");
            }
            targets.add(target);
            this._channels.push(validated);
            this._duration = Math.max(this._duration, validated.times[validated.times.length - 1]);
            this._memoryUsageBytes += validated.times.byteLength + validated.values.byteLength;
        }
    }

    get Name() {
        return this._name;
    }

    get Duration() {
        return this._duration;
    }

    get MemoryUsageBytes() {
        return this._memoryUsageBytes;
    }

    SampleInto(time, pose) {
        if (typeof time !== "number" || Number.isNaN(time) || !pose) {
            throw new TypeError("Animation sampling requires a time and a pose.");
        }
        const clamped = Math.max(0, Math.min(this._duration, time));
        for (let index = 0; index < this._channels.length; index += 1) {
            SampleChannel(this._channels[index], clamped, pose);
        }
    }
}
