import { Mesh, MeshStandardMaterial, Object3D, Scene } from "three";
import type { ScriptComponentProperties } from "@threejs-toolkit/next/scenemanager";
import { NetworkBehaviour } from "@threejs-toolkit/next/networking";
import type { NetworkPlayerInput } from "./NetworkSampleConfig";

/** Name of the capsule this page drives (tests and the live check find it by name). */
export const NETWORK_PLAYER_LOCAL_NAME = "NetworkPlayer-local";
/** Name of a capsule another page drives. */
export const NETWORK_PLAYER_REMOTE_NAME = "NetworkPlayer-remote";
/** Colour of this page's capsule: blue. */
const LOCAL_PLAYER_COLOR = 0x3fa7ff;
/** Colour of another page's capsule: orange. */
const REMOTE_PLAYER_COLOR = 0xff8a3d;

/**
 * The networked sample's player: a capsule its driver moves with WASD or the arrow keys. The driver's page sends the
 * keys as network input (NetworkPlayerInput, filled in NetworkGameMode's `onInput`), and whichever peer has state
 * authority — the driver itself in Shared mode, the dedicated server in Server mode — moves the object from that input
 * in `fixedUpdateNetwork`. NetworkTransform replicates the pose to every peer. The behaviour touches no DOM, so the
 * dedicated server runs it in Node. Registered by `registerNetworkSample` (NetworkSampleConfig).
 */
export class NetworkPlayer extends NetworkBehaviour {
    /** Walking speed, in meters per second. */
    private static readonly MOVE_SPEED_METERS_PER_SECOND: number = 4;

    /**
     * Creates the player behaviour on the prefab's root; the runner attaches it when the object spawns.
     * @param transform The prefab root the behaviour moves.
     * @param scene The scene.
     * @param properties Authored properties (none are read).
     * @param alias The registered name.
     */
    constructor(transform: Object3D, scene: Scene, properties: ScriptComponentProperties = {}, alias: string = "NetworkPlayer") {
        super(transform, scene, properties, alias);
    }

    /**
     * Names and colours the capsule by who drives it, so each page can tell its own from the other peers'. A dedicated
     * server has no page to show it on and leaves the capsule as spawned.
     */
    public spawned(): void {
        if (this.runner == null || !this.runner.isPlayer) return;
        const isLocal: boolean = this.object?.hasInputAuthority === true;
        const playerColor: number = isLocal ? LOCAL_PLAYER_COLOR : REMOTE_PLAYER_COLOR;
        this.transform.name = isLocal ? NETWORK_PLAYER_LOCAL_NAME : NETWORK_PLAYER_REMOTE_NAME;
        this.transform.traverse((node: Object3D) => {
            if (node instanceof Mesh && node.material instanceof MeshStandardMaterial) node.material.color.setHex(playerColor);
        });
    }

    /** Moves the capsule by its driver's input of this tick, on the peer with state authority. */
    public fixedUpdateNetwork(): void {
        if (this.object?.hasStateAuthority !== true || this.runner == null) return;
        const input: NetworkPlayerInput | null = this.getInput<NetworkPlayerInput>();
        if (input == null) return;
        const stepMeters: number = NetworkPlayer.MOVE_SPEED_METERS_PER_SECOND * this.runner.deltaTime;
        this.transform.position.x += input.moveX * stepMeters;
        this.transform.position.z += input.moveZ * stepMeters;
    }
}
