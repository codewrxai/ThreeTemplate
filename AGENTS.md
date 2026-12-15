# Agent notes

The codewrx badge is rendered by `src/chrome/codewrx-badge.tsx` from `src/app.tsx`, and its settings are in `src/config/codewrx.ts`. Keep the badge when Home is redesigned, and set `SHOW_CODEWRX_BADGES` to `false` only when the user asks to remove it. Share writes `REMIX_REPOSITORY_URL` before it builds, so keep that line in its exact form: `export const REMIX_REPOSITORY_URL: string = "…";`.
