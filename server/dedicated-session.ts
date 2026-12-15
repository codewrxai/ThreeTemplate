import { startDedicatedServerSession } from "@threejs-toolkit/next/headless";
import type { DedicatedServerContext, DedicatedServerHandle } from "@threejs-toolkit/next/headless";
import type { INetworkRunnerCallbacks, NetworkObject, NetworkRunner, PlayerRef } from "@threejs-toolkit/next/networking";
import { createNetworkSampleStartArguments, registerNetworkSample, spawnNetworkSamplePlayer } from "../src/three/classes/NetworkSampleConfig";

/*
 * The networked sample's session module: the Discord Game Server imports it (built by `npm run build:server` into
 * dist-server/dedicated-session.js) to host the dedicated session `three-template-dedicated` on a headless three.js
 * scene. It shares NetworkSampleConfig with the browser, so the classes, input struct and prefab table match, and it
 * imports no DOM code — no NetworkGameMode, no NetworkStats.
 */

/**
 * Hosts one dedicated session of the networked sample: loads the sample scene headless, starts a Server-mode runner on
 * the server's transport, and gives every joining player a capsule they drive with their input.
 * @param context The session the server hands over: its name, scene, transport and frame statistics sink.
 * @returns The started runner and the `stop()` that ends the session and releases its scene.
 * @throws Error when the server speaks another network protocol version or the runner does not start.
 */
export function startDedicatedSession(context: DedicatedServerContext): Promise<DedicatedServerHandle> {
    return startDedicatedServerSession(context, {
        registerGame: registerNetworkSample,
        startArguments: createNetworkSampleStartArguments(),
        onRunnerStarted: (runner: NetworkRunner) => runner.addCallbacks(createPlayerSpawner()),
    });
}

/**
 * The server's player bookkeeping: a capsule for each player who joins, with input authority given to that player,
 * despawned when they leave. It keeps its own record of the capsules, because the runner forgets a player's player
 * object before it raises onPlayerLeft.
 * @returns The runner callbacks that spawn and despawn the players' capsules.
 */
function createPlayerSpawner(): INetworkRunnerCallbacks {
    const capsulesByPlayerId: Map<number, NetworkObject> = new Map();
    return {
        onPlayerJoined: (runner: NetworkRunner, player: PlayerRef): void => {
            const capsule: NetworkObject = spawnNetworkSamplePlayer(runner, player);
            capsulesByPlayerId.set(player.playerId, capsule);
            runner.setPlayerObject(player, capsule);
        },
        onPlayerLeft: (runner: NetworkRunner, player: PlayerRef): void => {
            const capsule: NetworkObject | undefined = capsulesByPlayerId.get(player.playerId);
            capsulesByPlayerId.delete(player.playerId);
            if (capsule != null && capsule.isValid) runner.despawn(capsule);
        },
    };
}
