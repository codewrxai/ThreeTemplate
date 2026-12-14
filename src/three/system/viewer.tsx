"use client";

import { useEffect, useRef } from "react";
import { Material, Mesh, Object3D, PerspectiveCamera, Scene, Texture } from "three";
import { WebGPURenderer } from "three/webgpu";

/** Device pixel ratios above this are clamped: sharper than 2x costs fill rate nobody sees. */
const MAX_PIXEL_RATIO = 2;
/** A frame step is capped at this many seconds, so a background tab or a breakpoint does not jump the game. */
const MAX_FRAME_DELTA_SECONDS = 0.1;
/** The default camera's vertical field of view, in degrees. */
const DEFAULT_FIELD_OF_VIEW_DEGREES = 50;
/** The default camera's near and far planes, in meters. */
const DEFAULT_NEAR_PLANE = 0.1;
const DEFAULT_FAR_PLANE = 1000;
/** Milliseconds per second, for the animation loop's timestamps. */
const MILLISECONDS_PER_SECOND = 1000;

/** What the viewer hands to {@link ThreeViewerProps.onCreateScene} once the renderer is ready. */
export interface ThreeViewerContext {
    /** The renderer: WebGPU when the browser has it, otherwise its WebGL 2 backend. */
    renderer: WebGPURenderer;
    /** The scene the viewer draws every frame. */
    scene: Scene;
    /** The camera the viewer draws through; replace it with {@link ThreeViewerContext.setCamera}. */
    camera: PerspectiveCamera;
    /** The canvas the viewer created for this mount. */
    canvas: HTMLCanvasElement;
    /** @returns True once this mount has been torn down; asynchronous set-up checks it after every await. */
    isDisposed(): boolean;
    /**
     * Makes the viewer draw through another camera, keeping its aspect ratio in step with the canvas.
     * @param camera The camera to draw through.
     */
    setCamera(camera: PerspectiveCamera): void;
    /**
     * Sets the function called once per frame before the scene is drawn.
     * @param frameCallback Receives the seconds since the previous frame; null to stop.
     */
    setFrameCallback(frameCallback: ((deltaSeconds: number) => void) | null): void;
    /**
     * Sets the function called once per frame right after the scene is drawn.
     * @param afterRenderCallback The function to call; null to stop.
     */
    setAfterRenderCallback(afterRenderCallback: (() => void) | null): void;
    /**
     * Registers clean-up that runs when this mount is torn down, before the scene is disposed.
     * @param disposeCallback The clean-up function.
     */
    addDisposeCallback(disposeCallback: () => void): void;
}

/** Props of {@link BaseThreeViewer}. */
export type ThreeViewerProps = {
    /** Multisample the canvas (default true). */
    antialias?: boolean;
    /** Called once per mount when the renderer is ready; may be asynchronous. */
    onCreateScene: (context: ThreeViewerContext) => void | Promise<void>;
    /** Class name of the canvas the viewer creates. */
    className?: string;
};

/**
 * Releases the GPU resources of every mesh in a scene: geometries, materials and their textures.
 * @param root The scene root.
 */
function disposeSceneResources(root: Object3D): void {
    root.traverse((node: Object3D) => {
        if (!(node instanceof Mesh)) return;
        node.geometry?.dispose();
        const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) {
            if (material == null) continue;
            for (const value of Object.values(material)) {
                if (value instanceof Texture) value.dispose();
            }
            material.dispose();
        }
    });
}

/**
 * The three.js canvas host: creates a canvas, the renderer (WebGPU, falling back to WebGL 2), a scene and a default
 * camera, runs the render loop and keeps the canvas sized to its container. Every mount creates its own canvas and
 * removes it on teardown, so React StrictMode's double mount and `key` remounts never share a context or leave a
 * second canvas behind.
 */
function BaseThreeViewer(props: ThreeViewerProps) {
    const { antialias = true, onCreateScene, className } = props;
    const containerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const container: HTMLDivElement | null = containerRef.current;
        if (container == null) return;
        let disposeRequested: boolean = false;
        let renderer: WebGPURenderer | null = null;
        let frameCallback: ((deltaSeconds: number) => void) | null = null;
        let afterRenderCallback: (() => void) | null = null;
        let previousFrameTime: number | null = null;
        const disposeCallbacks: Array<() => void> = [];
        const canvas: HTMLCanvasElement = document.createElement("canvas");
        canvas.className = className ?? "";
        canvas.tabIndex = 0;
        container.appendChild(canvas);
        const scene: Scene = new Scene();
        let activeCamera: PerspectiveCamera = new PerspectiveCamera(DEFAULT_FIELD_OF_VIEW_DEGREES, 1, DEFAULT_NEAR_PLANE, DEFAULT_FAR_PLANE);

        /** Matches the drawing buffer and the camera's aspect ratio to the canvas's displayed size. */
        const resizeToCanvas = (): void => {
            if (renderer == null || disposeRequested) return;
            const width: number = Math.max(1, canvas.clientWidth);
            const height: number = Math.max(1, canvas.clientHeight);
            renderer.setSize(width, height, false);
            activeCamera.aspect = width / height;
            activeCamera.updateProjectionMatrix();
        };

        /**
         * Runs one frame: the game's frame callback, the draw, then the after-render callback.
         * @param frameTime The animation loop's timestamp, in milliseconds.
         */
        const renderFrame = (frameTime: number): void => {
            if (renderer == null || disposeRequested) return;
            const elapsedSeconds: number = previousFrameTime == null ? 0 : (frameTime - previousFrameTime) / MILLISECONDS_PER_SECOND;
            previousFrameTime = frameTime;
            if (frameCallback != null) frameCallback(Math.min(elapsedSeconds, MAX_FRAME_DELTA_SECONDS));
            renderer.render(scene, activeCamera);
            if (afterRenderCallback != null) afterRenderCallback();
        };

        const viewerContext: ThreeViewerContext = {
            get renderer(): WebGPURenderer { return renderer as WebGPURenderer; },
            scene,
            get camera(): PerspectiveCamera { return activeCamera; },
            canvas,
            isDisposed: (): boolean => disposeRequested,
            setCamera: (camera: PerspectiveCamera): void => {
                activeCamera = camera;
                resizeToCanvas();
            },
            setFrameCallback: (callback: ((deltaSeconds: number) => void) | null): void => { frameCallback = callback; },
            setAfterRenderCallback: (callback: (() => void) | null): void => { afterRenderCallback = callback; },
            addDisposeCallback: (disposeCallback: () => void): void => { disposeCallbacks.push(disposeCallback); },
        };

        /** Creates the renderer, starts the loop and hands the context to the scene. */
        const initializeRenderer = async (): Promise<void> => {
            const newRenderer: WebGPURenderer = new WebGPURenderer({ canvas, antialias });
            try {
                await newRenderer.init();
            } catch (initError) {
                console.error("Failed to initialize the three.js renderer.", initError);
                newRenderer.dispose();
                return;
            }
            if (disposeRequested) {
                newRenderer.dispose();
                return;
            }
            renderer = newRenderer;
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
            resizeToCanvas();
            window.addEventListener("resize", resizeToCanvas);
            renderer.setAnimationLoop(renderFrame);
            try {
                await onCreateScene(viewerContext);
            } catch (sceneError) {
                console.error("Failed to create the three.js scene.", sceneError);
            }
        };

        void initializeRenderer();

        return () => {
            disposeRequested = true;
            window.removeEventListener("resize", resizeToCanvas);
            frameCallback = null;
            afterRenderCallback = null;
            for (const disposeCallback of disposeCallbacks.reverse()) {
                try { disposeCallback(); } catch (disposeError) { console.warn(disposeError); }
            }
            disposeSceneResources(scene);
            scene.clear();
            if (renderer != null) {
                renderer.setAnimationLoop(null);
                renderer.dispose();
                renderer = null;
            }
            canvas.remove();
        };
    }, [antialias, onCreateScene, className]);

    return <div ref={containerRef} className="canvas-host" />;
}

export default BaseThreeViewer;
