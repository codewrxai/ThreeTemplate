import { Box3, Color, DirectionalLight, HemisphereLight, Mesh, Object3D, OrthographicCamera, PerspectiveCamera, Scene, Vector3 } from "three";
import type { WebGPURenderer } from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { SceneController, SceneManager } from "@threejs-toolkit/next/scenemanager";
import type { ScriptComponentProperties } from "@threejs-toolkit/next/scenemanager";
import type { MessageData, MessageEnvelope } from "@threejs-toolkit/next/messaging";

/** The request the overlay's ping button sends; the default game mode answers it with `{ pong: true }`. */
export const DEMO_PING_MESSAGE = "demo:ping";
/** Posted by the overlay to pause or resume the game. Data: `{ paused: boolean }`. */
export const GAME_PAUSE_MESSAGE = "game:pause";

/** The colour behind the scene: a dusk sky. */
const SKY_COLOR = 0x8fa6c2;
/** Hemisphere light: sky colour, ground bounce colour and intensity. */
const HEMISPHERE_SKY_COLOR = 0xdfe9ff;
const HEMISPHERE_GROUND_COLOR = 0x3a4a2a;
const HEMISPHERE_INTENSITY = 1.6;
/** Sun colour, intensity and its direction from the scene centre (normalised when used). */
const SUN_COLOR = 0xffffff;
const SUN_INTENSITY = 2.4;
const SUN_DIRECTION = new Vector3(0.6, 1.0, 0.45);
/** Sun shadow map size in texels (square). */
const SUN_SHADOW_MAP_SIZE = 2048;
/** Depth bias and normal offset (meters) of the sun's shadow map, against self-shadowing stripes on lit surfaces. */
const SUN_SHADOW_BIAS = -0.0005;
const SUN_SHADOW_NORMAL_BIAS = 0.03;
/** Near plane of the sun's shadow camera, in meters. */
const SUN_SHADOW_NEAR_PLANE = 0.1;
/** How far the camera sits from the scene centre, in multiples of the scene's bounding radius. */
const CAMERA_DISTANCE_IN_RADII = 1.55;
/** The camera's direction from the scene centre (normalised when used): a three-quarter view from the front. */
const CAMERA_VIEW_DIRECTION = new Vector3(0.7, 0.62, 0.95);
/** Orbit damping factor: lower is smoother. */
const ORBIT_DAMPING_FACTOR = 0.08;
/** Scene radius used when the route loads no scene, in meters. */
const EMPTY_SCENE_RADIUS = 10;

/**
 * The game mode the template starts with: lights the loaded scene with a sky and a sun, frames it with an orbit camera,
 * and answers the `demo:ping` request so the overlay can prove the message bus works in both directions.
 */
export class DefaultGameMode extends SceneController {
    /** The orbit camera controls; null before `createScene`. */
    private orbitControls: OrbitControls | null = null;
    /** The lights this game mode added, removed again on destroy. */
    private readonly addedLights: Object3D[] = [];
    /** The `demo:ping` handler, kept so destroy can remove it. */
    private readonly pingHandler = (_data: MessageData, envelope: MessageEnvelope): void => {
        SceneManager.EventBus.Reply(envelope, { pong: true });
    };

    /**
     * Creates the game mode on the host's "GameMode" object.
     * @param transform The object the game mode lives on.
     * @param scene The scene.
     * @param properties Authored or host-given properties.
     * @param alias The registered name.
     */
    constructor(transform: Object3D, scene: Scene, properties: ScriptComponentProperties = {}, alias: string = "DefaultGameMode") {
        super(transform, scene, properties, alias);
    }

    /**
     * Lights the scene, turns on shadows, frames the camera on the scene and starts answering `demo:ping`. Runs while
     * every component is paused, before the splash lifts.
     * @param _data The navigation state's `auxiliaryData` (unused by the default game mode).
     */
    protected async createScene(_data?: unknown): Promise<void> {
        const renderer: WebGPURenderer | null = SceneManager.GetRenderer(this.scene);
        const camera: PerspectiveCamera | null = SceneManager.GetActiveCamera(this.scene);
        if (renderer == null || camera == null) {
            console.warn("DefaultGameMode: no renderer host is set for this scene.");
            return;
        }
        const canvas: HTMLCanvasElement | null = SceneManager.GetRenderCanvas(this.scene);
        this.scene.background = new Color(SKY_COLOR);
        renderer.shadowMap.enabled = true;
        const sceneBounds: Box3 = new Box3().setFromObject(this.scene);
        const sceneCenter: Vector3 = sceneBounds.isEmpty() ? new Vector3() : sceneBounds.getCenter(new Vector3());
        const sceneRadius: number = sceneBounds.isEmpty() ? EMPTY_SCENE_RADIUS : sceneBounds.getSize(new Vector3()).length() / 2;
        this.addLights(sceneCenter, sceneRadius);
        this.enableShadows(this.scene);
        camera.position.copy(sceneCenter).addScaledVector(CAMERA_VIEW_DIRECTION.clone().normalize(), sceneRadius * CAMERA_DISTANCE_IN_RADII);
        camera.near = sceneRadius / 100;
        camera.far = sceneRadius * 20;
        camera.updateProjectionMatrix();
        this.orbitControls = new OrbitControls(camera, canvas);
        this.orbitControls.target.copy(sceneCenter);
        this.orbitControls.enableDamping = true;
        this.orbitControls.dampingFactor = ORBIT_DAMPING_FACTOR;
        this.orbitControls.update();
        SceneManager.EventBus.OnMessage(DEMO_PING_MESSAGE, this.pingHandler);
    }

    /** Advances the orbit camera's damping. */
    protected update(): void {
        this.orbitControls?.update(this.getDeltaSeconds());
    }

    /** Stops answering `demo:ping`, releases the orbit controls and removes the lights. */
    protected destroy(): void {
        SceneManager.EventBus.RemoveHandler(DEMO_PING_MESSAGE, this.pingHandler);
        this.orbitControls?.dispose();
        this.orbitControls = null;
        for (const light of this.addedLights) light.removeFromParent();
        this.addedLights.length = 0;
    }

    /**
     * Adds a sky light and a shadow-casting sun sized to the scene.
     * @param sceneCenter The scene's bounding-box centre.
     * @param sceneRadius The scene's bounding radius, in meters.
     */
    private addLights(sceneCenter: Vector3, sceneRadius: number): void {
        const hemisphereLight: HemisphereLight = new HemisphereLight(HEMISPHERE_SKY_COLOR, HEMISPHERE_GROUND_COLOR, HEMISPHERE_INTENSITY);
        const sunLight: DirectionalLight = new DirectionalLight(SUN_COLOR, SUN_INTENSITY);
        sunLight.position.copy(sceneCenter).addScaledVector(SUN_DIRECTION.clone().normalize(), sceneRadius * 2);
        sunLight.target.position.copy(sceneCenter);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(SUN_SHADOW_MAP_SIZE, SUN_SHADOW_MAP_SIZE);
        sunLight.shadow.bias = SUN_SHADOW_BIAS;
        sunLight.shadow.normalBias = SUN_SHADOW_NORMAL_BIAS;
        const shadowCamera: OrthographicCamera = sunLight.shadow.camera;
        shadowCamera.left = -sceneRadius;
        shadowCamera.right = sceneRadius;
        shadowCamera.top = sceneRadius;
        shadowCamera.bottom = -sceneRadius;
        shadowCamera.near = SUN_SHADOW_NEAR_PLANE;
        shadowCamera.far = sceneRadius * 4;
        shadowCamera.updateProjectionMatrix();
        this.scene.add(hemisphereLight, sunLight, sunLight.target);
        this.addedLights.push(hemisphereLight, sunLight, sunLight.target);
    }

    /**
     * Makes every mesh of the scene cast and receive shadows.
     * @param root The scene root.
     */
    private enableShadows(root: Object3D): void {
        root.traverse((node: Object3D) => {
            if (!(node instanceof Mesh)) return;
            node.castShadow = true;
            node.receiveShadow = true;
        });
    }
}

SceneManager.RegisterClass("DefaultGameMode", DefaultGameMode);
