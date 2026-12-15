import { defineConfig } from "vite";

/** The session module's source: the dedicated server's entry into the networked sample. */
const SESSION_MODULE_ENTRY = "server/dedicated-session.ts";
/** Where the built session module goes; the launcher's `dedicated.scenes[].sessionModule` points into it. */
const SESSION_MODULE_OUT_DIRECTORY = "dist-server";

/**
 * Builds the networked sample's session module (`npm run build:server`) into one self-contained ES module,
 * dist-server/dedicated-session.js, that the Discord Game Server imports in plain Node. Every dependency — three.js and
 * @threejs-toolkit/next included — is bundled in (`ssr.noExternal`), so the server needs nothing from this project's
 * node_modules; only Node built-ins stay imports.
 */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: SESSION_MODULE_ENTRY,
    outDir: SESSION_MODULE_OUT_DIRECTORY,
    emptyOutDir: true,
    target: "node20",
    minify: false,
    sourcemap: false,
  },
  ssr: {
    target: "node",
    noExternal: true,
  },
  resolve: {
    // One copy of three.js: the core and three/addons must share classes.
    dedupe: ["three"],
  },
});
