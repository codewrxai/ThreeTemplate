import { platformLogo, PLATFORM_NAME } from '../chrome/loading';
import { useUnifiedNavigation } from '../three/system/platform';
import { underConstructionUrl } from '../config/underConstruction';
import './Home.css'

function Home() {

  const { navigate } = useUnifiedNavigation();

  /** Opens the starter scene with its game mode. */
  const handleButtonClick = (): void => {
    navigate('/play', {
      gameMode: 'UnderConstruction',
      sceneUrl: underConstructionUrl('underconstruction.glb'),
    });
  };

  return (
    <div id="splash">
      <main className="splash-center">
        <a href="https://threejs.org" target="_blank" rel="noreferrer">
          <img src={platformLogo} className="splash-logo" alt={`${PLATFORM_NAME} logo`} />
        </a>
      </main>
      <footer className="splash-footer">
        <small><a href="" onClick={(e) => { e.preventDefault(); handleButtonClick(); }} >Under Construction</a></small>
      </footer>
    </div>
  )
}

export default Home;
