#!/usr/bin/env node
// Development only: starts the unchanged Web Game Server with a local test sign-in, so two browser tabs can join the
// networked sample without a real Discord application (create-threejs-toolkit D19). Never use these settings in
// production: the Discord client id and secret are placeholders and the sessions are issued here, not by Discord.
//
// Run it with `npm run game-server` (it builds the dedicated session module first, `npm run build:server`), then open
// each printed "Tab N:" URL in its own tab for the Shared session, or each "Tab N dedicated:" URL for the dedicated
// session the server hosts on demand on a headless three.js scene (dist-server/dedicated-session.js). Ctrl+C (SIGINT)
// or SIGTERM stops the server at once (drainSeconds 0).
//
// Environment:
//   PLAY_ORIGIN  The origin of the page that plays the sample (default http://localhost:5173, the Vite dev server).
//                It is the only origin a sign-in may return to, and the origin of the printed play URLs. Set it when
//                the dev server runs elsewhere, e.g. `PLAY_ORIGIN=http://localhost:5174 npm run game-server`.
//   GAME_SERVER_TOKEN  Your game server token, needed by server version 2.0.0 or later (see README.md, Networking). Set
//                it in the environment or in .env.local, which Git ignores; the environment wins. Never write it here.
//   GAME_SERVER_LICENSE_URL  Optional: another App Builder address to check the token with. Read from the same places.
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";
import { parseEnv } from "node:util";
import { createGameServer, DEFAULT_GAME_SERVER_CONFIG } from "@codewrx/web-game-server";

/** The game the sample joins (NETWORK_SAMPLE_GAME_ID). */
const GAME_ID = "three-template";
/** The Vite dev server's origin, used when PLAY_ORIGIN is not set. */
const DEFAULT_PAGE_ORIGIN = "http://localhost:5173";
/** The page origin a sign-in may return to and the printed play URLs use. */
const DEVELOPMENT_PAGE_ORIGIN = process.env.PLAY_ORIGIN ?? DEFAULT_PAGE_ORIGIN;
/** The server's own address. */
const SERVER_HTTP_ORIGIN = "http://localhost:2567";
/** How many tabs get a session. */
const TAB_COUNT = 2;
/** The play route that opens the networked sample in its Shared session. */
const NETWORK_PLAY_PATH = "/play?mode=NetworkGameMode&token=";
/** The play route that opens the networked sample as a client of the dedicated session. */
const DEDICATED_PLAY_PATH = "/play?mode=NetworkGameMode&net=dedicated&token=";
/** The built session module the dedicated scene runs (`npm run build:server`), relative to the project folder. */
const SESSION_MODULE_FILE = "dist-server/dedicated-session.js";
/**
 * The on-demand dedicated scene the sample's `net=dedicated` tabs join (NETWORK_SAMPLE_DEDICATED_SCENE): the server
 * hosts it with the session module on the exported sample scene, opening a room on the first join and closing it after
 * a minute with nobody in it.
 */
const DEDICATED_SCENE = {
    name: "three-sample",
    gameId: GAME_ID,
    sceneRoot: "content/export/",
    sceneFile: "sample-scene.glb",
    sessionModule: SESSION_MODULE_FILE,
    projectScripts: [],
    maxPlayers: 8,
    onDemand: true,
    idleSeconds: 60,
};
/** Exit code when the server state this launcher needs is missing. */
const MISSING_STATE_EXIT_CODE = 1;
/** The file beside package.json that may hold the game server token. Git ignores it. */
const LOCAL_ENVIRONMENT_FILE = ".env.local";
/** The server options this launcher reads from the environment, as [config key, variable name]. */
const LICENSE_OPTIONS = [
    ["token", "GAME_SERVER_TOKEN"],
    ["licenseUrl", "GAME_SERVER_LICENSE_URL"],
];

/**
 * @typedef {object} TestDiscordProfile The profile a test session is issued for.
 * @property {string} discordId A Discord-shaped user id.
 * @property {string} username The user name.
 * @property {string} displayName The name shown in game.
 * @property {string | null} avatarHash The avatar hash; null for none.
 */

/**
 * @typedef {object} ServerSessionState The part of the running server's state this launcher uses.
 * @property {{ issue: (profile: TestDiscordProfile, gameId: string) => Promise<{ token: string }> } | null} discordSessions
 *   Issues signed sign-in sessions (`lib/discord/DiscordSessions.js` L80-106); null while Discord sign-in is off.
 */

/**
 * Loads the server's live state module by file URL: the package exports only its root, and this must be the same
 * module instance createGameServer filled in. The entry is `lib/index.js`, so `./GameServerState.js` resolves to
 * `lib/GameServerState.js`.
 * @returns {Promise<{ findGameServerState: () => ServerSessionState | null }>} The module.
 */
async function importServerStateModule() {
    const packageEntryUrl = import.meta.resolve("@codewrx/web-game-server");
    return import(new URL("./GameServerState.js", packageEntryUrl).href);
}

/**
 * Issues a Discord-shaped session for one test tab, signed with the running server's own key.
 * @param {ServerSessionState} serverState The running server's state.
 * @param {number} tabNumber 1-based tab number.
 * @returns {Promise<string>} The session token.
 */
async function issueTabSession(serverState, tabNumber) {
    /** @type {TestDiscordProfile} */
    const profile = { discordId: `10000000000000000${tabNumber}`, username: `tab-${tabNumber}`, displayName: `Tab ${tabNumber}`, avatarHash: null };
    const grant = await serverState.discordSessions.issue(profile, GAME_ID);
    return grant.token;
}

/**
 * Reads the game server token settings for createGameServer, which does not read .env.local by itself. The environment
 * wins over .env.local, and an empty value counts as not set. Options the installed server does not know are left out,
 * because it refuses unknown ones: versions before 2.0.0 have no token.
 * @returns {Record<string, string>} The config entries to add.
 */
function readLicenseConfig() {
    const localEnvironment = existsSync(LOCAL_ENVIRONMENT_FILE) ? parseEnv(readFileSync(LOCAL_ENVIRONMENT_FILE, "utf8")) : {};
    /** @type {Record<string, string>} */
    const licenseConfig = {};
    for (const [optionName, variableName] of LICENSE_OPTIONS) {
        const value = process.env[variableName] || localEnvironment[variableName];
        const isKnownOption = optionName in DEFAULT_GAME_SERVER_CONFIG;
        if (isKnownOption && value) licenseConfig[optionName] = value;
    }
    return licenseConfig;
}

if (!existsSync(SESSION_MODULE_FILE)) {
    console.warn(`start-game-server: ${SESSION_MODULE_FILE} is not built, so dedicated joins will fail; run \`npm run build:server\` (npm run game-server does it for you).`);
}
await createGameServer({
    handleSignals: true,
    config: {
        ...readLicenseConfig(),
        games: [{ id: GAME_ID, name: "ThreeTemplate networked sample" }],
        discordSignIn: {
            enabled: true,
            clientId: "local-test-client",
            clientSecret: "local-test-secret",
            redirectUri: `${SERVER_HTTP_ORIGIN}/game-server/discord/callback`,
            returnOrigins: [DEVELOPMENT_PAGE_ORIGIN],
        },
        admin: { console: false },
        dedicated: { scenes: [DEDICATED_SCENE], boot: [] },
        drainSeconds: 0,
    },
});
const { findGameServerState } = await importServerStateModule();
const serverState = findGameServerState();
if (serverState?.discordSessions == null) {
    console.error("start-game-server: the running server has no Discord session issuer (findGameServerState().discordSessions); no test sessions can be issued.");
    process.exit(MISSING_STATE_EXIT_CODE);
}
const tabTokens = [];
for (let tabNumber = 1; tabNumber <= TAB_COUNT; tabNumber++) {
    tabTokens.push(await issueTabSession(serverState, tabNumber));
}
tabTokens.forEach((token, tabIndex) => {
    console.info(`Tab ${tabIndex + 1}: ${DEVELOPMENT_PAGE_ORIGIN}${NETWORK_PLAY_PATH}${encodeURIComponent(token)}`);
});
tabTokens.forEach((token, tabIndex) => {
    console.info(`Tab ${tabIndex + 1} dedicated: ${DEVELOPMENT_PAGE_ORIGIN}${DEDICATED_PLAY_PATH}${encodeURIComponent(token)}`);
});
