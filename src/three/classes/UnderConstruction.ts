import {
    ACESFilmicToneMapping, Color, DataTexture, DirectionalLight, EquirectangularReflectionMapping, FloatType, FogExp2, LinearFilter,
    Mesh, Object3D, PCFShadowMap, PerspectiveCamera, RGBAFormat, Scene, SpotLight, SRGBColorSpace, Vector3,
} from "three";
import type { WebGPURenderer } from "three/webgpu";
import { SceneController, SceneManager } from "@threejs-toolkit/next/scenemanager";
import type { ScriptComponentProperties } from "@threejs-toolkit/next/scenemanager";
import type { MessageData, MessageEnvelope } from "@threejs-toolkit/next/messaging";
import { DEMO_PING_MESSAGE } from "./DefaultGameMode";

/** The camera of the building site: where it stands (meters), where it looks, and its vertical field of view (degrees). */
const CAMERA_POSITION = new Vector3(-2.32, 1.203, 2.378);
const CAMERA_DIRECTION = new Vector3(0.244, -0.344, -0.906);
const CAMERA_FIELD_OF_VIEW = 60;
const CAMERA_NEAR_PLANE = 0.1;
const CAMERA_FAR_PLANE = 100;

/** The low sun through the stud wall: its direction of travel, colour (sRGB) and intensity. */
const SUN_DIRECTION = new Vector3(-0.542, -0.707, -0.455);
const SUN_COLOR = new Color().setRGB(1, 0.957, 0.839, SRGBColorSpace);
const SUN_INTENSITY = 2 * Math.PI;
/** What the sun's shadow map covers: a square around SUN_TARGET, in meters. */
const SUN_TARGET = new Vector3(-1.2, 0.8, -0.2);
const SUN_DISTANCE = 9;
const SUN_SHADOW_HALF_SIZE = 4.2;
const SUN_SHADOW_FAR_PLANE = 18;
const SUN_SHADOW_MAP_SIZE = 4096;
/** Depth bias and normal offset (meters) of the sun's shadow map, against self-shadowing stripes. */
const SUN_SHADOW_BIAS = -0.0003;
const SUN_SHADOW_NORMAL_BIAS = 0.012;
/** How soft the shadow edges are, in shadow-map pixels. */
const SUN_SHADOW_RADIUS = 3;

/** The work light on the tripod, aimed at the wall. */
const WORK_LIGHT_POSITION = new Vector3(-1.282, 1.467, -2.593);
const WORK_LIGHT_DIRECTION = new Vector3(0.438, 0, 0.899);
const WORK_LIGHT_COLOR = new Color().setRGB(0.953, 0.925, 0.804, SRGBColorSpace);
const WORK_LIGHT_INTENSITY = 12 * Math.PI;
const WORK_LIGHT_RANGE = 6;
const WORK_LIGHT_HALF_ANGLE = Math.PI / 4;
const WORK_LIGHT_PENUMBRA = 0.6;
const WORK_LIGHT_SHADOW_MAP_SIZE = 2048;
const WORK_LIGHT_SHADOW_RADIUS = 6;
const WORK_LIGHT_SHADOW_NEAR_PLANE = 0.3; // Past the lamp's own housing

/** The haze over the open lot. */
const FOG_COLOR = new Color().setRGB(0.651, 0.667, 0.708, SRGBColorSpace);
const FOG_DENSITY = 0.05;
/** How strongly the sky lights the scene: below 1, because the walls hide part of it. */
const SKY_LIGHT_INTENSITY = 0.55;
/** The camera's exposure, matched to the scene's original look. */
const EXPOSURE = 0.6;

/** The sky and ground colours from straight up (0) to straight down (1), in linear light. */
const SKY_STOPS: ReadonlyArray<{ latitude: number; color: readonly [number, number, number] }> = [
    { latitude: 0, color: [0.0464, 0.09, 0.2254] },
    { latitude: 0.2, color: [0.0509, 0.0982, 0.2429] },
    { latitude: 0.3, color: [0.063, 0.1205, 0.2878] },
    { latitude: 0.4, color: [0.1107, 0.207, 0.4583] },
    { latitude: 0.44, color: [0.1758, 0.3195, 0.6367] },
    { latitude: 0.47, color: [0.2858, 0.4943, 0.8293] },
    { latitude: 0.49, color: [0.4507, 0.7307, 0.9897] },
    { latitude: 0.5, color: [0.5593, 0.8821, 1.0596] },
    { latitude: 0.51, color: [0.521, 0.7002, 0.7964] },
    { latitude: 0.53, color: [0.446, 0.5151, 0.5488] },
    { latitude: 1, color: [0.4404, 0.5044, 0.5225] },
];
/** The sky image's size in pixels; it only changes from top to bottom. */
const SKY_IMAGE_WIDTH = 4;
const SKY_IMAGE_HEIGHT = 512;
/** RGBA: values per pixel. */
const CHANNELS_PER_PIXEL = 4;

/**
 * The starter scene: a half-finished building site with an "Under Construction" sign, the stand-in a project replaces
 * with its own game. It lights `underconstruction.glb` with a low sun, the sky and a work light, holds the camera still,
 * and answers the overlay's `demo:ping`.
 */
export class UnderConstruction extends SceneController {
    /** The lights this game mode added, removed again on destroy. */
    private readonly addedLights: Object3D[] = [];
    /** The sky, used as the background and as the light from all around. */
    private skyTexture: DataTexture | null = null;
    /** Answers the overlay's `demo:ping`. */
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
    constructor(transform: Object3D, scene: Scene, properties: ScriptComponentProperties = {}, alias: string = "UnderConstruction") {
        super(transform, scene, properties, alias);
    }

    /** Lights the building site and places the camera, before the splash lifts. */
    protected async createScene(): Promise<void> {
        const renderer: WebGPURenderer | null = SceneManager.GetRenderer(this.scene);
        const camera: PerspectiveCamera | null = SceneManager.GetActiveCamera(this.scene);
        if (renderer == null || camera == null) {
            console.warn("UnderConstruction: no renderer host is set for this scene.");
            return;
        }
        renderer.toneMapping = ACESFilmicToneMapping;
        renderer.toneMappingExposure = EXPOSURE;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = PCFShadowMap;
        this.skyTexture = this.createSkyTexture();
        this.scene.background = this.skyTexture;
        this.scene.environment = this.skyTexture;
        this.scene.environmentIntensity = SKY_LIGHT_INTENSITY;
        this.scene.fog = new FogExp2(FOG_COLOR, FOG_DENSITY);
        this.addSun();
        this.addWorkLight();
        this.enableShadows();
        camera.position.copy(CAMERA_POSITION);
        camera.lookAt(CAMERA_POSITION.clone().add(CAMERA_DIRECTION));
        camera.fov = CAMERA_FIELD_OF_VIEW;
        camera.near = CAMERA_NEAR_PLANE;
        camera.far = CAMERA_FAR_PLANE;
        camera.updateProjectionMatrix();
        SceneManager.EventBus.OnMessage(DEMO_PING_MESSAGE, this.pingHandler);
    }

    /** Stops answering `demo:ping` and releases the lights and the sky. */
    protected destroy(): void {
        SceneManager.EventBus.RemoveHandler(DEMO_PING_MESSAGE, this.pingHandler);
        for (const light of this.addedLights) light.removeFromParent();
        this.addedLights.length = 0;
        this.scene.background = null;
        this.scene.environment = null;
        this.scene.fog = null;
        this.skyTexture?.dispose();
        this.skyTexture = null;
    }

    /**
     * Paints the sky's top-to-bottom gradient into a panorama.
     * @returns The panorama, in linear light.
     */
    private createSkyTexture(): DataTexture {
        const pixels: Float32Array = new Float32Array(SKY_IMAGE_WIDTH * SKY_IMAGE_HEIGHT * CHANNELS_PER_PIXEL);
        for (let row = 0; row < SKY_IMAGE_HEIGHT; row++) {
            // Row 0 is the bottom of the panorama.
            const latitude: number = 1 - row / (SKY_IMAGE_HEIGHT - 1);
            const upperIndex: number = Math.max(1, SKY_STOPS.findIndex((stop) => stop.latitude >= latitude));
            const lower = SKY_STOPS[upperIndex - 1];
            const upper = SKY_STOPS[upperIndex];
            const blend: number = (latitude - lower.latitude) / (upper.latitude - lower.latitude);
            for (let column = 0; column < SKY_IMAGE_WIDTH; column++) {
                const offset: number = (row * SKY_IMAGE_WIDTH + column) * CHANNELS_PER_PIXEL;
                for (let channel = 0; channel < 3; channel++) {
                    pixels[offset + channel] = lower.color[channel] + (upper.color[channel] - lower.color[channel]) * blend;
                }
                pixels[offset + 3] = 1;
            }
        }
        const texture: DataTexture = new DataTexture(pixels, SKY_IMAGE_WIDTH, SKY_IMAGE_HEIGHT, RGBAFormat, FloatType);
        texture.mapping = EquirectangularReflectionMapping;
        texture.minFilter = LinearFilter;
        texture.magFilter = LinearFilter;
        texture.needsUpdate = true;
        return texture;
    }

    /** Adds the sun and fits its shadow map to the building site. */
    private addSun(): void {
        const sun: DirectionalLight = new DirectionalLight(SUN_COLOR, SUN_INTENSITY);
        sun.target.position.copy(SUN_TARGET);
        sun.position.copy(SUN_TARGET).addScaledVector(SUN_DIRECTION, -SUN_DISTANCE);
        sun.castShadow = true;
        sun.shadow.mapSize.set(SUN_SHADOW_MAP_SIZE, SUN_SHADOW_MAP_SIZE);
        sun.shadow.bias = SUN_SHADOW_BIAS;
        sun.shadow.normalBias = SUN_SHADOW_NORMAL_BIAS;
        sun.shadow.radius = SUN_SHADOW_RADIUS;
        sun.shadow.camera.left = -SUN_SHADOW_HALF_SIZE;
        sun.shadow.camera.right = SUN_SHADOW_HALF_SIZE;
        sun.shadow.camera.top = SUN_SHADOW_HALF_SIZE;
        sun.shadow.camera.bottom = -SUN_SHADOW_HALF_SIZE;
        sun.shadow.camera.far = SUN_SHADOW_FAR_PLANE;
        sun.shadow.camera.updateProjectionMatrix();
        this.scene.add(sun, sun.target);
        this.addedLights.push(sun, sun.target);
    }

    /** Adds the light of the work lamp's two heads. */
    private addWorkLight(): void {
        const workLight: SpotLight = new SpotLight(WORK_LIGHT_COLOR, WORK_LIGHT_INTENSITY, WORK_LIGHT_RANGE, WORK_LIGHT_HALF_ANGLE, WORK_LIGHT_PENUMBRA);
        workLight.position.copy(WORK_LIGHT_POSITION);
        workLight.target.position.copy(WORK_LIGHT_POSITION).add(WORK_LIGHT_DIRECTION);
        workLight.castShadow = true;
        workLight.shadow.mapSize.set(WORK_LIGHT_SHADOW_MAP_SIZE, WORK_LIGHT_SHADOW_MAP_SIZE);
        workLight.shadow.bias = SUN_SHADOW_BIAS;
        workLight.shadow.normalBias = SUN_SHADOW_NORMAL_BIAS;
        workLight.shadow.radius = WORK_LIGHT_SHADOW_RADIUS;
        workLight.shadow.camera.near = WORK_LIGHT_SHADOW_NEAR_PLANE;
        this.scene.add(workLight, workLight.target);
        this.addedLights.push(workLight, workLight.target);
    }

    /** Makes every mesh of the scene cast and receive shadows. */
    private enableShadows(): void {
        this.scene.traverse((node: Object3D) => {
            if (!(node instanceof Mesh)) return;
            node.castShadow = true;
            node.receiveShadow = true;
        });
    }
}

SceneManager.RegisterClass("UnderConstruction", UnderConstruction);
