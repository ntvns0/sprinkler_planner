import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  localToWorld,
  normalizeAngle
} from './planner.js';
import {
  isSpacePressed,
  referenceAssets,
  simulationState,
  state,
  yard
} from './plan-state.js';
import {
  analyzeLawnCoverage,
  isPointCoveredBySprinkler,
  isPointInDesignatedIrrigationZone
} from './coverage-analysis.js';
import { getHeadFootprint, getHeadReach } from './catalog.js';
import {
  getGroundTexture,
  refreshSceneTheme,
  sceneTheme,
  selectionHex
} from './scene-theme.js';

export const canvas = document.querySelector('#yardCanvas');
export let renderer = null;
export let orbitControls = null;

export function initSceneManager() {
  if (renderer) return;
  const targetCanvas = document.querySelector('#yardCanvas');
  console.log('initSceneManager targetCanvas:', targetCanvas);
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: targetCanvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      failIfMajorPerformanceCaveat: false
    });
  } catch {
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: targetCanvas,
        antialias: false,
        alpha: false,
        preserveDrawingBuffer: true,
        failIfMajorPerformanceCaveat: false
      });
    } catch (err2) {
      console.warn('WebGL not available, using fallback renderer', err2);
      renderer = {
        setPixelRatio: () => {},
        setSize: (w, h) => {
          if (targetCanvas) {
            targetCanvas.width = w || 800;
            targetCanvas.height = h || 600;
          }
        },
        shadowMap: {},
        render: () => {
          if (targetCanvas && targetCanvas.getContext) {
            const ctx = targetCanvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#1e293b';
              ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
              ctx.fillStyle = '#38bdf8';
              ctx.fillRect(10, 10, targetCanvas.width - 20, targetCanvas.height - 20);
              ctx.fillStyle = '#10b981';
              ctx.fillRect(30, 30, targetCanvas.width - 60, targetCanvas.height - 60);
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = 4;
              for (let i = 0; i < targetCanvas.width; i += 20) {
                ctx.beginPath();
                ctx.moveTo(i, 0);
                ctx.lineTo(i + 100, targetCanvas.height);
                ctx.stroke();
              }
            }
          }
        },
        capabilities: { getMaxAnisotropy: () => 1 }
      };
    }
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  try {
    orbitControls = new OrbitControls(camera, targetCanvas);
    orbitControls.target = cameraTarget;
    orbitControls.enabled = false;
    orbitControls.enableDamping = true;
    orbitControls.dampingFactor = 0.12;
    orbitControls.enableZoom = false;
    orbitControls.enablePan = false;
    orbitControls.minPolarAngle = THREE.MathUtils.degToRad(8);
    orbitControls.maxPolarAngle = THREE.MathUtils.degToRad(82);
    orbitControls.addEventListener('start', () => markCameraAsCustom());
  } catch (err) {
    console.warn('OrbitControls init warning', err);
  }
}

export const scene = new THREE.Scene();
scene.background = new THREE.Color(sceneTheme().bgHex);

export const camera = new THREE.OrthographicCamera(-38, 38, 25, -25, 0.1, 10000);
camera.position.set(34, 46, 48);
export const cameraTarget = new THREE.Vector3(0, 0, 0);
camera.lookAt(cameraTarget);

export const raycaster = new THREE.Raycaster();
export const pointer = new THREE.Vector2();
export const yardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
export const intersection = new THREE.Vector3();

export const world = new THREE.Group();
export const yardLayer = new THREE.Group();
export const referenceLayer = new THREE.Group();
export const coverageLayer = new THREE.Group();
export const pipesLayer = new THREE.Group();
export const headsLayer = new THREE.Group();
export const patiosLayer = new THREE.Group();
export const valvesLayer = new THREE.Group();
export const lawnAreasLayer = new THREE.Group();
export const treesLayer = new THREE.Group();
export const housesLayer = new THREE.Group();
export const pathLayer = new THREE.Group();
export const gridLayer = new THREE.Group();
export const dimensionsLayer = new THREE.Group();
export const transformLayer = new THREE.Group();

scene.add(
  yardLayer,
  referenceLayer,
  world,
  gridLayer,
  dimensionsLayer,
  lawnAreasLayer,
  patiosLayer,
  pathLayer,
  housesLayer,
  valvesLayer,
  pipesLayer,
  coverageLayer,
  headsLayer,
  treesLayer,
  transformLayer
);

let yardRenderKey = '';
let referenceMesh = null;
let referenceTexture = null;
let referenceAssetId = null;

const ambientLight = new THREE.HemisphereLight(sceneTheme().hemiSkyHex, sceneTheme().hemiGroundHex, 2.6);
scene.add(ambientLight);

const sun = new THREE.DirectionalLight(sceneTheme().sunHex, 2.9);
sun.position.set(18, 34, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);

/**
 * Re-read the theme tokens and push them into the parts of the scene that are
 * created once (background and lights). Meshes pick up their colours on the
 * next `renderPlan`, which the caller triggers.
 */
export function applySceneTheme() {
  const theme = refreshSceneTheme();
  scene.background.setHex(theme.bgHex);
  ambientLight.color.setHex(theme.hemiSkyHex);
  ambientLight.groundColor.setHex(theme.hemiGroundHex);
  sun.color.setHex(theme.sunHex);
  yardRenderKey = '';
  return theme;
}

export function clearLayer(layer) {
  layer.traverse((object) => {
    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.filter(Boolean).forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
  });
  layer.clear();
}

export function makeYardShape() {
  const shape = new THREE.Shape();
  state.boundary.points.forEach((point, index) => {
    if (index === 0) shape.moveTo(point.x, point.z);
    else shape.lineTo(point.x, point.z);
  });
  shape.closePath();
  return shape;
}

export function renderYard() {
  const showGridInput = document.querySelector('#showGrid');
  const nextRenderKey = JSON.stringify({
    points: state.boundary.points.map(({ x, z }) => [x, z]),
    editing: state.tool === 'boundary',
    theme: document.documentElement.getAttribute('data-theme')
  });
  if (nextRenderKey === yardRenderKey) {
    gridLayer.visible = showGridInput ? showGridInput.checked : true;
    return;
  }
  yardRenderKey = nextRenderKey;
  clearLayer(yardLayer);
  clearLayer(gridLayer);

  const shape = makeYardShape();
  const baseGeometry = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false });
  baseGeometry.rotateX(Math.PI / 2);
  const base = new THREE.Mesh(
    baseGeometry,
    new THREE.MeshStandardMaterial({
      color: sceneTheme().groundHex,
      map: getGroundTexture(),
      roughness: 0.94,
      metalness: 0,
      side: THREE.DoubleSide
    })
  );
  base.receiveShadow = true;
  base.userData = { type: 'boundary', id: state.boundary.id };
  yardLayer.add(base);

  const borderPoints = state.boundary.points.map((point) => new THREE.Vector3(point.x, 0.06, point.z));
  const borderGeometry = new THREE.BufferGeometry().setFromPoints(borderPoints);
  const border = new THREE.LineLoop(
    borderGeometry,
    new THREE.LineBasicMaterial({ color: state.tool === 'boundary' ? selectionHex() : sceneTheme().borderHex })
  );
  yardLayer.add(border);

  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = 64;
  gridCanvas.height = 64;
  const context = gridCanvas.getContext('2d');
  context.strokeStyle = sceneTheme().grid;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(64, 0);
  context.moveTo(0, 0);
  context.lineTo(0, 64);
  context.stroke();
  const texture = new THREE.CanvasTexture(gridCanvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / yard.grid, 1 / yard.grid);
  const gridGeometry = new THREE.ShapeGeometry(shape);
  gridGeometry.rotateX(Math.PI / 2);
  const grid = new THREE.Mesh(
    gridGeometry,
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
  );
  grid.position.y = 0.035;
  gridLayer.add(grid);
  gridLayer.visible = showGridInput ? showGridInput.checked : true;
}

export function disposeReferenceMesh() {
  if (referenceMesh) {
    referenceLayer.remove(referenceMesh);
    referenceMesh.geometry.dispose();
    referenceMesh.material.dispose();
  }
  referenceTexture?.dispose();
  referenceMesh = null;
  referenceTexture = null;
  referenceAssetId = null;
}

export function renderReference(updateReferenceControlsCb) {
  initSceneManager();
  const reference = state.reference;
  if (updateReferenceControlsCb) updateReferenceControlsCb();

  if (!reference || !referenceAssets.has(reference.assetId)) {
    disposeReferenceMesh();
    world.visible = true;
    return;
  }

  if (!referenceMesh || referenceAssetId !== reference.assetId) {
    disposeReferenceMesh();
    referenceAssetId = reference.assetId;
    referenceTexture = new THREE.TextureLoader().load(referenceAssets.get(reference.assetId));
    referenceTexture.colorSpace = THREE.SRGBColorSpace;
    referenceTexture.anisotropy = renderer.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      map: referenceTexture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    referenceMesh = new THREE.Mesh(geometry, material);
    referenceMesh.renderOrder = 1;
    referenceLayer.add(referenceMesh);
  }

  referenceMesh.position.set(reference.x, 0.02, reference.z);
  referenceMesh.rotation.y = -THREE.MathUtils.degToRad(reference.rotation);
  referenceMesh.scale.set(reference.width, 1, reference.depth);
  referenceMesh.material.opacity = reference.opacity;
  referenceMesh.visible = reference.visible;
  referenceMesh.userData = { type: 'reference', id: reference.id };
  world.visible = !reference.visible;
}

export function makeDimensionLabel(text, baseWidth = 7.2, baseHeight = 2) {
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 256;
  labelCanvas.height = 72;
  const context = labelCanvas.getContext('2d');
  const theme = sceneTheme();
  context.fillStyle = theme.labelBg;
  context.strokeStyle = theme.labelLine;
  context.lineWidth = 3;
  context.beginPath();
  context.roundRect(3, 3, 250, 66, 18);
  context.fill();
  context.stroke();
  context.fillStyle = theme.labelInk;
  context.font = theme.labelFont;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, 128, 37);
  const texture = new THREE.CanvasTexture(labelCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false
  }));
  sprite.scale.set(baseWidth, baseHeight, 1);
  sprite.userData.dimensionLabel = true;
  sprite.userData.dimensionBaseWidth = baseWidth;
  sprite.userData.dimensionBaseHeight = baseHeight;
  sprite.renderOrder = 20;
  return sprite;
}

export function renderDimensions() {
  const showDimensionsInput = document.querySelector('#showDimensions');
  const isVisible = showDimensionsInput ? showDimensionsInput.checked : true;
  dimensionsLayer.visible = isVisible;
  if (!isVisible) return;

  const points = state.boundary.points;
  const signedArea = points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.z - next.x * point.z;
  }, 0);
  const direction = signedArea >= 0 ? 1 : -1;
  const offset = THREE.MathUtils.clamp(Math.max(yard.width, yard.depth) * 0.045, 2.2, 7);
  const material = new THREE.LineBasicMaterial({ color: sceneTheme().labelLineHex, transparent: true, opacity: 0.9 });

  points.forEach((start, index) => {
    const end = points[(index + 1) % points.length];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.5) return;
    const normal = { x: direction * dz / length, z: direction * -dx / length };
    const dimensionStart = { x: start.x + normal.x * offset, z: start.z + normal.z * offset };
    const dimensionEnd = { x: end.x + normal.x * offset, z: end.z + normal.z * offset };
    const linePoints = [
      new THREE.Vector3(start.x, 0.38, start.z),
      new THREE.Vector3(dimensionStart.x, 0.38, dimensionStart.z),
      new THREE.Vector3(dimensionEnd.x, 0.38, dimensionEnd.z),
      new THREE.Vector3(end.x, 0.38, end.z)
    ];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePoints), material.clone());
    line.renderOrder = 12;
    dimensionsLayer.add(line);

    const displayLength = length >= 20 ? Math.round(length) : Math.round(length * 10) / 10;
    const label = makeDimensionLabel(`${displayLength} ft`);
    label.position.set(
      (dimensionStart.x + dimensionEnd.x) / 2,
      0.78,
      (dimensionStart.z + dimensionEnd.z) / 2
    );
    dimensionsLayer.add(label);
  });
  material.dispose();
}

export function renderLawnAreas() {
  state.lawnAreas.forEach((area) => {
    if (area.visible === false) return;
    const material = new THREE.MeshStandardMaterial({
      color: area.id === state.selectedId ? selectionHex() : sceneTheme().lawnHex,
      transparent: true,
      opacity: area.id === state.selectedId ? 0.62 : 0.48,
      roughness: 0.9,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(area.width, 0.08, area.depth), material);
    mesh.position.set(area.x, 0.07, area.z);
    mesh.rotation.y = -THREE.MathUtils.degToRad(area.rotation || 0);
    mesh.receiveShadow = true;
    mesh.userData = { type: 'lawnArea', id: area.id };
    lawnAreasLayer.add(mesh);
  });
}

export function renderValves() {
  state.valves.forEach((valve) => {
    if (valve.visible === false) return;
    const selected = valve.id === state.selectedId;
    const group = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.4, 1.2),
      new THREE.MeshStandardMaterial({ color: selected ? selectionHex() : sceneTheme().valveHex, roughness: 0.7 })
    );
    base.position.y = 0.2;
    const lid = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.1, 1.4),
      new THREE.MeshStandardMaterial({ color: selected ? selectionHex() : sceneTheme().valveLidHex, roughness: 0.62 })
    );
    lid.position.y = 0.45;
    base.castShadow = true;
    lid.castShadow = true;
    group.add(base, lid);
    group.position.set(valve.x, 0, valve.z);
    group.userData = { type: 'valve', id: valve.id };
    valvesLayer.add(group);
  });
}

export function renderPatios() {
  state.patios.forEach((patio) => {
    if (patio.visible === false) return;
    const material = new THREE.MeshStandardMaterial({
      color: patio.id === state.selectedId ? selectionHex() : sceneTheme().patioHex,
      roughness: 0.88
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(patio.width, 0.2, patio.depth), material);
    mesh.position.set(patio.x, 0.11, patio.z);
    mesh.rotation.y = -THREE.MathUtils.degToRad(patio.rotation || 0);
    mesh.receiveShadow = true;
    mesh.userData = { type: 'patio', id: patio.id };
    patiosLayer.add(mesh);
  });
}

export function renderPathStones() {
  state.pathStones.forEach((stone) => {
    if (stone.visible === false) return;
    const material = new THREE.MeshStandardMaterial({
      color: stone.id === state.selectedId ? selectionHex() : sceneTheme().pathHex,
      roughness: 0.88
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.52, 0.14, 28), material);
    mesh.position.set(stone.x, 0.1, stone.z);
    mesh.scale.set(stone.width, 1, stone.depth);
    mesh.rotation.y = -THREE.MathUtils.degToRad(stone.rotation || 0);
    mesh.receiveShadow = true;
    mesh.userData = { type: 'path', id: stone.id };
    pathLayer.add(mesh);
  });
}

export function renderHouses() {
  state.houses.forEach((house) => {
    if (house.visible === false) return;
    const group = new THREE.Group();
    const selected = house.id === state.selectedId;
    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(house.width, 4, house.depth),
      new THREE.MeshStandardMaterial({
        color: selected ? selectionHex() : sceneTheme().houseHex,
        roughness: 0.72,
        metalness: 0.02
      })
    );
    walls.position.y = 2;
    walls.castShadow = true;
    walls.receiveShadow = true;

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(1, 4.2, 4),
      new THREE.MeshStandardMaterial({ color: selected ? selectionHex() : sceneTheme().roofHex, roughness: 0.65 })
    );
    roof.position.y = 6.1;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(house.width / Math.SQRT2 + 0.8, 1, house.depth / Math.SQRT2 + 0.8);
    roof.castShadow = true;

    group.add(walls, roof);
    group.position.set(house.x, 0, house.z);
    group.rotation.y = -THREE.MathUtils.degToRad(house.rotation || 0);
    group.userData = { type: 'house', id: house.id };
    housesLayer.add(group);
  });
}

export function renderPipes() {
  state.pipes.forEach((pipe) => {
    if (pipe.visible === false) return;
    const material = new THREE.MeshStandardMaterial({
      color: pipe.id === state.selectedId ? selectionHex() : sceneTheme().pipeHex,
      roughness: 0.5,
      metalness: 0.08
    });
    const nodes = [...state.sprinklers, ...state.valves];
    const from = nodes.find((node) => node.id === pipe.from);
    const to = nodes.find((node) => node.id === pipe.to);
    if (!from || !to) return;

    const start = new THREE.Vector3(from.x, 0.25, from.z);
    const end = new THREE.Vector3(to.x, 0.25, to.z);
    const length = start.distanceTo(end);
    const geometry = new THREE.CylinderGeometry(0.22, 0.22, length, 16);
    const mesh = new THREE.Mesh(geometry, material);
    const midpoint = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    mesh.position.copy(midpoint);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(end, start).normalize());
    mesh.userData = { type: 'pipe', id: pipe.id };
    pipesLayer.add(mesh);
    const label = makeDimensionLabel(`${length.toFixed(1)} ft`, 4.8, 1.35);
    label.position.set(midpoint.x, 1.1, midpoint.z);
    dimensionsLayer.add(label);
  });
}

function buildOversprayGeometry(sprinkler) {
  // Sampling sweeps a full disc out to the head's reach and lets the coverage
  // test carve out the real shape, which keeps strip patterns working here too.
  const radius = getHeadReach(sprinkler);
  const arc = getHeadFootprint(sprinkler).kind === 'strip' ? 360 : Number(sprinkler.arc);
  if (!radius || radius <= 0 || !arc || arc <= 0) return null;

  const numAngleSteps = Math.max(16, Math.round(arc / 5));
  const numRadiusSteps = Math.max(8, Math.round(radius / 1.5));

  const arcRad = THREE.MathUtils.degToRad(arc);
  const centerDirRad = THREE.MathUtils.degToRad(sprinkler.direction);
  const startAngle = centerDirRad - arcRad / 2;

  const vertices = [];
  const exclusions = [...(state.houses || []), ...(state.patios || []), ...(state.pathStones || [])];
  const zoneOptions = {
    boundary: state.boundary,
    lawnAreas: state.lawnAreas,
    exclusions
  };

  for (let rIndex = 0; rIndex < numRadiusSteps; rIndex += 1) {
    const r1 = (rIndex * radius) / numRadiusSteps;
    const r2 = ((rIndex + 1) * radius) / numRadiusSteps;
    const rMid = (r1 + r2) / 2;

    for (let aIndex = 0; aIndex < numAngleSteps; aIndex += 1) {
      const a1 = startAngle + (aIndex * arcRad) / numAngleSteps;
      const a2 = startAngle + ((aIndex + 1) * arcRad) / numAngleSteps;
      const aMid = (a1 + a2) / 2;

      const midX = sprinkler.x + rMid * Math.cos(aMid);
      const midZ = sprinkler.z + rMid * Math.sin(aMid);

      const isCoveredByThisSprinkler = isPointCoveredBySprinkler({ x: midX, z: midZ }, sprinkler);
      if (!isCoveredByThisSprinkler) continue;

      const isInsideZone = isPointInDesignatedIrrigationZone({ x: midX, z: midZ }, zoneOptions);

      if (!isInsideZone) {
        const p1x = sprinkler.x + r1 * Math.cos(a1);
        const p1z = sprinkler.z + r1 * Math.sin(a1);
        const p2x = sprinkler.x + r2 * Math.cos(a1);
        const p2z = sprinkler.z + r2 * Math.sin(a1);
        const p3x = sprinkler.x + r2 * Math.cos(a2);
        const p3z = sprinkler.z + r2 * Math.sin(a2);
        const p4x = sprinkler.x + r1 * Math.cos(a2);
        const p4z = sprinkler.z + r1 * Math.sin(a2);

        vertices.push(p1x, 0.17, p1z, p2x, 0.17, p2z, p3x, 0.17, p3z);
        vertices.push(p1x, 0.17, p1z, p3x, 0.17, p3z, p4x, 0.17, p4z);
      }
    }
  }

  if (vertices.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function renderCoverage(getZoneColorCb) {
  const showCoverageInput = document.querySelector('#showCoverage');
  coverageLayer.visible = showCoverageInput ? showCoverageInput.checked : true;

  // Coverage sectors answer "where can this head throw?". The sampled layer
  // answers the more useful question: "how evenly is the turf actually being
  // watered?" Keeping it to the Coverage view avoids turning the design view
  // into a technical drawing.
  if (state.view === 'coverage') {
    const analysis = analyzeLawnCoverage({
      boundary: state.boundary,
      lawnAreas: state.lawnAreas,
      exclusions: [...state.houses, ...state.patios, ...state.pathStones],
      sprinklers: state.sprinklers,
      resolution: 2,
      maximumSamples: 12_000,
      includeSamples: true,
      includeOverspray: false
    });
    if (analysis.status === 'ready' && analysis.samples?.length) {
      const geometry = new THREE.PlaneGeometry(analysis.resolution * 0.94, analysis.resolution * 0.94);
      geometry.rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.54,
        vertexColors: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const heatmap = new THREE.InstancedMesh(geometry, material, analysis.samples.length);
      const matrix = new THREE.Matrix4();
      const color = new THREE.Color();
      const mean = Math.max(analysis.uniformity.mean, 0.01);
      analysis.samples.forEach((sample, index) => {
        const ratio = sample.rate / mean;
        // Dry → amber → healthy → excessive. These are intentionally vivid so
        // an issue reads at a glance without inspecting a sidebar percentage.
        if (sample.rate === 0) color.set('#df5d45');
        else if (ratio < 0.7) color.set('#e5a43f');
        else if (ratio <= 1.35) color.set('#3f9c72');
        else color.set('#3f73b5');
        matrix.makeTranslation(sample.x, 0.125, sample.z);
        heatmap.setMatrixAt(index, matrix);
        heatmap.setColorAt(index, color);
      });
      heatmap.userData.isCoverageHeatmap = true;
      coverageLayer.add(heatmap);
    }
  }

  state.sprinklers.forEach((sprinkler) => {
    if (sprinkler.visible === false) return;
    const footprint = getHeadFootprint(sprinkler);
    const shape = new THREE.Shape();

    if (footprint.kind === 'strip') {
      // Strip nozzles throw a rectangle, so drawing them as a sector would
      // misrepresent both where the water lands and how much misses the turf.
      shape.moveTo(footprint.alongMin, footprint.acrossMin);
      shape.lineTo(footprint.alongMax, footprint.acrossMin);
      shape.lineTo(footprint.alongMax, footprint.acrossMax);
      shape.lineTo(footprint.alongMin, footprint.acrossMax);
      shape.lineTo(footprint.alongMin, footprint.acrossMin);
    } else {
      shape.moveTo(0, 0);
      const arcRadians = THREE.MathUtils.degToRad(sprinkler.arc);
      const start = -arcRadians / 2;
      const steps = Math.max(12, Math.round(sprinkler.arc / 8));

      for (let index = 0; index <= steps; index += 1) {
        const angle = start + (arcRadians * index) / steps;
        shape.lineTo(Math.cos(angle) * sprinkler.radius, Math.sin(angle) * sprinkler.radius);
      }
      shape.lineTo(0, 0);
    }

    const geometry = new THREE.ShapeGeometry(shape);
    const color = getZoneColorCb ? getZoneColorCb(sprinkler) : sceneTheme().headHex;
    const material = new THREE.MeshBasicMaterial({
      color: state.view === 'pressure' ? 0x70e000 : color,
      transparent: true,
      opacity: state.view === 'coverage' ? 0.31 : 0.21,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = -THREE.MathUtils.degToRad(normalizeAngle(sprinkler.direction));
    mesh.position.set(sprinkler.x, 0.16, sprinkler.z);
    coverageLayer.add(mesh);

    const oversprayGeo = buildOversprayGeometry(sprinkler);
    if (oversprayGeo) {
      const oversprayMat = new THREE.MeshBasicMaterial({
        color: sceneTheme().dangerHex,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const oversprayMesh = new THREE.Mesh(oversprayGeo, oversprayMat);
      oversprayMesh.userData.isOverspray = true;
      coverageLayer.add(oversprayMesh);
    }
  });
}

export function makeAimMarker(sprinkler, getZoneColorCb) {
  const group = new THREE.Group();
  const color = sprinkler.id === state.selectedId ? selectionHex() : (getZoneColorCb ? getZoneColorCb(sprinkler) : sceneTheme().headHex);
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.32,
    metalness: 0.1,
    emissive: color,
    emissiveIntensity: sprinkler.id === state.selectedId ? 0.18 : 0.08
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 12), material);
  shaft.position.x = 1.15;
  shaft.position.y = 1.18;
  shaft.rotation.z = Math.PI / 2;

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 18), material);
  tip.position.x = 2.42;
  tip.position.y = 1.18;
  tip.rotation.z = -Math.PI / 2;

  group.add(shaft, tip);
  group.rotation.y = -THREE.MathUtils.degToRad(normalizeAngle(sprinkler.direction));
  return group;
}

export function renderSprinklers(getZoneColorCb) {
  state.sprinklers.forEach((sprinkler) => {
    if (sprinkler.visible === false) return;
    const group = new THREE.Group();
    const baseMaterial = new THREE.MeshStandardMaterial({
      color: sprinkler.id === state.selectedId ? selectionHex() : (getZoneColorCb ? getZoneColorCb(sprinkler) : sceneTheme().headHex),
      roughness: 0.42,
      metalness: 0.18
    });
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.8, 0.7, 32), baseMaterial);
    head.position.y = 0.45;
    head.castShadow = true;

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 24, 14),
      new THREE.MeshStandardMaterial({ color: sceneTheme().handleHex, roughness: 0.18, transparent: true, opacity: 0.86 })
    );
    cap.position.y = 0.92;

    const aim = makeAimMarker(sprinkler, getZoneColorCb);
    group.add(head, cap, aim);
    group.position.set(sprinkler.x, 0.05, sprinkler.z);
    group.userData = { type: 'sprinkler', id: sprinkler.id };
    headsLayer.add(group);
  });
}

export function renderTrees() {
  state.trees.forEach((tree) => {
    if (tree.visible === false) return;
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.6, 3.2, 16),
      new THREE.MeshStandardMaterial({ color: sceneTheme().trunkHex, roughness: 0.72 })
    );
    trunk.position.y = 1.6;
    const foliage = new THREE.Mesh(
      new THREE.DodecahedronGeometry(2.4, 1),
      new THREE.MeshStandardMaterial({
        color: tree.id === state.selectedId ? selectionHex() : sceneTheme().foliageHex,
        roughness: 0.75
      })
    );
    foliage.position.y = 4.2;
    trunk.castShadow = true;
    foliage.castShadow = true;
    group.add(trunk, foliage);
    group.position.set(tree.x, 0, tree.z);
    group.userData = { type: 'tree', id: tree.id };
    treesLayer.add(group);
  });
}

export function renderTransformHandles(getSelectedRecordCb) {
  if (state.tool === 'calibrate') {
    const markerMaterial = new THREE.MeshStandardMaterial({
      color: sceneTheme().handleHex,
      emissive: sceneTheme().waterHex,
      emissiveIntensity: 0.3,
      roughness: 0.3
    });
    state.calibrationPoints.forEach((point) => {
      const marker = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.2, 10, 28), markerMaterial.clone());
      marker.rotation.x = Math.PI / 2;
      marker.position.set(point.x, 0.62, point.z);
      transformLayer.add(marker);
    });
    if (state.calibrationPoints.length === 2) {
      transformLayer.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(state.calibrationPoints.map(
          (point) => new THREE.Vector3(point.x, 0.6, point.z)
        )),
        new THREE.LineBasicMaterial({ color: sceneTheme().handleHex })
      ));
    }
    markerMaterial.dispose();
    return;
  }

  if (state.tool === 'boundary') {
    state.boundary.points.forEach((point, index) => {
      const selected = point.id === state.selectedId;
      const handle = new THREE.Mesh(
        new THREE.SphereGeometry(selected ? 0.85 : 0.68, 20, 14),
        new THREE.MeshStandardMaterial({
          color: selected ? selectionHex() : sceneTheme().handleHex,
          emissive: selected ? selectionHex() : sceneTheme().handleGlowHex,
          emissiveIntensity: selected ? 0.16 : 0.08,
          roughness: 0.35
        })
      );
      handle.position.set(point.x, 0.55, point.z);
      handle.castShadow = true;
      handle.userData = { type: 'boundaryPoint', id: point.id, index };
      transformLayer.add(handle);
    });
    return;
  }

  const selected = getSelectedRecordCb ? getSelectedRecordCb() : null;
  if (!selected || !['lawnArea', 'patio', 'house', 'path'].includes(selected.type)) return;
  const item = selected.item;
  if (item.visible === false || item.locked) return;
  const isPathStone = selected.type === 'path';
  const handleSize = isPathStone
    ? THREE.MathUtils.clamp(Math.min(item.width, item.depth) * 0.2, 0.38, 0.65)
    : 1.1;
  const corners = [
    { x: -item.width / 2, z: -item.depth / 2 },
    { x: item.width / 2, z: -item.depth / 2 },
    { x: item.width / 2, z: item.depth / 2 },
    { x: -item.width / 2, z: item.depth / 2 }
  ];
  const outline = corners.map((corner) => {
    const point = localToWorld(corner, item);
    return new THREE.Vector3(point.x, 0.52, point.z);
  });
  transformLayer.add(new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(outline),
    new THREE.LineBasicMaterial({ color: sceneTheme().handleHex })
  ));

  corners.forEach((corner, index) => {
    const point = localToWorld(corner, item);
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(handleSize, Math.min(0.7, handleSize), handleSize),
      new THREE.MeshStandardMaterial({ color: sceneTheme().handleHex, emissive: sceneTheme().handleGlowHex, emissiveIntensity: 0.12 })
    );
    handle.position.set(point.x, 0.62, point.z);
    handle.rotation.y = -THREE.MathUtils.degToRad(item.rotation || 0);
    handle.userData = { type: 'resizeHandle', id: item.id, corner: index };
    transformLayer.add(handle);
  });

  const rotationPoint = localToWorld({ x: 0, z: item.depth / 2 + (isPathStone ? 1.4 : 3) }, item);
  const frontPoint = localToWorld({ x: 0, z: item.depth / 2 }, item);
  const stem = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(frontPoint.x, 0.55, frontPoint.z),
      new THREE.Vector3(rotationPoint.x, 0.55, rotationPoint.z)
    ]),
    new THREE.LineBasicMaterial({ color: sceneTheme().handleHex })
  );
  const rotationHandle = new THREE.Mesh(
    new THREE.TorusGeometry(0.72, 0.18, 10, 24),
    new THREE.MeshStandardMaterial({ color: sceneTheme().handleHex, emissive: sceneTheme().waterHex, emissiveIntensity: 0.16 })
  );
  rotationHandle.rotation.x = Math.PI / 2;
  rotationHandle.position.set(rotationPoint.x, 0.62, rotationPoint.z);
  rotationHandle.userData = { type: 'rotateHandle', id: item.id };
  transformLayer.add(stem, rotationHandle);
}

export function renderPlan(deps = {}) {
  try {
    initSceneManager();
    clearLayer(coverageLayer);
    clearLayer(pipesLayer);
    clearLayer(headsLayer);
    clearLayer(patiosLayer);
    clearLayer(valvesLayer);
    clearLayer(lawnAreasLayer);
    clearLayer(treesLayer);
    clearLayer(housesLayer);
    clearLayer(pathLayer);
    clearLayer(dimensionsLayer);
    clearLayer(transformLayer);

    renderYard();
    renderReference(deps.updateReferenceControls);
    renderDimensions();
    renderLawnAreas();
    renderPatios();
    renderPathStones();
    renderHouses();
    renderValves();
    renderPipes();
    renderCoverage(deps.getZoneColor);
    renderSprinklers(deps.getZoneColor);
    renderTrees();
    renderTransformHandles(deps.getSelectedRecord);
    if (renderer && renderer.render) renderer.render(scene, camera);
  } catch (err) {
    console.error('Error during renderPlan execution:', err);
  }
  if (deps.updateStats) deps.updateStats();
  if (deps.updateZoneSummary) deps.updateZoneSummary();
  if (deps.updateSelectionPanel) deps.updateSelectionPanel();
}

export function getViewPoints() {
  const points = state.boundary.points.map(({ x, z }) => ({ x, z }));
  if (state.reference?.visible) {
    const halfWidth = state.reference.width / 2;
    const halfDepth = state.reference.depth / 2;
    [
      { x: -halfWidth, z: -halfDepth },
      { x: halfWidth, z: -halfDepth },
      { x: halfWidth, z: halfDepth },
      { x: -halfWidth, z: halfDepth }
    ].forEach((point) => points.push(localToWorld(point, state.reference)));
  }
  return points;
}

export let keepViewFitted = true;
export function setKeepViewFitted(val) { keepViewFitted = val; }

export function fitPropertyInView() {
  initSceneManager();
  const points = getViewPoints();
  const xs = points.map((point) => point.x);
  const zs = points.map((point) => point.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const deltaX = centerX - cameraTarget.x;
  const deltaZ = centerZ - cameraTarget.z;
  cameraTarget.set(centerX, 0, centerZ);
  camera.position.x += deltaX;
  camera.position.z += deltaZ;
  camera.lookAt(cameraTarget);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const projected = points.map((point) => new THREE.Vector3(point.x, 0, point.z).project(camera));
  const maxScreenExtent = projected.reduce(
    (maximum, point) => Math.max(maximum, Math.abs(point.x), Math.abs(point.y)),
    0.001
  );
  camera.zoom = THREE.MathUtils.clamp(0.7 / maxScreenExtent, 0.005, 8);
  camera.updateProjectionMatrix();
  keepViewFitted = true;
  updateZoomLevel();
  if (renderer && renderer.render) renderer.render(scene, camera);
}

export function updateZoomLevel() {
  const zoomLevel = document.querySelector('#zoomLevel');
  if (zoomLevel) zoomLevel.textContent = `${Math.round(camera.zoom * 100)}% zoom`;
}

export function changeZoom(multiplier, anchorEvent = null, getPointerWorldCb) {
  initSceneManager();
  const before = anchorEvent && getPointerWorldCb ? getPointerWorldCb(anchorEvent, false) : null;
  camera.zoom = THREE.MathUtils.clamp(camera.zoom * multiplier, 0.005, 12);
  camera.updateProjectionMatrix();
  keepViewFitted = false;
  updateZoomLevel();
  if (!before || !anchorEvent || !getPointerWorldCb) return;
  const after = getPointerWorldCb(anchorEvent, false);
  const deltaX = before.x - after.x;
  const deltaZ = before.z - after.z;
  camera.position.x += deltaX;
  camera.position.z += deltaZ;
  cameraTarget.x += deltaX;
  cameraTarget.z += deltaZ;
  camera.lookAt(cameraTarget);
}

export function markCameraAsCustom() {
  initSceneManager();
  keepViewFitted = false;
  const targetCanvas = canvas || document.querySelector('#yardCanvas');
  if (targetCanvas) targetCanvas.dataset.cameraPreset = 'custom';
  document.querySelectorAll('[data-camera-preset]').forEach((button) => button.classList.remove('is-active'));
}

export function setCameraPreset(preset, shouldFit = true) {
  initSceneManager();
  const offsets = {
    left: new THREE.Vector3(-55, 68, 58),
    right: new THREE.Vector3(55, 68, 58),
    top: new THREE.Vector3(0, 105, 0.01)
  };
  const offset = offsets[preset] || offsets.right;
  camera.up.set(0, 1, 0);
  camera.position.copy(cameraTarget).add(offset);
  camera.lookAt(cameraTarget);
  if (orbitControls && orbitControls.update) orbitControls.update();
  document.querySelectorAll('[data-camera-preset]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.cameraPreset === preset);
  });
  const targetCanvas = canvas || document.querySelector('#yardCanvas');
  if (targetCanvas) targetCanvas.dataset.cameraPreset = preset;
  if (shouldFit) fitPropertyInView();
}

export function panCameraByScreen(horizontal, vertical) {
  initSceneManager();
  camera.updateMatrixWorld(true);
  const screenRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const screenUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  screenRight.y = 0;
  screenUp.y = 0;
  if (screenRight.lengthSq() < 0.0001) screenRight.set(1, 0, 0);
  if (screenUp.lengthSq() < 0.0001) screenUp.set(0, 0, -1);
  screenRight.normalize();
  screenUp.normalize();

  const step = THREE.MathUtils.clamp(
    Math.max(yard.width, yard.depth) * 0.04 / Math.max(camera.zoom, 0.01),
    1,
    40
  );
  const movement = screenRight.multiplyScalar(horizontal * step).add(screenUp.multiplyScalar(vertical * step));
  camera.position.add(movement);
  cameraTarget.add(movement);
  camera.lookAt(cameraTarget);
  markCameraAsCustom();
}

export function orbitCamera(deltaTheta, deltaPhi = 0) {
  initSceneManager();
  const offset = camera.position.clone().sub(cameraTarget);
  const spherical = new THREE.Spherical().setFromVector3(offset);
  spherical.theta += deltaTheta;
  spherical.phi = THREE.MathUtils.clamp(
    spherical.phi + deltaPhi,
    orbitControls ? orbitControls.minPolarAngle : 0.1,
    orbitControls ? orbitControls.maxPolarAngle : 1.4
  );
  camera.up.set(0, 1, 0);
  camera.position.copy(cameraTarget).add(new THREE.Vector3().setFromSpherical(spherical));
  camera.lookAt(cameraTarget);
  if (orbitControls && orbitControls.update) orbitControls.update();
  markCameraAsCustom();
}

export function orbitCameraByPixels(deltaX, deltaY) {
  orbitCamera(-deltaX * 0.008, deltaY * 0.006);
}

export function getIdleCanvasCursor() {
  if (isSpacePressed || ['reference', 'pan', 'orbit'].includes(state.tool)) return 'grab';
  return state.tool === 'select' ? 'default' : 'crosshair';
}

export function resize() {
  initSceneManager();
  const targetCanvas = canvas || document.querySelector('#yardCanvas');
  if (!targetCanvas) return;
  const parent = targetCanvas.parentElement;
  const rect = parent ? parent.getBoundingClientRect() : { width: 800, height: 600 };
  const width = rect.width || parent?.clientWidth || 800;
  const height = rect.height || parent?.clientHeight || 600;
  if (renderer && renderer.setSize) renderer.setSize(width, height);
  const aspect = width / height;
  const viewHeight = 54;
  camera.left = (viewHeight * aspect) / -2;
  camera.right = (viewHeight * aspect) / 2;
  camera.top = viewHeight / 2;
  camera.bottom = viewHeight / -2;
  camera.updateProjectionMatrix();
  if (keepViewFitted && state.boundary) fitPropertyInView();
  if (renderer && renderer.render) renderer.render(scene, camera);
}

export function animate(time) {
  initSceneManager();
  requestAnimationFrame(animate);
  if (orbitControls && orbitControls.enabled) orbitControls.update();

  dimensionsLayer.children.forEach((object) => {
    if (object.userData.dimensionLabel) {
      object.scale.set(
        object.userData.dimensionBaseWidth / camera.zoom,
        object.userData.dimensionBaseHeight / camera.zoom,
        1
      );
    }
  });

  const isSimulating = simulationState.isSimulating;
  pipesLayer.children.forEach((mesh, index) => {
    if (mesh.material) {
      if (isSimulating) {
        mesh.material.emissive.setHex(sceneTheme().waterHex);
        mesh.material.emissiveIntensity = 0.3 + Math.sin(time * 0.01 + index * 0.5) * 0.25;
      } else {
        mesh.material.emissive.setHex(0x000000);
        mesh.material.emissiveIntensity = 0;
      }
    }
  });

  coverageLayer.children.forEach((mesh, index) => {
    if (mesh.userData.isOverspray) {
      mesh.material.opacity = 0.45 + Math.sin(time * 0.005 + index) * 0.08;
    } else if (isSimulating) {
      mesh.material.opacity = 0.35 + Math.sin(time * 0.01 + index) * 0.15;
    } else {
      mesh.material.opacity = (state.view === 'coverage' ? 0.28 : 0.18) + Math.sin(time * 0.002 + index) * 0.025;
    }
  });

  if (renderer && renderer.render) renderer.render(scene, camera);
}
