import type { PerspectiveCamera, Scene } from "three";
import type { WebGPURenderer } from "three/webgpu";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { WindowMessageBus } from "../../messaging/WindowMessageBus.ts";

/** Everything a game mode needs from the viewer, handed to {@link ThreeGameMode.start}. */
export interface GameModeContext {
    /** The renderer (WebGPU when the browser has it, its WebGL 2 backend otherwise). */
    renderer: WebGPURenderer;
    /** The scene the viewer draws; the loaded glTF scene is already added to it. */
    scene: Scene;
    /** The camera the viewer draws through. A game mode may move it or replace it with {@link GameModeContext.setCamera}. */
    camera: PerspectiveCamera;
    /** The canvas, for input and controls. */
    canvas: HTMLCanvasElement;
    /** The loaded glTF, or null when the route names no scene. */
    gltf: GLTF | null;
    /** The message bus shared with the React chrome. */
    bus: WindowMessageBus;
    /** Extra data passed in the navigation state (`auxiliaryData`), or undefined. */
    auxiliaryData: unknown;
    /**
     * Makes the viewer draw through another camera.
     * @param camera The camera to draw through; the viewer keeps its aspect ratio in step with the canvas.
     */
    setCamera(camera: PerspectiveCamera): void;
}

/**
 * The entry point of a three.js game. The viewer creates the game mode named in the navigation state, calls `start`
 * once the scene is loaded, `update` every frame, and `dispose` when `/play` unmounts or the scene changes.
 *
 * @example
 * export class SpinGameMode extends ThreeGameMode {
 *     public update(deltaSeconds: number): void {
 *         this.context?.gltf?.scene.rotateY(deltaSeconds);
 *     }
 * }
 * registerGameMode("SpinGameMode", () => new SpinGameMode());
 */
export abstract class ThreeGameMode {
    /** The context given to `start`; null before `start` and after `dispose`. */
    protected context: GameModeContext | null = null;

    /**
     * Starts the game. The splash screen lifts once the returned promise settles.
     * @param context The renderer, scene, camera, loaded glTF and message bus.
     * @returns Nothing, or a promise for asynchronous set-up.
     */
    public start(context: GameModeContext): void | Promise<void> {
        this.context = context;
    }

    /**
     * Advances the game by one frame.
     * @param deltaSeconds Seconds since the previous frame, capped so a background tab does not jump the game.
     */
    public update(deltaSeconds: number): void {
        // The base game mode has nothing to advance.
    }

    /** Releases everything the game mode created. The viewer disposes the scene's meshes, materials and textures. */
    public dispose(): void {
        this.context = null;
    }
}

/** Creates a new game mode instance. */
export type GameModeFactory = () => ThreeGameMode;

/** Game mode factories by the name used in the navigation state's `gameMode`. */
const gameModeFactories: Map<string, GameModeFactory> = new Map();

/**
 * Makes a game mode available by name, for `navigate("/play", { gameMode: name })`.
 * @param name The game mode name.
 * @param factory Creates a new instance.
 */
export function registerGameMode(name: string, factory: GameModeFactory): void {
    gameModeFactories.set(name, factory);
}

/**
 * Creates the game mode registered under `name`.
 * @param name The game mode name.
 * @returns A new instance, or null when no game mode has that name.
 */
export function createGameMode(name: string): ThreeGameMode | null {
    const factory: GameModeFactory | undefined = gameModeFactories.get(name);
    return factory != null ? factory() : null;
}
