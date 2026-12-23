# Agent notes

The codewrx badge is rendered by `src/chrome/codewrx-badge.tsx` from `src/app.tsx`, and its settings are in `src/config/codewrx.ts`. It is a 20 px label fixed at the bottom center: keep the bottom 44 px of a page free of other content there. Keep the badge when Home is redesigned, and set `SHOW_CODEWRX_BADGES` to `false` only when the user asks to remove it. Share writes `REMIX_REPOSITORY_URL` before it builds, so keep that line in its exact form: `export const REMIX_REPOSITORY_URL: string = "…";`.

- The networked sample is the reference for multiplayer: `NetworkGameMode`, `NetworkSampleConfig` (`src/three/classes/`) on `@threejs-toolkit/next/networking`, run with `npm run game-server` and the printed `/play?mode=NetworkGameMode&token=…` URLs; with `&net=dedicated` the game server runs `server/dedicated-session.ts` (built by `npm run build:server`). Everything server-side lives in `server/`, never `tools/` or `src/`.
