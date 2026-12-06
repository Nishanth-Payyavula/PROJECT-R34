
import './styles/base.css';
import './styles/landing.css';
import { createVehicleStage } from './modules/stage-candidate.js';
document.querySelector('#app').innerHTML = `
  <main class="site-wrapper">

    <header class="navbar">
      <a href="#" class="brand">
        PROJECT <span>R34</span>
      </a>

      <nav class="nav-links">
        <a href="#showcase">SHOWCASE</a>
        <a href="#experience">EXPERIENCE</a>
        <a href="#specifications">SPECIFICATIONS</a>
      </nav>

      <div class="status">
        <span class="status-dot"></span>
        SYSTEM ONLINE
      </div>
    </header>

    <section class="hero" id="showcase">
      <div class="hero-content">
        <p class="eyebrow">NISSAN SKYLINE · R34 GENERATION</p>

        <h1>
          GODZILLA
          <span>RETURNS.</span>
        </h1>

        <p class="hero-description">
          Experience the legend. Explore the Nissan Skyline
          GT-R V-Spec II in an immersive 3D environment.
        </p>

        <button class="explore-button" id="explore">
          EXPLORE THE MACHINE →
        </button>
      </div>

      <div class="vehicle-stage" id="vehicle-stage">
        <div class="stage-label">VEHICLE DISPLAY AREA</div>
        <div class="stage-subtitle">
          R34 GT-R V-SPEC II
        </div>
      </div>
    </section>

    <footer class="site-footer">
      <span>PROJECT R34</span>
      <span>BUILT FOR THE LEGEND.</span>
      <span>EST. 1999</span>
    </footer>

  </main>
`;

document.querySelector('#explore').addEventListener('click', () => {
  document.querySelector('#vehicle-stage').scrollIntoView({
    behavior: 'smooth',
    block: 'center'
  });
});
// Initialize the R34 3D vehicle stage
const vehicleStage = document.querySelector('#vehicle-stage');

vehicleStage.innerHTML = '';

const destroyVehicleStage = createVehicleStage(vehicleStage);