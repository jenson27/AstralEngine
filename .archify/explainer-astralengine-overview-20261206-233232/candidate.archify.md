# AstralEngine: browser engine and editor {#overview}

The game and editor share a browser runtime. It loads version 1 scene and asset data, builds ECS scenes, advances fixed-step systems, and sends render work to WebGPU. The editor saves scene data through the local project server.

- Game and editor entry points compose the same `BrowserRuntime`. [Runtime composition](source:app-composer)
- Scene documents and the asset manifest use version 1. The serializer registry has migration support, but this overview describes current version 1 data. [Scene validation](source:scene-version) [Asset manifest](source:asset-version) [Serializer registry](source:serializer-version)
- The engine runs fixed updates at 60 Hz, then prepares and submits a render frame. [Engine timing](source:engine-fixed) [Render handoff](source:engine-render)
- The editor saves JSON through the local server. The server also reports asset changes to the running browser. [Editor save](source:editor-save) [Server routes](source:server-routes) [Hot reload](source:runtime-reload)

@answer scope="AstralEngine at commit 3fb253e · browser engine, editor, local project server · current data version 1"
@meta locale=en repo_url="https://github.com/jenson27/AstralEngine.git" repo_revision=3fb253e15772101aa6a822d226efd8b6600d2b4b

@source game-entry title="Game entry point" path=src/main.js lines=1:25
@source editor-entry title="Editor entry point" path=src/editor/main.js lines=1:41
@source game-contract title="Game configuration and registrations" path=src/games/neutrophil/game.js lines=36:49
@source app-composer title="Browser application composition" path=src/browser/browser-application.js lines=40:126
@source browser-runtime title="Browser runtime startup and frame callbacks" path=src/browser/browser-runtime.js lines=173:237
@source assets-runtime title="Asset runtime and loader registrations" path=src/browser/browser-asset-runtime.js lines=23:73
@source scene-runtime title="Scene system schedule" path=src/browser/browser-scene-runtime.js lines=17:67
@source engine-fixed title="Fixed timestep settings and loop" path=src/core/engine.js lines=60:63
@source engine-loop title="Fixed update loop" path=src/core/engine.js lines=194:250
@source engine-render title="Prepare and render callbacks" path=src/core/engine.js lines=322:355
@source scene-version title="Version 1 scene validation" path=src/core/scene/scene-document-validator.js lines=39:58
@source scene-loader title="Scene JSON loading and validation" path=src/core/scene/scene-loader.js lines=53:105
@source scene-builder title="Scene and ECS construction" path=src/core/scene/scene-builder.js lines=10:80
@source scene-serialization title="Version 1 scene serialization" path=src/serialization/adapters/ecs-document-adapter.js lines=61:69
@source serializer-version title="Component serializer version migration" path=src/serialization/type-serializer-registry.js lines=140:155
@source asset-version title="Version 1 asset manifest" path=assets/asset-manifest.json lines=1:20
@source render-system title="Render item preparation" path=src/systems/render-system.js lines=37:65
@source physics-system title="Physics system fixed update" path=src/systems/physics-system-3d.js lines=169:195
@source physics-world title="Physics world step" path=src/physics/3d/physics-world-3d.js lines=335:380
@source webgpu-renderer title="WebGPU command submission" path=src/graphics/webgpu/webgpu-renderer.js lines=552:625
@source editor-workspace title="Editor scene workspace" path=src/editor/scene/editor-scene-workspace.js lines=26:85
@source editor-save title="Editor scene JSON save" path=src/editor/scene/editor-scene-document-controller.js lines=293:334
@source project-store title="Project JSON file store" path=src/editor/documents/project-json-file-store.js lines=57:91
@source server-routes title="Local server routes" path=server.cjs lines=363:429
@source server-json title="Project JSON API writes" path=server/project-json-api.cjs lines=674:740
@source server-events title="Asset change event stream" path=server.cjs lines=93:164
@source server-watcher title="Asset directory watcher" path=server.cjs lines=215:270
@source hot-reload-client title="Hot reload client" path=src/core/hot-reload-client.js lines=99:170
@source runtime-reload title="Runtime hot reload connection and commit" path=src/browser/browser-runtime.js lines=198:223

@source folder-src title="Source modules" path=src
@source folder-browser title="Browser modules" path=src/browser
@source folder-core title="Core modules" path=src/core
@source folder-ecs title="ECS modules" path=src/core/ecs
@source folder-scene title="Scene modules" path=src/core/scene
@source folder-assets title="Asset manager modules" path=src/core/assets
@source folder-components title="Components" path=src/components
@source folder-systems title="Systems" path=src/systems
@source folder-graphics title="Graphics modules" path=src/graphics
@source folder-physics title="Physics modules" path=src/physics
@source folder-math title="Math modules" path=src/math
@source folder-platform title="Platform modules" path=src/platform
@source folder-serialization title="Serialization modules" path=src/serialization
@source folder-editor title="Editor modules" path=src/editor
@source folder-games title="Game modules" path=src/games
@source folder-diagnostics title="Diagnostics modules" path=src/diagnostics
@source folder-project-assets title="Project assets" path=assets
@source folder-server title="Local server modules" path=server
@source folder-tests title="Test modules" path=tests
@source folder-docs title="System documentation" path=docs
@source package-source title="Project scripts and dependencies" path=package.json lines=1:17

## How do the runtime parts connect? {#architecture}

@architecture id=architecture-map title="Shared browser runtime and project services"
| game | Game entry | frontend | source:game-entry |
| game-config | Game definition | backend | source:game-contract |
| editor-page | Editor entry | frontend | source:editor-entry |
| compose | Browser application | backend | source:app-composer |
| runtime | Browser runtime | backend | source:browser-runtime |
| platform | Browser platform and input | backend | source:folder-platform |
| assets | Asset runtime | backend | source:assets-runtime |
| scenes | Scene manager and loader | backend | source:scene-runtime |
| world | Scene and ECS world | backend | source:scene-builder |
| systems | Scheduled systems | backend | source:scene-runtime |
| physics | 3D physics world | backend | source:physics-system |
| renderer | WebGPU renderer | backend | source:webgpu-renderer |
| editor | Editor workspace | backend | source:editor-workspace |
| store | Project JSON store | backend | source:project-store |
| server | Local Node.js server | backend | source:server-routes |
| files | Project files | backend | source:folder-project-assets |
| reload | Hot reload client | backend | source:hot-reload-client |
| game > compose | |
| game-config > compose | supplies URLs and systems |
| editor-page > compose | |
| editor-page > editor | mounts tools |
| compose > runtime | |
| runtime > platform | starts |
| runtime > assets | creates |
| runtime > scenes | creates and loads |
| runtime > reload | connects |
| assets > scenes | resolves asset references |
| scenes > world | builds |
| world > systems | updates |
| systems > physics | steps |
| systems > renderer | prepares draw data |
| editor > scenes | edits scene sessions |
| editor > store | saves JSON |
| store > server | HTTP requests |
| server > files | reads and writes |
| server > reload | asset change events |
| reload > runtime | stages frame-boundary updates |

The local Node.js server serves browser files, project JSON APIs, asset listings, logs, and asset-change events. The game and editor logic run in the browser. [Server routes](source:server-routes) [Asset events](source:server-events)

## How does a browser frame reach WebGPU? {#runtime}

@workflow id=runtime-flow title="Startup, fixed simulation, and rendering"
| lane start | Start |
| lane load | Load |
| lane update | Simulate |
| lane draw | Render |
| game | Open game page | frontend | start | source:game-entry |
| editor-page | Open editor page | frontend | start | source:editor-entry |
| compose | Compose browser application | backend | start | source:app-composer |
| initialize | Initialize platform, GPU, and modules | backend | start | source:browser-runtime |
| config | Read input map and asset manifest | backend | load | source:game-contract |
| scene-json | Fetch start scene JSON | backend | load | source:scene-loader |
| validate | Validate version 1 scene data | backend | load | source:scene-version |
| build | Build entities, components, and systems | backend | load | source:scene-builder |
| fixed | Run fixed updates | backend | update | source:engine-loop |
| simulate | Update game and engine systems | backend | update | source:scene-runtime |
| prepare | Build camera and render items | backend | draw | source:render-system |
| submit | Submit GPU commands | backend | draw | source:webgpu-renderer |
| game > compose | |
| editor-page > compose | |
| compose > initialize | |
| initialize > config | |
| config > scene-json | |
| scene-json > validate | |
| validate > build | |
| build > fixed | |
| fixed > simulate | |
| simulate > prepare | |
| prepare > submit | |

The engine uses a 1/60-second fixed step and runs at most five steps in one browser frame. It then prepares one render frame. [Fixed-step settings](source:engine-fixed) [Frame loop](source:engine-loop) [Render handoff](source:engine-render)

## How does the editor save a scene? {#editor-flow}

@workflow id=editor-save-flow title="Editor changes return to version 1 JSON"
| lane edit | Author |
| lane save | Persist |
| open | Open scene document | frontend | edit | source:editor-workspace |
| change | Edit ECS components | backend | edit | source:editor-entry |
| serialize | Serialize scene as version 1 | backend | save | source:scene-serialization |
| send | Send save request with file hash | backend | save | source:project-store |
| validate | Validate project path and save | backend | save | source:server-json |
| persist | Write scene JSON under assets | backend | save | source:server-json |
| open > change | |
| change > serialize | |
| serialize > send | |
| send > validate | |
| validate > persist | |

The file hash lets the server detect an external edit before it replaces a scene file. After a save, the asset watcher reports file changes. The browser stages compatible reloads and commits them at a frame boundary. [Save conflict handling](source:project-store) [Asset watcher](source:server-watcher) [Hot reload client](source:hot-reload-client) [Frame-boundary commit](source:runtime-reload)

## Where are the main modules? {#modules}

@tree id=repository-map title="AstralEngine repository map"
| root | AstralEngine | - |
| src | src | root | source:folder-src |
| entry | Game and editor entry modules | src | source:game-entry |
| browser | Browser composition and lifecycle | src | source:folder-browser |
| core | Engine, ECS, scenes, input, assets | src | source:folder-core |
| ecs | Entity IDs and component storage | core | source:folder-ecs |
| scene | Scene loading and system scheduling | core | source:folder-scene |
| asset-core | Asset catalog, scopes, and handles | core | source:folder-assets |
| components | Scene component data | src | source:folder-components |
| systems | Transform, physics, animation, rendering | src | source:folder-systems |
| graphics | WebGPU, loaders, materials, shaders, meshes | src | source:folder-graphics |
| physics | 3D bodies, collision, queries, cooking | src | source:folder-physics |
| math | Vectors, matrices, quaternions, bounds | src | source:folder-math |
| platform | Browser canvas and input | src | source:folder-platform |
| serialization | JSON formats and ECS adapters | src | source:folder-serialization |
| editor | Scene, document, panel, and inspector tools | src | source:folder-editor |
| games | Game-specific components and systems | src | source:folder-games |
| diagnostics | Logging, profiling, memory tracking | src | source:folder-diagnostics |
| assets-root | Scenes, manifest, inputs, models, textures | root | source:folder-project-assets |
| server-root | Local APIs and asset directory service | root | source:folder-server |
| tests | Node.js built-in test suite | root | source:folder-tests |
| docs | Engine and subsystem guides | root | source:folder-docs |
| package | Scripts and dependencies | root | source:package-source |
