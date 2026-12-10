/**
 * Copies the glTF decoders the three.js viewer needs from the installed `three` package into `public/scripts/`, so
 * Draco meshes and KTX2 textures decode from this site and never from a CDN. It runs on `npm install` (`postinstall`),
 * so the copies always match the installed `three` version. The meshopt decoder is an ES module the viewer imports
 * directly, so it is bundled and needs no copy.
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The template's root folder (this script lives in `scripts/`). */
const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Where the decoders are served from: `scripts/draco/` and `scripts/basis/` under the site root. */
const OUTPUT_ROOT = join(PROJECT_ROOT, "public", "scripts");

/** The decoder libraries inside the installed `three` package. */
const THREE_LIBRARIES_ROOT = join(PROJECT_ROOT, "node_modules", "three", "examples", "jsm", "libs");

/**
 * Each decoder folder to copy: the source folder inside `three`, the output folder and its files.
 * @type {{ sourceFolder: string, outputFolder: string, files: string[] }[]}
 */
const DECODER_FOLDERS = [
    { sourceFolder: join("draco", "gltf"), outputFolder: "draco", files: ["draco_decoder.js", "draco_decoder.wasm", "draco_wasm_wrapper.js"] },
    { sourceFolder: "basis", outputFolder: "basis", files: ["basis_transcoder.js", "basis_transcoder.wasm"] },
];

/**
 * Copies every decoder file, creating the output folders as needed.
 * @returns {number} How many files were copied.
 * @throws {Error} When the `three` package is installed but a decoder file is missing from it.
 */
function copyDecoders() {
    let copiedCount = 0;
    for (const folder of DECODER_FOLDERS) {
        const outputFolder = join(OUTPUT_ROOT, folder.outputFolder);
        mkdirSync(outputFolder, { recursive: true });
        for (const fileName of folder.files) {
            const sourcePath = join(THREE_LIBRARIES_ROOT, folder.sourceFolder, fileName);
            if (!existsSync(sourcePath)) throw new Error(`copy-decoders: ${sourcePath} is missing from the installed three package.`);
            copyFileSync(sourcePath, join(outputFolder, fileName));
            copiedCount++;
        }
    }
    return copiedCount;
}

if (!existsSync(THREE_LIBRARIES_ROOT)) {
    console.warn("copy-decoders: the three package is not installed yet; run npm install first.");
} else {
    const copiedCount = copyDecoders();
    console.info(`copy-decoders: copied ${copiedCount} decoder files into public/scripts/.`);
}
