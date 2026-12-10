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
  platform; three.js, Unreal Engine WASM and Unity WebGL are the others). It is a copy of AppTemplate whose only real
  difference is what renders on the `/play` route.
- `src/main.tsx` → `src/app.tsx` (router; Home eager, `/play` lazy in the `three` chunk). `src/three/` holds the
  three.js host: `system/viewer.tsx` (`BaseThreeViewer`: its own canvas per mount, `WebGPURenderer` with the WebGL 2
  fallback, resize, render loop, teardown), `system/three.tsx` (`ThreeSceneViewer`: navigation state → GLB load →
  game mode → splash / canvas / overlay), `system/platform.tsx` (router-agnostic navigation context),
  `system/sceneload.ts` (`SceneLoad` → `/play` → generation bump), `globals.ts` (engine-free `GameManager`),
  `classes/` (game modes) and `mount.tsx` (SSR-safe lazy mount). `src/messaging/` holds the message contract
  (`protocol.ts`, identical in every non-BabylonJS template) and `WindowMessageBus.ts`. `src/chrome/` is the React
  chrome (splash, loading, overlay).
- `content/` holds the game content: `sample-scene.blend`, its generator `build_sample_scene.py` and the exports in
  `content/export/`. `vite-scene-content.ts` serves `content/export/` at `/scenes/` in development and preview; a
  production build points `VITE_SCENE_BASE_URL` at the hosted copy. Nothing is copied into `public/` or `src/`.
- `scripts/copy-decoders.mjs` (run on `postinstall`) copies the Draco and Basis (KTX2) decoders from the installed
  `three` package into `public/scripts/draco/` and `public/scripts/basis/`; `vite-three-decoders.ts` points three's
  default decoder URLs at those copies so each decoder ships once.

## Game Systems  _(current-state — replace/merge)_
_Each system, its responsibility, and its boundaries (what it owns vs. what it
delegates). One subsection per system._

### Scene viewer

- **Owns:** the renderer, scene, default camera, render loop and the scene load. It reads `gameMode`, `sceneUrl` and
  `auxiliaryData` from the navigation state (router state first, the session-stored copy after a reload), and in
  development from `?scene=<url>` and `?mode=<GameMode>`. It loads the scene with `GLTFLoader` (Draco, KTX2, meshopt),
  posts `OnLoadProgress` while downloading and `OnLoadComplete` when the game mode has started (always, so a failed
  load never leaves the splash up).
- **Boundaries:** game logic lives in a game mode, never in the viewer. The viewer disposes the scene's geometries,
  materials and textures on teardown.

### Game modes

- **Owns:** gameplay. A game mode extends `ThreeGameMode` (`start(context)`, `update(deltaSeconds)`, `dispose()`) and
  registers itself by name with `registerGameMode`; the context gives the renderer, scene, camera, canvas, loaded glTF,
  the message bus and `auxiliaryData`. `DefaultGameMode` lights and frames the scene with an orbit camera and answers
  the request `demo:ping` with `{ pong: true }`.

### Message bus

- **Owns:** messages between the game and the React chrome. `GameManager.EventBus` is a `WindowMessageBus`: the
  Babylon Toolkit EventBus API (`OnMessage`, `PostMessage`, `RemoveHandler`, `ResetHandlers`, `Dispose`) plus
  `Request` and `Reply`, over `window.postMessage` in the envelope `{ source: "eventbus", message, data?, binary?,
  requestId?, replyTo? }`. Only messages from this window, at this origin, with the `eventbus` tag are delivered;
  binary payloads are transferred. Replies settle their request and never reach handlers.
- **Boundaries:** discrete events only. Per-frame values never cross the bus (Game UI Performance).

## Conventions  _(current-state — replace/merge)_
_Naming, file/folder organization, script-component patterns, state management,
styling, error handling, testing patterns actually used in this repo._

- Prefer ESM imports throughout. Files in `src/messaging/` use erasable TypeScript only (no enums, namespaces or
  parameter properties) and import each other with the `.ts` extension, so Node runs their tests directly.
- `src/messaging/protocol.ts` is copied word for word between the multi-platform templates; change it in all of them
  or none.
- Home and everything it imports stay three.js-free: the engine loads only with the `/play` chunk
  (`vite-engine-chunk-guard.ts` fails the build if a page-load chunk imports the `three` chunk).
- React chrome keeps only discrete state: the splash and overlay change state on bus events, never per frame, and
  all their motion is CSS.
- Every build output path is lowercase (`vite-lowercase-output.ts`); the build fails if any output file — `public/`
  included — has an uppercase letter. Name new `public/` files and their references in lowercase.
- HMR dials `wss://<host>:443` only in a hosted preview (detected from `REPL_ID` / `REPLIT_DEV_DOMAIN`, or forced with
  `VITE_HMR_CLIENT_PORT`); locally it uses Vite's defaults.

## Decisions  _(append-only log)_
_Architectural decisions and their rationale — the "why", so future features don't
relitigate settled choices. Append new entries; supersede rather than delete._

- _(Record decisions here as they are made, newest last.)_
- **three.js game platform (2026-12-09):** created from AppTemplate. `src/babylon/`, the content installer (tied to
  the Babylon Toolkit runtime and its service worker) and the Babylon decoders in `public/scripts` were removed. The
  renderer is three's `WebGPURenderer`, which falls back to its WebGL 2 backend by itself, so one renderer class
  covers both. Scenes are GLBs exported from Blender and served from `content/export/`, never copied.

## Dependencies  _(current-state — replace/merge)_
_Runtime and build dependencies with versions, and why each is here. Nothing new
lands without an entry._

- **three** `^0.187.0` — the engine (renderer, glTF loader, decoders, orbit controls).
- **@types/three** `^0.187.0` — its type declarations.
- **react**, **react-dom**, **react-router-dom** — the app shell and routing.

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
