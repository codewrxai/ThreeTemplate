# three.js Game Template

The **three.js game platform** of the multi-platform starter templates. BabylonJS is the default game platform;
three.js, Unreal Engine WASM and Unity WebGL (WASM) are the others. All four share the same React app shell, the same
navigation contract and the same message contract; the only real difference is what renders on the `/play` route.

## Run it

```bash
npm install        # also copies the Draco and KTX2 decoders into public/scripts/
npm run dev        # http://localhost:5173 (set PORT to change it)
npm run build      # type-check and build into dist/
npm run lint
```

Open the home page and choose **PLAY**. In development, `/play?scene=<url>&mode=<GameMode>` loads any
GLB with any registered game mode.

## How it fits together

| Path | What it is |
|---|---|
| `src/three/system/viewer.tsx` | `BaseThreeViewer`: canvas, `WebGPURenderer` (WebGL 2 fallback), resize, render loop, teardown |
| `src/three/system/three.tsx` | `ThreeSceneViewer`: reads the navigation state, loads the GLB behind the splash, attaches its authored components, starts the game mode |
| `src/three/classes/DefaultGameMode.ts` | A `SceneController`: lights and frames the scene with an orbit camera; answers `demo:ping` |
| `src/three/classes/UnderConstruction.ts` | The starter scene's game mode: its sky, lights, shadows, camera and drifting dust; stops on `game:pause`, answers `demo:ping` |
| `src/three/classes/Spinner.ts` | A script component authored on the sample scene's FountainOrb in Blender: it spins and bobs |
| `src/three/classes/NetworkGameMode.ts`, `NetworkPlayer.ts` | The networked sample: a Shared session with one capsule per tab |
| `src/three/globals.ts` | `GameManager`: `EventBus` (the library's shared bus), `GlobalState`, `NavigateTo`, `PostProgressStatus`, `DebugState` (development) |
| `server/` | **Everything the game server runs**, in one folder (the rows below); add server-side code here, never in `tools/` |
| `server/start-game-server.mjs` | `npm run game-server`: the local Discord Game Server with local test sessions and the on-demand `three-sample` dedicated scene |
| `server/dedicated-session.ts`, `server/vite.server.config.ts` | The dedicated server's session module and its Node build (`npm run build:server` → `dist-server/dedicated-session.js`) |
| `src/chrome/` | Splash screen, preloader and the React overlay (menus go here) |
| `public/samples/under-construction/` | The starter scene's GLB; its Blender source is `content/under-construction.blend` |
| `content/` | `sample-scene.blend`, its generator `build_sample_scene.py`, and the GLB exports in `content/export/` |

Script components, scene controllers, `SceneManager`, the message bus, the message contract and networking come from
the library **`@threejs-toolkit/next`** (`ThreeToolkit/` in the workspace; its `README.md` is the full guide).

## Writing a game

A game mode is a `SceneController` registered by name; gameplay is script components with the Babylon Toolkit
lifecycle (`awake`, `start`, `update`, `late`, `fixed`, `destroy`, …):

```typescript
import { Object3D, Scene } from "three";
import { SceneController, SceneManager } from "@threejs-toolkit/next/scenemanager";
import type { ScriptComponentProperties } from "@threejs-toolkit/next/scenemanager";

/** Spins the tower of the sample scene and pauses when the React menu asks it to. */
export class TowerGameMode extends SceneController {
    /** Turn rate of the tower, in radians per second. */
    private static readonly TURN_RATE: number = 0.5;
    /** The tower node from the GLB, found by its Blender object name. */
    private tower: Object3D | null = null;
    /** True while the menu has paused the game. */
    private isPaused: boolean = false;

    constructor(transform: Object3D, scene: Scene, properties: ScriptComponentProperties = {}, alias: string = "TowerGameMode") {
        super(transform, scene, properties, alias);
    }

    /** Finds the tower and listens for pause requests from the React chrome. */
    protected async createScene(): Promise<void> {
        this.tower = this.scene.getObjectByName("Tower") ?? null;
        SceneManager.EventBus.OnMessage<{ paused: boolean }>("game:pause", (data) => {
            this.isPaused = data.paused;
        });
    }

    /** Turns the tower while the game runs. */
    protected update(): void {
        if (this.isPaused || this.tower == null) return;
        this.tower.rotateY(TowerGameMode.TURN_RATE * this.getDeltaSeconds());
    }
}

SceneManager.RegisterClass("TowerGameMode", TowerGameMode);
```

Import it once in `src/three/system/three.tsx` beside `DefaultGameMode`, then open it with
`navigate('/play', { gameMode: 'TowerGameMode', sceneUrl: '/scenes/sample-scene.glb' })`. A script component looks the
same with `ScriptComponent` as the base class; attach it in code (`new Spinner(object, scene, properties)`) or author it
in Blender as the custom property `toolkit` (see `content/build_sample_scene.py`, which authors the `Spinner`). Find
components with `SceneManager.FindScriptComponent(object, "Spinner")`.

React talks to the game over `GameManager.EventBus` — `PostMessage` for events, `Request` for questions that need an
answer. Keep per-frame values (speed, timers, bars) out of React state and off the bus: write them into the DOM from
one frame loop through refs.

## Content

Scenes are GLBs exported from Blender into `content/export/`. In development they are served at `/scenes/`; for
production, host them and set `VITE_SCENE_BASE_URL` (with a trailing slash). Rebuild the sample scene headless:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 \
    --python content/build_sample_scene.py
```

## The starter scene

Home's **PLAY** button opens the starter scene in `public/samples/under-construction/`: one GLB (`underconstruction.glb`), made from the Unity scene by `content/prepare_under_construction.py` and `content/under-construction.blend`.

To load it from somewhere else, such as an S3 bucket, copy that folder there and set its address in `.env` (see
`.env.example`), then restart the dev server or build again:

```bash
VITE_UNDER_CONSTRUCTION_URL=https://your-bucket.example.com/under-construction/
```

The host must allow this site to read the files (CORS: `Access-Control-Allow-Origin` for `GET`), which an S3 bucket's CORS setting does.

To start your own game instead, change the `navigate('/play', …)` call in `src/pages/Home.tsx`.

## Networking

The networked sample runs a Shared session on a local Discord Game Server:

```bash
npm run game-server   # starts the server on ws://localhost:2567 and prints two play URLs
npm run dev           # in a second terminal
```

Open the two printed `/play?mode=NetworkGameMode&token=…` URLs in two tabs and move with WASD or the arrow keys: each
tab sees the other tab's capsule. F8 shows the network stats overlay. If the dev server runs on another port, start
the server with `PLAY_ORIGIN=http://localhost:<port> npm run game-server`.

### CODEWRX_API_KEY

`npm run game-server` needs `@codewrx/discord-game-server` 3.0.0 or later. Its two tabs sign in with local test
sessions: the server signs their tokens with a key it makes at start and keeps in memory, so they play with no Discord
application, codewrx key or Game Backend. The server refuses these settings under `NODE_ENV=production`.

A key is needed only to also admit real players signed in through your Game Backend. Make one in the codewrx App
Builder (**Settings ▸ API Keys**) and pass it from the shell:

```bash
CODEWRX_API_KEY=cwx_… npm run game-server
```

`CODEWRX_API_KEY` is a server variable, read only by the Node script `server/start-game-server.mjs`. It is a secret:
never make it a `VITE_` variable, never put it in `src/`, and never commit it.
The page never sees it. Set `CODEWRX_APP_URL` as well to check the key with another App Builder than
`https://codewrx.ai`, such as a local one.

## Trying an unreleased toolkit build

`@threejs-toolkit/next` installs from npm like any other dependency. To try a library change from the workspace
before it is released, install the workspace copy over it (it builds, packs and unpacks the library into
`node_modules`):

```bash
node ../../ThreeToolkit/scripts/install-local.mjs .
```

A plain `npm install` afterwards puts the released version from the lockfile back. Once the change is published,
raise the dependency here and run `npm install` to record it.

## Links

- three.js: https://threejs.org
- Awesome design documents: https://github.com/voltagent/awesome-design-md
