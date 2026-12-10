import type { Plugin } from "vite";

/**
 * three.js r18x loaders name their default decoder files with `new URL("../libs/…", import.meta.url)`, so the bundler
 * copies every Draco and Basis decoder into the build a second time (about 1.9 MB) beside the copies this template
 * serves from `public/scripts/` (scripts/copy-decoders.mjs). This plugin points those defaults at the served copies,
 * so each decoder ships once and every loader, ours or a game's, uses the same files.
 */

/** The three.js loader modules whose default decoder URLs are rewritten. */
const DECODER_LOADER_MODULE: RegExp = /[\\/]three[\\/]examples[\\/]jsm[\\/]loaders[\\/](DRACOLoader|KTX2Loader)\.js$/;

/** A default decoder URL in those modules: the library folder and the file name. */
const DEFAULT_DECODER_URL: RegExp = /new URL\(\s*'\.\.\/libs\/(draco\/gltf|draco|basis)\/([\w.]+)'\s*,\s*import\.meta\.url\s*\)/g;

/** The `public/scripts/` folder each library folder is served from. */
const SERVED_FOLDER_BY_LIBRARY_FOLDER: Record<string, string> = {
    "draco/gltf": "draco",
    // The glTF build of the Draco decoder (the copied one) decodes every glTF mesh; standalone .drc point clouds need
    // the full build, which a game can still name with setDecoderPath.
    "draco": "draco",
    "basis": "basis",
};

/**
 * Rewrites one loader module's default decoder URLs to the served copies, resolved against the page like the
 * template's own `scripts/` paths.
 * @param code The module source.
 * @returns The rewritten source, or null when nothing matched.
 */
export function rewriteDecoderUrls(code: string): string | null {
    let matched: boolean = false;
    const rewritten: string = code.replace(DEFAULT_DECODER_URL, (_match: string, libraryFolder: string, fileName: string): string => {
        matched = true;
        return `new URL( 'scripts/${SERVED_FOLDER_BY_LIBRARY_FOLDER[libraryFolder]}/${fileName}', document.baseURI )`;
    });
    return matched ? rewritten : null;
}

/**
 * The Vite plugin: applies {@link rewriteDecoderUrls} to three's Draco and KTX2 loaders in development and builds.
 * @returns The plugin.
 */
export function threeDecoderUrlsPlugin(): Plugin {
    return {
        name: "three-decoder-urls",
        enforce: "pre",
        transform(code: string, id: string) {
            if (!DECODER_LOADER_MODULE.test(id.split("?")[0])) return null;
            const rewritten: string | null = rewriteDecoderUrls(code);
            return rewritten == null ? null : { code: rewritten, map: null };
        },
    };
}
