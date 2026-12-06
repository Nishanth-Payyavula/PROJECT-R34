import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const COLORS = {
  background: 0x09070d,
  crimson: 0xff174d,
  purple: 0x8b35ff
};

const CAR_LENGTH = 7.5;      // Largest model dimension after scaling
const PLATFORM_RADIUS = 4.7;
const PLATFORM_HEIGHT = 0.24;
const FLOOR_Y = -PLATFORM_HEIGHT;

// Garage shell in room space: X across, Z front to back, platform at the origin
const ROOM_HALF_WIDTH = 17;
const ROOM_HALF_DEPTH = 14;
const CEILING_Y = 5.6;
const WALL_CLEARANCE = 1.8;      // Walls hide when the camera gets this close
const CEILING_HIDE_MARGIN = 0.5; // Ceiling hides once the camera rises above it

const DEFAULT_AZIMUTH = Math.atan2(5, 7);
const DEFAULT_POLAR = THREE.MathUtils.degToRad(78);
// The room is turned so the default camera looks straight at the rear shutter
const ROOM_YAW = DEFAULT_AZIMUTH;

const UP = new THREE.Vector3(0, 1, 0);
const NO_ROTATION = [0, 0, 0];
const FLAT = [-Math.PI / 2, 0, 0];     // Plane lying on the floor, facing up
const FACE_DOWN = [Math.PI / 2, 0, 0]; // Plane on the ceiling, facing down

const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _euler = new THREE.Euler();

function createRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Box-style UVs from world position, so concrete keeps one texel density
function projectUV(geometry, tile) {
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  const uv = geometry.attributes.uv;

  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    let u;
    let v;

    if (az >= ax && az >= ay) { u = p.getX(i); v = p.getY(i); }
    else if (ax >= ay) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getZ(i); }

    uv.setXY(i, u / tile, v / tile);
  }
}

// Queue a transformed copy of a template; flushBatch merges one mesh per material
function addPart(batch, template, material, scale, position, rotation, uvRect) {
  const geometry = template.clone();

  if (uvRect) {
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(
        i,
        uvRect[0] + uv.getX(i) * uvRect[2],
        uvRect[1] + uv.getY(i) * uvRect[3]
      );
    }
  }

  _matrix.compose(
    _position.set(position[0], position[1], position[2]),
    _quaternion.setFromEuler(
      _euler.set(rotation[0], rotation[1], rotation[2])
    ),
    _scale.set(scale[0], scale[1], scale[2])
  );
  geometry.applyMatrix4(_matrix);

  if (material.userData.worldUV) {
    projectUV(geometry, material.userData.worldUV);
  }

  let list = batch.get(material);
  if (!list) batch.set(material, (list = []));
  list.push(geometry);
}

function flushBatch(batch, parent) {
  for (const [material, list] of batch) {
    const geometry = list.length === 1 ? list[0] : mergeGeometries(list, false);

    if (list.length > 1) list.forEach((item) => item.dispose());
    if (!geometry) continue;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.matrixAutoUpdate = false; // Static, identity transform
    parent.add(mesh);
  }

  batch.clear();
}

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
  // The car and lights never move, so shadows only need rendering once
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

  const defaultAzimuth = DEFAULT_AZIMUTH;
  const defaultPolar = DEFAULT_POLAR;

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

  // Room space to world space (the room is yawed to face the camera)
  const toWorld = (x, y, z) =>
    new THREE.Vector3(x, y, z).applyAxisAngle(UP, ROOM_YAW);

  // ---------- Studio reflections ----------
  // A small off-screen copy of the garage's lights for paint and glass to reflect.
  function createEnvironment() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x050407);

    const envRoom = new THREE.Group();
    envRoom.rotation.y = ROOM_YAW;
    envScene.add(envRoom);

    const geometry = new THREE.PlaneGeometry(1, 1);
    const materials = [];

    // Panels face the centre; "flat" ones hang from the ceiling facing down
    const addPanel = (color, intensity, width, height, x, y, z, flat = false) => {
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide
      });
      const panel = new THREE.Mesh(geometry, material);
      panel.scale.set(width, height, 1);
      panel.position.set(x, y, z);
      if (flat) panel.rotation.x = Math.PI / 2;
      else panel.lookAt(0, 0, 0);
      envRoom.add(panel);
      materials.push(material);
    };

    // Overhead white tubes, matching the real fixtures
    addPanel(0xffffff, 3.0, 0.9, 16, -3.4, 6, 0, true);
    addPanel(0xffffff, 3.0, 0.9, 16, 3.4, 6, 0, true);
    // Soft front box for the paint highlights
    addPanel(0xdfe4ff, 1.0, 14, 1.2, 0, 2.6, 12.5);
    // Crimson light under the rear shutter, plus crimson and purple side spill
    addPanel(COLORS.crimson, 3.2, 9, 0.6, 0, 0.5, -13);
    addPanel(COLORS.crimson, 0.8, 9, 3.5, 0, 2.2, -13.2);
    addPanel(COLORS.crimson, 1.8, 2.2, 5, -15.5, 2.4, 3);
    addPanel(COLORS.purple, 2.4, 2.2, 5, 15.5, 2.4, -1);
    // Dim concrete walls so reflections don't fall into pure black
    addPanel(0x2b2736, 0.8, 30, 4, 0, 1.8, 13.5);
    addPanel(0x2b2736, 0.7, 24, 4, -16, 1.8, -2);
    addPanel(0x2b2736, 0.7, 24, 4, 16, 1.8, 2);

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

  // ---------- Shared geometry templates ----------
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const PLANE = new THREE.PlaneGeometry(1, 1);
  const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
  const TIRE = new THREE.TorusGeometry(0.31, 0.12, 8, 20);

  // ---------- Procedural textures ----------
  // Small canvas textures give concrete and metal real surface variation
  // without image files or extra dependencies.
  const textures = [];
  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  function canvasTexture(width, height, draw, options = {}) {
    const { srgb = true, repeat = [1, 1] } = options;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext('2d'), width, height);

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.repeat.set(repeat[0], repeat[1]);
    textures.push(texture);
    return texture;
  }

  function speckle(ctx, w, h, base, amp, rand) {
    const image = ctx.createImageData(w, h);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = (rand() - 0.5) * amp;
      data[i] = base[0] + n;
      data[i + 1] = base[1] + n;
      data[i + 2] = base[2] + n * 1.1;
      data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }

  // Soft stains, drawn wrapped so the texture tiles without visible seams
  function blotches(ctx, w, h, count, rMin, rMax, alpha, rgb, rand) {
    for (let n = 0; n < count; n++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = rMin + rand() * (rMax - rMin);
      const a = alpha * (0.4 + rand() * 0.6);
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          const cx = x + ox;
          const cy = y + oy;
          if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) continue;
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          g.addColorStop(0, `rgba(${rgb},${a})`);
          g.addColorStop(1, `rgba(${rgb},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
      }
    }
  }

  // Board-formed concrete: panel seams, tie holes and faint staining (4 units a tile)
  const wallTexture = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = createRandom(11);
    speckle(ctx, w, h, [92, 89, 100], 26, rand);
    blotches(ctx, w, h, 70, 30, 90, 0.1, '20,18,26', rand);
    blotches(ctx, w, h, 50, 20, 70, 0.06, '150,146,160', rand);

    ctx.fillStyle = 'rgba(0,0,0,0.07)';
    for (let y = 0; y < h; y += h / 8) ctx.fillRect(0, y, w, 1.5);

    ctx.fillStyle = 'rgba(8,6,12,0.55)';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillRect(0, 0, 3, h);

    for (const [fx, fy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const x = fx * w;
      const y = fy * h;
      const streak = ctx.createLinearGradient(0, y, 0, y + 90);
      streak.addColorStop(0, 'rgba(10,8,14,0.22)');
      streak.addColorStop(1, 'rgba(10,8,14,0)');
      ctx.fillStyle = streak;
      ctx.fillRect(x - 3, y, 6, 90);
      ctx.fillStyle = 'rgba(12,10,16,0.85)';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(170,166,180,0.18)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  // Polished dark concrete with slab joints and wear (6 units a tile)
  const FLOOR_TILE = 6;
  const floorRepeat = 90 / FLOOR_TILE;
  const floorTexture = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = createRandom(23);
    speckle(ctx, w, h, [44, 42, 52], 14, rand);
    blotches(ctx, w, h, 90, 30, 110, 0.12, '8,6,12', rand);
    blotches(ctx, w, h, 60, 30, 100, 0.05, '120,116,135', rand);

    ctx.lineCap = 'round';
    for (let n = 0; n < 26; n++) {
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + rand() * 0.06})`;
      ctx.lineWidth = 2 + rand() * 6;
      const x = rand() * w;
      const y = rand() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - 0.5) * 220, y + (rand() - 0.5) * 220);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillRect(0, 0, 3, h);
    ctx.fillStyle = 'rgba(160,154,178,0.12)';
    ctx.fillRect(0, 3, w, 1);
    ctx.fillRect(3, 0, 1, h);
  }, { repeat: [floorRepeat, floorRepeat] });

  const floorRoughness = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = createRandom(37);
    speckle(ctx, w, h, [140, 140, 140], 46, rand);
    blotches(ctx, w, h, 80, 40, 120, 0.35, '230,230,230', rand);
    blotches(ctx, w, h, 60, 40, 120, 0.3, '60,60,60', rand);
  }, { srgb: false, repeat: [floorRepeat, floorRepeat] });

  // Corrugated roller-shutter slats, one gradient per slat
  const slatTexture = canvasTexture(16, 32, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#7b7888');
    g.addColorStop(0.55, '#4b4958');
    g.addColorStop(0.9, '#2a2833');
    g.addColorStop(1, '#14121a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }, { repeat: [1, 34] });

  // Light falloffs for the additive glow planes
  const radialTexture = canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, '#9a9a9a');
    g.addColorStop(0.55, '#303030');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });

  // Bright at the top centre: the scallop under a wall lamp
  const coneTexture = canvasTexture(128, 128, (ctx) => {
    ctx.setTransform(1, 0, 0, 2, 0, 0);
    const g = ctx.createRadialGradient(64, 0, 0, 64, 0, 64);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, '#8c8c8c');
    g.addColorStop(0.6, '#2a2a2a');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 64);
  });

  // Bright at the bottom centre: light climbing a wall from the floor
  const poolTexture = canvasTexture(128, 128, (ctx) => {
    ctx.setTransform(1, 0, 0, -2, 0, 128);
    const g = ctx.createRadialGradient(64, 0, 0, 64, 0, 64);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.3, '#7a7a7a');
    g.addColorStop(0.65, '#202020');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 64);
  });

  // One atlas for every small wall label keeps them to a single draw call
  const LABELS = ['PARTS', 'WORKSHOP', 'LOCKERS', 'TYRES', 'EXIT'];
  const labelAtlas = canvasTexture(512, 256, (ctx) => {
    ctx.font = '700 30px "Arial Narrow", Arial, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    LABELS.forEach((text, i) => {
      const x = (i % 2) * 256;
      const y = Math.floor(i / 2) * 64;
      ctx.fillStyle = '#14111a';
      ctx.fillRect(x, y, 256, 64);
      ctx.strokeStyle = 'rgba(150,144,168,0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 3, y + 3, 250, 58);
      ctx.fillStyle = '#9c97ae';
      ctx.fillText(text, x + 128, y + 34);
    });
  });

  const signTexture = canvasTexture(1024, 96, (ctx, w, h) => {
    ctx.font = '700 58px "Arial Narrow", Arial, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '14px';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#ff174d';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ff4a72';
    ctx.fillText('PROJECT R34', w / 2, h / 2 + 3);
  });

  // ---------- Materials ----------
  const concreteMaterial = (color, tile) => {
    const material = new THREE.MeshStandardMaterial({
      color,
      map: wallTexture,
      roughness: 0.92,
      metalness: 0.02,
      emissive: 0x0d0a12
    });
    material.userData.worldUV = tile;
    return material;
  };
  const concrete = concreteMaterial(0xffffff, 4);
  const ceilingConcrete = concreteMaterial(0xa9a5b8, 4);

  // Emissive tints keep surfaces readable without adding more lights
  const metal = (color, metalness, roughness, emissive = 0x0f0b17) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, emissive });

  const dadoPaint = metal(0x1d1a25, 0.2, 0.5);
  const steel = metal(0x3a3646, 0.75, 0.45);
  const darkSteel = metal(0x1b1923, 0.8, 0.5, 0x08060c);
  const galvanised = metal(0x6c6a78, 0.7, 0.42);
  const rubber = metal(0x0c0b10, 0.1, 0.85, 0x040306);
  const benchTop = metal(0x2c2833, 0.35, 0.55);
  const redPaint = metal(0x8a0f2a, 0.5, 0.35, 0x180309);
  const crateA = metal(0x2a2832, 0.2, 0.8);
  const crateB = metal(0x2c2a3a, 0.2, 0.8);
  const platformMaterial = new THREE.MeshStandardMaterial({
    color: 0x1b1624,
    metalness: 0.75,
    roughness: 0.36
  });
  const flangeMaterial = metal(0x24212d, 0.8, 0.4, 0x0a080e);
  flangeMaterial.polygonOffset = true;
  flangeMaterial.polygonOffsetFactor = -1;
  flangeMaterial.polygonOffsetUnits = -1;

  const slatMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: slatTexture,
    metalness: 0.65,
    roughness: 0.5,
    emissive: 0x0b0810
  });

  const neon = (color, scale = 1) => new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(scale),
    toneMapped: false
  });
  const crimsonNeon = neon(COLORS.crimson);
  const crimsonLed = neon(COLORS.crimson, 0.6);
  const purpleLed = neon(COLORS.purple, 0.6);
  const purpleGlowRing = neon(COLORS.purple, 0.55);
  const slitLight = neon(0xff4d6d);
  const fixtureMaterial = neon(0xe6e9f7);
  const warmFixture = neon(0xffe9d2);

  const labelMaterial = new THREE.MeshBasicMaterial({ map: labelAtlas });
  const signMaterial = new THREE.MeshBasicMaterial({
    map: signTexture,
    transparent: true,
    toneMapped: false,
    depthWrite: false
  });
  const lineMaterial = new THREE.MeshBasicMaterial({
    color: 0x6c6877,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5
  });

  // Soft additive glow planes, cheaper than a bloom post-processing pass
  const glow = (color, opacity, map = radialTexture) => new THREE.MeshBasicMaterial({
    color,
    map,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const lampGlow = glow(0xffe0bf, 0.3, coneTexture);
  const ceilingGlow = glow(0xe6eaff, 0.2);
  const floorPool = glow(0xdfe3ff, 0.16);
  const crimsonSpill = glow(COLORS.crimson, 0.5);
  const crimsonFace = glow(COLORS.crimson, 0.26, poolTexture);
  const crimsonHalo = glow(COLORS.crimson, 0.3);
  const washCrimson = glow(COLORS.crimson, 0.14, poolTexture);
  const washPurple = glow(COLORS.purple, 0.2, poolTexture);

  // ---------- Garage room ----------
  const room = new THREE.Group();
  room.rotation.y = ROOM_YAW;
  scene.add(room);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: floorTexture,
      roughnessMap: floorRoughness,
      roughness: 0.85,
      metalness: 0.35
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  room.add(floor);

  // ---------- Workshop kit ----------
  // Each helper draws into a wall's batch. Wall space: x along the wall,
  // y up, z out into the room.
  const kit = {
    extinguisher(add, x) {
      add(CYL, redPaint, [0.09, 0.5, 0.09], [x, FLOOR_Y + 1.2, 0.14]);
      add(BOX, darkSteel, [0.08, 0.1, 0.1], [x, FLOOR_Y + 1.5, 0.14]);
      add(BOX, darkSteel, [0.22, 0.04, 0.04], [x, FLOOR_Y + 1.3, 0.06]);
    },

    lamp(add, x, y) {
      add(BOX, darkSteel, [0.4, 0.16, 0.2], [x, y, 0.1]);
      add(BOX, warmFixture, [0.3, 0.05, 0.12], [x, y - 0.09, 0.12]);
      add(PLANE, lampGlow, [3.0, 3.4, 1], [x, y - 1.7, 0.07]);
    },

    label(add, index, x, y, width = 1.6) {
      const uvRect = [(index % 2) * 0.5, 1 - (Math.floor(index / 2) + 1) * 0.25, 0.5, 0.25];
      add(PLANE, labelMaterial, [width, width / 4, 1], [x, y, 0.08], NO_ROTATION, uvRect);
    },

    shelving(add, x, rand) {
      const w = 2.6;
      const d = 0.55;
      const h = 3.0;
      const z0 = 0.08 + d / 2;

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          add(BOX, darkSteel, [0.06, h, 0.06],
            [x + sx * (w / 2 - 0.03), FLOOR_Y + h / 2, z0 + sz * (d / 2 - 0.03)]);
        }
      }

      for (let k = 0; k < 4; k++) {
        const y = FLOOR_Y + 0.15 + k * 0.74;
        add(BOX, galvanised, [w, 0.05, d], [x, y, z0]);

        let cx = x - w / 2 + 0.12;
        while (cx < x + w / 2 - 0.4) {
          const cw = 0.35 + rand() * 0.45;
          const ch = 0.22 + rand() * 0.36;
          if (cx + cw > x + w / 2 - 0.06) break;
          add(BOX, rand() > 0.5 ? crateA : crateB, [cw, ch, d - 0.12],
            [cx + cw / 2, y + 0.025 + ch / 2, z0]);
          cx += cw + 0.07;
        }
      }
    },

    workbench(add, x) {
      const top = 0.9;
      const legHeight = top - 0.035 - FLOOR_Y;

      add(BOX, benchTop, [2.6, 0.07, 0.85], [x, top, 0.52]);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          add(BOX, darkSteel, [0.07, legHeight, 0.07],
            [x + sx * 1.2, FLOOR_Y + legHeight / 2, 0.52 + sz * 0.36]);
        }
      }
      add(BOX, steel, [2.5, 0.04, 0.7], [x, FLOOR_Y + 0.3, 0.52]);
      add(BOX, crateB, [0.7, 0.16, 0.4], [x, FLOOR_Y + 0.4, 0.52]);

      // Vice and a parts crate on the bench
      add(BOX, darkSteel, [0.22, 0.18, 0.26], [x - 0.9, top + 0.125, 0.52]);
      add(BOX, crateA, [0.5, 0.22, 0.4], [x + 0.3, top + 0.145, 0.52]);

      // Tool wall
      add(BOX, dadoPaint, [2.6, 1.1, 0.04], [x, 2.0, 0.06]);
      add(BOX, steel, [2.6, 0.04, 0.05], [x, 2.58, 0.09]);
      for (let n = 0; n < 7; n++) {
        add(BOX, galvanised, [0.04, 0.35 + (n % 3) * 0.12, 0.03],
          [x - 1.05 + n * 0.35, 2.0, 0.09]);
      }

      // Crimson roll cabinet beside the bench
      kit.cabinets(add, x + 2.0, 1);
    },

    cabinets(add, x, count) {
      for (let n = 0; n < count; n++) {
        const cx = x + n * 1.0;
        add(BOX, redPaint, [0.95, 1.05, 0.65], [cx, FLOOR_Y + 0.525, 0.4]);
        add(BOX, darkSteel, [0.99, 0.05, 0.69], [cx, FLOOR_Y + 1.07, 0.4]);
        for (let k = 0; k < 4; k++) {
          add(BOX, darkSteel, [0.88, 0.014, 0.02],
            [cx, FLOOR_Y + 0.25 + k * 0.22, 0.735]);
        }
      }
    },

    lockers(add, x) {
      for (let n = -1; n <= 1; n++) {
        const cx = x + n * 0.82;
        add(BOX, steel, [0.78, 2.1, 0.5], [cx, FLOOR_Y + 1.05, 0.33]);
        for (let s = 0; s < 3; s++) {
          add(BOX, darkSteel, [0.5, 0.025, 0.02], [cx, FLOOR_Y + 1.7 + s * 0.08, 0.585]);
        }
        add(BOX, galvanised, [0.04, 0.16, 0.03], [cx + 0.28, FLOOR_Y + 1.0, 0.59]);
      }
      kit.extinguisher(add, x + 1.55);
    },

    tyres(add, x) {
      for (const sx of [-1.5, 0, 1.6]) {
        for (let k = 0; k < 4; k++) {
          add(TIRE, rubber, [1, 1, 1],
            [x + sx, FLOOR_Y + 0.12 + k * 0.25, 0.52], [Math.PI / 2, 0, 0]);
        }
      }
    },

    door(add, x) {
      add(BOX, darkSteel, [2.5, 3.1, 0.14], [x, FLOOR_Y + 1.55, 0.07]);
      for (const sx of [-1, 1]) {
        add(BOX, steel, [1.1, 2.95, 0.06], [x + sx * 0.57, FLOOR_Y + 1.5, 0.17]);
        add(BOX, galvanised, [0.9, 0.04, 0.05], [x + sx * 0.57, FLOOR_Y + 1.35, 0.23]);
      }
      kit.label(add, 4, x, 3.35, 1.2);
    }
  };

  // ---------- Walls ----------
  // Each wall is one group of merged meshes (one per material), so the whole
  // garage shell costs a few dozen draw calls. Walls on the camera's side hide.
  const walls = [];

  function buildWall({ seed, length, position, yaw, outward, distance, pillars, trays, accent, build }) {
    const group = new THREE.Group();
    const batch = new Map();
    const rand = createRandom(seed);
    const add = (template, material, scale, pos, rot = NO_ROTATION, uvRect) =>
      addPart(batch, template, material, scale, pos, rot, uvRect);

    const height = CEILING_Y - FLOOR_Y;
    const midY = (CEILING_Y + FLOOR_Y) / 2;

    // Concrete wall with a painted dado, a construction joint and a header beam
    add(PLANE, concrete, [length, height, 1], [0, midY, 0]);
    add(BOX, dadoPaint, [length, 1.0, 0.06], [0, FLOOR_Y + 0.5, 0.03]);
    add(BOX, steel, [length, 0.05, 0.09], [0, FLOOR_Y + 1.025, 0.045]);
    add(BOX, darkSteel, [length, 0.04, 0.03], [0, 3.1, 0.015]);
    add(BOX, concrete, [length, 0.55, 0.45], [0, CEILING_Y - 0.275, 0.225]);

    // Structural columns with steel base guards and a haunch under the header
    for (const x of pillars) {
      add(BOX, concrete, [1.0, height, 0.5], [x, midY, 0.25]);
      add(BOX, darkSteel, [1.12, 1.0, 0.62], [x, FLOOR_Y + 0.5, 0.31]);
      add(BOX, redPaint, [1.14, 0.1, 0.64], [x, FLOOR_Y + 0.95, 0.32]);
      add(BOX, concrete, [1.4, 0.3, 0.6], [x, CEILING_Y - 0.7, 0.3]);
    }

    // Cable tray and conduit along the top of the wall
    for (const [x0, x1] of trays) {
      const len = x1 - x0;
      const cx = (x0 + x1) / 2;
      add(BOX, darkSteel, [len, 0.05, 0.38], [cx, CEILING_Y - 1.1, 0.25]);
      add(BOX, darkSteel, [len, 0.12, 0.03], [cx, CEILING_Y - 1.04, 0.44]);
      add(CYL, galvanised, [0.05, len, 0.05], [cx, CEILING_Y - 1.0, 0.2], [0, 0, Math.PI / 2]);
      for (let x = x0 + 0.8; x < x1; x += 3.4) {
        add(BOX, darkSteel, [0.05, 0.55, 0.05], [x, CEILING_Y - 0.78, 0.25]);
      }
    }

    // Faint coloured light washing up the wall from a low LED channel
    const led = accent === 'crimson' ? crimsonLed : purpleLed;
    const wash = accent === 'crimson' ? washCrimson : washPurple;
    add(BOX, led, [length - 4, 0.035, 0.03], [0, FLOOR_Y + 0.16, 0.09]);
    add(PLANE, wash, [length - 3, 3.6, 1], [0, FLOOR_Y + 1.8, 0.075]);

    build(add, rand);

    group.position.set(position[0], 0, position[2]);
    group.rotation.y = yaw;
    flushBatch(batch, group);
    room.add(group);
    walls.push({
      group,
      outward: new THREE.Vector3(...outward),
      distance
    });
  }

  // Rear wall: the roller-shutter entrance
  function buildShutter(add) {
    const top = 3.9;
    const bottom = FLOOR_Y + 0.17;
    const railHeight = top - FLOOR_Y;

    add(PLANE, slatMaterial, [8.6, top - bottom, 1], [0, (top + bottom) / 2, 0.07]);
    add(BOX, darkSteel, [8.6, 0.16, 0.14], [0, bottom + 0.08, 0.1]);

    for (const sx of [-1, 1]) {
      add(BOX, steel, [0.22, railHeight, 0.26], [sx * 4.5, (top + FLOOR_Y) / 2, 0.13]);
    }

    // Roll housing above the opening
    add(BOX, darkSteel, [9.8, 0.75, 0.8], [0, top + 0.375, 0.4]);
    add(BOX, steel, [9.9, 0.06, 0.84], [0, top + 0.03, 0.4]);
    for (let n = 0; n < 5; n++) {
      add(BOX, steel, [9.4, 0.025, 0.02], [0, top + 0.15 + n * 0.12, 0.81]);
    }

    // Light spilling under the shutter, climbing the slats and across the floor
    add(PLANE, slitLight, [8.6, 0.13, 1], [0, FLOOR_Y + 0.085, 0.05]);
    add(PLANE, crimsonFace, [9.4, 4.4, 1], [0, FLOOR_Y + 2.2, 0.09]);
    add(PLANE, crimsonSpill, [11, 7, 1], [0, FLOOR_Y + 0.009, 3.2], FLAT);

    // Fine crimson jamb lights, the one deliberate accent in this wall
    for (const sx of [-1, 1]) {
      add(BOX, crimsonLed, [0.03, railHeight, 0.03], [sx * 4.87, (top + FLOOR_Y) / 2, 0.35]);
      add(PLANE, crimsonHalo, [1.0, 4.6, 1], [sx * 4.9, (top + FLOOR_Y) / 2, 0.52]);
    }

    add(PLANE, signMaterial, [6.4, 0.46, 1], [0, 4.85, 0.075]);

    // Trench drain in front of the threshold
    add(BOX, darkSteel, [9.2, 0.02, 0.7], [0, FLOOR_Y + 0.01, 1.15]);
    for (let n = 0; n <= 30; n++) {
      add(BOX, steel, [0.05, 0.012, 0.5], [-4.35 + n * 0.29, FLOOR_Y + 0.022, 1.15]);
    }

    // Motor control box beside the opening
    add(BOX, darkSteel, [0.3, 0.4, 0.15], [6.7, 1.3, 0.075]);
    add(BOX, crimsonNeon, [0.04, 0.04, 0.02], [6.7, 1.38, 0.16]);
  }

  const W = ROOM_HALF_WIDTH;
  const D = ROOM_HALF_DEPTH;

  buildWall({
    seed: 1, length: 2 * W, position: [0, 0, -D], yaw: 0,
    outward: [0, 0, -1], distance: D, accent: 'crimson',
    pillars: [-16.5, -11, -5.4, 5.4, 11, 16.5],
    trays: [[-16, -6.3], [6.3, 16]],
    build(add, rand) {
      buildShutter(add);
      kit.tyres(add, -13.75);
      kit.workbench(add, -8.9);
      kit.label(add, 1, -8.9, 3.5);
      kit.shelving(add, 8.3, rand);
      kit.extinguisher(add, 10.0);
      kit.label(add, 0, 8.3, 3.5);
      kit.lockers(add, 13.2);
      kit.label(add, 2, 13.2, 2.6, 1.3);
      for (const x of [-8.3, 8.3, -13.7, 13.7]) kit.lamp(add, x, 4.1);
    }
  });

  buildWall({
    seed: 2, length: 2 * D, position: [-W, 0, 0], yaw: Math.PI / 2,
    outward: [-1, 0, 0], distance: W, accent: 'crimson',
    pillars: [-13.5, -7, 0, 7, 13.5],
    trays: [[-13, 13]],
    build(add, rand) {
      kit.shelving(add, -10.2, rand);
      kit.label(add, 0, -10.2, 3.5);
      kit.workbench(add, -3.9);
      kit.label(add, 1, -3.9, 3.5);
      kit.lockers(add, 3.3);
      kit.label(add, 2, 3.3, 2.6, 1.3);
      kit.tyres(add, 10.3);
      kit.label(add, 3, 10.3, 2.4, 1.3);
      for (const x of [-10.2, -3.9, 3.3, 10.3]) kit.lamp(add, x, 4.1);
    }
  });

  buildWall({
    seed: 3, length: 2 * D, position: [W, 0, 0], yaw: -Math.PI / 2,
    outward: [1, 0, 0], distance: W, accent: 'purple',
    pillars: [-13.5, -7, 0, 7, 13.5],
    trays: [[-13, 13]],
    build(add, rand) {
      kit.lockers(add, -10.2);
      kit.label(add, 2, -10.2, 2.6, 1.3);
      kit.door(add, -3.7);
      kit.shelving(add, 3.7, rand);
      kit.label(add, 0, 3.7, 3.5);
      kit.cabinets(add, 9.6, 3);
      for (const x of [-10.2, -3.7, 3.7, 10.6]) kit.lamp(add, x, 4.1);
    }
  });

  buildWall({
    seed: 4, length: 2 * W, position: [0, 0, D], yaw: Math.PI,
    outward: [0, 0, 1], distance: D, accent: 'purple',
    pillars: [-16.5, -8.5, 0, 8.5, 16.5],
    trays: [[-16, 16]],
    build(add, rand) {
      kit.shelving(add, -12.5, rand);
      kit.label(add, 0, -12.5, 3.5);
      kit.door(add, -4.25);
      kit.workbench(add, 3.4);
      kit.label(add, 1, 3.4, 3.5);
      kit.tyres(add, 12.5);
      kit.label(add, 3, 12.5, 2.4, 1.3);
      for (const x of [-12.5, -4.25, 4.25, 12.5]) kit.lamp(add, x, 4.1);
    }
  });

  // Hide the walls on the camera's side so they never block the car
  const localCamera = new THREE.Vector3();
  let ceilingGroup = null;

  function updateRoom() {
    localCamera.copy(camera.position).applyAxisAngle(UP, -ROOM_YAW);

    for (const wall of walls) {
      wall.group.visible =
        localCamera.dot(wall.outward) < wall.distance - WALL_CLEARANCE;
    }

    if (ceilingGroup) {
      ceilingGroup.visible = camera.position.y < CEILING_Y - CEILING_HIDE_MARGIN;
    }
  }

  // ---------- Ceiling structure ----------
  ceilingGroup = new THREE.Group();
  room.add(ceilingGroup);

  {
    const batch = new Map();
    const add = (template, material, scale, pos, rot = NO_ROTATION) =>
      addPart(batch, template, material, scale, pos, rot);

    // Concrete slab (faces down only) with deep transverse beams
    add(PLANE, ceilingConcrete, [2 * W, 2 * D, 1], [0, CEILING_Y, 0], FACE_DOWN);
    for (const z of [-10.5, -3.5, 3.5, 10.5]) {
      add(BOX, concrete, [2 * W - 0.04, 0.7, 0.9], [0, CEILING_Y - 0.35, z]);
    }

    // Galvanised HVAC duct with flanges, hung below the beams
    add(BOX, galvanised, [1.3, 0.85, 2 * D - 1.2], [-11.5, CEILING_Y - 1.15, 0]);
    for (let z = -11; z <= 11; z += 2.75) {
      add(BOX, steel, [1.42, 0.95, 0.07], [-11.5, CEILING_Y - 1.15, z]);
    }

    // Red sprinkler main with heads
    add(CYL, redPaint, [0.07, 2 * W - 1.5, 0.07], [0, CEILING_Y - 0.5, -7], [0, 0, Math.PI / 2]);
    for (const x of [-13.5, -9, -4.5, 4.5, 9, 13.5]) {
      add(CYL, galvanised, [0.04, 0.14, 0.04], [x, CEILING_Y - 0.6, -7]);
    }

    // Linear LED fixtures over the display, hung on rods
    const fixtureY = CEILING_Y - 1.0;
    for (const x of [-3.4, 3.4]) {
      for (const z of [-7, 0, 7]) {
        add(BOX, darkSteel, [0.3, 0.09, 5.8], [x, fixtureY, z]);
        add(BOX, fixtureMaterial, [0.22, 0.025, 5.6], [x, fixtureY - 0.06, z]);
        for (const dz of [-2.3, 2.3]) {
          add(BOX, darkSteel, [0.02, 0.95, 0.02], [x, fixtureY + 0.5, z + dz]);
        }
        add(PLANE, ceilingGlow, [4.2, 8.8, 1], [x, CEILING_Y - 0.012, z], FACE_DOWN);
      }
    }

    // Recessed downlights washing the outer bays
    for (const [x, z] of [
      [-8.5, -7], [8.5, -7], [-13.5, -7], [13.5, -7],
      [-8.5, 7], [8.5, 7], [-13.5, 7], [13.5, 7],
      [-8, -12], [8, -12]
    ]) {
      add(CYL, fixtureMaterial, [0.2, 0.04, 0.2], [x, CEILING_Y - 0.03, z]);
      add(PLANE, ceilingGlow, [2.4, 2.4, 1], [x, CEILING_Y - 0.012, z], FACE_DOWN);
    }

    flushBatch(batch, ceilingGroup);
  }

  // ---------- Floor details and display platform ----------
  {
    const batch = new Map();
    const add = (template, material, scale, pos, rot = NO_ROTATION) =>
      addPart(batch, template, material, scale, pos, rot);
    const lineY = FLOOR_Y + 0.004;

    // Pool of light on the polished floor around the platform
    add(PLANE, floorPool, [28, 28, 1], [0, FLOOR_Y + 0.006, 0], FLAT);

    // Painted bay corners around the display area, plus the path from the shutter
    const hx = 8.6;
    const hz = 7.2;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add(PLANE, lineMaterial, [2.4, 0.08, 1], [sx * (hx - 1.2), lineY, sz * hz], FLAT);
        add(PLANE, lineMaterial, [0.08, 2.4, 1], [sx * hx, lineY, sz * (hz - 1.2)], FLAT);
      }
      add(PLANE, lineMaterial, [0.08, 6.1, 1], [sx * 1.9, lineY, -8.75], FLAT);
    }

    // Steel flange where the platform meets the slab, bolted down
    const flange = new THREE.RingGeometry(PLATFORM_RADIUS + 0.15, PLATFORM_RADIUS + 0.75, 96);
    add(flange, flangeMaterial, [1, 1, 1], [0, FLOOR_Y + 0.004, 0], FLAT);
    flange.dispose();

    for (let n = 0; n < 20; n++) {
      const a = (n / 20) * Math.PI * 2;
      const r = PLATFORM_RADIUS + 0.45;
      add(CYL, galvanised, [0.05, 0.035, 0.05],
        [Math.cos(a) * r, FLOOR_Y + 0.02, Math.sin(a) * r]);
    }

    const addRing = (radius, tube, y, material) => {
      const ring = new THREE.TorusGeometry(radius, tube, 8, 128);
      add(ring, material, [1, 1, 1], [0, y, 0], [Math.PI / 2, 0, 0]);
      ring.dispose();
    };

    addRing(PLATFORM_RADIUS - 0.12, 0.02, 0.008, crimsonNeon);
    addRing(PLATFORM_RADIUS - 0.5, 0.012, 0.004, darkSteel);
    addRing(PLATFORM_RADIUS, 0.03, 0.0, steel);
    addRing(PLATFORM_RADIUS + 0.72, 0.022, FLOOR_Y + 0.012, purpleGlowRing);

    flushBatch(batch, room);
  }

  const platform = new THREE.Mesh(
    new THREE.CylinderGeometry(
      PLATFORM_RADIUS,
      PLATFORM_RADIUS + 0.2,
      PLATFORM_HEIGHT,
      128
    ),
    platformMaterial
  );
  platform.position.y = -PLATFORM_HEIGHT / 2; // Top surface sits at y = 0
  platform.receiveShadow = true;
  room.add(platform);

  // ---------- Lighting ----------
  scene.add(new THREE.HemisphereLight(0xcfd2ff, 0x24102f, 0.6));

  const keyLight = new THREE.DirectionalLight(0xfff4ee, 2.1);
  keyLight.position.copy(toWorld(4, 9, 6));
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

  // Overhead white light with its own soft contact shadow under the car
  const topLight = new THREE.SpotLight(0xf2f4ff, 90, 20, Math.PI / 6, 0.8, 2);
  topLight.position.set(0, 9, 0);
  topLight.target.position.set(0, 0, 0);
  topLight.castShadow = true;
  topLight.shadow.mapSize.set(1024, 1024);
  topLight.shadow.camera.near = 4;
  topLight.shadow.bias = -0.0003;
  topLight.shadow.normalBias = 0.02;
  topLight.shadow.radius = 4;
  scene.add(topLight, topLight.target);

  // Crimson from the shutter side, purple from the opposite flank
  const crimsonLight = new THREE.PointLight(COLORS.crimson, 70, 22);
  crimsonLight.position.copy(toWorld(-3.5, 2.4, -9));
  scene.add(crimsonLight);

  const purpleLight = new THREE.PointLight(COLORS.purple, 55, 18);
  purpleLight.position.copy(toWorld(8.5, 2.4, -2.5));
  scene.add(purpleLight);

  const rimLight = new THREE.DirectionalLight(COLORS.purple, 1.4);
  rimLight.position.copy(toWorld(-4, 4, -7));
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

     const meshReport = [];

car.traverse((object) => {
  if (object.isMesh) {
    object.castShadow = true;
    object.receiveShadow = true;

    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];

    meshReport.push({
      meshName: object.name || '(unnamed)',
      materials: materials.map(
        (material) => material?.name || '(unnamed)'
      ).join(', '),
      geometry: object.geometry?.type || 'Unknown'
    });
  }
});

console.log('=== PROJECT R34 MODEL INSPECTION ===');
console.table(meshReport);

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
    updateRoom();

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
    // Templates and procedural textures that no material may reference
    [BOX, PLANE, CYL, TIRE].forEach((geometry) => geometry.dispose());
    textures.forEach((texture) => texture.dispose());
    keyLight.shadow.dispose(); // Frees the shadow map render targets
    topLight.shadow.dispose();
    environment.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}