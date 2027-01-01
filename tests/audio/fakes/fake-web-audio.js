export class FakeAudioContext {
    constructor({ state = "running" } = {}) {
        this.state = state;
        this.currentTime = 0;
        this.destination = {};
        this.CreatedSources = [];
        this.CreatedGains = [];
    }

    createBufferSource() {
        const source = new FakeBufferSourceNode();
        this.CreatedSources.push(source);
        return source;
    }

    createGain() {
        const gain = new FakeGainNode();
        this.CreatedGains.push(gain);
        return gain;
    }

    async resume() {
        this.state = "running";
    }

    async suspend() {
        this.state = "suspended";
    }

    async close() {
        this.state = "closed";
    }

    async decodeAudioData() {
        return CreateFakeAudioBuffer();
    }
}

export class FakeBufferSourceNode {
    constructor() {
        this.buffer = null;
        this.loop = false;
        this.IsStarted = false;
        this.IsStopped = false;
        this.IsConnected = false;
        this.StartError = null;
        this.StopError = null;
        this.Connections = [];
        this._listeners = new Map();
        this._hasEnded = false;
    }

    start() {
        if (this.StartError) {
            throw this.StartError;
        }
        this.IsStarted = true;
    }

    stop() {
        if (this.StopError) {
            throw this.StopError;
        }
        this.IsStopped = true;
    }

    connect(node) {
        this.Connections.push(node);
        this.IsConnected = true;
        return node;
    }

    disconnect() {
        this.Connections.length = 0;
        this.IsConnected = false;
    }

    addEventListener(type, listener) {
        if (!this._listeners.has(type)) {
            this._listeners.set(type, new Set());
        }
        this._listeners.get(type).add(listener);
    }

    FinishPlayback() {
        if (!this.IsStarted || this._hasEnded) {
            return;
        }

        this._hasEnded = true;
        for (const listener of this._listeners.get("ended") ?? []) {
            listener();
        }
    }
}

export class FakeGainNode {
    constructor() {
        this.gain = { value: 1 };
        this.IsConnected = false;
        this.Connections = [];
    }

    connect(node) {
        this.Connections.push(node);
        this.IsConnected = true;
        return node;
    }

    disconnect() {
        this.Connections.length = 0;
        this.IsConnected = false;
    }
}

export function CreateFakeAudioBuffer({
    duration = 1,
    numberOfChannels = 2,
    sampleRate = 48000,
} = {}) {
    return {
        duration,
        numberOfChannels,
        sampleRate,
        length: Math.round(duration * sampleRate),
    };
}
