import assert from "node:assert/strict";
import test from "node:test";
import { AssetCatalog } from "../../src/core/assets/asset-catalog.js";
import { AssetLoaderRegistry } from "../../src/core/assets/asset-loader-registry.js";
import { AssetManager } from "../../src/core/assets/asset-manager.js";
import { AudioClipLoader } from "../../src/audio/audio-clip-loader.js";
import { AstralLogger } from "../../src/diagnostics/logger.js";

function CreateDescriptor(overrides = {}) {
    return {
        id: "audio:sfx-jump",
        typeId: "audio",
        loaderId: "audio:clip",
        source: {
            kind: "audio",
            url: "/assets/audios/sfx-jump.wav",
        },
        version: 1,
        dependencies: [],
        ...overrides,
    };
}

function CreateManager(descriptor, fetcher, decodeAudio) {
    const catalog = new AssetCatalog();
    catalog.Register(descriptor);
    const registry = new AssetLoaderRegistry();
    registry.Register("audio:clip", new AudioClipLoader(fetcher, decodeAudio));
    return new AssetManager(catalog, registry);
}

async function AssertFailedAcquire(
    descriptor,
    expectedMessage,
    fetcher,
    decodeAudio,
) {
    const manager = CreateManager(
        descriptor,
        fetcher ?? (async () => ({
            ok: true,
            status: 200,
            async arrayBuffer() {
                return new ArrayBuffer(0);
            },
        })),
        decodeAudio ?? (async () => ({ duration: 1, numberOfChannels: 1 })),
    );

    await assert.rejects(
        manager.Acquire(descriptor.id),
        (error) => {
            assert.equal(error.cause?.message, expectedMessage);
            return true;
        },
    );
    assert.equal(manager.GetState(descriptor.id), "failed");
}

test("loads a WAV asset through the asset manager", async () => {
    const arrayBuffer = new ArrayBuffer(8);
    const decodedBuffer = {
        duration: 1.5,
        numberOfChannels: 2,
        sampleRate: 48000,
        length: 72000,
    };
    let requestedUrl;
    let receivedArrayBuffer;

    const loader = new AudioClipLoader(
        async (url) => {
            requestedUrl = url;
            return {
                ok: true,
                status: 200,
                async arrayBuffer() {
                    return arrayBuffer;
                },
            };
        },
        async (input) => {
            receivedArrayBuffer = input;
            return decodedBuffer;
        },
    );
    const catalog = new AssetCatalog();
    catalog.Register(CreateDescriptor());
    const registry = new AssetLoaderRegistry();
    registry.Register("audio:clip", loader);
    const manager = new AssetManager(catalog, registry);

    const lease = await manager.Acquire("audio:sfx-jump");

    assert.equal(requestedUrl, "/assets/audios/sfx-jump.wav");
    assert.strictEqual(receivedArrayBuffer, arrayBuffer);
    assert.strictEqual(lease.Asset.buffer, decodedBuffer);
    assert.equal(lease.Asset.duration, 1.5);
    assert.equal(Object.isFrozen(lease.Asset), true);

    await lease.Release();
});

test("requires fetch and decode functions", () => {
    assert.throws(
        () => new AudioClipLoader(null, async () => ({})),
        TypeError,
    );
    assert.throws(
        () => new AudioClipLoader(async () => ({}), null),
        TypeError,
    );
});

test("loads an OGG asset when the URL has a query string", async () => {
    const descriptor = CreateDescriptor({
        id: "audio:sfx-ogg",
        source: {
            kind: "audio",
            url: "/assets/audios/sfx-jump.OGG?v=2",
        },
    });
    const arrayBuffer = new ArrayBuffer(4);
    const decodedBuffer = {
        duration: 0.75,
        numberOfChannels: 1,
        sampleRate: 44100,
        length: 33075,
    };
    let requestedUrl;
    let receivedArrayBuffer;
    const manager = CreateManager(
        descriptor,
        async (url) => {
            requestedUrl = url;
            return {
                ok: true,
                status: 200,
                async arrayBuffer() {
                    return arrayBuffer;
                },
            };
        },
        async (input) => {
            receivedArrayBuffer = input;
            return decodedBuffer;
        },
    );

    const lease = await manager.Acquire(descriptor.id);

    assert.equal(requestedUrl, "/assets/audios/sfx-jump.OGG?v=2");
    assert.strictEqual(receivedArrayBuffer, arrayBuffer);
    assert.strictEqual(lease.Asset.buffer, decodedBuffer);
    assert.equal(lease.Asset.duration, 0.75);

    await lease.Release();
});

test("shares one fetch and decode across concurrent acquisitions", async () => {
    let fetchCount = 0;
    let decodeCount = 0;
    const decodedBuffer = {
        duration: 2,
        numberOfChannels: 2,
        sampleRate: 48000,
        length: 96000,
    };
    const manager = CreateManager(
        CreateDescriptor(),
        async () => {
            fetchCount += 1;
            return {
                ok: true,
                status: 200,
                async arrayBuffer() {
                    return new ArrayBuffer(8);
                },
            };
        },
        async () => {
            decodeCount += 1;
            return decodedBuffer;
        },
    );

    const leases = await Promise.all([
        manager.Acquire("audio:sfx-jump"),
        manager.Acquire("audio:sfx-jump"),
    ]);

    assert.equal(fetchCount, 1);
    assert.equal(decodeCount, 1);
    assert.strictEqual(leases[0].Asset.buffer, decodedBuffer);
    assert.strictEqual(leases[1].Asset.buffer, decodedBuffer);

    await Promise.all(leases.map((lease) => lease.Release()));
});

test("rejects an audio descriptor with the wrong type ID", async () => {
    let fetchCount = 0;
    const descriptor = CreateDescriptor({ typeId: "image" });
    const manager = CreateManager(
        descriptor,
        async () => {
            fetchCount += 1;
            return { ok: true, status: 200, async arrayBuffer() { return new ArrayBuffer(0); } };
        },
        async () => ({ duration: 1, numberOfChannels: 1 }),
    );

    await assert.rejects(
        manager.Acquire(descriptor.id),
        (error) => {
            assert.equal(
                error.message,
                'Failed to load asset "audio:sfx-jump": Audio asset "audio:sfx-jump" must have typeId "audio".',
            );
            assert.ok(error.cause instanceof TypeError);
            assert.equal(
                error.cause.message,
                'Audio asset "audio:sfx-jump" must have typeId "audio".',
            );
            return true;
        },
    );

    assert.equal(fetchCount, 0);
    assert.equal(manager.GetState(descriptor.id), "failed");
});

test("rejects an audio descriptor with the wrong source kind", async () => {
    const descriptor = CreateDescriptor({
        source: {
            kind: "image",
            url: "/assets/audios/sfx-jump.wav",
        },
    });

    await AssertFailedAcquire(
        descriptor,
        'Audio asset "audio:sfx-jump" must use source.kind "audio".',
    );
});

test("rejects audio descriptors without a non-empty source URL", async () => {
    for (const source of [
        { kind: "audio" },
        { kind: "audio", url: "   " },
    ]) {
        const descriptor = CreateDescriptor({ source });

        await AssertFailedAcquire(
            descriptor,
            'Audio asset "audio:sfx-jump" must define a non-empty source.url.',
        );
    }
});

test("rejects audio URLs with an unsupported file extension", async () => {
    const descriptor = CreateDescriptor({
        source: {
            kind: "audio",
            url: "/assets/audios/sfx-jump.txt?v=2#download",
        },
    });

    await AssertFailedAcquire(
        descriptor,
        'Audio asset "audio:sfx-jump" uses unsupported file type ".txt". Use .ogg, .mp3, .wav, .m4a, .aac, or .flac.',
    );
});

test("rejects missing and unsuccessful audio responses", async () => {
    for (const [response, status] of [
        [{ ok: false, status: 404 }, "404"],
        [undefined, "unknown"],
    ]) {
        const descriptor = CreateDescriptor();
        const manager = CreateManager(
            descriptor,
            async () => response,
            async () => ({ duration: 1, numberOfChannels: 1 }),
        );

        await assert.rejects(
            manager.Acquire(descriptor.id),
            (error) => {
                assert.equal(
                    error.cause?.message,
                    `Could not load audio asset "${descriptor.id}" from "${descriptor.source.url}". HTTP ${status}.`,
                );
                return true;
            },
        );
        assert.equal(manager.GetState(descriptor.id), "failed");
    }
});

test("logs audio load failures with the asset ID, URL, and message", async () => {
    let logEntry;
    const removeSink = AstralLogger.AddSink((entry) => {
        logEntry = entry;
    });

    try {
        await AssertFailedAcquire(
            CreateDescriptor(),
            'Could not load audio asset "audio:sfx-jump" from "/assets/audios/sfx-jump.wav". HTTP 500.',
            async () => ({ ok: false, status: 500 }),
        );
    } finally {
        removeSink();
    }

    assert.equal(logEntry?.message, "Audio asset load failed.");
    assert.deepEqual(logEntry?.details, {
        assetId: "audio:sfx-jump",
        url: "/assets/audios/sfx-jump.wav",
        error: 'Could not load audio asset "audio:sfx-jump" from "/assets/audios/sfx-jump.wav". HTTP 500.',
    });
});

test("wraps audio decoder failures with the source URL and cause", async () => {
    const descriptor = CreateDescriptor();
    const decoderError = new Error("unsupported codec data");
    const manager = CreateManager(
        descriptor,
        async () => ({
            ok: true,
            status: 200,
            async arrayBuffer() {
                return new ArrayBuffer(4);
            },
        }),
        async () => {
            throw decoderError;
        },
    );

    await assert.rejects(
        manager.Acquire(descriptor.id),
        (error) => {
            assert.equal(
                error.cause?.message,
                `Could not decode audio asset "${descriptor.id}" from "${descriptor.source.url}": unsupported codec data`,
            );
            assert.strictEqual(error.cause?.cause, decoderError);
            return true;
        },
    );
    assert.equal(manager.GetState(descriptor.id), "failed");
});

test("rejects empty or invalid decoded audio buffers", async () => {
    const invalidBuffers = [
        { duration: Number.NaN, numberOfChannels: 1 },
        { duration: 0, numberOfChannels: 1 },
        { duration: 1, numberOfChannels: 0 },
        { duration: 1 },
    ];

    for (const buffer of invalidBuffers) {
        await AssertFailedAcquire(
            CreateDescriptor(),
            'Audio asset "audio:sfx-jump" decoded to an empty or invalid buffer.',
            undefined,
            async () => buffer,
        );
    }
});
