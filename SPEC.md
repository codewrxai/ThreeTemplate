# Project Spec

> **This is the source of truth for the project.** It defines the durable,
> cross-feature architecture, systems, conventions, and decisions. Feature specs
> in `_specs/` are derived **from** and constrained **by** this document.
>
> **Read this before speccing, planning, or executing any feature.** If a request
> conflicts with this spec, flag it before proceeding. When a landed feature
> changes anything below, update this file to match what was built.

---

## Architecture & Module Layout  _(current-state — replace/merge)_
_Top-level structure, entry points, how the app is built and run. How modules are
organized and depend on each other._

- ThreeTemplate is the **three.js game platform** of the multi-platform starters (BabylonJS is the default game
  platform; three.js, Phaser, Unity WebGL, Unreal Engine WASM and Generic Engine are the others). It is a copy of AppTemplate whose only real
  difference is what renders on the `/play` route.
- `src/main.tsx` → `src/app.tsx` (router; Home eager, `/play` lazy in the `three` chunk). `src/three/` holds the
  three.js host:
  - `system/viewer.tsx` (`BaseThreeViewer`: its own canvas per mount, `WebGPURenderer` with the WebGL 2 fallback,
    resize, render loop with before- and after-render callbacks, teardown);
  - `system/three.tsx` (`ThreeSceneViewer`: navigation state → scene host → game mode → GLB load → authored
    components → `preCreateScene`);
  - `system/platform.tsx`, `system/sceneload.ts`;
  - `globals.ts` (engine-free `GameManager`, whose `EventBus` is the library's shared bus);
  - `classes/` (`DefaultGameMode`, `NetworkGameMode`, and the components `Spinner` and `NetworkPlayer`), each
    imported once by `three.tsx`, plus `NetworkSampleConfig.ts`, the networked sample's DOM-free configuration shared
    by the browser and the dedicated server;
  - `mount.tsx`.

  Script components, scene controllers, `SceneManager`, the message bus, the message contract and networking come
  from the library **`@threejs-toolkit/next`** (`ThreeToolkit/` in the workspace). `src/chrome/` is the React chrome
  (splash, loading, overlay).
- `content/` holds the game content: `sample-scene.blend`, its generator `build_sample_scene.py` and the exports in
  `content/export/`. `vite-scene-content.ts` serves `content/export/` at `/scenes/` in development and preview; a
  production build points `VITE_SCENE_BASE_URL` at the hosted copy. Nothing is copied into `public/` or `src/`.
- `tools/copy-decoders.mjs` (run on `postinstall`) copies the Draco and Basis (KTX2) decoders from the installed
  `three` package into `public/scripts/draco/` and `public/scripts/basis/`; `vite-three-decoders.ts` points three's
  default decoder URLs at those copies so each decoder ships once.
- `server/` holds everything the game server runs: the launcher `start-game-server.mjs`, the session module and its
  Node build config. `server/dedicated-session.ts` is the networked sample's dedicated-server session module.
  `npm run build:server` (`server/vite.server.config.ts`, an SSR build with `ssr.noExternal: true`) bundles it into one self-contained
  `dist-server/dedicated-session.js` (git-ignored). The launcher is shared with AppTemplate and PhaserTemplate,
  identical outside its template settings block (`GAME_ID`, `DEDICATED_SCENE`, `REQUIRED_DEDICATED_FILE`; D1 of plan
  `starter-game-server-setup`).
- `server/start-game-server.mjs` (`npm run game-server`, which runs `npm run build:server` first) starts the Discord
  Game Server for local development with a test sign-in and the on-demand dedicated scene `three-sample`
  (`content/export/sample-scene.glb`, `sessionModule: "dist-server/dedicated-session.js"`, 8 players, 60 idle
  seconds), and prints per tab one Shared `/play?mode=NetworkGameMode&token=…` URL and one dedicated
  `/play?mode=NetworkGameMode&net=dedicated&token=…` URL (`PLAY_ORIGIN` changes the page origin it allows and prints,
  default `http://localhost:5173`). It warns at start when `dist-server/dedicated-session.js` is missing (run
  `npm run build:server`).
- `src/config/codewrx.ts` holds the codewrx badge settings (`SHOW_CODEWRX_BADGES`, `REMIX_REPOSITORY_URL`); `src/chrome/codewrx-badge.tsx` (with the pure `codewrx-badge-link.ts` and `codewrx-badge.css`) is rendered by `src/app.tsx` after the routes and shows at the bottom center of every page but `/play`: a slim two-part label, 20 px tall with a 44 px tap area; the "codewrx" part has the platform's color (`PLATFORM_COLOR` in `src/chrome/loading.tsx`). The four badge files are identical in all four starters.

## Game Systems  _(current-state — replace/merge)_
_Each system, its responsibility, and its boundaries (what it owns vs. what it
delegates). One subsection per system._

### Scene viewer

- **Owns:** the renderer, scene, default camera, render loop and the scene load. It reads `gameMode`, `sceneUrl` and
  `auxiliaryData` from the navigation state (router state first, the session-stored copy after a reload), and in
  development from `?scene=<url>` and `?mode=<GameMode>`. It loads the scene with `GLTFLoader` (Draco, KTX2, meshopt)
  and posts `OnLoadProgress` while downloading. It hands the renderer, canvas, camera, loaded glTF and `auxiliaryData`
  to the library as the scene host, drives the library's component loop from its frame callbacks, attaches the GLB's
  authored components (glTF extras), and calls the game mode's `preCreateScene`; the splash lifts through
  `SceneManager.HideSplashScreen` (it posts `OnLoadComplete`), and on a failed load or a missing game mode the viewer
  calls it itself, so the splash never stays up.
- **Boundaries:** game logic lives in a game mode, never in the viewer. The viewer disposes the scene's geometries,
  materials and textures on teardown.

### Game modes and script components

- **Owns:** gameplay.
  - A game mode is a `SceneController` (`@threejs-toolkit/next`) registered with `SceneManager.RegisterClass` and
    picked by name: the prop, then the navigation state, then `?mode=` in development, else `DefaultGameMode`. An
    unknown name falls back to `DefaultGameMode` with a warning.
  - Its `createScene(data)` runs while every component is paused. Script components (`ScriptComponent`) have the
    Babylon Toolkit lifecycle (`awake`, `start`, `ready`, `reveal`, `update`, `late`, `step` / `fixed` on a 0.02 s
    fixed step, `after`, `destroy`) and are found with `SceneManager.FindScriptComponent` and its family.
  - Components are attached in code (`new Klass(object, scene, properties)`) or authored in Blender as the custom
    property `toolkit` (glTF extras).
  - `DefaultGameMode` lights and frames the scene with an orbit camera and answers `demo:ping` with `{ pong: true }`.
    The sample scene's FountainOrb carries an authored `Spinner`.

### Networking

- **Owns:** multiplayer, through the library's port of the Babylon Toolkit Networking (Photon Fusion 2.1.1 model)
  on the Discord Game Server.
  - `NetworkSampleConfig.ts` holds what every peer must agree on: the game id `three-template`, the session names,
    the dedicated scene name `three-sample`, the network input `NetworkPlayerInput` (`moveX`, `moveZ`, registered with
    `NetworkRunner.setDefaultInputDefinition`), `registerNetworkSample()` (classes, input definition; idempotent),
    `createNetworkSampleStartArguments()` (the shared `startGame` fields with the code-built `NetworkPlayer` runtime
    prefab) and `spawnNetworkSamplePlayer`. Browser and server use the same file, so the prefab table hash matches.
  - `NetworkGameMode` (open `/play?mode=NetworkGameMode`) joins the Shared session `three-template-sample` of the
    game id `three-template` on `ws://localhost:2567` and spawns a `NetworkPlayer` capsule (NetworkObject +
    NetworkTransform). With `&net=dedicated` it instead joins the dedicated session `three-template-dedicated` as a
    `Client`, asking for the on-demand scene `three-sample`; the server spawns each player's capsule with input
    authority given to that player and despawns it when the player leaves. It leaves the session when `/play` unmounts
    or the page is hidden for good (`pagehide`), so a closed tab's capsule disappears at once.
  - Movement is network input in every mode: `NetworkGameMode` fills `NetworkPlayerInput` from WASD or the arrow keys
    on the input-authority peer (its key listeners exist only when `runner.isPlayer`), and `NetworkPlayer` moves the
    capsule from `getInput` in `fixedUpdateNetwork` on the state-authority peer, so Shared and Server mode move alike.
    A capsule is named and coloured as local by input authority.
  - `server/dedicated-session.ts` exports `startDedicatedSession(context)`, which calls `startDedicatedServerSession`
    from `@threejs-toolkit/next/headless` with `registerNetworkSample` and the shared start arguments; it imports no
    DOM code.
  - Locally, `npm run game-server` gives each tab a test sign-in token (`?token=`, read in development only).
- **Boundaries:** the default game mode never touches the network. Nothing per-frame crosses the bus. The dedicated
  server loads the scene GLB without textures and holds no physics engine.

### Message bus

- **Owns:** messages between the game and the React chrome. `GameManager.EventBus` is the library's shared
  `WindowMessageBus` (`getSharedMessageBus()` from `@threejs-toolkit/next/messaging`, the same instance as
  `SceneManager.EventBus`): the Babylon Toolkit EventBus API (`OnMessage`, `PostMessage`, `RemoveHandler`, `ResetHandlers`, `Dispose`) plus
  `Request` and `Reply`, over `window.postMessage` in the envelope `{ source: "eventbus", message, data?, binary?,
  requestId?, replyTo? }`. Only messages from this window, at this origin, with the `eventbus` tag are delivered;
  binary payloads are transferred. Replies settle their request and never reach handlers.
- **Boundaries:** discrete events only. Per-frame values never cross the bus (Game UI Performance).

## Conventions  _(current-state — replace/merge)_
_Naming, file/folder organization, script-component patterns, state management,
styling, error handling, testing patterns actually used in this repo._

- Prefer ESM imports throughout. The chrome (`src/chrome/`, `globals.ts`, `sceneload.ts`) imports only
  `@threejs-toolkit/next/messaging`, never the library's root or `scenemanager` entries, which load three.js.
- The message contract is the library's `src/messaging/protocol.ts`, copied word for word between the multi-platform
  templates (UnityTemplate and UnrealTemplate keep their own copies); change it in all of them or none.
- `vite.config.ts` keeps the library's messaging modules in the `toolkit-messaging` chunk and the rest of the library
  in the `three` chunk.
- Home and everything it imports stay three.js-free: the engine loads only with the `/play` chunk
  (`vite-engine-chunk-guard.ts` fails the build if a page-load chunk imports the `three` chunk).
- React chrome keeps only discrete state: the splash and overlay change state on bus events, never per frame, and
  all their motion is CSS.
- Every build output path is lowercase (`vite-lowercase-output.ts`); the build fails if any output file — `public/`
  included — has an uppercase letter. Name new `public/` files and their references in lowercase.
- HMR dials `wss://<host>:443` only in a hosted preview (detected from `REPL_ID` / `REPLIT_DEV_DOMAIN`, or forced with
  `VITE_HMR_CLIENT_PORT`); locally it uses Vite's defaults.
- The codewrx badge lives in `app.tsx`, never in Home: keep it when Home is redesigned, remove it only with `SHOW_CODEWRX_BADGES = false`, and keep the line `export const REMIX_REPOSITORY_URL: string = "…";` in that exact form, because Share writes it before it builds.

## Decisions  _(append-only log)_
_Architectural decisions and their rationale — the "why", so future features don't
relitigate settled choices. Append new entries; supersede rather than delete._

- _(Record decisions here as they are made, newest last.)_
- **three.js game platform (2026-12-09):** created from AppTemplate. `src/babylon/`, the content installer (tied to
  the Babylon Toolkit runtime and its service worker) and the Babylon decoders in `public/scripts` were removed. The
  renderer is three's `WebGPURenderer`, which falls back to its WebGL 2 backend by itself, so one renderer class
  covers both. Scenes are GLBs exported from Blender and served from `content/export/` by default; a game may keep them in `public/`.
- **Script components and the toolkit library (2026-12-11):**
  - The template's own game-mode base class, its name registry and `src/messaging/` were removed. Game modes are
    `SceneController`s, and gameplay is script components from `@threejs-toolkit/next`, the Babylon Toolkit
    programming model on three.js. This supersedes the 2026-12-09 design, in which a game mode extended the
    template's own base class and three.js had no component system.
  - Components live outside `userData`. Authored ones come from glTF extras (`userData.toolkit`). The loop runs
    from the viewer's frame callbacks.
  - Networking is the library's one-to-one port, wire-compatible with the unchanged Web Game Server.
  - Class fields compile with assignment semantics (`useDefineForClassFields: false`), so a game's field on a
    `NetworkBehaviour` subclass never replaces the networked accessor the runtime installs.
- **Networked sample on a three.js dedicated server (2026-12-11, threejs-dedicated-server D8–D11):**
  - One `NetworkSampleConfig.ts` is shared by the browser and the server's session module, so the input definition
    and the runtime prefab table (and its hash) are identical on every peer.
  - The sample moves by network input in every mode. Rejected: a second, Server-only movement path.
  - `net=dedicated` selects the dedicated path; without it the sample stays Shared. The session module is built by
    `npm run build:server` into `dist-server/`, and `npm run game-server` always offers the on-demand scene.
  - Until the next `@codewrx/web-game-server` release is published, the template runs a locally copied server build:
    `Runtime/SVR/lib/` copied over `node_modules/@codewrx/web-game-server/lib/` (the package's dependencies are
    unchanged). Publishing that release and bumping the devDependency is the user's step.
- **The toolkit library comes from npm (2026-12-11, create-threejs-toolkit F3):** `@threejs-toolkit/next` 1.0.0 is
  published, and the lockfile records it from the registry, so a fresh clone installs. Supersedes installing it only
  with `install-local.mjs`, which stays the way to try an unreleased library change.
- **The game server comes from npm (2026-12-11, threejs-dedicated-server F1):** `@codewrx/web-game-server` 1.0.8 is
  published with dedicated session modules, and the devDependency and lockfile name it from the registry. Supersedes
  the locally copied server build of D11.
- **The game server is the Discord Game Server (2026-12-13, discord-game-server-rename T3):** the devDependency is
  `@codewrx/discord-game-server` 1.0.12, the same server as `@codewrx/web-game-server` with a new name. An existing
  `web-game-server-data/` folder stays in use while there is no `discord-game-server-data/`.
- **Shared launcher (2026-12-20):** the launcher's template-specific values moved into one marked settings block, so
  `server/start-game-server.mjs` is the same file in AppTemplate, PhaserTemplate and ThreeTemplate outside it, and
  it warns at start when the file a dedicated join needs is missing (plan `starter-game-server-setup` D1, D2). Only
  the three toolkit starters carry `@codewrx/discord-game-server`, now at 3.1.1 (superseding the version named in the
  2026-12-13 entry); Unity, Unreal and Generic use their engine's own networking.

- **Under Construction Home and shared loading screens (2026-12-22):** the six codewrx starters share one landing page and
  one set of loading screens; only the logo and the starter scene differ.
  - Home (`src/pages/Home.tsx`, `Home.css`) is the same page in all six: the centered platform logo with the
    **PLAY** button (`.splash-play`) under it, which opens the starter scene. Its tile has the platform's
    color (`PLATFORM_COLOR` in `src/chrome/loading.tsx`) and takes the splash orange (`--splash-accent`) under the
    pointer. BabylonJS and Generic, whose own color is that orange, take purple and navy blue. Its click handler is
    the recipe for starting a game (`navigate('/play', …)`), written for this platform. Nothing else is on the page. A game
    replaces it.
  - `src/chrome/splash.css` is byte-identical in all six and styles both the preloader and the splash. Both draw
    `src/assets/platform-logo.svg` with the `.splash-logo-image` rule (180 × 208 artwork, 150 px wide, centered), so the logo does not
    move when the splash takes over. Change the logo's size or place only in that rule.
  - `index.html` links `splash.css` and marks the /play page (`play-route`), so the page has the splash background before
    React draws. The background color is the one part of that look that differs per platform: `--splash-background` in
    `src/chrome/splash-colors.css`, chosen to suit the logo. `splash.css` imports it and the viewer's CSS uses it.
  - The overlay is below the splash (z-index 1002 and 9999). `src/chrome/overlay.css` is byte-identical in
    all six. Top right: `PLATFORM_NAME` (`src/chrome/loading.tsx`), 5 px from both edges; a game puts its own title there.
    Top left: **Pause / Resume** (posts `game:pause` `{ paused }`) and **Ping** (`demo:ping`), with the answer below.
  - The starter scene behaves the same on every platform: the camera and lights are still, about 60 dust motes drift slowly
    up through the sunlight, `game:pause` freezes them, and `demo:ping` is answered, also while paused.
    The dust is one instanced sprite the graphics card moves (`src/three/classes/UnderConstruction.ts`).
  - The starter scene is `public/samples/under-construction/`: one GLB (`underconstruction.glb`), made from the Unity scene by `content/prepare_under_construction.py` and `content/under-construction.blend`.
    `src/config/underConstruction.ts` (the same file in all six) builds its URLs. `VITE_UNDER_CONSTRUCTION_URL`, the address of
    a copy of that folder, replaces the local folder. README.md lists the headers such a host must send.

## Dependencies  _(current-state — replace/merge)_
_Runtime and build dependencies with versions, and why each is here. Nothing new
lands without an entry._

- **three** `^0.187.0` — the engine (renderer, glTF loader, decoders, orbit controls).
- **@types/three** `^0.187.0` — its type declarations.
- **react**, **react-dom**, **react-router-dom** — the app shell and routing.
- **@threejs-toolkit/next** `3.3.0` — script components, scene controllers, the message bus and networking
  (from npm; `node ../../ThreeToolkit/scripts/install-local.mjs .` installs the workspace copy over it to try an
  unreleased library change).
- **@colyseus/sdk** `^0.18.10` — the Discord Game Server's client, loaded only by `NetworkGameMode`.
- **@codewrx/discord-game-client** `3.3.0` — the Discord Game Client behind the sample online menu (loaded only with a
  Game Backend).
- **@codewrx/discord-game-server** `3.3.0` (dev) — the local game server behind `npm run game-server`, including the
  dedicated session module that hosts the networked sample on a three.js runner.

---

## How to update this spec

This file is an initial **seed scaffold**. Sections carry a mode tag in their
heading — follow it exactly when writing back:

- **`(current-state — replace/merge)`** — Architecture, Game Systems, Conventions,
  Dependencies. These describe *what is true now*. On the first real content,
  **remove the seed placeholder** and write the actual content. On later features,
  **merge/replace** so the section keeps matching the shipped code — never leave
  stale text, never let it contradict reality.
- **`(append-only log)`** — Decisions. **Append** a new entry (newest last);
  preserve history. To reverse a past decision, add a new entry that supersedes it
  — do not delete the old one.

Add a new Game System as its own subsection under Game Systems. Record every new
dependency (with version + why) under Dependencies as part of the task that
introduces it.

## How this spec stays true (the spec-driven loop)

- **bt-spec (read down):** reads this file, aligns the feature to it, flags
  conflicts, and records a `spec_impact` classification in the feature spec.
- **bt-plan (read down):** treats this file as a required analysis input; the plan
  must conform. For spec-impacting features it appends an explicit
  **`Update SPEC.md`** task so the write-back is tracked.
- **bt-execute (write up):** reads this file before each task, flags any divergence
  from reality, and runs the `Update SPEC.md` task through the same verifier gate
  as every other task — this file is never allowed to silently drift.
