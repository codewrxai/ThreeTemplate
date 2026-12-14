import { useEffect, useState } from "react";
import type { MessageData } from "@threejs-toolkit/next/messaging";
import GameManager from "../globals";
import { readNavStateStore, useUnifiedNavigation } from "./platform";

/** The bus message a game posts to ask for another scene (the same name the Babylon Toolkit uses). */
export const SCENE_LOAD_MESSAGE = "SceneLoad";

/** The play route the scene viewer is mounted on. */
const PLAY_ROUTE_PATH = "/play";

/**
 * The fields of a `SceneLoad` message that the host reads: a full `{ sceneUrl }`, or a bare `{ scene }` resolved
 * against the scene now on /play.
 */
export type SceneLoadRequest = {
    /** Absolute URL of the destination scene file. */
    sceneUrl?: string;
    /** The destination scene file, relative to the current scene's folder or absolute. */
    scene?: string;
    /** The destination's display name, for a splash screen that shows one. */
    title?: string;
    /** A CSS colour for a splash screen that tints itself. */
    color?: string;
    /** Game mode for the destination, or null to keep the current one. */
    gameMode?: string | null;
};

/**
 * The absolute destination URL of a request: its `sceneUrl`, else its `scene` resolved against the current scene URL.
 * @param request The message data.
 * @param currentSceneUrl The scene URL now on /play, if any.
 * @returns The destination URL, or null when the request names none.
 */
function resolveSceneUrl(request: SceneLoadRequest, currentSceneUrl: string | undefined): string | null {
    if (typeof request.sceneUrl === "string" && request.sceneUrl !== "") return request.sceneUrl;
    if (typeof request.scene !== "string" || request.scene === "") return null;
    return new URL(request.scene, new URL(currentSceneUrl || "./", window.location.href)).href;
}

/**
 * Handles `SceneLoad` requests on the /play route: navigates to /play with the destination scene (never a page
 * reload) and returns a generation number that keys the scene viewer, so the viewer remounts and loads the destination
 * behind the splash screen. The bus delivers only messages from this page's own window and origin.
 * @returns The generation; it starts at 0 and increases by one for each accepted request.
 */
export function useSceneLoadRequests(): number {
    const { navigate } = useUnifiedNavigation();
    const [generation, setGeneration] = useState<number>(0);
    useEffect(() => {
        /**
         * Routes to /play with the requested scene and bumps the generation.
         * @param request The message data.
         */
        const handleRequest = (request: MessageData): void => {
            if (request == null || typeof request !== "object" || Array.isArray(request)) return;
            const sceneLoadRequest = request as SceneLoadRequest;
            const currentNavState = readNavStateStore();
            const sceneUrl: string | null = resolveSceneUrl(sceneLoadRequest, currentNavState?.sceneUrl);
            if (sceneUrl == null) return;
            navigate(PLAY_ROUTE_PATH, {
                gameMode: sceneLoadRequest.gameMode ?? currentNavState?.gameMode,
                sceneUrl,
                reloadPage: false,
                splashTitle: sceneLoadRequest.title ?? "",
                splashColor: sceneLoadRequest.color ?? "",
            });
            setGeneration((previousGeneration: number) => previousGeneration + 1);
        };
        GameManager.EventBus.OnMessage(SCENE_LOAD_MESSAGE, handleRequest);
        return () => GameManager.EventBus.RemoveHandler(SCENE_LOAD_MESSAGE, handleRequest);
    }, [navigate]);
    return generation;
}
