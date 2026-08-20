import * as THREE from 'three';
import {
  calculatePipeLength,
  calculateCalibrationScale,
  findNearestSegment,
  normalizeAngle,
  worldToLocal
} from './planner.js';
import { generateStarterLayout } from './layout-generator.js';
import {
  normalizeSprinklerHeadType
} from './catalog.js';
import { normalizeSupply } from './hydraulics.js';
import {
  maximumProjectFileBytes,
  parseProjectFile
} from './plan-file.js';
import { createBlueprintSvg, makeBlueprintFilename } from './blueprint-export.js';
import {
  buildGeocodeUrl,
  composeMosaic,
  editorLayerIndexUrl,
  findLocalImagery,
  getMapSource,
  mapContextMargin,
  parseGeocodeResponse,
  planMosaic,
  registerDiscoveredSource,
  shortenPlaceLabel
} from './map-import.js';
import {
  getNearestNode,
  getNextLawnAreaNumber,
  getNextPathStoneNumber,
  getNextValveNumber,
  getSelectedRecord,
  getSprinklerZoneColor,
  getZoneStats,
  isSpacePressed,
  legacyStorageKeys,
  makeProjectFileContents,
  makeSprinklerData,
  referenceAssets,
  restore,
  seedPlan,
  serializePlan,
  setSpacePressed,
  snapshot,
  state,
  simulationState,
  storageKey,
  yard
} from './plan-state.js';
import {
  applySceneTheme,
  camera,
  cameraTarget,
  canvas,
  changeZoom,
  coverageLayer,
  fitPropertyInView,
  getIdleCanvasCursor,
  gridLayer,
  headsLayer,
  housesLayer,
  intersection,
  lawnAreasLayer,
  markCameraAsCustom,
  orbitCamera,
  orbitCameraByPixels,
  orbitControls,
  panCameraByScreen,
  pathLayer,
  patiosLayer,
  pipesLayer,
  pointer,
  raycaster,
  referenceLayer,
  renderPlan,
  resize,
  setCameraPreset,
  setKeepViewFitted,
  transformLayer,
  treesLayer,
  valvesLayer,
  yardLayer,
  yardPlane
} from './scene-manager.js';
import {
  applyPropertySizeButton,
  arcInput,
  calibrationDistance,
  deleteSelectionButton,
  directionInput,
  downloadBlueprintButton,
  downloadProjectButton,
  fitScreenButton,
  fitViewButton,
  flowInput,
  headCatalogInput,
  lockReferenceInput,
  modePill,
  openProjectButton,
  mapResults,
  mapSearchButton,
  mapSearchForm,
  mapSearchInput,
  mapSearchStatus,
  mapSourceSelect,
  projectUpload,
  propertyDepth,
  propertyWidth,
  radiusInput,
  referenceDepth,
  referenceOpacity,
  referenceRotation,
  referenceUpload,
  referenceWidth,
  removeReferenceButton,
  selectedDepth,
  selectedLocked,
  selectedName,
  selectedRotation,
  selectedRotationValue,
  selectedVisible,
  selectedWidth,
  selectedX,
  selectedZ,
  showCoverageInput,
  showDimensionsInput,
  showGridInput,
  showReferenceInput,
  showToast,
  firstYardAction,
  firstYardCard,
  firstYardDismiss,
  getLatestScore,
  layoutDeltaGrid,
  layoutReveal,
  layoutRevealClose,
  layoutRevealSummary,
  supplyMainlineFeetInput,
  supplyMeasuredFlowInput,
  supplyPipeSizeInput,
  supplyStaticPressureInput,
  startCalibrationButton,
  syncInputs,
  toolHint,
  updateCoverageOutputs,
  updateHeadCatalogSelection,
  updateReferenceControls,
  updateSelectedElementState,
  updateSelectedFromFields,
  updateSelectedSprinklerValve,
  updateSelectedValve,
  updateSelectionPanel,
  updateStats,
  updateZoneSummary,
  zoomInButton,
  zoomOutButton,
  selectedValve,
  selectedValvePipeSize,
  selectedValveRunTime,
  simPlay,
  simNext,
  simZoneName,
  simProgressFill,
  simLiveFlow,
  initTheme
} from './ui-bindings.js';

export function runRenderPlan() {
  renderPlan({
    updateReferenceControls,
    getZoneColor: getSprinklerZoneColor,
    getSelectedRecord,
    updateStats: () => {
      updateStats(selectObject, setTool);
      updateFirstYardGuide();
    },
    updateZoneSummary,
    updateSelectionPanel
  });
}

function updateFirstYardGuide() {
  if (!firstYardCard || firstYardCard.hidden) return;
  const lawnDone = state.lawnAreas.some((area) => area.visible !== false);
  const supplyDone = Number(state.supply?.measuredFlow) > 0;
  const layoutDone = state.sprinklers.length > 0;
  const steps = { lawn: lawnDone, supply: supplyDone, layout: layoutDone };
  document.querySelectorAll('#firstYardSteps [data-step]').forEach((step) => {
    step.classList.toggle('is-complete', Boolean(steps[step.dataset.step]));
  });
  if (layoutDone) {
    firstYardCard.querySelector('#firstYardTitle').textContent = 'Your plan is taking shape.';
    firstYardCard.querySelector('#firstYardCopy').textContent = 'Use Coverage to see how evenly the lawn is watered, then refine anything that needs your judgment.';
    firstYardAction.textContent = 'See coverage';
  }
}

function metric(label, value) {
  return `<div class="layout-delta"><span>${label}</span><strong>${value}</strong></div>`;
}

function showLayoutReveal(before, generated) {
  if (!layoutReveal || !generated.sprinklers.length) return;
  const score = generated.score?.status === 'rated' ? generated.score : null;
  const beforeScore = before?.status === 'rated' ? before : null;
  const scoreCopy = score ? `${beforeScore ? `${beforeScore.score} → ` : ''}${score.score} plan score` : 'Editable draft ready';
  layoutRevealSummary.textContent = `${scoreCopy}. Tune it freely—every object remains editable.`;
  const dry = score ? `${Math.round(score.coverage.percentages.dry)}% dry turf` : 'Coverage pending';
  const beforeDry = beforeScore ? `${Math.round(beforeScore.coverage.percentages.dry)}% → ` : '';
  const pipeFeet = Math.round(calculatePipeLength([...generated.sprinklers, ...generated.valves], generated.pipes));
  layoutDeltaGrid.innerHTML = [
    metric('Plan review', score ? `${score.score}/100` : 'Ready to inspect'),
    metric('Coverage', `${beforeDry}${dry}`),
    metric('Zones', `${generated.valves.length}`),
    metric('Heads / pipe', `${generated.sprinklers.length} / ${pipeFeet} ft`)
  ].join('');
  layoutReveal.hidden = false;
  layoutRevealClose.focus();
}

export function clampToYard(point) {
  const halfWidth = yard.width / 2 - 1;
  const halfDepth = yard.depth / 2 - 1;
  return {
    x: THREE.MathUtils.clamp(Math.round(point.x), -halfWidth, halfWidth),
    z: THREE.MathUtils.clamp(Math.round(point.z), -halfDepth, halfDepth)
  };
}

export function getPointerWorld(event, shouldClamp = true) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  raycaster.ray.intersectPlane(yardPlane, intersection);
  if (!shouldClamp) return { x: intersection.x, z: intersection.z };
  return clampToYard(intersection);
}

export function getObjectUnderPointer(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(
    [transformLayer, headsLayer, pipesLayer, valvesLayer, housesLayer, pathLayer, patiosLayer, lawnAreasLayer, treesLayer, referenceLayer, yardLayer],
    true
  );
  return hits.find((hit) => hit.object.parent?.userData?.id || hit.object.userData?.id);
}

export function getHitData(event) {
  const hit = getObjectUnderPointer(event);
  if (!hit) return null;
  const userData = hit.object.parent?.userData?.id ? hit.object.parent.userData : hit.object.userData;
  return userData?.id ? userData : null;
}

export function selectObject(id) {
  state.selectedId = id;
  const selected = state.sprinklers.find((sprinkler) => sprinkler.id === id);
  if (selected) {
    headCatalogInput.value = normalizeSprinklerHeadType(selected.headType);
    updateCoverageOutputs();
    radiusInput.value = selected.radius;
    arcInput.value = selected.arc;
    directionInput.value = normalizeAngle(selected.direction);
    flowInput.value = selected.flow;
    updateCoverageOutputs();
  }
  runRenderPlan();
}

export function moveSelectedTo(point) {
  const selected = getSelectedRecord();
  if (!selected || selected.type === 'pipe' || selected.item.locked) return;

  selected.item.x = point.x;
  selected.item.z = point.z;
  runRenderPlan();
}

export function handleCanvasClick(event) {
  if (state.drag?.didMove) return;

  const hit = getHitData(event);
  if (state.tool === 'calibrate') {
    if (!state.reference?.visible) {
      showToast('Show the site reference before calibrating it.');
      return;
    }
    const point = getPointerWorld(event, false);
    const localPoint = worldToLocal(point, state.reference);
    if (Math.abs(localPoint.x) > state.reference.width / 2 || Math.abs(localPoint.z) > state.reference.depth / 2) {
      showToast('Click directly on the reference image.');
      return;
    }
    state.calibrationPoints.push(point);
    if (state.calibrationPoints.length === 1) {
      modePill.textContent = 'Scale calibration: click the second end of the known distance.';
      runRenderPlan();
      return;
    }

    const [start, end] = state.calibrationPoints;
    const knownDistance = Number(calibrationDistance.value);
    const scale = calculateCalibrationScale(knownDistance, start, end);
    if (!scale) {
      state.calibrationPoints = [];
      runRenderPlan();
      showToast('Choose two distinct points and a valid distance.');
      return;
    }
    state.reference.width = THREE.MathUtils.clamp(state.reference.width * scale, 5, 1000);
    state.reference.depth = THREE.MathUtils.clamp(state.reference.depth * scale, 5, 1000);
    state.calibrationPoints = [];
    setTool('reference');
    showToast(`Reference calibrated to ${knownDistance} ft.`);
    return;
  }

  if (state.tool === 'boundary') {
    if (hit?.type === 'boundaryPoint') {
      selectObject(hit.id);
      return;
    }

    const point = getPointerWorld(event);
    const segment = findNearestSegment(state.boundary.points, point);
    if (!segment || segment.distance > 5) return;
    snapshot();
    const boundaryPoint = {
      id: crypto.randomUUID(),
      x: Math.round(segment.point.x),
      z: Math.round(segment.point.z)
    };
    state.boundary.points.splice(segment.index + 1, 0, boundaryPoint);
    state.selectedId = boundaryPoint.id;
    runRenderPlan();
    showToast('Boundary point added. Drag it to shape the lot.');
    return;
  }

  if (state.tool === 'select') {
    selectObject(['resizeHandle', 'rotateHandle'].includes(hit?.type) ? hit.id : hit?.id || null);
    return;
  }

  if (state.tool === 'reference') return;
  if (state.tool === 'pan') return;
  if (state.tool === 'orbit') return;

  const point = getPointerWorld(event);
  snapshot();

  if (state.tool === 'sprinkler') {
    const sprinkler = makeSprinklerData(
      point.x,
      point.z,
      Number(radiusInput.value),
      Number(arcInput.value),
      Number(flowInput.value),
      undefined,
      Number(directionInput.value),
      headCatalogInput.value
    );
    state.sprinklers.push(sprinkler);
    state.selectedId = sprinkler.id;
  }

  if (state.tool === 'pipe') {
    const nearest = getNearestNode(point);
    if (nearest && !state.pipeStartId) {
      state.pipeStartId = nearest.id;
      state.selectedId = nearest.id;
    } else if (nearest && nearest.id !== state.pipeStartId) {
      state.pipes.push({ id: crypto.randomUUID(), from: state.pipeStartId, to: nearest.id });
      state.selectedId = nearest.id;
      state.pipeStartId = nearest.id;
    }
  }

  if (state.tool === 'valve') {
    const valve = {
      id: crypto.randomUUID(),
      x: point.x,
      z: point.z,
      pipeSize: '1',
      runTime: 15,
      maxFlow: 13,
      name: `Valve ${getNextValveNumber()}`
    };
    state.valves.push(valve);
    state.selectedId = valve.id;
  }

  if (state.tool === 'lawnArea') {
    const lawnArea = {
      id: crypto.randomUUID(),
      x: point.x,
      z: point.z,
      width: 12,
      depth: 8,
      rotation: 0,
      name: `Lawn area ${getNextLawnAreaNumber()}`
    };
    state.lawnAreas.push(lawnArea);
    state.selectedId = lawnArea.id;
  }

  if (state.tool === 'patio') {
    state.patios.push({ id: crypto.randomUUID(), x: point.x, z: point.z, width: 12, depth: 8, rotation: 0, name: `Patio ${state.patios.length + 1}` });
  }

  if (state.tool === 'path') {
    const stone = {
      id: crypto.randomUUID(),
      x: point.x,
      z: point.z,
      width: 2.9,
      depth: 2.7,
      rotation: 0,
      name: `Path stone ${getNextPathStoneNumber()}`
    };
    state.pathStones.push(stone);
    state.selectedId = stone.id;
  }

  if (state.tool === 'tree') {
    state.trees.push({ id: crypto.randomUUID(), x: point.x, z: point.z, name: `Tree ${state.trees.length + 1}` });
  }

  runRenderPlan();
}

export function handlePointerDown(event) {
  const wantsOrbit = event.button === 2;
  if (wantsOrbit) {
    event.preventDefault();
    event.stopImmediatePropagation();
    canvas.setPointerCapture(event.pointerId);
    state.drag = {
      pointerId: event.pointerId,
      mode: 'cameraOrbit',
      lastX: event.clientX,
      lastY: event.clientY,
      didMove: false
    };
    canvas.style.cursor = 'grabbing';
    return;
  }

  const wantsPan = event.button === 1 || (event.button === 0 && (state.tool === 'pan' || isSpacePressed));
  if (wantsPan) {
    event.preventDefault();
    event.stopImmediatePropagation();
    canvas.setPointerCapture(event.pointerId);
    state.drag = {
      pointerId: event.pointerId,
      mode: 'pan',
      anchor: getPointerWorld(event, false),
      didMove: false
    };
    canvas.style.cursor = 'grabbing';
    return;
  }

  if (event.button !== 0 || !['select', 'boundary', 'reference'].includes(state.tool)) return;

  if (state.tool === 'reference') {
    if (!state.reference || state.reference.locked) {
      if (state.reference?.locked) showToast('Unlock the reference before moving it.');
      return;
    }
    const point = getPointerWorld(event, false);
    const localPoint = worldToLocal(point, state.reference);
    if (Math.abs(localPoint.x) > state.reference.width / 2 || Math.abs(localPoint.z) > state.reference.depth / 2) return;
    selectObject(state.reference.id);
    canvas.setPointerCapture(event.pointerId);
    snapshot();
    state.drag = {
      pointerId: event.pointerId,
      id: state.reference.id,
      mode: 'reference',
      offsetX: point.x - state.reference.x,
      offsetZ: point.z - state.reference.z,
      didMove: false
    };
    return;
  }

  const hit = getHitData(event);
  if (!hit) return;

  selectObject(hit.id);
  const selected = getSelectedRecord();
  if (!selected || ['pipe', 'boundary'].includes(selected.type)) return;
  if (selected.item.locked) {
    showToast('That element is locked. Unlock it in Selection before moving it.');
    return;
  }

  canvas.setPointerCapture(event.pointerId);
  snapshot();
  state.drag = {
    pointerId: event.pointerId,
    id: hit.id,
    mode: hit.type === 'resizeHandle'
      ? 'resize'
      : hit.type === 'rotateHandle'
        ? 'rotate'
        : hit.type === 'boundaryPoint'
          ? 'boundary'
          : 'move',
    didMove: false
  };
}

export function handlePointerMove(event) {
  if (!state.drag || event.pointerId !== state.drag.pointerId) return;
  state.drag.didMove = true;
  if (state.drag.mode === 'cameraOrbit') {
    orbitCameraByPixels(event.clientX - state.drag.lastX, event.clientY - state.drag.lastY);
    state.drag.lastX = event.clientX;
    state.drag.lastY = event.clientY;
    return;
  }
  if (state.drag.mode === 'pan') {
    const point = getPointerWorld(event, false);
    const deltaX = state.drag.anchor.x - point.x;
    const deltaZ = state.drag.anchor.z - point.z;
    camera.position.x += deltaX;
    camera.position.z += deltaZ;
    cameraTarget.x += deltaX;
    cameraTarget.z += deltaZ;
    camera.lookAt(cameraTarget);
    setKeepViewFitted(false);
    return;
  }

  const point = getPointerWorld(event, !['reference', 'boundary'].includes(state.drag.mode));
  const selected = getSelectedRecord();
  if (!selected) return;

  if (state.drag.mode === 'reference' && selected.type === 'reference') {
    selected.item.x = point.x - state.drag.offsetX;
    selected.item.z = point.z - state.drag.offsetZ;
    runRenderPlan();
    return;
  }

  if (state.drag.mode === 'resize' && ['lawnArea', 'patio', 'house', 'path'].includes(selected.type)) {
    const local = worldToLocal(point, selected.item);
    selected.item.width = THREE.MathUtils.clamp(Math.round(Math.abs(local.x) * 2), 2, yard.width);
    selected.item.depth = THREE.MathUtils.clamp(Math.round(Math.abs(local.z) * 2), 2, yard.depth);
    runRenderPlan();
    return;
  }

  if (state.drag.mode === 'rotate' && ['lawnArea', 'patio', 'house', 'path'].includes(selected.type)) {
    const dx = point.x - selected.item.x;
    const dz = point.z - selected.item.z;
    selected.item.rotation = normalizeAngle(Math.round(THREE.MathUtils.radToDeg(Math.atan2(-dx, dz)) / 5) * 5);
    runRenderPlan();
    return;
  }

  moveSelectedTo(point);
}

export function handlePointerUp(event) {
  if (!state.drag || event.pointerId !== state.drag.pointerId) return;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  if (state.drag.didMove && !['pan', 'cameraOrbit'].includes(state.drag.mode)) showToast('Plan updated.');
  if (['pan', 'cameraOrbit'].includes(state.drag.mode)) canvas.style.cursor = getIdleCanvasCursor();
  window.setTimeout(() => {
    state.drag = null;
  }, 0);
}



export function deleteSelection() {
  const selected = getSelectedRecord();
  if (!selected) return;
  if (selected.item.locked) {
    showToast('Unlock this element before deleting it.');
    return;
  }

  snapshot();
  if (selected.type === 'sprinkler') {
    state.sprinklers = state.sprinklers.filter((sprinkler) => sprinkler.id !== selected.item.id);
    state.pipes = state.pipes.filter((pipe) => pipe.from !== selected.item.id && pipe.to !== selected.item.id);
  } else if (selected.type === 'pipe') {
    state.pipes = state.pipes.filter((pipe) => pipe.id !== selected.item.id);
  } else if (selected.type === 'valve') {
    state.valves = state.valves.filter((valve) => valve.id !== selected.item.id);
    // Heads keep their own assignment, so clear the ones pointing at this valve.
    state.sprinklers.forEach((sprinkler) => {
      if (sprinkler.valveId === selected.item.id) sprinkler.valveId = null;
    });
  } else if (selected.type === 'lawnArea') {
    state.lawnAreas = state.lawnAreas.filter((area) => area.id !== selected.item.id);
  } else if (selected.type === 'patio') {
    state.patios = state.patios.filter((patio) => patio.id !== selected.item.id);
  } else if (selected.type === 'path') {
    state.pathStones = state.pathStones.filter((stone) => stone.id !== selected.item.id);
  } else if (selected.type === 'tree') {
    state.trees = state.trees.filter((tree) => tree.id !== selected.item.id);
  } else if (selected.type === 'house') {
    state.houses = state.houses.filter((house) => house.id !== selected.item.id);
  } else if (selected.type === 'boundaryPoint' && state.boundary.points.length > 3) {
    state.boundary.points = state.boundary.points.filter((point) => point.id !== selected.item.id);
  } else if (selected.type === 'reference') {
    removeReference();
    return;
  }

  state.selectedId = null;
  runRenderPlan();
}

export function savePlan() {
  try {
    localStorage.setItem(storageKey, serializePlan());
    document.querySelector('#savePlan').classList.add('is-confirmed');
    window.setTimeout(() => document.querySelector('#savePlan').classList.remove('is-confirmed'), 900);
    showToast('Plan and site reference saved to this browser.');
  } catch (error) {
    console.error('Unable to save plan', error);
    showToast('The reference image is too large to save. Try a smaller screenshot.');
  }
}

export function downloadProjectFile() {
  try {
    const contents = makeProjectFileContents();
    const blob = new Blob([contents], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = `sprinkler-plan-${date}.sprinkler-plan`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast('Project file downloaded to your computer.');
  } catch (error) {
    console.error('Unable to download project file', error);
    showToast('The project file could not be created.');
  }
}

export function downloadBlueprint() {
  try {
    const exportedAt = new Date();
    const plan = JSON.parse(serializePlan(false));
    const title = document.querySelector('.project-title h2')?.textContent?.trim() || 'Sprinkler Plan';
    const contents = createBlueprintSvg(plan, { title, exportedAt });
    const blob = new Blob([contents], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = makeBlueprintFilename(exportedAt);
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast('Dimensioned blueprint downloaded. Print it at 100% on 11 × 17 in paper.');
  } catch (error) {
    console.error('Unable to download blueprint', error);
    showToast('The dimensioned blueprint could not be created.');
  }
}

export async function openProjectFile(file) {
  if (!file) return;
  if (file.size > maximumProjectFileBytes) {
    showToast('That project is larger than the 25 MB import limit.');
    projectUpload.value = '';
    return;
  }

  const previousPlan = serializePlan();
  try {
    const plan = parseProjectFile(await file.text());
    snapshot();
    try {
      restore(JSON.stringify(plan), runRenderPlan);
    } catch (error) {
      restore(previousPlan, runRenderPlan);
      throw error;
    }
    fitPropertyInView();
    rehydrateMapReference();
    try {
      localStorage.setItem(storageKey, serializePlan());
      showToast('Project file opened and saved to this browser.');
    } catch (error) {
      console.error('Unable to save imported project in browser storage', error);
      showToast('Project opened, but its image is too large for browser storage.');
    }
  } catch (error) {
    console.error('Unable to open project file', error);
    showToast(error.message || 'That project file could not be opened.');
  } finally {
    projectUpload.value = '';
  }
}

export function loadPlan() {
  const saved = localStorage.getItem(storageKey)
    || legacyStorageKeys.map((key) => localStorage.getItem(key)).find(Boolean);
  if (!saved) {
    showToast('No saved plan found yet.');
    return;
  }
  try {
    snapshot();
    restore(saved, runRenderPlan);
    fitPropertyInView();
    rehydrateMapReference();
    showToast('Saved plan loaded.');
  } catch (error) {
    console.error('Unable to load plan', error);
    showToast('That saved plan could not be loaded.');
  }
}

export function resetPlan() {
  snapshot();
  seedPlan();
  runRenderPlan();
  fitPropertyInView();
  showToast('Starter plan restored.');
}

export function applyPropertySize() {
  const width = THREE.MathUtils.clamp(Number(propertyWidth.value) || 10, 10, 1000);
  const depth = THREE.MathUtils.clamp(Number(propertyDepth.value) || 10, 10, 1000);
  snapshot();
  yard.width = width;
  yard.depth = depth;
  state.boundary.points = [
    { id: crypto.randomUUID(), x: -width / 2, z: -depth / 2 },
    { id: crypto.randomUUID(), x: width / 2, z: -depth / 2 },
    { id: crypto.randomUUID(), x: width / 2, z: depth / 2 },
    { id: crypto.randomUUID(), x: -width / 2, z: depth / 2 }
  ];
  state.selectedId = null;
  runRenderPlan();
  fitPropertyInView();
  showToast(`Property set to ${width} × ${depth} ft.`);
}

export async function prepareReferenceImage(file) {
  if (!file?.type.startsWith('image/')) throw new Error('Choose a PNG, JPEG, or WebP image.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose an image smaller than 20 MB.');

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Choose a PNG, JPEG, or WebP image.'));
      image.src = objectUrl;
    });
    const maxDimension = 1600;
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const imageCanvas = document.createElement('canvas');
    imageCanvas.width = width;
    imageCanvas.height = height;
    const context = imageCanvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    let dataUrl = imageCanvas.toDataURL('image/jpeg', 0.82);
    if (dataUrl.length > 3_200_000) dataUrl = imageCanvas.toDataURL('image/jpeg', 0.62);
    return { dataUrl, aspect: image.naturalWidth / image.naturalHeight };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function importReference(file) {
  try {
    const prepared = await prepareReferenceImage(file);
    snapshot();
    const assetId = crypto.randomUUID();
    referenceAssets.set(assetId, prepared.dataUrl);
    let width = yard.width;
    let depth = width / prepared.aspect;
    if (depth > yard.depth) {
      depth = yard.depth;
      width = depth * prepared.aspect;
    }
    state.reference = {
      id: crypto.randomUUID(),
      assetId,
      name: file.name.replace(/\.[^.]+$/, '') || 'Site reference',
      x: 0,
      z: 0,
      width,
      depth,
      aspect: prepared.aspect,
      rotation: 0,
      opacity: 0.72,
      visible: true,
      locked: false,
      source: 'local',
      attribution: '',
      geo: null
    };
    setTool('reference');
    fitPropertyInView();
    showToast('Reference imported. Calibrate a known distance before planning.');
  } catch (error) {
    console.error('Unable to import reference image', error);
    showToast(error.message || 'That image could not be imported.');
  } finally {
    referenceUpload.value = '';
  }
}

let mapSearchInFlight = false;

function setMapSearchStatus(message, { busy = false } = {}) {
  mapSearchStatus.hidden = !message;
  mapSearchStatus.textContent = message || '';
  mapSearchButton.disabled = busy;
  mapSearchInput.setAttribute('aria-busy', busy ? 'true' : 'false');
}

function clearMapResults() {
  mapResults.innerHTML = '';
  mapResults.hidden = true;
}

/**
 * Look an address up through Nominatim.
 *
 * Their usage policy caps automated traffic at roughly one request per second, so
 * this only ever runs on an explicit submit rather than on each keystroke.
 */
export async function searchMapAddress(query) {
  const trimmed = query.trim();
  if (trimmed.length < 3) {
    setMapSearchStatus('Enter at least three characters to search.');
    return;
  }
  if (mapSearchInFlight) return;

  mapSearchInFlight = true;
  clearMapResults();
  setMapSearchStatus('Searching for that address…', { busy: true });

  try {
    const response = await fetch(buildGeocodeUrl(trimmed), {
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error(`Geocoder responded with ${response.status}`);
    const matches = parseGeocodeResponse(await response.json());

    if (!matches.length) {
      setMapSearchStatus('No match for that address. Try adding the city and state.');
      return;
    }
    setMapSearchStatus('');
    renderMapResults(matches);
  } catch (error) {
    console.error('Address search failed', error);
    setMapSearchStatus('Address lookup is unavailable right now. Check your connection or import an image instead.');
  } finally {
    mapSearchInFlight = false;
    mapSearchButton.disabled = false;
    mapSearchInput.setAttribute('aria-busy', 'false');
  }
}

function renderMapResults(matches) {
  mapResults.innerHTML = '';
  matches.forEach((match) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-result';
    button.textContent = match.label;
    button.title = match.label;
    button.addEventListener('click', async () => {
      clearMapResults();
      // Prefer county imagery when the index publishes some for this address.
      await findSharperImagery(match);
      importMapReference(match);
    });
    item.append(button);
    mapResults.append(item);
  });
  mapResults.hidden = false;
}

let editorLayerIndexPromise = null;

/** Fetch the imagery index once per session; it is several megabytes. */
function loadEditorLayerIndex() {
  if (!editorLayerIndexPromise) {
    editorLayerIndexPromise = fetch(editorLayerIndexUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Imagery index responded with ${response.status}`);
        return response.json();
      })
      .catch((error) => {
        editorLayerIndexPromise = null;
        throw error;
      });
  }
  return editorLayerIndexPromise;
}

/**
 * Offer sharper local imagery for a located address.
 *
 * Nationwide basemaps stop around 0.38 ft per pixel, but many US counties publish
 * their own orthoimagery at several times that detail. The Editor Layer Index
 * helps discover them, but only explicitly reusable public imagery is eligible.
 */
export async function findSharperImagery(match) {
  setMapSearchStatus('Looking for higher-resolution local imagery…', { busy: true });
  try {
    const index = await loadEditorLayerIndex();
    const candidates = findLocalImagery(index, match.longitude, match.latitude);
    if (!candidates.length) {
      setMapSearchStatus('No sharper local imagery is published for that address.');
      return null;
    }
    const source = registerDiscoveredSource(candidates[0]);
    if (![...mapSourceSelect.options].some((option) => option.value === source.id)) {
      const option = document.createElement('option');
      option.value = source.id;
      option.textContent = `${source.label} — local, sharpest`;
      mapSourceSelect.prepend(option);
    }
    mapSourceSelect.value = source.id;
    setMapSearchStatus('');
    return source;
  } catch (error) {
    console.error('Imagery index lookup failed', error);
    setMapSearchStatus('Could not reach the imagery index. Using the standard basemap.');
    return null;
  }
}

/**
 * Fetch aerial imagery for a located property and install it as the site reference.
 *
 * The mosaic is cut to the property extent at a known ground resolution, so the
 * underlay lands already scaled and north-aligned — no calibration pass needed.
 */
export async function importMapReference(match, { silent = false } = {}) {
  const sourceId = mapSourceSelect.value;
  const source = getMapSource(sourceId);
  const widthFeet = yard.width * mapContextMargin;
  const depthFeet = yard.depth * mapContextMargin;

  if (!silent) setMapSearchStatus(`Fetching ${source.label}…`, { busy: true });

  try {
    const mosaicPlan = planMosaic({
      latitude: match.latitude,
      longitude: match.longitude,
      widthFeet,
      depthFeet,
      sourceId
    });
    const composed = await composeMosaic(mosaicPlan);

    snapshot();
    const assetId = crypto.randomUUID();
    referenceAssets.set(assetId, composed.dataUrl);
    state.reference = {
      id: crypto.randomUUID(),
      assetId,
      name: shortenPlaceLabel(match.label) || 'Map reference',
      x: 0,
      z: 0,
      width: widthFeet,
      depth: depthFeet,
      aspect: widthFeet / depthFeet,
      rotation: 0,
      opacity: 0.85,
      visible: true,
      locked: false,
      source: source.id,
      attribution: source.attribution,
      geo: {
        latitude: match.latitude,
        longitude: match.longitude,
        zoom: mosaicPlan.zoom,
        feetPerPixel: mosaicPlan.feetPerPixel,
        label: match.label,
        detailDescription: source.detailDescription || '',
        licenseUrl: source.licenseUrl || ''
      }
    };

    setTool('reference');
    fitPropertyInView();
    setMapSearchStatus('');
    mapSearchInput.value = '';

    const partial = composed.loadedTiles < composed.totalTiles;
    showToast(partial
      ? `Map imported at ${mosaicPlan.feetPerPixel.toFixed(2)} ft/px. Some tiles were unavailable.`
      : `Map imported and scaled at ${mosaicPlan.feetPerPixel.toFixed(2)} ft per pixel.`);
  } catch (error) {
    console.error('Unable to import map imagery', error);
    setMapSearchStatus(error.message || 'That location could not be imported.');
  } finally {
    mapSearchButton.disabled = false;
  }
}

/**
 * Rebuild a map underlay after a plan loads.
 *
 * Provider imagery is not stored in project files, so a georeferenced plan arrives
 * with its scale and position intact but no pixels. Refetching restores the view.
 */
export async function rehydrateMapReference() {
  const reference = state.reference;
  if (!reference?.geo || referenceAssets.has(reference.assetId)) return;

  try {
    const mosaicPlan = planMosaic({
      latitude: reference.geo.latitude,
      longitude: reference.geo.longitude,
      widthFeet: reference.width,
      depthFeet: reference.depth,
      sourceId: reference.source
    });
    const composed = await composeMosaic(mosaicPlan);
    referenceAssets.set(reference.assetId, composed.dataUrl);
    runRenderPlan();
  } catch (error) {
    console.error('Unable to restore map imagery', error);
    showToast('Map imagery for this plan could not be reloaded. Everything else is intact.');
  }
}

export function removeReference() {
  if (!state.reference) return;
  referenceAssets.delete(state.reference.assetId);
  state.reference = null;
  state.calibrationPoints = [];
  state.selectedId = null;
  setTool('select');
  showToast('Site reference removed.');
}

export function setTool(tool) {
  state.tool = tool;
  state.pipeStartId = null;
  document.querySelectorAll('[data-tool]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.tool === tool);
  });
  const hints = {
    select: 'Select and drag objects to move them. Selected areas, structures, and path stones show resize and rotate handles.',
    sprinkler: 'Click the yard to place a sprinkler with the coverage settings below.',
    pipe: 'Click near one head, then another, to route a connected pipe run.',
    valveBox: 'Click to place a valve box. Configure its zone count and available flow in Selection.',
    lawnArea: 'Click to place a visual lawn area. Resize, rotate, move, lock, or hide it in Selection.',
    patio: 'Click the yard to add a patio, then resize or rotate it with Select.',
    path: 'Click the yard to add an individual path stone. Select it later to move, resize, rotate, or delete it.',
    tree: 'Click the yard to place a tree.',
    boundary: 'Click an edge to add a point. Drag points to shape the lot; Delete removes a selected point.',
    reference: 'Drag the site image to align it with the yard. Use the controls to rotate, fade, or lock it.',
    calibrate: 'Scale calibration: click the first end of the known distance on the image.',
    pan: 'Drag anywhere to pan the canvas. Scroll or use the view controls to zoom.',
    orbit: 'Drag to orbit around the property. Use Top, Left, or Right to jump to a clean view.'
  };
  toolHint.textContent = hints[tool];
  modePill.hidden = tool === 'select';
  modePill.textContent = hints[tool];
  canvas.style.cursor = getIdleCanvasCursor();
  orbitControls.enabled = tool === 'orbit';
  if (tool === 'boundary') state.selectedId = null;
  if (tool === 'reference' && state.reference) state.selectedId = state.reference.id;
  if (tool !== 'calibrate') state.calibrationPoints = [];
  runRenderPlan();
}

const disclosureStorageKey = 'sprinkler-planner.panels.v1';

/** Remember which sidebar sections the user left open between sessions. */
function restoreDisclosureState() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(disclosureStorageKey) || '{}');
  } catch {
    saved = {};
  }

  const sections = [...document.querySelectorAll('.disclosure[id]')];
  sections.forEach((section) => {
    if (typeof saved[section.id] === 'boolean') section.open = saved[section.id];
    section.addEventListener('toggle', () => {
      const next = Object.fromEntries(sections.map((item) => [item.id, item.open]));
      localStorage.setItem(disclosureStorageKey, JSON.stringify(next));
    });
  });
}

export function initEventListeners() {
  document.querySelectorAll('[data-tool]').forEach((button) => {
    button.addEventListener('click', () => setTool(button.dataset.tool));
  });

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      state.view = button.dataset.view;
      document.querySelectorAll('[data-view]').forEach((viewButton) => {
        viewButton.classList.toggle('is-active', viewButton === button);
      });
      runRenderPlan();
    });
  });

  document.querySelectorAll('[data-camera-preset]').forEach((button) => {
    button.addEventListener('click', () => setCameraPreset(button.dataset.cameraPreset));
  });

  document.querySelectorAll('[data-nav-pan]').forEach((button) => {
    button.addEventListener('click', () => {
      const [horizontal, vertical] = button.dataset.navPan.split(',').map(Number);
      panCameraByScreen(horizontal, vertical);
    });
  });

  document.querySelectorAll('[data-nav-orbit]').forEach((button) => {
    button.addEventListener('click', () => orbitCamera(THREE.MathUtils.degToRad(Number(button.dataset.navOrbit))));
  });

  document.querySelector('[data-nav-fit]').addEventListener('click', fitPropertyInView);

  if (orbitControls) {
    orbitControls.addEventListener('start', () => {
      markCameraAsCustom();
    });
  }

  // Changing the supply resizes every zone's usable flow, so the plan is
  // rescored rather than just relabelled.
  [
    supplyPipeSizeInput,
    supplyStaticPressureInput,
    supplyMainlineFeetInput,
    supplyMeasuredFlowInput
  ].forEach((input) => {
    input.addEventListener('change', () => {
      snapshot();
      const measured = Number(supplyMeasuredFlowInput.value);
      state.supply = normalizeSupply({
        pipeSize: supplyPipeSizeInput.value,
        staticPressure: Number(supplyStaticPressureInput.value),
        mainlineFeet: Number(supplyMainlineFeetInput.value),
        backflowLossPsi: state.supply?.backflowLossPsi,
        measuredFlow: Number.isFinite(measured) && measured > 0 ? measured : null
      });
      runRenderPlan();
    });
  });

  headCatalogInput.addEventListener('change', () => updateHeadCatalogSelection(runRenderPlan));
  [radiusInput, arcInput, directionInput, flowInput].forEach((input) => input.addEventListener('input', () => syncInputs(runRenderPlan)));

  [radiusInput, arcInput, directionInput, flowInput].forEach((input) => {
    input.addEventListener('pointerdown', () => {
      if (state.sprinklers.some((sprinkler) => sprinkler.id === state.selectedId)) snapshot();
    });
  });

  showGridInput.addEventListener('change', () => {
    gridLayer.visible = showGridInput.checked;
  });

  showCoverageInput.addEventListener('change', () => {
    coverageLayer.visible = showCoverageInput.checked;
  });

  showDimensionsInput.addEventListener('change', () => {
    runRenderPlan();
  });

  document.querySelector('#undo').addEventListener('click', () => {
    const previous = state.history.pop();
    if (!previous) return;
    state.redo.push(serializePlan(false));
    restore(previous, runRenderPlan);
  });

  document.querySelector('#redo').addEventListener('click', () => {
    const next = state.redo.pop();
    if (!next) return;
    state.history.push(serializePlan(false));
    restore(next, runRenderPlan);
  });

  document.querySelector('#optimize').addEventListener('click', () => {
    const scoreBefore = getLatestScore();
    snapshot();
    const lockedHeads = state.sprinklers.filter((item) => item.locked);
    const lockedValves = state.valves.filter((item) => item.locked);
    const lockedIds = new Set([...lockedHeads, ...lockedValves].map((item) => item.id));
    const lockedPipes = state.pipes.filter((pipe) => pipe.locked && lockedIds.has(pipe.from) && lockedIds.has(pipe.to));
    // The zone budget comes from the supply itself, so a measured service raises
    // it instead of being clamped to a constant that only ever lowered it.
    const generated = generateStarterLayout({
      boundary: state.boundary,
      lawnAreas: state.lawnAreas,
      exclusions: [...state.houses, ...state.patios, ...state.pathStones],
      supply: state.supply
    });
    state.sprinklers = [...lockedHeads, ...generated.sprinklers];
    state.valves = [...lockedValves, ...generated.valves];
    state.pipes = [...lockedPipes, ...generated.pipes];
    state.selectedId = null;

    runRenderPlan();
    const grade = generated.score?.status === 'rated' ? `, scoring ${generated.score.score}` : '';
    showToast(generated.sprinklers.length
      ? `Built ${generated.sprinklers.length} heads across ${generated.valves.length} zone${generated.valves.length === 1 ? '' : 's'}${grade}.`
      : 'Add a visible lawn area inside the property before building a starter layout.');
    showLayoutReveal(scoreBefore, generated);
  });

  firstYardAction?.addEventListener('click', () => {
    if (state.sprinklers.length) {
      document.querySelector('[data-view="coverage"]')?.click();
      return;
    }
    document.querySelector('#optimize')?.click();
  });
  firstYardDismiss?.addEventListener('click', () => {
    firstYardCard.hidden = true;
    localStorage.setItem('sprinkle-flow-first-yard-guide', 'dismissed');
  });
  if (localStorage.getItem('sprinkle-flow-first-yard-guide') === 'dismissed' && firstYardCard) {
    firstYardCard.hidden = true;
  }
  layoutRevealClose?.addEventListener('click', () => {
    layoutReveal.hidden = true;
    document.querySelector('[data-view="coverage"]')?.click();
  });
  layoutReveal?.addEventListener('click', (event) => {
    if (event.target === layoutReveal) layoutReveal.hidden = true;
  });

  document.querySelector('#savePlan').addEventListener('click', savePlan);
  document.querySelector('#loadPlan').addEventListener('click', loadPlan);
  downloadProjectButton.addEventListener('click', downloadProjectFile);
  downloadBlueprintButton.addEventListener('click', downloadBlueprint);
  openProjectButton.addEventListener('click', () => projectUpload.click());
  projectUpload.addEventListener('change', () => openProjectFile(projectUpload.files[0]));
  document.querySelector('#resetPlan').addEventListener('click', resetPlan);
  deleteSelectionButton.addEventListener('click', deleteSelection);
  applyPropertySizeButton.addEventListener('click', applyPropertySize);
  zoomInButton.addEventListener('click', () => changeZoom(1.25, null, getPointerWorld));
  zoomOutButton.addEventListener('click', () => changeZoom(0.8, null, getPointerWorld));
  fitViewButton.addEventListener('click', fitPropertyInView);
  fitScreenButton.addEventListener('click', fitPropertyInView);
  referenceUpload.addEventListener('change', () => importReference(referenceUpload.files[0]));
  mapSearchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    searchMapAddress(mapSearchInput.value);
  });
  removeReferenceButton.addEventListener('click', () => {
    if (state.reference?.locked) {
      showToast('Unlock the reference before removing it.');
      return;
    }
    snapshot();
    removeReference();
  });

  referenceWidth.addEventListener('change', () => {
    if (!state.reference || state.reference.locked) return;
    snapshot();
    state.reference.width = THREE.MathUtils.clamp(Number(referenceWidth.value) || 5, 5, 1000);
    runRenderPlan();
  });

  referenceDepth.addEventListener('change', () => {
    if (!state.reference || state.reference.locked) return;
    snapshot();
    state.reference.depth = THREE.MathUtils.clamp(Number(referenceDepth.value) || 5, 5, 1000);
    runRenderPlan();
  });

  referenceRotation.addEventListener('pointerdown', snapshot);
  referenceRotation.addEventListener('input', () => {
    if (!state.reference || state.reference.locked) return;
    state.reference.rotation = normalizeAngle(referenceRotation.value);
    runRenderPlan();
  });

  referenceOpacity.addEventListener('pointerdown', snapshot);
  referenceOpacity.addEventListener('input', () => {
    if (!state.reference) return;
    state.reference.opacity = THREE.MathUtils.clamp(Number(referenceOpacity.value), 0.15, 1);
    runRenderPlan();
  });

  showReferenceInput.addEventListener('change', () => {
    if (!state.reference) return;
    snapshot();
    state.reference.visible = showReferenceInput.checked;
    runRenderPlan();
  });

  lockReferenceInput.addEventListener('change', () => {
    if (!state.reference) return;
    snapshot();
    state.reference.locked = lockReferenceInput.checked;
    runRenderPlan();
    showToast(state.reference.locked ? 'Reference position locked.' : 'Reference unlocked.');
  });

  startCalibrationButton.addEventListener('click', () => {
    if (!state.reference) return;
    if (state.reference.locked) {
      showToast('Unlock the reference before recalibrating it.');
      return;
    }
    const distance = Number(calibrationDistance.value);
    if (!Number.isFinite(distance) || distance <= 0) {
      showToast('Enter a valid distance in feet.');
      return;
    }
    snapshot();
    state.reference.visible = true;
    state.calibrationPoints = [];
    setTool('calibrate');
  });

  [selectedName, selectedX, selectedZ, selectedWidth, selectedDepth, selectedRotation].forEach((input) => {
    input.addEventListener('change', () => updateSelectedFromFields(runRenderPlan));
  });
  [selectedVisible, selectedLocked].forEach((input) => {
    input.addEventListener('change', () => updateSelectedElementState(runRenderPlan));
  });
  selectedValvePipeSize.addEventListener('change', () => updateSelectedValve(runRenderPlan));
  selectedValveRunTime.addEventListener('change', () => updateSelectedValve(runRenderPlan));
  selectedValve.addEventListener('change', () => updateSelectedSprinklerValve(runRenderPlan));

  initTheme(() => {
    applySceneTheme();
    runRenderPlan();
  });

  restoreDisclosureState();

  let simInterval = null;
  let activeZoneIndex = 0;

  function stopSimulation() {
    if (simInterval) clearInterval(simInterval);
    simInterval = null;
    simulationState.isSimulating = false;
    simulationState.activeValveId = null;
    if (simZoneName) simZoneName.textContent = 'System Idle';
    if (simProgressFill) simProgressFill.style.width = '0%';
    if (simLiveFlow) simLiveFlow.textContent = '0.0 GPM';
    if (simPlay) simPlay.classList.remove('is-active');
    runRenderPlan();
  }

  function runNextZoneStep() {
    if (!simulationState.isSimulating || !state.valves.length) {
      stopSimulation();
      return;
    }
    if (activeZoneIndex >= state.valves.length) {
      activeZoneIndex = 0;
    }
    const valve = state.valves[activeZoneIndex];
    simulationState.activeValveId = valve.id;
    const stats = getZoneStats(valve.id);
    if (simZoneName) simZoneName.textContent = `${valve.name}`;
    if (simLiveFlow) simLiveFlow.textContent = `${stats ? stats.flow.toFixed(1) : '0.0'} GPM`;

    let progressPercent = 0;
    if (simProgressFill) simProgressFill.style.width = '0%';
    if (simInterval) clearInterval(simInterval);

    simInterval = setInterval(() => {
      progressPercent += 5;
      if (simProgressFill) simProgressFill.style.width = `${progressPercent}%`;
      if (progressPercent >= 100) {
        clearInterval(simInterval);
        activeZoneIndex++;
        if (activeZoneIndex < state.valves.length) {
          runNextZoneStep();
        } else {
          stopSimulation();
          showToast('Simulation complete!');
        }
      }
    }, 120);
    runRenderPlan();
  }

  if (simPlay) {
    simPlay.addEventListener('click', () => {
      if (simulationState.isSimulating) {
        stopSimulation();
        showToast('Simulation stopped.');
      } else {
        if (!state.valves.length) {
          showToast('Add a valve to run simulation.');
          return;
        }
        stopSimulation();
        simulationState.isSimulating = true;
        simPlay.classList.add('is-active');
        activeZoneIndex = 0;
        runNextZoneStep();
        showToast('Starting zone simulation...');
      }
    });
  }

  if (simNext) {
    simNext.addEventListener('click', () => {
      if (!state.valves.length) return;
      if (!simulationState.isSimulating) {
        simulationState.isSimulating = true;
        if (simPlay) simPlay.classList.add('is-active');
        activeZoneIndex = 0;
      } else {
        activeZoneIndex = (activeZoneIndex + 1) % state.valves.length;
      }
      runNextZoneStep();
    });
  }
  selectedRotation.addEventListener('input', () => {
    selectedRotationValue.textContent = `${selectedRotation.value} deg`;
  });

  window.addEventListener('keydown', (event) => {
    const tagName = document.activeElement?.tagName;
    if (tagName === 'INPUT' || tagName === 'TEXTAREA') return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      document.querySelector(event.shiftKey ? '#redo' : '#undo').click();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const key = event.key.toLowerCase();
    const panDirections = {
      arrowup: [0, 1],
      w: [0, 1],
      arrowdown: [0, -1],
      s: [0, -1],
      arrowleft: [-1, 0],
      a: [-1, 0],
      arrowright: [1, 0],
      d: [1, 0]
    };
    if (panDirections[key]) {
      event.preventDefault();
      panCameraByScreen(...panDirections[key]);
      return;
    }
    if (key === ' ' || event.code === 'Space') {
      event.preventDefault();
      setSpacePressed(true);
      if (!state.drag) canvas.style.cursor = 'grab';
      return;
    }
    if (['+', '='].includes(key)) {
      event.preventDefault();
      changeZoom(1.25, null, getPointerWorld);
      return;
    }
    if (['-', '_'].includes(key)) {
      event.preventDefault();
      changeZoom(0.8, null, getPointerWorld);
      return;
    }
    if (key === 'f') {
      event.preventDefault();
      fitPropertyInView();
      return;
    }
    if (key === '1') setCameraPreset('top');
    if (key === '2') setCameraPreset('left');
    if (key === '3') setCameraPreset('right');
    if (event.key === 'Escape') setTool('select');
    if (event.key === 'Backspace' || event.key === 'Delete') deleteSelection();
  });

  window.addEventListener('keyup', (event) => {
    if (event.key !== ' ' && event.code !== 'Space') return;
    setSpacePressed(false);
    if (!state.drag) canvas.style.cursor = getIdleCanvasCursor();
  });

  window.addEventListener('blur', () => {
    setSpacePressed(false);
    if (!state.drag) canvas.style.cursor = getIdleCanvasCursor();
  });

  canvas.addEventListener('pointerdown', handlePointerDown, true);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointercancel', handlePointerUp);
  canvas.addEventListener('click', handleCanvasClick);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    changeZoom(Math.exp(-event.deltaY * 0.0012), event, getPointerWorld);
  }, { passive: false });
  window.addEventListener('resize', resize);
}
