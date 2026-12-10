"use client";

import type { Camera, Scene } from "three";
import type { WebGPURenderer } from "three/webgpu";
import { BridgeMessage } from "../messaging/protocol.ts";
import { WindowMessageBus } from "../messaging/WindowMessageBus.ts";
import type { INavigationState, UnifiedNavigateFunction } from "./system/platform";

/** Where {@link GameManager.SaveGameState} keeps the global state. */
export const StorageType = {
    /** `localStorage`: survives closing the browser. */
    Local: "local",
    /** `sessionStorage`: lasts for this tab only. */
    Session: "session",
} as const;

/** One of the {@link StorageType} values. */
export type StorageTypeValue = typeof StorageType[keyof typeof StorageType];

/** The storage key the global game state is saved under. */
const GLOBAL_STATE_STORAGE_KEY = "GlobalGameState";

/**
 * The live renderer, scene and camera, kept in development builds only so tools such as `bt-optimize` can read
 * renderer statistics from the running page (`window.GameManager.DebugState.renderer.info`).
 */
export interface DebugState {
    /** The renderer drawing the game (WebGPU, or its WebGL 2 fallback). */
    renderer: WebGPURenderer;
    /** The scene being drawn. */
    scene: Scene;
    /** The camera the scene is drawn through. */
    camera: Camera;
}

/**
 * The engine-free game manager of the three.js game platform: the message bus shared by the game and the React chrome,
 * the global game state, in-game navigation and the loading-status helper. It imports no three.js code at run time,
 * so the router adapter can load it without pulling the engine onto the landing page.
 */
class GameManager {
    /** The shared window message bus, created on first use. */
    private static windowMessageBus: WindowMessageBus | null = null;
    /** The router's navigate function, set by the router adapter while `/play` is mounted. */
    private static reactNavigationFunction: UnifiedNavigateFunction | null = null;
    /** The global game state object. */
    private static globalState: Record<string, unknown> = {};
    /** The development-only renderer, scene and camera; null in production or before a scene is shown. */
    private static debugState: DebugState | null = null;

    /**
     * The message bus the game and the React chrome share (the Babylon Toolkit EventBus API plus `Request`).
     * @example
     * GameManager.EventBus.OnMessage("game:paused", (data) => console.info("paused", data));
     * GameManager.EventBus.PostMessage("game:paused", true);
     */
    public static get EventBus(): WindowMessageBus {
        if (GameManager.windowMessageBus == null) GameManager.windowMessageBus = new WindowMessageBus(window);
        return GameManager.windowMessageBus;
    }

    /** The global game state: any discrete values the game and the chrome share (never per-frame telemetry). */
    public static get GlobalState(): Record<string, unknown> {
        return GameManager.globalState;
    }

    /** The development-only renderer, scene and camera, or null in production. */
    public static get DebugState(): DebugState | null {
        return GameManager.debugState;
    }

    /** True in a development build (`npm run dev`). */
    public static get IsDevelopmentMode(): boolean {
        return import.meta.env.DEV === true;
    }

    /**
     * Records the live renderer, scene and camera in development builds and exposes the manager as
     * `window.GameManager` for page-driving tools. Does nothing in production.
     * @param debugState The live objects, or null when the viewer tears down.
     */
    public static SetDebugState(debugState: DebugState | null): void {
        if (!GameManager.IsDevelopmentMode) return;
        GameManager.debugState = debugState;
        (window as unknown as { GameManager?: typeof GameManager }).GameManager = GameManager;
    }

    /**
     * Navigates the host router, for example from a game mode to another scene.
     * @param route The route path, for example `"/play"`.
     * @param state Navigation state for the destination route (`gameMode`, `sceneUrl`, `auxiliaryData`).
     * @example
     * GameManager.NavigateTo("/play", { gameMode: "DefaultGameMode", sceneUrl: "/scenes/sample-scene.glb" });
     */
    public static NavigateTo(route: string, state: INavigationState | null = null): void {
        if (GameManager.reactNavigationFunction == null) {
            console.warn("GameManager.NavigateTo: the router adapter has not set a navigation hook.");
            return;
        }
        GameManager.reactNavigationFunction(route, state ?? undefined);
    }

    /** @returns True when the router adapter has set its navigation hook. */
    public static HasReactNavigationHook(): boolean {
        return GameManager.reactNavigationFunction != null;
    }

    /**
     * Sets the router's navigate function. Called by the router adapter.
     * @param navigateToFunction The navigate function, or null to clear it.
     */
    public static SetReactNavigationHook(navigateToFunction: UnifiedNavigateFunction | null): void {
        GameManager.reactNavigationFunction = navigateToFunction;
    }

    /** Clears the router's navigate function, so nothing navigates after `/play` unmounts. */
    public static DeleteReactNavigationHook(): void {
        GameManager.reactNavigationFunction = null;
    }

    /**
     * Posts a loading status line to the splash screen (`OnLoadProgress` with a message and no percent).
     * @param status The text to show, for example `"Building the level ..."`.
     */
    public static PostProgressStatus(status: string): void {
        GameManager.EventBus.PostMessage(BridgeMessage.LoadProgress, { message: status });
    }

    /**
     * Loads the global game state saved by {@link GameManager.SaveGameState}; keeps the current state when none is saved.
     * @param storage Where the state was saved.
     */
    public static LoadGameState(storage: StorageTypeValue): void {
        const savedState: string | null = GameManager.storageFor(storage).getItem(GLOBAL_STATE_STORAGE_KEY);
        if (savedState != null) GameManager.globalState = JSON.parse(savedState) as Record<string, unknown>;
    }

    /**
     * Saves the global game state as JSON.
     * @param storage Where to save it.
     */
    public static SaveGameState(storage: StorageTypeValue): void {
        GameManager.storageFor(storage).setItem(GLOBAL_STATE_STORAGE_KEY, JSON.stringify(GameManager.globalState));
    }

    /** Empties the global game state. */
    public static ResetGameState(): void {
        GameManager.globalState = {};
    }

    /**
     * The browser storage for a {@link StorageType} value.
     * @param storage The storage type.
     * @returns `localStorage` or `sessionStorage`.
     */
    private static storageFor(storage: StorageTypeValue): Storage {
        return storage === StorageType.Local ? localStorage : sessionStorage;
    }
}

export default GameManager;
