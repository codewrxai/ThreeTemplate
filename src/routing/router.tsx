'use client';

import ThreeSceneViewer from '../three/system/three';
import { useSceneLoadRequests } from '../three/system/sceneload';

/**
 * The /play route: mounts the three.js scene viewer and remounts it (new key) for every `SceneLoad` request,
 * so a scene change loads the destination without a page reload.
 */
export default function PlayRoute() {
  const generation = useSceneLoadRequests();
  return (
      <ThreeSceneViewer
        key={generation}
        fullPage={true}
        allowQueryParams={true}
        enableCustomOverlay={true}
      />
  );
}
