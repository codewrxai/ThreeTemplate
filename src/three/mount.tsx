"use client";

// SSR-safe, router-agnostic mount point for the three.js scene.
//
// Every three.js import is deferred behind React.lazy, so the engine is only downloaded and touched in the browser,
// after this component mounts. Use this from any host (BrowserRouter, TanStack Start, Next.js App Router, Remix)
// instead of importing `./system/three` directly from a route file. The host must provide a navigation adapter
// (see `src/routing/adapter.tsx`).
//
// In SSR frameworks:
//   - Next.js (App Router):
//       const ThreeMount = dynamic(() => import('@/three/mount'), { ssr: false });
//   - TanStack Start (route file):
//       export const Route = createFileRoute('/play')({ ssr: false, ... });
//   - Plain BrowserRouter SPA:
//       <ThreeMount /> works as-is.

import { lazy, Suspense, type ReactNode } from "react";
import { DefaultPreloader } from "../chrome/loading";

/** Props passed through to the scene viewer. */
export type SceneProps = {
  /** Fill the page (true) or the parent element (false). */
  fullPage?: boolean;
  /** Read the scene from the navigation state (and `?scene=` in development). */
  allowQueryParams?: boolean;
  /** Render the React overlay above the canvas. */
  enableCustomOverlay?: boolean;
};

/** Props of {@link ThreeMount}. */
export type ThreeMountProps = SceneProps & {
  /** Shown while the engine chunk downloads; defaults to the template preloader. */
  fallback?: ReactNode;
};

/** The scene viewer, loaded on first render so the three.js chunk never reaches pages that do not show it. */
const InnerScene = lazy(async () => {
  const { default: ThreeSceneViewer } = await import("./system/three");
  return {
    default: ({ fullPage = true, allowQueryParams = true, enableCustomOverlay = true }: SceneProps) => (
      <ThreeSceneViewer fullPage={fullPage} allowQueryParams={allowQueryParams} enableCustomOverlay={enableCustomOverlay} />
    ),
  };
});

/**
 * Mounts the three.js scene viewer behind a Suspense boundary.
 * @param props The scene props and an optional fallback.
 */
export default function ThreeMount({ fallback, ...sceneProps }: ThreeMountProps) {
  return (
    <Suspense fallback={fallback ?? <DefaultPreloader />}>
      <InnerScene {...sceneProps} />
    </Suspense>
  );
}
