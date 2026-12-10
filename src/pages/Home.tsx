import { platformLogo } from '../chrome/loading';
import { useUnifiedNavigation } from '../three/system/platform';
import './Home.css'

/**
 * Where the sample scene is served: `/scenes/` in development (vite-scene-content.ts serves `content/export/` there),
 * or the hosted copy named by `VITE_SCENE_BASE_URL` (with a trailing slash) in production.
 */
const SCENE_BASE_URL: string = import.meta.env.VITE_SCENE_BASE_URL || '/scenes/';

/** The sample scene exported from `content/sample-scene.blend`. */
const SAMPLE_SCENE_URL: string = `${SCENE_BASE_URL}sample-scene.glb`;

/** The landing page: the platform logo and a link that opens the sample scene on `/play`. */
function Home() {
  const { navigate } = useUnifiedNavigation();

  /** Opens the sample scene with the default game mode. */
  const handleSampleScene = (): void => {
    navigate('/play', {
      gameMode: 'DefaultGameMode',
      sceneUrl: SAMPLE_SCENE_URL,
    });
  };

  return (
    <div id="splash">
      <main className="splash-center">
        <a href="https://threejs.org" target="_blank" rel="noreferrer">
          <img src={platformLogo} className="splash-logo" alt="three.js logo" />
        </a>
      </main>
      <section className="splash-demo" aria-label="Sample scene">
        <button type="button" className="splash-demo-button" onClick={handleSampleScene}>
          Play the sample scene
        </button>
      </section>
    </div>
  )
}

export default Home;
