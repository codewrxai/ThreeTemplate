import { MathUtils, Object3D, Scene } from "three";
import { ScriptComponent, SceneManager } from "@threejs-toolkit/next/scenemanager";
import type { ScriptComponentProperties } from "@threejs-toolkit/next/scenemanager";

/**
 * Spins an object around its up axis and bobs it up and down. Authored in Blender on the sample scene's FountainOrb
 * (custom property `toolkit`, exported as glTF extras), so it shows a script component attached from content.
 */
export class Spinner extends ScriptComponent {
    /** Turn rate around the local up axis, in degrees per second (authored as `auto__degreesPerSecond`). */
    private degreesPerSecond: number = 45;
    /** How far the object rises and sinks around its resting height, in meters (authored as `auto__bobHeight`). */
    private bobHeight: number = 0.15;
    /** Bob cycles per second (authored as `auto__bobFrequency`). */
    private bobFrequency: number = 0.5;
    /** The object's height when it started, in meters; the bob is centred on it. */
    private restingHeight: number = 0;

    /**
     * Creates the spinner on the object it turns; the authored `auto__` properties fill the fields above.
     * @param transform The object to spin.
     * @param scene The scene.
     * @param properties Authored properties.
     * @param alias The registered name.
     */
    constructor(transform: Object3D, scene: Scene, properties: ScriptComponentProperties = {}, alias: string = "Spinner") {
        super(transform, scene, properties, alias);
    }

    /** Records the resting height the bob is centred on. */
    protected start(): void {
        this.restingHeight = this.transform.position.y;
    }

    /** Turns and bobs the object for this frame. */
    protected update(): void {
        const turnRadians: number = MathUtils.degToRad(this.degreesPerSecond) * this.getDeltaSeconds();
        const bobPhase: number = this.getGameTime() * Math.PI * 2 * this.bobFrequency;
        this.transform.rotateY(turnRadians);
        this.transform.position.y = this.restingHeight + Math.sin(bobPhase) * this.bobHeight;
    }
}

SceneManager.RegisterClass("Spinner", Spinner);
