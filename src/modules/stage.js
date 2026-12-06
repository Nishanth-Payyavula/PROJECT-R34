
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const COLORS = {
  background: 0x09070d,
  crimson: 0xff174d,
  purple: 0x8b35ff
};

const CAR_LENGTH = 7.5;      // Largest model dimension after scaling
const PLATFORM_RADIUS = 4.7;
const PLATFORM_HEIGHT = 0.24;
const WALL_DISTANCE = 12;    // Centre of the stage to each wall
const WALL_HEIGHT = 5.6;     // Low enough to appear in the camera view
const WALL_COUNT = 12;
const BEAM_LENGTH = 4;

export function createVehicleStage(container) {
  if (!container) {
    console.error('Vehicle stage container not found.');
    return;
  }

  let disposed = false;
  let animationId;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.background);
  scene.fog = new THREE.Fog(COLORS.background, 20, 55);

  const camera = new THREE.PerspectiveCamera(
    40,
    (container.clientWidth || 1) / (container.clientHeight || 1),
    0.1,
    1000
  );

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance'
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(container.clientWidth || 1, container.clientHeight || 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The car and light never move, so shadows only need rendering once
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.cursor = 'grab';

  container.appendChild(renderer.domElement);

  // ---------- Controls ----------
  const controls = new OrbitControls(camera, renderer.domElement);

  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.enableRotate = true;
  controls.enableZoom = true;
  controls.enablePan = false;
  controls.autoRotate = false;
  controls.rotateSpeed = 1;
  controls.zoomSpeed = 1.3;

  // Unlimited horizontal orbit
  controls.minAzimuthAngle = -Infinity;
  controls.maxAzimuthAngle = Infinity;

  // Vertical limits: no top-down view, never below the platform
  controls.minPolarAngle = THREE.MathUtils.degToRad(65);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(86);

  const onDragStart = () => { renderer.domElement.style.cursor = 'grabbing'; };
  const onDragEnd = () => { renderer.domElement.style.cursor = 'grab'; };
  controls.addEventListener('start', onDragStart);
  controls.addEventListener('end', onDragEnd);

  // ---------- Camera framing ----------
  // The car is treated as a cylinder so it stays in frame from every angle.
  let carRadius = 4.1;
  let carHeight = 2.2;
  let fitDistance = 0;

  const defaultAzimuth = Math.atan2(5, 7);
  const defaultPolar = THREE.MathUtils.degToRad(78);

  camera.position.setFromSphericalCoords(10, defaultPolar, defaultAzimuth);

  // Closest distance at which the whole car fits at every allowed tilt
  function computeFitDistance() {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * camera.aspect;
    let distance = 0;

    for (let i = 0; i < 512; i++) {
      // Sample the tilt range from highest to lowest view
      const polar = THREE.MathUtils.lerp(
        controls.minPolarAngle,
        controls.maxPolarAngle,
        (i % 8) / 7
      );
      const sin = Math.cos(polar);
      const cos = Math.sin(polar);
      const angle = (Math.floor(i / 8) / 64) * Math.PI * 2;
      const x = Math.cos(angle) * carRadius;
      const z = Math.sin(angle) * carRadius;

      for (const y of [-carHeight / 2, carHeight / 2]) {
        const screenY = y * cos - z * sin;
        const towardCamera = y * sin + z * cos;
        distance = Math.max(
          distance,
          towardCamera + Math.max(Math.abs(x) / tanH, Math.abs(screenY) / tanV)
        );
      }
    }

    return distance * 1.02;
  }

  function frameVehicle(reset = false) {
    const offset = camera.position.clone().sub(controls.target);
    // Keep the user's zoom level relative to the framed distance
    const zoomRatio =
      reset || !fitDistance ? 1.1 : offset.length() / fitDistance;

    fitDistance = computeFitDistance();
    controls.target.set(0, carHeight / 2, 0);
    controls.minDistance = fitDistance; // Car never gets cropped
    controls.maxDistance = fitDistance * 1.5;

    if (reset) {
      offset.setFromSphericalCoords(1, defaultPolar, defaultAzimuth);
    }

    offset.setLength(THREE.MathUtils.clamp(
      fitDistance * zoomRatio,
      controls.minDistance,
      controls.maxDistance
    ));

    camera.position.copy(controls.target).add(offset);

    controls.update();
  }

  // ---------- Studio reflections ----------
  // A small off-screen light room gives paint and glass something to reflect.
  function createEnvironment() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x050407);

    const geometry = new THREE.PlaneGeometry(1, 1);
    const materials = [];

    const addPanel = (color, intensity, width, height, x, y, z) => {
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide
      });
      const panel = new THREE.Mesh(geometry, material);
      panel.scale.set(width, height, 1);
      panel.position.set(x, y, z);
      panel.lookAt(0, 0, 0);
      envScene.add(panel);
      materials.push(material);
    };

    addPanel(0xffffff, 2.2, 8, 3, 0, 8, 0);
    addPanel(0xdfe4ff, 1.2, 6, 1, 0, 3, 9);
    addPanel(COLORS.crimson, 2.5, 2, 6, -9, 2, 1);
    addPanel(COLORS.purple, 2.5, 2, 6, 9, 2, -2);
    addPanel(0xffffff, 0.8, 10, 0.5, 0, 2, -9);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(envScene, 0.04);

    pmrem.dispose();
    geometry.dispose();
    materials.forEach((material) => material.dispose());

    return target;
  }

  const environment = createEnvironment();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.8; // Ignored by older Three.js releases

  // ---------- Garage ----------
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(40, 96),
    new THREE.MeshStandardMaterial({
      color: 0x100c17,
      metalness: 0.55,
      roughness: 0.45
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -PLATFORM_HEIGHT;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(32, 16, 0x4a2a66, 0x2a1a3a);
  grid.position.y = -PLATFORM_HEIGHT + 0.005;
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  scene.add(grid);

  function addRing(parent, radius, thickness, y, material) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, thickness, 8, 128),
      material
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    parent.add(ring);
  }

  // Emissive tints keep surfaces readable without adding more lights
  const surface = (color, emissive) => new THREE.MeshStandardMaterial({
    color,
    emissive,
    metalness: 0.4,
    roughness: 0.65
  });
  const wallMaterial = surface(0x221c2e, 0x0d0913);
  const panelMaterial = surface(0x2d263b, 0x110c19);
  const steelMaterial = surface(0x4a4258, 0x15101f);

  const neon = (color) =>
    new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const crimsonNeon = neon(COLORS.crimson);
  const purpleNeon = neon(COLORS.purple);
  const whiteNeon = neon(0xb9b4d6);

  // Soft glow around the neon, cheaper than a bloom post-processing pass
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 1;
  const context = glowCanvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 64, 0);
  gradient.addColorStop(0, '#000');
  gradient.addColorStop(0.5, '#fff');
  gradient.addColorStop(1, '#000');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 1);
  const glowTexture = new THREE.CanvasTexture(glowCanvas);

  const glow = (color) => new THREE.MeshBasicMaterial({
    color,
    map: glowTexture,
    transparent: true,
    opacity: 0.35,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const crimsonGlow = glow(COLORS.crimson);
  const purpleGlow = glow(COLORS.purple);

  const wallWidth =
    2 * WALL_DISTANCE * Math.tan(Math.PI / WALL_COUNT) + 0.05;
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitPlane = new THREE.PlaneGeometry(1, 1);

  function addPart(parent, geometry, material, scale, position) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(...scale);
    mesh.position.set(...position);
    parent.add(mesh);
    return mesh;
  }

  // Each bay is built facing +Z, then rotated to face the centre
  const bays = [];

  for (let i = 0; i < WALL_COUNT; i++) {
    const angle = (i / WALL_COUNT) * Math.PI * 2;
    const accent = i % 2 ? purpleNeon : crimsonNeon;
    const halo = i % 2 ? purpleGlow : crimsonGlow;
    const bay = new THREE.Group();
    const midY = WALL_HEIGHT / 2 - PLATFORM_HEIGHT;
    const topY = WALL_HEIGHT - PLATFORM_HEIGHT;
    const edge = wallWidth / 2;

    // Wall and raised panels
    addPart(bay, unitPlane, wallMaterial,
      [wallWidth, WALL_HEIGHT, 1], [0, midY, 0]);
    addPart(bay, unitBox, panelMaterial,
      [wallWidth - 1.3, 2.2, 0.12], [0, 1.25, 0.07]);
    addPart(bay, unitBox, panelMaterial,
      [wallWidth - 1.3, 1.8, 0.12], [0, 3.6, 0.07]);

    // Louvre slats on every other bay
    if (i % 2) {
      for (let j = 0; j < 5; j++) {
        addPart(bay, unitBox, steelMaterial,
          [wallWidth - 2, 0.08, 0.1], [0, 3 + j * 0.3, 0.18]);
      }
    }

    // Structural pillar, header rail and skirting
    addPart(bay, unitBox, steelMaterial,
      [0.55, WALL_HEIGHT, 0.55], [-edge, midY, 0.2]);
    addPart(bay, unitBox, steelMaterial,
      [wallWidth, 0.35, 0.4], [0, topY - 0.2, 0.2]);
    addPart(bay, unitBox, steelMaterial,
      [wallWidth, 0.25, 0.3], [0, -0.1, 0.15]);

    // Neon accents
    addPart(bay, unitBox, accent,
      [0.1, 3.9, 0.06], [-edge, 2.3, 0.51]);
    addPart(bay, unitPlane, halo,
      [1.3, 4.5, 1], [-edge, 2.3, 0.56]);
    addPart(bay, unitBox, accent,
      [wallWidth - 1.3, 0.07, 0.06], [0, 2.5, 0.12]);

    // Overhead beam with a light bar underneath
    addPart(bay, unitBox, steelMaterial,
      [0.3, 0.35, BEAM_LENGTH], [-edge, topY - 0.2, BEAM_LENGTH / 2]);
    addPart(bay, unitBox, i % 3 ? accent : whiteNeon,
      [0.12, 0.06, BEAM_LENGTH - 0.8], [-edge, topY - 0.41, BEAM_LENGTH / 2]);

    bay.position.set(
      Math.sin(angle) * WALL_DISTANCE,
      0,
      Math.cos(angle) * WALL_DISTANCE
    );
    bay.rotation.y = angle + Math.PI;
    scene.add(bay);
    bays.push({ group: bay, x: Math.sin(angle), z: Math.cos(angle) });
  }

  // Hide bays on the camera's side so they never block the car
  function updateBays() {
    const limit = WALL_DISTANCE - BEAM_LENGTH - 0.5;

    for (const bay of bays) {
      bay.group.visible =
        camera.position.x * bay.x + camera.position.z * bay.z < limit;
    }
  }

  // Suspended ceiling rig above the car
  addRing(scene, 5.2, 0.12, 5.35, steelMaterial);
  addRing(scene, 5.2, 0.04, 5.2, purpleNeon);
  addRing(scene, 3.4, 0.03, 5.35, crimsonNeon);

  // ---------- Display platform ----------
  const platform = new THREE.Mesh(
    new THREE.CylinderGeometry(
      PLATFORM_RADIUS,
      PLATFORM_RADIUS + 0.2,
      PLATFORM_HEIGHT,
      128
    ),
    new THREE.MeshStandardMaterial({
      color: 0x1b1624,
      metalness: 0.75,
      roughness: 0.36
    })
  );
  platform.position.y = -PLATFORM_HEIGHT / 2; // Top surface sits at y = 0
  platform.receiveShadow = true;
  scene.add(platform);

  addRing(scene, PLATFORM_RADIUS - 0.12, 0.025, 0.008, crimsonNeon);
  addRing(scene, PLATFORM_RADIUS - 0.45, 0.01, 0.006, purpleNeon);
  addRing(scene, PLATFORM_RADIUS + 0.3, 0.035, -PLATFORM_HEIGHT + 0.03, purpleNeon);

  // ---------- Lighting ----------
  scene.add(new THREE.HemisphereLight(0xcfd2ff, 0x24102f, 0.7));

  const keyLight = new THREE.DirectionalLight(0xfff4ee, 2.2);
  keyLight.position.set(5, 9, 5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -6;
  keyLight.shadow.camera.right = 6;
  keyLight.shadow.camera.top = 6;
  keyLight.shadow.camera.bottom = -6;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 25;
  keyLight.shadow.bias = -0.0002;
  keyLight.shadow.normalBias = 0.025;
  keyLight.shadow.radius = 3;
  scene.add(keyLight);

  const topLight = new THREE.SpotLight(0xffffff, 90, 20, Math.PI / 6, 0.8, 2);
  topLight.position.set(0, 9, 0);
  topLight.target.position.set(0, 0, 0);
  scene.add(topLight, topLight.target);

  const redLight = new THREE.PointLight(COLORS.crimson, 55, 16);
  redLight.position.set(-5.5, 2.4, 2.5);
  scene.add(redLight);

  const purpleLight = new THREE.PointLight(COLORS.purple, 60, 16);
  purpleLight.position.set(5.5, 2.4, -3.5);
  scene.add(purpleLight);

  const rimLight = new THREE.DirectionalLight(COLORS.purple, 1.4);
  rimLight.position.set(-3, 4, -7);
  scene.add(rimLight);

  // ---------- Resource cleanup ----------
  function disposeObject(root) {
    root.traverse((object) => {
      object.geometry?.dispose();

      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];

      materials.filter(Boolean).forEach((material) => {
        Object.values(material).forEach((value) => {
          if (value?.isTexture) value.dispose();
        });
        material.dispose();
      });
    });
  }

  // ---------- Vehicle ----------
  const loader = new GLTFLoader();

  loader.load(
    '/models/r34.glb',
    (gltf) => {
      const car = gltf.scene;
      
      // The stage may have been torn down while the model was loading
      if (disposed) {
        disposeObject(car);
        return;
      }

      car.updateMatrixWorld(true);

      const bounds = new THREE.Box3().setFromObject(car);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());

      const maxDimension = Math.max(size.x, size.y, size.z);
      const scale = CAR_LENGTH / maxDimension;

      // Centre horizontally and rest the lowest point on the platform.
      // Scaling a wrapper preserves any transforms stored on the model root.
      car.position.x -= center.x;
      car.position.y -= bounds.min.y;
      car.position.z -= center.z;

      const vehicle = new THREE.Group();
      vehicle.add(car);
      vehicle.scale.setScalar(scale);

      car.traverse((object) => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });

      scene.add(vehicle);
      renderer.shadowMap.needsUpdate = true;

      carRadius = (Math.hypot(size.x, size.z) / 2) * scale;
      carHeight = size.y * scale;
      frameVehicle(true);
    },
    undefined,
    (error) => {
      console.error('Failed to load R34 model:', error);
    }
  );

  // ---------- Resize ----------
  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;

    if (!width || !height) return;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(width, height);
    frameVehicle();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  frameVehicle(true);

  // ---------- Render loop ----------
  function animate() {
    animationId = requestAnimationFrame(animate);
    controls.update();

    // Fog follows zoom so the car never washes out
    const distance = camera.position.distanceTo(controls.target);
    scene.fog.near = distance + 7;
    scene.fog.far = distance + 45;
    updateBays();

    renderer.render(scene, camera);
  }

  animate();

  return () => {
    if (disposed) return;
    disposed = true;

    cancelAnimationFrame(animationId);
    resizeObserver.disconnect();
    controls.removeEventListener('start', onDragStart);
    controls.removeEventListener('end', onDragEnd);
    controls.dispose();
    disposeObject(scene);
    keyLight.shadow.dispose(); // Frees the shadow map render target
    environment.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}