import { Object3D, Scene } from "three";
import { SceneManager } from "@threejs-toolkit/next/scenemanager";
import type { ScriptComponentProperties } from "@threejs-toolkit/next/scenemanager";
import { ColyseusTransport, GameMode, NETWORK_DEDICATED_SCENE_PROPERTY, NetDisconnectReason, NetworkNoticeBanner, NetworkRunner, NetworkStats, ShutdownReason } from "@threejs-toolkit/next/networking";
import type { NetworkInput, StartGameArgs, StartGameResult } from "@threejs-toolkit/next/networking";
import { DefaultGameMode } from "./DefaultGameMode";
import {
    createNetworkSampleStartArguments,
    NETWORK_SAMPLE_DEDICATED_SCENE,
    NETWORK_SAMPLE_DEDICATED_SESSION,
    NETWORK_SAMPLE_SHARED_SESSION,
    registerNetworkSample,
    spawnNetworkSamplePlayer,
} from "./NetworkSampleConfig";
import type { NetworkPlayerInput } from "./NetworkSampleConfig";
import type { GameServerConnection, MultiplayerPart } from "@codewrx/discord-game-client/multiplayer";
import type { GameClientResult } from "@codewrx/discord-game-client";
import backendSettings from "../../config/game-backend.json";

/** The local Discord Game Server (`npm run game-server`), joined while the project has no Game Backend. */
export const NETWORK_SAMPLE_SERVER_URL = "ws://localhost:2567";
/** Query parameter the local test launcher puts the sign-in session in (development builds only). */
const DEVELOPMENT_TOKEN_QUERY_PARAMETER = "token";
/** Query parameter that picks the network topology. */
const NETWORK_TOPOLOGY_QUERY_PARAMETER = "net";
/** The `net` value that joins the dedicated server's session instead of the Shared one. */
const DEDICATED_TOPOLOGY_VALUE = "dedicated";
/** Keys that move the capsule right (+x). */
const MOVE_RIGHT_KEY_CODES: readonly string[] = ["KeyD", "ArrowRight"];
/** Keys that move the capsule left (-x). */
const MOVE_LEFT_KEY_CODES: readonly string[] = ["KeyA", "ArrowLeft"];
/** Keys that move the capsule back, toward the camera (+z). */
const MOVE_BACK_KEY_CODES: readonly string[] = ["KeyS", "ArrowDown"];
/** Keys that move the capsule forward, away from the camera (-z). */
const MOVE_FORWARD_KEY_CODES: readonly string[] = ["KeyW", "ArrowUp"];

/**
 * The networked sample: the default game mode's lit, framed scene, plus a session on the local Discord Game Server in
 * which every tab drives a capsule with WASD or the arrow keys. By default the tabs join a Shared session and each
 * spawns its own capsule; with `net=dedicated` they join the server's dedicated session as clients, and the server
 * spawns a capsule for each and moves it from their input. F8 toggles the network stats overlay, and a notice banner
 * reports a lost connection. Open it with `/play?mode=NetworkGameMode` (or `…&net=dedicated`) after `npm run game-server`.
 * When the project has a Game Backend (`src/config/gameClient.ts`), the server address, the game ID and the player's
 * token come from the Discord Game Client's multiplayer hand-over instead of the local server and the address bar.
 */
export class NetworkGameMode extends DefaultGameMode {
    /** The runner of the session; null before `createScene` connects and after `destroy`. */
    private runner: NetworkRunner | null = null;
    /** The Discord Game Client's multiplayer part; null while the project has no Game Backend (then the local server is joined). */
    private gameClientMultiplayer: MultiplayerPart | null = null;
    /** True once `destroy` began (or the page is going away), so the shutdown it causes reports nothing. */
    private isShuttingDown: boolean = false;
    /** Key codes held right now on this page; sent as this player's input every tick. */
    private readonly heldKeys: Set<string> = new Set();
    /**
     * Leaves the session when the tab closes or navigates away. A tab that just drops its connection keeps its seat for
     * the server's reconnect grace period (20 s), so its capsule would linger on the other tabs; a clean leave removes
     * it at once.
     */
    private readonly pageHideListener = (): void => { this.leaveSession(); };
    /** Records a pressed key. */
    private readonly keyDownListener = (event: KeyboardEvent): void => { this.heldKeys.add(event.code); };
    /** Forgets a released key. */
    private readonly keyUpListener = (event: KeyboardEvent): void => { this.heldKeys.delete(event.code); };

    /**
     * Creates the game mode on the host's "GameMode" object.
     * @param transform The object the game mode lives on.
     * @param scene The scene.
     * @param properties Authored or host-given properties.
     * @param alias The registered name.
     */
    constructor(transform: Object3D, scene: Scene, properties: ScriptComponentProperties = {}, alias: string = "NetworkGameMode") {
        super(transform, scene, properties, alias);
    }

    /**
     * Sets up the default scene, then joins the Shared or the dedicated session, sends the keyboard as network input,
     * spawns this tab's player in Shared mode (the server spawns it in dedicated mode) and prepares the stats overlay
     * (hidden until F8). A failed join shows the notice banner instead of throwing.
     * @param data The navigation state's `auxiliaryData`, passed on to the default game mode.
     */
    protected async createScene(data?: unknown): Promise<void> {
        await super.createScene(data);
        try {
            ColyseusTransport.ClientModule = await import("@colyseus/sdk");
        } catch (importError) {
            console.error("[NetworkGameMode] @colyseus/sdk is not installed; networking needs it (npm install @colyseus/sdk).", importError);
            return;
        }
        if (this.isShuttingDown) return;
        registerNetworkSample();
        const runner: NetworkRunner = new NetworkRunner(this.scene);
        this.runner = runner;
        window.addEventListener("pagehide", this.pageHideListener);
        runner.addCallbacks({
            onInput: (_runner: NetworkRunner, input: NetworkInput) => input.set<NetworkPlayerInput>(this.readMovementInput()),
            onShutdown: (_runner: NetworkRunner, reason: ShutdownReason) => this.reportDisconnect("The network session ended (" + ShutdownReason[reason] + ")."),
            onDisconnectedFromServer: (_runner: NetworkRunner, reason: NetDisconnectReason) => this.reportDisconnect("Disconnected from the game server (" + NetDisconnectReason[reason] + ")."),
        });
        const isDedicated: boolean = readNetworkTopology() === DEDICATED_TOPOLOGY_VALUE;
        const sessionName: string = isDedicated ? NETWORK_SAMPLE_DEDICATED_SESSION : NETWORK_SAMPLE_SHARED_SESSION;
        this.gameClientMultiplayer = await loadGameClientMultiplayer();
        const connection: GameServerConnection | null = await this.readGameClientConnection();
        if (this.isShuttingDown) return;
        if (this.gameClientMultiplayer !== null && connection === null) return;
        const result: StartGameResult = await runner.startGame(createJoinArguments(isDedicated, connection));
        if (this.isShuttingDown) return;
        if (!result.ok) {
            const sessionKind: string = isDedicated ? "dedicated" : "Shared";
            this.reportDisconnect("Could not join the " + sessionKind + " session: " + ShutdownReason[result.shutdownReason] + " " + (result.errorMessage ?? ""));
            return;
        }
        this.gameClientMultiplayer?.setCurrentSession(sessionName);
        this.listenToKeyboard(runner);
        if (!isDedicated) spawnNetworkSamplePlayer(runner, runner.localPlayer);
        // Show then toggle, so the overlay exists (and owns the F8 listener) but starts hidden (D22).
        NetworkStats.show(runner);
        NetworkStats.toggle(runner);
    }

    /** Removes the stats overlay, leaves the session without reporting it, then tears down the default scene setup. */
    protected destroy(): void {
        window.removeEventListener("pagehide", this.pageHideListener);
        this.leaveSession();
        super.destroy();
    }

    /**
     * Starts recording held keys for this player's input. Only a peer with a local player reads the keyboard.
     * @param runner The started runner.
     */
    private listenToKeyboard(runner: NetworkRunner): void {
        if (!runner.isPlayer) return;
        window.addEventListener("keydown", this.keyDownListener);
        window.addEventListener("keyup", this.keyUpListener);
    }

    /** Stops recording held keys and forgets the ones held. */
    private stopListeningToKeyboard(): void {
        window.removeEventListener("keydown", this.keyDownListener);
        window.removeEventListener("keyup", this.keyUpListener);
        this.heldKeys.clear();
    }

    /**
     * Removes the stats overlay and the keyboard listeners and shuts the runner down (a clean leave), without reporting
     * a disconnect. Tells the Discord Game Client the player is in no room, so its next `checkJoin` allows another.
     */
    private leaveSession(): void {
        this.isShuttingDown = true;
        this.stopListeningToKeyboard();
        NetworkStats.hide();
        void this.runner?.shutdown();
        this.runner = null;
        this.gameClientMultiplayer?.setCurrentSession(null);
    }

    /**
     * Asks the Discord Game Client for the game server's address, the game ID and the player's token. A refusal (signed out, or
     * no game server set up) is shown on the notice banner.
     * @returns The connection; null when the project has no Game Backend, or when the client refused (already shown).
     */
    private async readGameClientConnection(): Promise<GameServerConnection | null> {
        if (this.gameClientMultiplayer === null) return null;
        const answer: GameClientResult<GameServerConnection> = await this.gameClientMultiplayer.connection();
        if (answer.status === "ok") return answer.value;
        this.reportDisconnect("Could not join the session: " + answer.message);
        return null;
    }

    /**
     * Turns the held keys into this tick's movement input.
     * @returns The movement, each axis -1, 0 or 1.
     */
    private readMovementInput(): NetworkPlayerInput {
        const moveX: number = this.isAnyKeyHeld(MOVE_RIGHT_KEY_CODES) - this.isAnyKeyHeld(MOVE_LEFT_KEY_CODES);
        const moveZ: number = this.isAnyKeyHeld(MOVE_BACK_KEY_CODES) - this.isAnyKeyHeld(MOVE_FORWARD_KEY_CODES);
        return { moveX, moveZ };
    }

    /**
     * Reads one direction of movement from the keys with that meaning.
     * @param keyCodes The keys that mean the direction.
     * @returns 1 while any of them is held, else 0.
     */
    private isAnyKeyHeld(keyCodes: readonly string[]): number {
        return keyCodes.some((keyCode: string) => this.heldKeys.has(keyCode)) ? 1 : 0;
    }

    /**
     * Tells the player the session is gone: a console warning and the notice banner. Silent while the game mode shuts
     * the session down itself (leaving the page).
     * @param text The notice to show.
     */
    private reportDisconnect(text: string): void {
        if (this.isShuttingDown || this.scene == null) return;
        console.warn("[NetworkGameMode] " + text);
        const nowMilliseconds: number = Date.now();
        NetworkNoticeBanner.show(this.scene, {
            noticeId: "sample-disconnect-" + nowMilliseconds,
            text,
            severity: "warning",
            countdownSeconds: null,
            sentAtMilliseconds: nowMilliseconds,
        });
    }
}

/**
 * Builds the `startGame` arguments of this tab's join: the shared sample fields plus the server URL and sign-in, and
 * either the Shared session or the dedicated one as a Client that names the dedicated scene to host it on demand.
 * @param isDedicated True to join the dedicated server's session.
 * @param connection The Discord Game Client's hand-over (server address, game ID, player token), or null to join the local
 *     server with the development token from the address bar.
 * @returns The start arguments.
 */
function createJoinArguments(isDedicated: boolean, connection: GameServerConnection | null): StartGameArgs {
    const sampleArguments: Partial<StartGameArgs> = createNetworkSampleStartArguments();
    const sharedFields: Partial<StartGameArgs> = {
        ...sampleArguments,
        gameId: connection?.gameId ?? sampleArguments.gameId,
        authToken: connection?.authToken ?? readDevelopmentAuthToken() ?? undefined,
        config: { ...sampleArguments.config, serverUrl: connection?.serverUrl ?? NETWORK_SAMPLE_SERVER_URL },
    };
    if (!isDedicated) return { ...sharedFields, gameMode: GameMode.Shared, sessionName: NETWORK_SAMPLE_SHARED_SESSION };
    return {
        ...sharedFields,
        gameMode: GameMode.Client,
        sessionName: NETWORK_SAMPLE_DEDICATED_SESSION,
        sessionProperties: { [NETWORK_DEDICATED_SCENE_PROPERTY]: NETWORK_SAMPLE_DEDICATED_SCENE },
    };
}

/**
 * Loads the Discord Game Client's multiplayer part, only when the project has a Game Backend (`src/config/game-backend.json`
 * has a game ID), so a game without one never downloads the client.
 * @returns The part of the game's one client, or null without a Game Backend.
 */
async function loadGameClientMultiplayer(): Promise<MultiplayerPart | null> {
    if (!backendSettings.gameId) return null;
    const [{ gameClient }, { multiplayer }] = await Promise.all([
        import("../../config/gameClient"),
        import("@codewrx/discord-game-client/multiplayer"),
    ]);
    return gameClient === null ? null : multiplayer(gameClient);
}

/**
 * Reads which session topology the page URL asks for.
 * @returns The `net` query value, or null when the URL has none.
 */
function readNetworkTopology(): string | null {
    return new URL(window.location.href).searchParams.get(NETWORK_TOPOLOGY_QUERY_PARAMETER);
}

/**
 * Reads the sign-in session the local test launcher (`npm run game-server`) put in the page URL. Only development
 * builds read it, so a production page never takes a token from its address.
 * @returns The session token, or null in production builds or when the URL has none.
 */
function readDevelopmentAuthToken(): string | null {
    if (!import.meta.env.DEV) return null;
    return new URL(window.location.href).searchParams.get(DEVELOPMENT_TOKEN_QUERY_PARAMETER);
}

SceneManager.RegisterClass("NetworkGameMode", NetworkGameMode);
