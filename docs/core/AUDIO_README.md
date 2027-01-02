# Audio

## Purpose

The audio system loads audio assets and plays them through the browser Web Audio API. Scene data stores audio source settings, and game systems can trigger playback through the `audio` API. The system does not provide spatial audio, buses, master volume, or editor preview. See [Asset Registry](ASSET_REGISTRY_README.md), [Input](INPUT_README.md), and [Inspector](../editor/INSPECTOR_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `AudioClipLoader.Load()` | Fetches and decodes one audio file into an audio clip |
| `AudioMixer(audioContext, { maxVoices, logger, isResumePending })` | Creates the mixer and validates the context and options |
| `AudioMixer.ActiveVoiceCount` | Reports the number of active voices |
| `AudioMixer.Play(clip, { loop, volume, owner, startWhenSuspended })` | Starts a voice and returns its ID, or returns `null` if the mixer skips it |
| `AudioMixer.Stop()` / `StopOwner()` / `Dispose()` | Stops voices and releases mixer resources |
| `AudioSource` | Stores an audio asset handle and its playback settings |
| `AudioSource.SetAudioHandle()` / `SetSettings()` | Sets a handle or validates and stores source settings |
| `AudioSystem.API` | Exposes `Play(entityId)` and `Stop(voiceId)` to game code |
| `AudioSystem.Initialize()` / `FixedUpdate()` / `Shutdown()` | Checks action names, starts configured playback, and stops scene-owned voices |
| `CreateBrowserAudioRuntime()` / `SetPaused(paused)` | Creates, unlocks, pauses, resumes, and closes the browser audio context |

## Ownership

- `AudioMixer` owns its master gain node and active source and gain nodes
- Each voice is removed and disconnected when it ends or stops
- `AudioSystem` marks its voices with an owner value and stops them during `Shutdown()`
- `AudioSystem` tracks looping voices by `AudioSource` and stops them when the component is removed or the entity is destroyed or inactive
- One-shot voices are not tied to the entity lifetime. They play to the end unless explicitly stopped or the system shuts down
- `AudioSource` holds an asset handle. The scene asset scope owns the asset lease and releases it when the scene session closes
- `CreateBrowserAudioRuntime()` owns the `AudioContext` and closes it during disposal

## Asset descriptor

Add one descriptor to `assets/asset-manifest.json` for each audio file:

```json
{
  "id": "audio:sfx-jump",
  "typeId": "audio",
  "loaderId": "audio:clip",
  "source": {
    "kind": "audio",
    "url": "/assets/audios/sfx-jump.wav"
  },
  "version": 1,
  "dependencies": []
}
```

- `id` is a unique, non-empty asset ID
- `typeId` must be `"audio"`
- `loaderId` must be `"audio:clip"`
- `source.kind` must be `"audio"`
- `source.url` must be a non-empty URL
- `version` must be a positive integer
- `dependencies` is optional and defaults to an empty array
- `AudioClipLoader` accepts `.ogg`, `.mp3`, `.wav`, `.m4a`, `.aac`, and `.flac` file extensions
- The file extension is checked before the file is fetched. The browser must also support decoding the file data

See [Asset Registry](ASSET_REGISTRY_README.md) for the manifest rules that apply to all descriptors.

## Scene data

An audio entity needs a `Transform` and an `audioSource` component. The editor only offers Audio Source when the entity has a `Transform`. The referenced ID must also appear in the scene's top-level `assets` array.

The component has `typeId: "audioSource"` and `version: 1`. Its `data` fields are:

| Field | Default | Rule |
| --- | --- | --- |
| `audioAssetId` | None | Required. Must be a non-empty ID for a registered audio asset |
| `volume` | `1` | Must be a finite number from `0` to `1` |
| `loop` | `false` | Must be a boolean |
| `playOnStart` | `false` | Must be a boolean. Starts once when this active source first updates |
| `playOnAction` | `null` | Must be `null` or a non-empty string that names an input-map action |

Unknown fields are rejected. The serializer omits `playOnAction` when it is `null`. A non-null action name is checked when the scene initializes.

## Example: one BGM and eight SFX

The following manifest is copied from `tests/audio/fixtures/audio-example.asset-manifest.json`.

```json
{
  "format": "astral-assets",
  "version": 1,
  "assets": [
    {
      "id": "audio:bgm-main",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/bgm-main.ogg" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-jump",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-jump.wav" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-land",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-land.wav" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-attack",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-attack.wav" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-hit",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-hit.wav" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-pickup",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-pickup.wav" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-explosion",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-explosion.wav" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-ui-click",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-ui-click.wav" },
      "version": 1,
      "dependencies": []
    },
    {
      "id": "audio:sfx-footstep",
      "typeId": "audio",
      "loaderId": "audio:clip",
      "source": { "kind": "audio", "url": "/assets/audios/sfx-footstep.wav" },
      "version": 1,
      "dependencies": []
    }
  ]
}
```

The following `audioSource` component records are copied from `tests/audio/fixtures/audio-example.scene.json`.

BGM:

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:bgm-main",
    "volume": 0.6,
    "loop": true,
    "playOnStart": true
  }
}
```

SFX:

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-jump",
    "playOnAction": "jump"
  }
}
```

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-land"
  }
}
```

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-attack",
    "playOnAction": "attack"
  }
}
```

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-hit"
  }
}
```

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-pickup"
  }
}
```

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-explosion"
  }
}
```

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-ui-click"
  }
}
```

```json
{
  "typeId": "audioSource",
  "version": 1,
  "data": {
    "audioAssetId": "audio:sfx-footstep"
  }
}
```

`tests/audio/audio-example-data.test.js` checks that the fixture manifest registers and that the fixture scene builds one BGM source and eight SFX sources. The test checks fixture data. It does not fetch or decode real audio files.

## Add or change audio without JavaScript changes

- To add a sound, add the file, add its manifest descriptor, list its ID in the scene's `assets` array, and add an entity with `Transform` and `audioSource`
- To map an existing asset ID to another file, change that descriptor's `source.url`
- To replace a file, write new file data at the same path. Hot reload loads the new clip. The next trigger uses it
- A BGM voice that is already playing keeps its old audio buffer. Reload the scene to stop that voice and start the BGM with the new buffer
- These file and data changes do not need JavaScript changes or a server restart

## Game triggers

`game.CreateSystems({ audio })` receives the frozen audio API.

```js
audio.Play(entityId);
```

`Play()` starts the `AudioSource` on that entity and returns a voice ID. It returns `null` when the one-shot is skipped or the voice limit is full. Use `playOnAction` for triggers that must come from scene data only. Its value must name an action in the input map.

`audio.Stop(voiceId)` stops a voice and returns `true` if the mixer found it. It returns `false` if the voice has already ended or stopped.

## Mixer options

- The constructor accepts `maxVoices`, `logger`, and `isResumePending` in its options object. The defaults are `32`, `AstralLogger`, and a function that returns `false`
- `isResumePending` reports whether the context is suspended and the 500 ms window after a resume request is still open
- The constructor throws `TypeError` if the context lacks the required Web Audio members or `isResumePending` is not a function
- The constructor throws `RangeError` if `maxVoices` is not a positive safe integer
- `Play()` accepts `loop`, `volume`, `owner`, and `startWhenSuspended`. Their defaults are `false`, `1`, `null`, and `false`
- Set `startWhenSuspended` to `true` to start a one-shot while the context is suspended. `AudioSystem` sets it for `playOnStart` only

## Playback and input rules

- Each accepted trigger creates one voice
- Voices can overlap. The mixer does not steal an existing voice
- The mixer allows 32 active voices by default. At the limit, it skips the new sound and logs `Audio voice limit reached. The new sound was not played.`
- The mixer disconnects and removes each voice when playback ends. `Stop()` and scene shutdown also clean up voices
- A `playOnStart` sound starts even when the context is suspended. It becomes audible after a click or key press if the browser resumes the context
- The browser audio runtime requests a resume on each `pointerdown` or `keydown` while the context is suspended. Later gestures retry even if an earlier request is still pending
- A one-shot requested within 500 ms of a resume request starts without waiting. A failed request closes the window immediately
- Other one-shots requested while the context is not running are skipped. The mixer logs `Audio context is not running. The one-shot sound was skipped.` at DEBUG level
- A looping voice stops when the scene dispatches its source removal or when `AudioSystem` finds its entity inactive in the hierarchy during a fixed update
- A `playOnStart` loop starts again when the entity becomes active. Other `playOnStart` sounds start once per component instance
- If stopping a voice fails, the mixer logs `Audio source failed to stop.` and still cleans up the voice. During disposal, it logs `Audio source failed to stop during disposal.`
- The audio system runs after sprite animation in the fixed-update phase
- Editor Pause and Restart suspend the audio context. Resume, Stop, and a finished Restart resume it

## Errors

Scene-data errors can be wrapped. `SceneBuilder` wraps component factory errors as `Failed to load component "audioSource" for entity <entityId>.` A URL scene load can also wrap a build error as `Scene load failed during "build scene" for "<sceneUrl>".` The table gives the exact cause message.

`AudioClipLoader` logs each clip-load failure as `Audio asset load failed.` at ERROR level. The log details contain `assetId`, `url`, and the exact error under `error`. `AssetManager` rejects the asset load with `Failed to load asset "<assetId>": <cause>`.

| Invalid case | Exact message | Where it appears |
| --- | --- | --- |
| Empty audio descriptor ID | `Asset ID must be a non-empty string.` | Manifest registration error |
| Duplicate audio descriptor ID | `Duplicate asset ID in manifest: <assetId>` | Manifest registration error |
| Empty `audioAssetId` | `AudioSource audioAssetId must be a non-empty asset ID.` | Scene load error |
| Unknown `audioSource` data field | `AudioSource data has unknown field "<field>". Allowed fields: audioAssetId, volume, loop, playOnStart, playOnAction.` | Scene load error |
| Invalid `volume` | `AudioSource volume must be a number from 0 to 1.` | Scene load error |
| Invalid `loop` | `AudioSource loop must be a boolean.` | Scene load error |
| Invalid `playOnStart` | `AudioSource playOnStart must be a boolean.` | Scene load error |
| Invalid `playOnAction` value | `AudioSource playOnAction must be a non-empty string or null.` | Scene load error |
| `AudioSource` has no `Transform` | `Component "audioSource" requires "Transform".` | Scene load error |
| Action is not in the input map | `AudioSource on entity "<entityId>" uses unknown input action "<action>".` | Scene initialization error |
| Scene asset ID is blank or not a string | `Scene asset IDs must be non-empty strings.` | Scene load error |
| Duplicate scene asset ID | `Duplicate scene asset ID: <assetId>` | Scene load error |
| Audio ID is not listed in scene `assets` | `AudioSource asset "<assetId>" is not listed in scene assets.` | Scene load error |
| Audio ID is not in the manifest | `Unknown asset ID: <assetId>` | Scene asset load error |
| Audio ID resolves to a non-audio descriptor | `Asset "<assetId>" must have type "audio".` | Scene load error |
| Descriptor names an unregistered loader | `Unknown asset loader ID: <loaderId>` | Scene asset load error |
| Descriptor has the wrong `typeId` | `Audio asset "<assetId>" must have typeId "audio".` | ERROR log details and failed asset load |
| Descriptor has the wrong `source.kind` | `Audio asset "<assetId>" must use source.kind "audio".` | ERROR log details and failed asset load |
| Descriptor has a missing or blank URL | `Audio asset "<assetId>" must define a non-empty source.url.` | ERROR log details and failed asset load |
| File extension is unsupported | `Audio asset "<assetId>" uses unsupported file type "<extension>". Use .ogg, .mp3, .wav, .m4a, .aac, or .flac.` | ERROR log details and failed asset load |
| File fetch fails | `Could not load audio asset "<assetId>" from "<url>". HTTP <status>.` | ERROR log details and failed asset load |
| Browser cannot decode the file | `Could not decode audio asset "<assetId>" from "<url>": <decoder message>` | ERROR log details and failed asset load |
| Decoder returns an invalid buffer | `Audio asset "<assetId>" decoded to an empty or invalid buffer.` | ERROR log details and failed asset load |
| Invalid mixer context | `AudioMixer requires an AudioContext with createBufferSource(), createGain(), destination, and state.` | Constructor TypeError |
| Invalid resume callback | `AudioMixer isResumePending must be a function.` | Constructor TypeError |
| Invalid voice limit | `AudioMixer maxVoices must be a positive safe integer.` | Constructor RangeError |
| Invalid clip | `AudioMixer Play requires a clip with a buffer.` | Play TypeError |
| Invalid loop option | `AudioMixer loop must be a boolean.` | Play TypeError |
| Invalid volume option | `AudioMixer volume must be finite and between 0 and 1.` | Play RangeError |
| Invalid suspended playback option | `AudioMixer startWhenSuspended must be a boolean.` | Play TypeError |
| Play after disposal | `AudioMixer has been disposed.` | Play error |
| Source fails to start | `Audio source failed to start.` | ERROR log and thrown error |
| Source fails to stop | `Audio source failed to stop.` | ERROR log and voice cleanup |
| Source fails to stop during disposal | `Audio source failed to stop during disposal.` | ERROR log and voice cleanup |
| Resume fails | `Could not resume the Web Audio context after a user gesture.` | WARN log |
| Invalid paused state | `Browser audio runtime paused state must be a boolean.` | `SetPaused()` TypeError |
| Pause suspension fails | `Could not suspend the Web Audio context.` | WARN log |
| Resume after pause fails | `Could not resume the Web Audio context after pause.` | WARN log |
| Context close fails | `Could not close the Web Audio context.` | WARN log |
| Web Audio unavailable | `Web Audio is not available. AstralEngine needs AudioContext for audio playback.` | Runtime error |
| Invalid browser audio clock | `Browser audio runtime now must be a function.` | Runtime TypeError |
| Runtime audio module lacks pause support | `Runtime modules audio runtime must provide Dispose() and SetPaused().` | Runtime module TypeError |
| Entity has no audio source | `Entity "<entityId>" has no AudioSource component.` | Audio API error |
| Invalid audio system mixer | `AudioSystem requires an audio mixer.` | Constructor TypeError |
| Invalid audio system input | `AudioSystem requires an input manager.` | Constructor TypeError |
| Unknown inspector field | `Unknown Audio Source field.` | Inspector edit error |

The error in the log details is the loader cause. `Failed to load asset ...` is the asset manager wrapper.

## Current scope

- There are no buses or master-volume control
- There is no spatial audio
- Pause suspends the whole audio context, so any future editor audio preview would also be paused
- The editor has no audio preview
- Each clip is decoded in full. The system does not stream audio
- Decoded sample memory is approximately seconds × sample rate × channels × 4 bytes
- At 48 kHz stereo, one minute uses about 23 MB. A three-minute BGM uses about 69 MB
- One-shots can be skipped while the audio context is suspended
- The Inspector lists input-map actions in the Play on action dropdown. An unknown current value shows `(not in input map)`
- The browser must support Web Audio and decode the audio file format

## Source

- `src/audio/audio-clip-loader.js`
- `src/audio/audio-mixer.js`
- `src/browser/browser-audio-runtime.js`
- `src/browser/browser-asset-runtime.js`
- `src/browser/browser-scene-runtime.js`
- `src/components/audio/audio-source.js`
- `src/components/registrations/audio-component-registrations.js`
- `src/core/scene-assets/scene-asset-references.js`
- `src/systems/audio-system.js`
- `src/editor/component-authoring/audio-source-authoring.js`
- `src/editor/panels/inspector/components/audio-source-inspector.js`
