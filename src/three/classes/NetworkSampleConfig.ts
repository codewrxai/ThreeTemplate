import { CapsuleGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three";
import { SceneManager } from "@threejs-toolkit/next/scenemanager";
import { Networked, NetworkRunner } from "@threejs-toolkit/next/networking";
import type { NetworkedStructDefinition, NetworkObject, PlayerRef, StartGameArgs } from "@threejs-toolkit/next/networking";
import { NetworkPlayer } from "./NetworkPlayer";
import { Spinner } from "./Spinner";

/*
 * The networked sample's shared setup: everything the browser game mode (NetworkGameMode) and the dedicated server's
 * session module (server/dedicated-session.ts) must agree on — the session names, the input struct, the component
 * classes and the runtime prefab table, whose hash the server checks on every join. This file imports no DOM code, so
 * the server can run it in plain Node.
 */

/** The game id the local test server registers (D19); lowercase letters, digits and dashes. */
export const NETWORK_SAMPLE_GAME_ID = "three-template";
/** The Shared session every tab joins by default. */
export const NETWORK_SAMPLE_SHARED_SESSION = "three-template-sample";
/** The dedicated session tabs join with `net=dedicated`; the server hosts it on demand. */
export const NETWORK_SAMPLE_DEDICATED_SESSION = "three-template-dedicated";
/** The dedicated scene the server hosts the dedicated session with (the launcher's `dedicated.scenes[].name`). */
export const NETWORK_SAMPLE_DEDICATED_SCENE = "three-sample";
/** Prefab GUID of the player prefab: the `runtimePrefabs` key, the `spawn` reference and the authored `prefabGuid`. */
export const NETWORK_PLAYER_PREFAB_GUID = "three-template-network-player";

/** One tick of a player's movement input, the same struct on every peer (the original API's INetworkInput). */
export interface NetworkPlayerInput {
    /** Rightward movement, from -1 (left) to 1 (right). */
    moveX: number;
    /** Backward movement along z, from -1 (forward, away from the camera) to 1 (back, toward it). */
    moveZ: number;
}

/** The networked fields of NetworkPlayerInput; registered as the default input definition. */
export const NETWORK_PLAYER_INPUT_DEFINITION: NetworkedStructDefinition = {
    moveX: Networked.float(),
    moveZ: Networked.float(),
};

/** Radius of the ring players spawn on, in meters. */
const SPAWN_RING_RADIUS_METERS = 3;
/** How many evenly spaced places the spawn ring has; player ids beyond it wrap around. */
const SPAWN_RING_SLOTS = 8;
/** Height of a spawned player's root above the ground, in meters. */
const SPAWN_HEIGHT_METERS = 0.5;
/** Radius of the player capsule, in meters. */
const PLAYER_CAPSULE_RADIUS_METERS = 0.35;
/** Length of the player capsule's straight middle section, in meters. */
const PLAYER_CAPSULE_LENGTH_METERS = 0.8;
/** The capsule's starting colour; NetworkPlayer.spawned recolours it by owner. */
const PLAYER_CAPSULE_COLOR = 0xffffff;
/** Name of the player prefab's root before NetworkPlayer.spawned renames it by owner. */
const PLAYER_PREFAB_ROOT_NAME = "NetworkPlayer";

/**
 * Registers what every peer of the sample needs before `startGame`: the component classes (the scene's authored Spinner
 * and the player behaviour) and the input struct. Safe to call more than once — each call re-registers the same values.
 */
export function registerNetworkSample(): void {
    SceneManager.RegisterClass("Spinner", Spinner);
    SceneManager.RegisterClass("NetworkPlayer", NetworkPlayer);
    NetworkRunner.setDefaultInputDefinition(NETWORK_PLAYER_INPUT_DEFINITION);
}

/**
 * The `startGame` fields the browser and the server share: the game id and the runtime prefab table. Each caller adds
 * its own game mode, session and transport fields.
 * @returns A fresh partial StartGameArgs.
 */
export function createNetworkSampleStartArguments(): Partial<StartGameArgs> {
    return {
        gameId: NETWORK_SAMPLE_GAME_ID,
        config: { runtimePrefabs: { [NETWORK_PLAYER_PREFAB_GUID]: createPlayerPrefab } },
    };
}

/**
 * Spawns a player's capsule on the spawn ring, at a place picked by its player id so players do not overlap. The
 * player gets input authority over it.
 * @param runner The started runner with authority to spawn (a Shared-mode peer for itself, or the dedicated server).
 * @param player The player who drives the capsule.
 * @returns The spawned capsule's network object.
 */
export function spawnNetworkSamplePlayer(runner: NetworkRunner, player: PlayerRef): NetworkObject {
    const ringSlot: number = player.playerId % SPAWN_RING_SLOTS;
    const angleRadians: number = (ringSlot / SPAWN_RING_SLOTS) * Math.PI * 2;
    const spawnPosition: Vector3 = new Vector3(
        Math.cos(angleRadians) * SPAWN_RING_RADIUS_METERS,
        SPAWN_HEIGHT_METERS,
        Math.sin(angleRadians) * SPAWN_RING_RADIUS_METERS,
    );
    return runner.spawn(NETWORK_PLAYER_PREFAB_GUID, spawnPosition, new Quaternion(), player);
}

/**
 * Builds the player prefab the runner spawns for every peer: a capsule on a root group that carries the authored
 * NetworkObject, NetworkTransform and NetworkPlayer components. The object provider adds the root to the scene.
 * @param runner The runner spawning the player.
 * @param position Where the player starts, in meters.
 * @param rotation How the player starts turned.
 * @returns The player's root.
 */
function createPlayerPrefab(runner: NetworkRunner, position: Vector3, rotation: Quaternion): Object3D {
    const playerRoot: Group = new Group();
    playerRoot.name = PLAYER_PREFAB_ROOT_NAME;
    const capsuleGeometry: CapsuleGeometry = new CapsuleGeometry(PLAYER_CAPSULE_RADIUS_METERS, PLAYER_CAPSULE_LENGTH_METERS);
    const capsuleMaterial: MeshStandardMaterial = new MeshStandardMaterial({ color: PLAYER_CAPSULE_COLOR });
    const capsuleMesh: Mesh = new Mesh(capsuleGeometry, capsuleMaterial);
    capsuleMesh.castShadow = true;
    playerRoot.add(capsuleMesh);
    if (position != null) playerRoot.position.copy(position);
    if (rotation != null) playerRoot.quaternion.copy(rotation);
    playerRoot.userData.toolkit = {
        components: [
            { klass: "NetworkObject", properties: { prefabGuid: NETWORK_PLAYER_PREFAB_GUID, destroyWhenStateAuthorityLeaves: true } },
            { klass: "NetworkTransform" },
            { klass: "NetworkPlayer" },
        ],
    };
    SceneManager.AttachAuthoredComponents(playerRoot, runner.scene);
    return playerRoot;
}
