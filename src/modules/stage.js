
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createVehicleStage(container) {
  if (!container) {
    console.error('Vehicle stage container not found.');
    return;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x09070d);
  scene.fog = new THREE.Fog(0x09070d, 30, 120);

  const camera = new THREE.PerspectiveCamera(
    40,
    container.clientWidth / container.clientHeight,
    0.1,
    1000
  );

  camera.position.set(5, 3, 7);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;

  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);

controls.enableDamping = true;
controls.dampingFactor = 0.05;

controls.enableRotate = true;
controls.enableZoom = true;
controls.enablePan = false;

controls.autoRotate = false;

controls.minDistance = 4;
controls.maxDistance = 12;

controls.target.set(0, 0.8, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x24102f, 2));

  const keyLight = new THREE.DirectionalLight(0xffffff, 3);
  keyLight.position.set(5, 8, 5);
  scene.add(keyLight);

  const redLight = new THREE.PointLight(0xff174d, 35, 12);
  redLight.position.set(-4, 2, 2);
  scene.add(redLight);

  const purpleLight = new THREE.PointLight(0x8b35ff, 35, 12);
  purpleLight.position.set(4, 2, -3);
  scene.add(purpleLight);

  const loader = new GLTFLoader();

  loader.load(
    '/models/r34.glb',
    (gltf) => {
      const car = gltf.scene;

      car.updateMatrixWorld(true);

      const bounds = new THREE.Box3().setFromObject(car);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());

      const maxDimension = Math.max(size.x, size.y, size.z);
      const scale = 7.5 / maxDimension;

      car.scale.setScalar(scale);
      car.position.sub(center.multiplyScalar(scale));

      car.traverse((object) => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });

      scene.add(car);
    },
    undefined,
    (error) => {
      console.error('Failed to load R34 model:', error);
    }
  );

  const resizeObserver = new ResizeObserver(() => {
    const width = container.clientWidth;
    const height = container.clientHeight;

    if (!width || !height) return;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  });

  resizeObserver.observe(container);

  let animationId;

  function animate() {
    animationId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }

  animate();

  return () => {
    cancelAnimationFrame(animationId);
    resizeObserver.disconnect();
    controls.dispose();
    renderer.dispose();
    container.removeChild(renderer.domElement);
  };
}
