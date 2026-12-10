import { createReadStream, statSync } from "node:fs";
import type { Stats } from "node:fs";
import { extname, resolve, sep } from "node:path";
import type { Connect, Plugin } from "vite";

/** The URL prefix the scene files are served under. */
export const SCENE_URL_PREFIX: string = "/scenes/";

/** The folder served under {@link SCENE_URL_PREFIX}, relative to the project root: the Blender exports. */
export const SCENE_CONTENT_FOLDER: string = "content/export";

/** Content types of the scene file types a three.js game loads. */
const SCENE_CONTENT_TYPES: Record<string, string> = {
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".bin": "application/octet-stream",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ktx2": "image/ktx2",
    ".hdr": "application/octet-stream",
    ".exr": "application/octet-stream",
};

/**
 * Maps a request URL to a file in the content folder, refusing any path that leaves it.
 * @param contentRoot The absolute content folder.
 * @param requestUrl The request URL.
 * @returns The absolute file path, or null when the URL is not a scene file or escapes the folder.
 */
export function resolveSceneFile(contentRoot: string, requestUrl: string | undefined): string | null {
    if (requestUrl == null) return null;
    const pathname: string = requestUrl.split("?")[0];
    if (!pathname.startsWith(SCENE_URL_PREFIX)) return null;
    let relativePath: string;
    try {
        relativePath = decodeURIComponent(pathname.substring(SCENE_URL_PREFIX.length));
    } catch {
        return null;
    }
    const filePath: string = resolve(contentRoot, relativePath);
    if (!filePath.startsWith(contentRoot + sep)) return null;
    return filePath;
}

/**
 * Creates the request handler that streams scene files from the content folder.
 * @param contentRoot The absolute content folder.
 * @returns The request handler.
 */
function createSceneContentHandler(contentRoot: string): Connect.NextHandleFunction {
    return (request, response, next) => {
        const filePath: string | null = resolveSceneFile(contentRoot, request.url);
        if (filePath == null) {
            next();
            return;
        }
        let fileStats: Stats;
        try {
            fileStats = statSync(filePath);
        } catch {
            next();
            return;
        }
        if (!fileStats.isFile()) {
            next();
            return;
        }
        response.setHeader("Content-Type", SCENE_CONTENT_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream");
        response.setHeader("Content-Length", String(fileStats.size));
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        createReadStream(filePath).pipe(response);
    };
}

/**
 * Serves `content/export/` at `/scenes/` from the dev server and `vite preview`, so a three.js game loads the scenes
 * Blender exports in place: nothing is copied into `public/` or `src/`. Production builds point `VITE_SCENE_BASE_URL`
 * at the hosted copy instead.
 * @returns The plugin.
 */
export function sceneContentPlugin(): Plugin {
    let contentRoot: string = "";
    return {
        name: "scene-content",
        configResolved(config) {
            contentRoot = resolve(config.root, SCENE_CONTENT_FOLDER);
        },
        configureServer(server) {
            server.middlewares.use(createSceneContentHandler(contentRoot));
        },
        configurePreviewServer(server) {
            server.middlewares.use(createSceneContentHandler(contentRoot));
        },
    };
}
