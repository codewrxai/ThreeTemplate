"use client";

import { useCallback } from "react";
import { Object3D } from "three";
import type { PerspectiveCamera, Scene } from "three";
import type { WebGPURenderer } from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { useUnifiedNavigation, readNavStateStore } from "./platform";
import type { NavigationState } from "./platform";
import BaseThreeViewer from "./viewer";
import type { ThreeViewerContext } from "./viewer";
import CustomOverlay from "../../chrome/overlay";
import SplashScreen from "../../chrome/splash";
import GameManager from "../globals";
import { SceneController, SceneManager } from "@threejs-toolkit/next/scenemanager";
import type { SceneHost, ScriptComponent, ScriptComponentClass } from "@threejs-toolkit/next/scenemanager";
import { BridgeMessage } from "@threejs-toolkit/next/messaging";
// Registers the template's classes by name. Add an import here for each game mode or script component you write.
import "../classes/DefaultGameMode";
import "../classes/UnderConstruction";
import "../classes/Spinner";
import "../classes/NetworkPlayer";
import "../classes/NetworkGameMode";

import "./three.css";

/** The game mode used when neither the props nor the navigation state name one. */
const DEFAULT_GAME_MODE = "DefaultGameMode";
/** The name of the object the game mode lives on, as on the BabylonJS platform. */
const GAME_MODE_NODE_NAME = "GameMode";
/** Draco mesh decoder folder, copied from the installed three package by tools/copy-decoders.mjs. */
const DRACO_DECODER_PATH = "scripts/draco/";
/** KTX2 (Basis Universal) transcoder folder, copied from the installed three package by tools/copy-decoders.mjs. */
const KTX2_TRANSCODER_PATH = "scripts/basis/";
/** Percent shown on the splash for the whole scene download; the last steps (game mode start-up) take it to 100. */
const DOWNLOAD_PERCENT_SHARE = 95;
/** Bytes per megabyte, for the progress line when the download size is unknown. */
const BYTES_PER_MEGABYTE = 1024 * 1024;

/** Props of {@link ThreeSceneViewer}: the same contract as the BabylonJS platform's scene viewer. */
export type SceneViewerProps = {
  /** Fill the page (true) or the parent element (false). */
  fullPage?: boolean;
  /** The game mode to start, by registered name; the navigation state's `gameMode` wins when `allowQueryParams` is on. */
  gameMode?: string;
  /** The GLB or glTF to load; the navigation state's `sceneUrl` wins when `allowQueryParams` is on. */
  sceneUrl?: string;
  /** Kept for contract parity with the BabylonJS platform; three.js games bundle their code, so it is unused. */
  scriptUrl?: string;
  /** Extra data for the game mode; the navigation state's `auxiliaryData` wins when `allowQueryParams` is on. */
  auxiliaryData?: unknown;
  /** Read the scene from the navigation state, and in development from `?scene=` and `?mode=`. */
  allowQueryParams?: boolean;
  /** Render the React overlay above the canvas. */
  enableCustomOverlay?: boolean;
};

/** Progress posted to the splash screen while the scene loads (`OnLoadProgress`). */
export type AssetProgressMessage = {
  fileName?: string;
  loadedBytes?: number;
  totalBytes?: number;
  percent?: number;
  overallPercent?: number;
  message?: string;
};

/** What the viewer loads and runs, after props, navigation state and development query parameters are combined. */
interface ResolvedScene {
  /** The scene URL, or null for an empty scene. */
  sceneUrl: string | null;
  /** The registered game mode name. */
  gameModeName: string;
  /** Extra data for the game mode. */
  auxiliaryData: unknown;
}

/**
 * Combines the props, the navigation state (router state first, the session-stored copy after a reload) and, in
 * development, the `?scene=` and `?mode=` query parameters into what the viewer loads.
 * @param props The viewer props.
 * @param navigationState The router's location state, if any.
 * @returns The scene to load and the game mode to run.
 */
function resolveScene(props: SceneViewerProps, navigationState: NavigationState | undefined): ResolvedScene {
  const resolved: ResolvedScene = {
    sceneUrl: props.sceneUrl || null,
    gameModeName: props.gameMode || DEFAULT_GAME_MODE,
    auxiliaryData: props.auxiliaryData,
  };
  if (props.allowQueryParams !== true) return resolved;
  const hasRouterState: boolean = navigationState?.gameMode != null || navigationState?.sceneUrl != null || navigationState?.auxiliaryData != null;
  const storedState: NavigationState | null = hasRouterState ? navigationState : readNavStateStore();
  resolved.sceneUrl = storedState?.sceneUrl || resolved.sceneUrl;
  resolved.gameModeName = storedState?.gameMode || resolved.gameModeName;
  resolved.auxiliaryData = storedState?.auxiliaryData ?? resolved.auxiliaryData;
  if (import.meta.env.DEV) {
    // Development preview links: /play?scene=<url>&mode=<GameMode>
    const pageParameters: URLSearchParams = new URL(window.location.href).searchParams;
    resolved.sceneUrl = pageParameters.get("scene") || resolved.sceneUrl;
    resolved.gameModeName = pageParameters.get("mode") || resolved.gameModeName;
  }
  return resolved;
}

/**
 * Builds the progress message for one download progress event.
 * @param fileName The scene file name.
 * @param event The loader's progress event.
 * @returns The splash message.
 */
function createDownloadProgress(fileName: string, event: ProgressEvent): AssetProgressMessage {
  if (event.lengthComputable && event.total > 0) {
    const downloadPercent: number = (event.loaded / event.total) * 100;
    return {
      fileName,
      loadedBytes: event.loaded,
      totalBytes: event.total,
      percent: downloadPercent * (DOWNLOAD_PERCENT_SHARE / 100),
      message: `Loading Scene ${downloadPercent.toFixed(0)}%`,
    };
  }
  if (event.loaded > 0) return { fileName, loadedBytes: event.loaded, message: `Loading Scene ${(event.loaded / BYTES_PER_MEGABYTE).toFixed(1)} MB` };
  return { fileName, message: "Loading Scene ..." };
}

/**
 * Loads a GLB or glTF with the Draco, KTX2 and meshopt decoders, reporting download progress on the bus.
 * @param context The viewer context (the KTX2 loader checks the renderer's texture support).
 * @param sceneUrl The file to load.
 * @returns The loaded glTF.
 */
async function loadScene(context: ThreeViewerContext, sceneUrl: string): Promise<GLTF> {
  const fileName: string = sceneUrl.substring(sceneUrl.lastIndexOf("/") + 1);
  const dracoLoader: DRACOLoader = new DRACOLoader().setDecoderPath(DRACO_DECODER_PATH);
  const ktx2Loader: KTX2Loader = new KTX2Loader().setTranscoderPath(KTX2_TRANSCODER_PATH).detectSupport(context.renderer);
  const gltfLoader: GLTFLoader = new GLTFLoader().setDRACOLoader(dracoLoader).setKTX2Loader(ktx2Loader).setMeshoptDecoder(MeshoptDecoder);
  try {
    return await gltfLoader.loadAsync(sceneUrl, (event: ProgressEvent) => {
      GameManager.EventBus.PostMessage(BridgeMessage.LoadProgress, createDownloadProgress(fileName, event));
    });
  } finally {
    dracoLoader.dispose();
    ktx2Loader.dispose();
  }
}

/**
 * Finds the game mode class registered under a name, falling back to the default game mode.
 * @param gameModeName The registered name from the navigation state.
 * @returns The class to create, or null when not even the default is registered.
 */
function resolveGameModeClass(gameModeName: string): ScriptComponentClass | null {
  const gameModeClass: ScriptComponentClass | null = SceneManager.GetClass(gameModeName);
  if (gameModeClass != null) return gameModeClass;
  console.warn(`ThreeSceneViewer: no game mode is registered as "${gameModeName}"; starting ${DEFAULT_GAME_MODE}.`);
  return SceneManager.GetClass(DEFAULT_GAME_MODE);
}

/**
 * Creates the game mode on its own "GameMode" object and attaches it, as the BabylonJS platform's viewer does.
 * @param scene The scene.
 * @param gameModeName The registered name.
 * @returns The game mode, or null when no class could be created.
 */
function createGameMode(scene: Scene, gameModeName: string): ScriptComponent | null {
  const gameModeClass: ScriptComponentClass | null = resolveGameModeClass(gameModeName);
  if (gameModeClass == null) return null;
  const gameModeNode: Object3D = new Object3D();
  gameModeNode.name = GAME_MODE_NODE_NAME;
  scene.add(gameModeNode);
  const gameMode: ScriptComponent = new gameModeClass(gameModeNode, scene, { _registerComponentAlias: false });
  SceneManager.AttachScriptComponent(gameMode, gameMode.getClassName(), true);
  return gameMode;
}

/**
 * The three.js scene viewer for the `/play` route. It keeps the BabylonJS platform viewer's props and navigation-state
 * contract: it loads the scene named in the navigation state behind the React splash screen, posts `OnLoadProgress` on
 * the shared bus, attaches the scene's authored script components, starts the named game mode as a `SceneController`
 * (which lifts the splash through `SceneManager.HideSplashScreen` once the scene renders smoothly), drives the
 * component loop every frame, and composes the splash, the canvas and the React overlay.
 */
function ThreeSceneViewer(props: SceneViewerProps) {
  const { fullPage, gameMode, sceneUrl, auxiliaryData, allowQueryParams, enableCustomOverlay } = props;
  const { location } = useUnifiedNavigation();

  const createScene = useCallback(async (context: ThreeViewerContext): Promise<void> => {
    const resolved: ResolvedScene = resolveScene({ gameMode, sceneUrl, auxiliaryData, allowQueryParams }, location?.state);
    const host: SceneHost = {
      get renderer(): WebGPURenderer { return context.renderer; },
      canvas: context.canvas,
      get camera(): PerspectiveCamera { return context.camera; },
      setCamera: context.setCamera,
      gltf: null,
      sceneUrl: resolved.sceneUrl,
      auxiliaryData: resolved.auxiliaryData,
    };
    SceneManager.SetSceneHost(context.scene, host);
    context.setFrameCallback((deltaSeconds: number) => SceneManager.TickBeforeRender(context.scene, deltaSeconds));
    context.setAfterRenderCallback(() => SceneManager.TickAfterRender(context.scene));
    context.addDisposeCallback(() => {
      SceneManager.DisposeScene(context.scene);
      GameManager.SetDebugState(null);
    });
    let isControllerStarted: boolean = false;
    try {
      GameManager.EventBus.PostMessage(BridgeMessage.LoadProgress, { percent: 0, message: "Loading Scene ..." });
      const gameModeInstance: ScriptComponent | null = createGameMode(context.scene, resolved.gameModeName);
      const gltf: GLTF | null = resolved.sceneUrl != null ? await loadScene(context, resolved.sceneUrl) : null;
      if (context.isDisposed()) return;
      if (gltf != null) {
        context.scene.add(gltf.scene);
        host.gltf = gltf;
        SceneManager.AttachAuthoredComponents(gltf.scene, context.scene);
      }
      GameManager.SetDebugState({ renderer: context.renderer, scene: context.scene, camera: context.camera });
      if (gameModeInstance instanceof SceneController) {
        isControllerStarted = true;
        await gameModeInstance.preCreateScene(resolved.auxiliaryData);
      }
    } catch (loadError) {
      console.error(`ThreeSceneViewer: failed to load the scene "${resolved.sceneUrl}".`, loadError);
      isControllerStarted = false;
    } finally {
      // The splash always lifts: a controller lifts it once the scene is ready; anything else lifts it here.
      if (!context.isDisposed() && !isControllerStarted) SceneManager.HideSplashScreen(context.scene);
    }
  }, [gameMode, sceneUrl, auxiliaryData, allowQueryParams, location]);

  return (
    <div className={fullPage ? "page-viewer" : "div-viewer"}>
      <SplashScreen />
      <BaseThreeViewer antialias={true} onCreateScene={createScene} className="canvas" />
      {enableCustomOverlay && <CustomOverlay />}
    </div>
  );
}

export default ThreeSceneViewer;
