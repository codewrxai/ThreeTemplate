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

Open the home page and choose **Play the sample scene**. In development, `/play?scene=<url>&mode=<GameMode>` loads any
GLB with any registered game mode.

## How it fits together

| Path | What it is |
|---|---|
| `src/three/system/viewer.tsx` | `BaseThreeViewer`: canvas, `WebGPURenderer` (WebGL 2 fallback), resize, render loop, teardown |
| `src/three/system/three.tsx` | `ThreeSceneViewer`: reads the navigation state, loads the GLB behind the splash, starts the game mode |
| `src/three/classes/ThreeGameMode.ts` | The game entry point: `start(context)`, `update(deltaSeconds)`, `dispose()`, plus `registerGameMode` |
| `src/three/classes/DefaultGameMode.ts` | Lights and frames the scene with an orbit camera; answers `demo:ping` |
| `src/three/globals.ts` | `GameManager`: `EventBus`, `GlobalState`, `NavigateTo`, `PostProgressStatus`, `DebugState` (development) |
| `src/messaging/protocol.ts` | The message contract, identical in every multi-platform template |
| `src/messaging/WindowMessageBus.ts` | The bus the game and the React chrome share, over `window.postMessage` |
| `src/chrome/` | Splash screen, preloader and the React overlay (menus go here) |
| `content/` | `sample-scene.blend`, its generator `build_sample_scene.py`, and the GLB exports in `content/export/` |

## Writing a game

Write a game mode and register it:

```typescript
import { ThreeGameMode, registerGameMode } from "./ThreeGameMode";
import type { GameModeContext } from "./ThreeGameMode";

/** Spins the loaded scene and tells the overlay when the player pauses. */
export class SpinGameMode extends ThreeGameMode {
    /** Turn rate of the scene, in radians per second. */
    private static readonly TURN_RATE: number = 0.5;

    public start(context: GameModeContext): void {
        super.start(context);
        context.bus.OnMessage("game:pause", () => context.bus.PostMessage("game:paused", true));
    }

    public update(deltaSeconds: number): void {
        this.context?.gltf?.scene.rotateY(SpinGameMode.TURN_RATE * deltaSeconds);
    }
}

registerGameMode("SpinGameMode", () => new SpinGameMode());
```

Import it once in `src/three/system/three.tsx` beside `DefaultGameMode`, then open it with
`navigate('/play', { gameMode: 'SpinGameMode', sceneUrl: '/scenes/my-level.glb' })`.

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

## Links

- three.js: https://threejs.org
- Awesome design documents: https://github.com/voltagent/awesome-design-md
